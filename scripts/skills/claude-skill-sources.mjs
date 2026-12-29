import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const FOLDER = 'claude-code';
const SOURCES = Object.freeze({
  'planr-delegate': Object.freeze({
    entry: 'delegate.md',
    references: Object.freeze(['native-commands.md']),
    agents: Object.freeze(['planr-delegate-worker.md']),
  }),
});

/** Helper agents of the Claude build that are not workflow roles. */
export const CLAUDE_HELPER_AGENTS = Object.freeze(
  Object.values(SOURCES).flatMap(({ agents }) => agents.map((name) => name.slice(0, -3))),
);

/** The Claude Code text of a skill that has its own, or null when the shared text ships there. */
export function readClaudeSkillSource({ repoRoot, skillId }) {
  const source = Object.hasOwn(SOURCES, skillId) ? SOURCES[skillId] : null;
  if (!source) return null;
  const load = (name, path) => {
    const absolute = resolve(repoRoot, 'skills', skillId, FOLDER, name);
    if (!existsSync(absolute)) throw new Error(`${skillId} is missing ${FOLDER}/${name}.`);
    return { path, bytes: readFileSync(absolute, 'utf8').replace(/\r\n/gu, '\n') };
  };
  return {
    primary: load(source.entry, 'SKILL.md'),
    references: source.references.map((name) => load(name, `references/${name}`)),
    agents: source.agents.map((name) => load(name, `agents/${name}`)),
  };
}
