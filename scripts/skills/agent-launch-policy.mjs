// Refuses, in the Claude build, text that starts an agent outside the approved routes.
// Limits: `claude` counts only in print mode, and any `;`, `|` or `&` ends a command, also in quotes
// or a redirect. Variables, aliases, shell comments, quoted header keys and other wordings can pass.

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
  /--permission-mode(?![=\s]+["'`]?plan\b)|\b(?:acceptEdits|bypassPermissions|danger-full-access)\b|--(?:[\w-]*dangerously|full-auto\b|yolo\b|approve-(?:for-me|mcps)\b|auto-review\b|allowed-?tools\b)|\s(?:-a|--ask-for-approval)[=\s]+["']?never\b/iu;

const PROGRAMS = [
  ['claude', /(?:^|[^\w.-])claude$|@anthropic-ai\/claude-code(?:@.*)?$/u],
  ['codex', /(?:^|[^\w.-])codex$/u],
  ['cursor', /(?:^|[^\w.-])(?:cursor-)?agent$/u],
];
const program = (word) => PROGRAMS.find(([, pattern]) => pattern.test(word))?.[0];
const isFlag = (word) => /^-{1,2}[A-Za-z]/u.test(word);
// A quote stays a word of its own, so only a plain value can prove a sandbox flag.
const wordsOf = (text) =>
  text
    .split(/(["'`])|[\s(){}<>]+/u)
    .map((word) => word?.replace(/[\],.:;!?]+$/u, ''))
    .filter(Boolean);
// A launch whose only flag is its last word, and that flag asks for help or the version.
const infoOnly = /^(?!.*\s-.*\s-).*\s(?:-h|--help|-V|--version)$/u;
const linking = /^(?:with|using|and|plus|add|pass|the|its|flags?|options?)$/u;

/** Splits text into fenced lines and paragraphs; a wrapped paragraph is one line. */
function blocks(text) {
  const found = [];
  let fence = null;
  let open = false;
  for (const line of text
    .replace(/\r\n?/gu, '\n')
    .replace(/\\\n\s*/gu, ' ')
    .split('\n')) {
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

// "agent" is also an ordinary word: it counts with a flag right behind it, or "with -p" later on.
const agentLaunch =
  /^[\s`]*(?:(?:with|using|and|plus|the|its|flags?|options?)[\s`]+)*--?[a-z]|^[^.;!?]*\s(?:with|using|flags?|options?)[\s`]+(?:-p|--print)\b/iu;

/** Rewrites prose as commands: each program with the flags that its sentence gives it. */
function proseCommands(text) {
  const commands = [];
  // True while only linking words stand between the launch and the next word.
  let near = false;
  // True once the launch has a flag: later sentences of the paragraph then still belong to it.
  let open = false;
  let last = '';
  for (const { 0: raw, index } of text.matchAll(/`+[^`]+`+|[^\s`]+/gu)) {
    const span = raw.startsWith('`');
    const value = span ? raw.replaceAll('`', '').trim() : raw;
    const words = wordsOf(value);
    const ordinary = !span && words[0] === 'agent' && !agentLaunch.test(text.slice(index + 5));
    const starts = words.some(program) && !ordinary;
    const flag = isFlag(words[0] ?? '');
    const belongs = flag
      ? span || near || open || linking.test(last)
      : !span && near && (isFlag(last) || words[0] === 'exec');
    if (starts) commands.push(';', infoOnly.test(value) ? '' : value);
    else if (belongs && !(span && infoOnly.test(` ${value}`))) commands.push(value);
    if (starts) open = false;
    open ||= (starts || belongs) && words.some((word) => isFlag(word) || word === 'exec');
    near = starts || belongs || (near && (words.length === 0 || linking.test(words[0])));
    last = words.at(-1) ?? last;
    if (!span && !open && /[.;!?|]$/u.test(raw)) commands.push(';');
  }
  return commands.join(' ');
}

/** Reads each agent launch of a command line with all its flags. */
function launchFindings(line) {
  const found = [];
  for (const command of line.split(/[|;&]+/u).filter((part) => !infoOnly.test(part.trim())))
    for (const [index, word] of wordsOf(command).entries()) {
      const args = wordsOf(command).slice(index + 1);
      const name = program(word);
      const has = (pattern) => args.some((arg) => pattern.test(arg));
      const boxed = (flags, wanted) => {
        const values = args.flatMap((arg, at) => {
          const [flag, value] = arg.split(/=(.*)/su);
          return flags.includes(flag) ? [value ?? args[at + 1]] : [];
        });
        return values.length > 0 && values.every((value) => value === wanted);
      };
      const print = has(/^(?:--print|-[a-zA-Z]*p[a-zA-Z]*)(?![\w-])/u);
      if (name === 'claude' && print) found.push('claude-process');
      const wider = has(/^(?:-[cp]|--(?:config|profile|trust|add-dir)(?:=|$))/u);
      const sandboxed = boxed(['--sandbox', '-s'], 'workspace-write');
      if (name === 'codex' && has(/^e(?:xec)?$/u) && (wider || !sandboxed))
        found.push('codex-sandbox');
      if (name && name !== 'claude' && has(/^(?:--force|-[a-zA-Z]*f[a-zA-Z]*)(?![\w-])/u))
        found.push('permission-bypass');
      const other = has(/^(?:-s|--add-dir)(?![\w-])/u);
      if (name === 'cursor' && print && (other || !boxed(['--sandbox'], 'enabled')))
        found.push('cursor-sandbox');
    }
  return found;
}

/** What a file of the Claude build says about starting agents that the plugin must not do. */
export function agentLaunchFindings({ path, text, frontmatter, allowed = FORBIDDING_SENTENCES }) {
  const found = new Set();
  const lines = blocks(text).map(({ code, text: line }) => ({
    code,
    line: allowed.reduce((rest, sentence) => rest.replaceAll(sentence, ''), line),
  }));
  const whole = lines.map(({ line }) => line).join('\n');
  if (recordedDelegate.test(whole)) found.add('recorded-delegate');
  if (bypass.test(whole)) found.add('permission-bypass');
  for (const { code, line } of lines)
    for (const id of launchFindings(code ? line : proseCommands(line))) found.add(id);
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
