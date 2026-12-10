/** The Claude plugin directory build: the Claude bundle without skills that start other agents. */
export const CLAUDE_DIRECTORY_ROOT = 'dist/claude-directory/openplanr';

/** Projected skill directories the directory build leaves out. */
export const CLAUDE_DIRECTORY_OMITTED_SKILLS = Object.freeze(['delegate']);

const noOtherAgent = 'This plugin starts no other coding agent.';

/** Exact source text and its directory-build replacement, per bundle path. */
export const CLAUDE_DIRECTORY_REWRITES = Object.freeze({
  'skills/openplanr/SKILL.md': [
    [
      'planning, specification, delivery, delegation, design,',
      'planning, specification, delivery, design,',
    ],
    [
      '| Ask another coding agent to implement a task while the active agent orchestrates | `planr-delegate` |\n',
      '',
    ],
    [
      `- Explicitly asking another coding agent to implement routes to \`planr-delegate\`,
  even if the request also says build or Ship. Plain implementation stays with
  host-native \`planr-ship\`; merely mentioning an agent is not delegation. Native
  parallel implementation agents remain part of Ship.`,
      `- ${noOtherAgent} When the user explicitly asks another coding agent to
  implement, say so and offer host-native \`planr-ship\`; merely mentioning an agent
  is not that request. Native parallel implementation agents remain part of Ship.`,
    ],
  ],
  'skills/ship/SKILL.md': [
    [
      `If the user explicitly asks another coding agent to implement,
hand off to \`planr-delegate\` before implementation. That separate opt-in workflow
previews the selected context, writable repository, profile, and destination;
plain Ship never launches its helper.`,
      `${noOtherAgent} If the user explicitly asks
another coding agent to implement, say so and implement here only on their go-ahead.`,
    ],
    [
      'Host-native workers do not invoke the separate `planr-delegate` helper.',
      'Host-native workers start no other coding agent.',
    ],
  ],
  'README.md': [
    [
      'installs the same plugin from the marketplace bundled\nwith the CLI.',
      "installs the CLI's copy of the plugin from the marketplace\nbundled with the CLI.",
    ],
    [
      'The same skills ship for Codex and Cursor',
      'OpenPlanr skills also ship for Codex and Cursor',
    ],
    [
      `- When you ask \`delegate\` to run another coding agent, that agent's own CLI runs with its normal
  sign-in, model routing, and trusted hooks or plugins. Saved profiles, sign-in checks and
  local model checks run in the \`openplanr\` CLI.
`,
      '',
    ],
  ],
});

/** Replaces `from` in `text`, which must hold it exactly once. */
export function replaceExactlyOnce(text, from, to, path) {
  const first = text.indexOf(from);
  if (first === -1 || text.indexOf(from, first + from.length) !== -1)
    throw new Error(
      `${path}: the Claude directory build expects this text exactly once, found it ${first === -1 ? 'nowhere' : 'more than once'}; update CLAUDE_DIRECTORY_REWRITES to match the source:\n${from}`,
    );
  return text.slice(0, first) + to + text.slice(first + from.length);
}

/** Rewrite paths that none of `generatedPaths` matches, so their rewrites never ran. */
export function unusedRewritePaths(generatedPaths, rewrites = CLAUDE_DIRECTORY_REWRITES) {
  const generated = new Set(generatedPaths);
  return Object.keys(rewrites).filter((path) => !generated.has(path));
}

/**
 * Directory-build bytes for one Claude bundle file, or null when the build omits it.
 * Throws when a rewritten file no longer holds its expected source text.
 */
export function renderClaudeDirectoryFile(path, bytes, rewrites = CLAUDE_DIRECTORY_REWRITES) {
  if (CLAUDE_DIRECTORY_OMITTED_SKILLS.some((name) => path.startsWith(`skills/${name}/`)))
    return null;
  if (!Object.hasOwn(rewrites, path)) return bytes;
  let text = Buffer.from(bytes).toString('utf8');
  for (const [from, to] of rewrites[path]) text = replaceExactlyOnce(text, from, to, path);
  return Buffer.from(text);
}
