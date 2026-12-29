// Refuses, in the Claude build, text that starts an agent outside the approved routes.
// Limits: it reads the words of one command or sentence, and `claude` only in print mode. Variables,
// aliases, `;` or `&` inside quotes, shell comments and the same meaning in other words can pass.

/**
 * Workflow roles that may ship without a tools line.
 * The publish scripts load this file without a build, so it imports nothing.
 */
export const ROLE_AGENTS = Object.freeze([
  'planr-backend',
  'planr-database',
  'planr-designer',
  'planr-devops',
  'planr-documentation',
  'planr-entity-scaffold',
  'planr-frontend',
  'planr-qa',
  'planr-specification',
]);
/** Exact sentences that forbid a flag and so may name it. */
export const FORBIDDING_SENTENCES = Object.freeze([]);

const REASONS = {
  'recorded-delegate':
    'The Claude plugin does not call openplanr delegate; the user runs it in a terminal.',
  'permission-bypass':
    'The Claude plugin names no flag or mode that skips approvals or widens access.',
  'claude-process': 'The Claude plugin starts no second claude process.',
  'codex-sandbox': 'codex exec needs --sandbox workspace-write, and nothing wider.',
  'cursor-sandbox': 'agent -p needs --sandbox enabled, and no extra folder.',
  'agent-tools':
    'An agent that is not one of the listed roles needs one tools line within Read, Glob, Grep, Edit and Write, and no MCP server.',
};
const HELPER_TOOLS = new Set(['Read', 'Glob', 'Grep', 'Edit', 'Write']);
// `opr` is the short name of the same command; options may stand before its action.
const recordedDelegate =
  /\b(?:openplanr|opr)(?:@[\w.^~-]+)?(?:\s+--?[\w-]+(?:[=\s]\S+)?)*\s+delegate\b/u;
