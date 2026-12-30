import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fillSkillCliTokens } from './skill-cli.mjs';

/** Helper agents of the Claude build that are not workflow roles. */
export const CLAUDE_HELPER_AGENTS = Object.freeze(['planr-delegate-worker']);

/** The Claude Code text of a skill that has its own, or null when the shared text ships there. */
export function readClaudeSkillSource({ repoRoot, skillId }) {
  if (skillId !== 'planr-delegate') return null;
  const read = (...path) => readFileSync(resolve(repoRoot, ...path), 'utf8');
  const { version } = JSON.parse(read('packages', 'cli', 'package.json'));
  const load = (name, path) => {
    const text = read('skills', skillId, 'claude-code', name).replace(/\r\n/gu, '\n');
    return { path, bytes: fillSkillCliTokens(text, version, 'delegate') };
  };
  return {
    primary: load('delegate.md', 'SKILL.md'),
    agents: CLAUDE_HELPER_AGENTS.map((name) => load(`${name}.md`, `agents/${name}.md`)),
  };
}
