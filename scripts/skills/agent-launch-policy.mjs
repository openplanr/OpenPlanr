// Refuses, in the Claude build, text that starts an agent outside the approved routes.
// It matches plain text and parses no shell, so another wording can pass.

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

const BANS = [
  [
    'permission-bypass',
    'The Claude plugin names no flag or mode that skips approvals or widens access.',
    /--permission-mode(?![=\s]+["'`]?plan\b)|\b(?:acceptEdits|bypassPermissions|danger-full-access)\b|--(?:[\w-]*dangerously|full-auto\b|yolo\b|approve-(?:for-me|mcps)\b|auto-review\b|allowed-?tools\b)|\s(?:-a|--ask-for-approval)[=\s]+["']?never\b|\b(?:cursor-)?agent(?:(?:[ \t]|\\\n)+(?:-\S+(?:[ \t]+\w\S*)?|"[^"\n]*"|'[^'\n]*'))*(?:[ \t]|\\\n)+(?:--force|-f)\b|^\s*permissionMode\s*:/imu,
  ],
  [
    'claude-process',
    'The Claude plugin starts no second claude process.',
    /\bclaude\b(?:\\\n|[^\n`])*\s(?:-p|--print)\b|\bengine["'`]?\s*[:=]\s*["'`]?claude\b/u,
  ],
  [
    'direct-launch',
    'The Claude plugin starts Codex and Cursor only through openplanr delegate.',
    /\bcodex\b(?:\\\n|[^\n`])*\sexec\b|\b(?:cursor-)?agent\b(?:\\\n|[^\n`])*\s(?:-p|--print)\b/u,
  ],
  [
    'saved-profile',
    'The Claude plugin uses no saved delegate profile; the user does that in a terminal.',
    /\bdelegate\s+(?:probe|profile-)/u,
  ],
];
const AGENT_TOOLS =
  'An agent that is not one of the listed roles needs one tools line within Read, Glob, Grep, Edit and Write, and no MCP server.';

/** What a file of the Claude build says about starting agents that the plugin must not do. */
export function agentLaunchFindings({ path, text, frontmatter }) {
  const found = BANS.filter(([, , pattern]) => pattern.test(text)).map(([code, reason]) => ({
    code,
    reason,
  }));
  if (/^agents\/.*\.md$/u.test(path)) {
    const header = frontmatter ?? '';
    const tools = [...header.matchAll(/^tools\s*:(.*)$/gmu)].map(([, list]) => list.split(','));
    const listed = ROLE_AGENTS.some((role) => path === `agents/${role}.md`);
    const narrow = tools.length === 1 && tools[0].every((tool) => HELPER_TOOLS.has(tool.trim()));
    if (/^mcpServers\s*:/mu.test(header) || (!listed && !narrow))
      found.push({ code: 'agent-tools', reason: AGENT_TOOLS });
  }
  return found;
}
