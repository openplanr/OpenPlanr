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
const HELPER_TOOLS = new Set(['Read', 'Glob', 'Grep', 'Edit', 'Write']);

// `opr` is the short name of the same command.
const recordedDelegate =
  /\b(?:openplanr|opr)(?:@[\w.^~-]+)?(?:[ \t\n]+--?[\w-]+(?:=\S+)?)*[ \t\n]+delegate\b/u;
const bypass = new RegExp(
  [
    '--permission-mode(?![= \\t\\n]+["\'`]?plan\\b)',
    '\\bacceptEdits\\b',
    '\\bbypassPermissions\\b',
    '--[\\w-]*dangerously',
    '\\bdanger-full-access\\b',
    '--full-auto\\b',
    '--yolo\\b',
    '--approve-(?:for-me|mcps)\\b',
    '--auto-review\\b',
  ].join('|'),
  'u',
);
const printFlag = '(?:-p|--print)(?![\\w-])';
const claudePrint = new RegExp(`(?<![\\w.-])claude(?![\\w./-])[^|;&]*?[ \\t]${printFlag}`, 'u');
const claudeWithPrint = new RegExp(
  `(?<![\\w.-])claude[ \\t]+(?:(?:with|using|and|plus|the|flag|option)[ \\t]+)*${printFlag}`,
  'u',
);
const codexExec = /(?<![\w.-])codex(?![\w./-])[^|;&]*?[ \t](?:exec|e)(?![\w-])([^|;&]*)/gu;
const cursorPrint = new RegExp(
  `(?<![\\w./-])(?:cursor-agent|agent)(?![\\w./-])([^|;&]*?[ \\t]${printFlag}[^|;&]*)`,
  'gu',
);
const codexSandboxed = /(?<![\w-])(?:-s|--sandbox)[= \t]+workspace-write(?![\w-])/u;
const cursorSandboxed = /(?<![\w-])--sandbox[= \t]+enabled(?![\w-])/u;
const otherSandbox =
  /(?<![\w-])(?:-s|--sandbox)[= \t]+(?!workspace-write(?![\w-])|enabled(?![\w-]))[\w-]+/u;
const infoOnly = /^[^|;&]*[ \t](?:-h|--help|-V|--version)$/u;
const force = /(?<![\w-])(?:-f|--force)(?![\w-])/u;
const extraFolder = /(?<![\w-])--add-dir(?![\w-])/u;

/** Splits Markdown into code lines, code spans and paragraphs; a wrapped paragraph is one line. */
function textUnits(text) {
  const code = [];
  const paragraphs = [];
  let paragraph = [];
  let fence = null;
  const close = () => {
    if (paragraph.length > 0) paragraphs.push(paragraph.join(' '));
    paragraph = [];
  };
  for (const line of text.split('\n')) {
    const mark = /^\s*(?:>\s*)*(`{3,}|~{3,})/u.exec(line)?.[1];
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) {
      close();
      fence = fence ? null : mark;
    } else if (fence) code.push(line);
    else if (!line.trim()) close();
    else if (/^\s*(?:[-*+]|\d+\.|\||#)/u.test(line)) {
      close();
      paragraph.push(line.trim());
    } else paragraph.push(line.trim());
  }
  close();
  const prose = [];
  for (const value of paragraphs) {
    const spans = [...value.matchAll(/(`+)(.+?)\1/gu)].map(([, , span]) => span.trim());
    code.push(...spans);
    prose.push({
      whole: value.replaceAll('`', ''),
      outside: value.replace(/(`+)(.+?)\1/gu, ' ; '),
      spans,
    });
  }
  return { code, prose };
}

/** Findings of the launches in one command line, or in prose whose flags stand in its paragraph. */
function launchFindings(text, paragraph) {
  const found = new Set();
  if (claudePrint.test(text)) found.add('claude-process');
  for (const [command] of text.matchAll(codexExec)) {
    if (infoOnly.test(command.trim())) continue;
    if (
      !codexSandboxed.test(paragraph ?? command) ||
      otherSandbox.test(command) ||
      extraFolder.test(command)
    )
      found.add('codex-sandbox');
  }
  for (const [command] of text.matchAll(cursorPrint)) {
    if (
      !cursorSandboxed.test(paragraph ?? command) ||
      otherSandbox.test(command) ||
      extraFolder.test(command)
    )
      found.add('cursor-sandbox');
    if (force.test(command)) found.add('permission-bypass');
  }
  return found;
}

const REASONS = {
  'recorded-delegate':
    'The Claude plugin does not call openplanr delegate; the user runs it in a terminal.',
  'permission-bypass':
    'The Claude plugin names no flag or mode that skips approvals or widens access.',
  'claude-process': 'The Claude plugin starts no second claude process.',
  'codex-sandbox': 'codex exec needs --sandbox workspace-write, and nothing wider.',
  'cursor-sandbox': 'agent -p needs --sandbox enabled, and no extra folder.',
  'agent-tools':
    'An agent that is not one of the listed roles needs a tools line within Read, Glob, Grep, Edit and Write.',
};

/** What a file of the Claude build says about starting agents that the plugin must not do. */
export function agentLaunchFindings({ path, text: source, frontmatter }) {
  const found = new Set();
  const text = source.replace(/\r\n?/gu, '\n').replace(/\\\n[ \t]*/gu, ' ');
  if (recordedDelegate.test(text)) found.add('recorded-delegate');
  if (bypass.test(text) || /^\s*permissionMode\s*:/mu.test(frontmatter ?? ''))
    found.add('permission-bypass');
  const { code, prose } = textUnits(text);
  const bareNames = /^(?:codex[ \t]+(?:exec|e)|(?:cursor-agent|agent)[ \t]+(?:-p|--print))$/u;
  for (const command of code)
    if (!bareNames.test(command)) for (const id of launchFindings(command)) found.add(id);
  for (const { whole, outside, spans } of prose) {
    if (claudeWithPrint.test(whole)) found.add('claude-process');
    for (const id of launchFindings(outside, whole)) found.add(id);
    const launches = spans.filter((span) => bareNames.test(span));
    for (const id of launches.flatMap((span) => [...launchFindings(span, whole)])) found.add(id);
    const named = [...whole.matchAll(codexExec), ...whole.matchAll(cursorPrint)];
    if (named.length > 0 && spans.some((span) => /^(?:-f|--force)(?![\w-])/u.test(span)))
      found.add('permission-bypass');
  }
  const agent = /^agents\/(?:.*\/)?([^/]+)\.md$/u.exec(path)?.[1];
  if (agent && !ROLE_AGENTS.includes(agent)) {
    const tools = /^tools:[ \t]*(.+)$/mu.exec(frontmatter ?? '')?.[1].split(',') ?? [];
    if (tools.length === 0 || tools.some((tool) => !HELPER_TOOLS.has(tool.trim())))
      found.add('agent-tools');
  }
  return [...found].sort().map((code) => ({ code, reason: REASONS[code] }));
}
