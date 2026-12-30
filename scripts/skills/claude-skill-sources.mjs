import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fillSkillCliTokens } from './skill-cli.mjs';

/** Helper agents of the Claude build that are not workflow roles. */
export const CLAUDE_HELPER_AGENTS = Object.freeze(['planr-delegate-worker']);

/** The Claude Code text of a skill that has its own, or null when the shared text ships there. */
export function readClaudeSkillSource({ repoRoot, skillId }) {
  if (skillId !== 'planr-delegate') return null;
  const load = (name, path) => {
    const text = readFileSync(resolve(repoRoot, 'skills', skillId, 'claude-code', name), 'utf8');
    return { path, bytes: fillSkillCliTokens(text.replace(/\r\n/gu, '\n'), '', 'delegate') };
  };
  return {
    primary: load('delegate.md', 'SKILL.md'),
    agents: CLAUDE_HELPER_AGENTS.map((name) => load(`${name}.md`, `agents/${name}.md`)),
  };
}