const bypass =
  /--permission-mode(?![=\s]+["'`]?plan\b)|\b(?:acceptEdits|bypassPermissions|danger-full-access)\b|--(?:[\w-]*dangerously|full-auto\b|yolo\b|approve-(?:for-me|mcps)\b|auto-review\b|allowed-?tools\b)/iu;

const PROGRAMS = [
  ['claude', /^(?:.*\/)?claude$|^@anthropic-ai\/claude-code(?:@.*)?$/u],
  ['codex', /^(?:.*\/)?codex$/u],
  ['cursor', /^(?:.*\/)?(?:cursor-)?agent$/u],
];
const program = (word) => PROGRAMS.find(([, pattern]) => pattern.test(word))?.[0];
const isFlag = (word) => /^-{1,2}[A-Za-z]/u.test(word);
const wordsOf = (text) =>
  text
    .split(/\s+/u)
    .map((word) => word.replace(/^["'(]+|["'),.:!?]+$/gu, ''))
    .filter(Boolean);
const linking = /^(?:with|using|and|plus|the|its|flags?|options?)$/u;

/** Splits text into fenced lines and paragraphs; a wrapped paragraph is one line. */
function blocks(text) {
  const found = [];
  let fence = null;
  let open = false;
  for (const line of text.replace(/\\\r?\n\s*/gu, ' ').split(/\r?\n/u)) {
    const mark = /^[\s>]*(`{3,}|~{3,})/u.exec(line)?.[1];
    const turns = mark && (!fence || mark.startsWith(fence));
    if (turns) fence = fence ? null : mark;
    else if (fence) found.push({ code: true, text: line });
    else if (open && line.trim() && !/^\s*(?:[-*+]\s|\d+\.|\||#)/u.test(line))
      found.at(-1).text += ` ${line.trim()}`;
    else if (line.trim()) found.push({ code: false, text: line.trim() });
    open = !fence && !turns && line.trim() !== '';
  }
  return found;
}

/**
 * Rewrites prose as commands: each program with the flags that its sentence gives it.
 * A flag belongs to the program when it has its own code span or follows without other words.
 */
function proseCommands(text) {
  const words = [];
  let near = false;
  for (const part of text.split(/(`+[^`]+`+)/u)) {
    const inner = wordsOf(part.replaceAll('`', ''));
    if (part.startsWith('`')) {
      if (inner.some(program)) words.push(';');
      if (inner.some(program) || isFlag(inner[0] ?? '')) words.push(...inner);
      near = true;
      continue;
    }
    const raws = part.split(/\s+/u);
    for (const [index, raw] of raws.entries()) {
      const [word = ''] = wordsOf(raw);
      const next = raws[index + 1] ?? '';
      // "agent" is also an ordinary word, so it counts only with a flag right behind it.
      const starts = program(word) && (word !== 'agent' || isFlag(next) || linking.test(next));
      const belongs = near && (isFlag(word) || isFlag(words.at(-1)) || word === 'exec');
      if (starts) words.push(';', word);
      else if (belongs) words.push(word);
      if (word && !linking.test(word)) near = Boolean(starts || belongs);
      if (/[.;!?|]$/u.test(raw)) words.push(';');
    }
  }
  return words.join(' ');
}

const valuesOf = (args, ...names) =>
  args.flatMap((word, index) => {
    const [flag, value] = word.split(/=(.*)/su);
    return names.includes(flag) ? [value ?? args[index + 1]] : [];
  });
const only = (values, wanted) => values.length > 0 && values.every((value) => value === wanted);

/** Reads each agent launch of a command line with all its flags. */
function launchFindings(line) {
  const found = [];
  for (const words of line.split(/[|;&]+/u).map(wordsOf))
    for (const [index, word] of words.entries()) {
      const args = words.slice(index + 1);
      const name = program(word);
      if (!name || args.some((arg) => /^(?:-h|--help|-V|--version)$/u.test(arg))) continue;
      const has = (pattern) => args.some((arg) => pattern.test(arg));
      const sandbox = valuesOf(args, '--sandbox', '-s');
      const print = has(/^(?:--print|-[a-zA-Z]*p[a-zA-Z]*)$/u);
      if (name === 'claude' && print) found.push('claude-process');
      if (name === 'codex' && valuesOf(args, '-a', '--ask-for-approval').includes('never'))
        found.push('permission-bypass');
      const wider = has(/^(?:-[cp]|--(?:config|profile|trust|add-dir)(?:=|$))/u);
      if (name === 'codex' && has(/^e(?:xec)?$/u) && (wider || !only(sandbox, 'workspace-write')))
        found.push('codex-sandbox');
      if (name === 'cursor' && has(/^(?:--force|-[a-zA-Z]*f[a-zA-Z]*)$/u))
        found.push('permission-bypass');
      if (name === 'cursor' && print && (has(/^--add-dir(?:=|$)/u) || !only(sandbox, 'enabled')))
        found.push('cursor-sandbox');
    }
  return found;
}

/** What a file of the Claude build says about starting agents that the plugin must not do. */
export function agentLaunchFindings({ path, text, frontmatter, allowed = FORBIDDING_SENTENCES }) {
  const found = new Set();
  for (const block of blocks(text)) {
    const line = allowed.reduce((rest, sentence) => rest.replaceAll(sentence, ''), block.text);
    if (recordedDelegate.test(line)) found.add('recorded-delegate');
    if (bypass.test(line)) found.add('permission-bypass');
    for (const code of launchFindings(block.code ? line : proseCommands(line))) found.add(code);
  }
  const header = frontmatter ?? '';
  if (/^\s*permissionMode\s*:/mu.test(header)) found.add('permission-bypass');
  if (/^agents\/.*\.md$/u.test(path)) {
    const tools = [...header.matchAll(/^tools\s*:(.*)$/gmu)].map(([, list]) => list.split(','));
    const listed = ROLE_AGENTS.some((role) => path === `agents/${role}.md`);
    const narrow = tools.length === 1 && tools[0].every((tool) => HELPER_TOOLS.has(tool.trim()));
    if (/^mcpServers\s*:/mu.test(header) || (!listed && !narrow)) found.add('agent-tools');
  }
  return [...found].sort().map((code) => ({ code, reason: REASONS[code] }));
}
