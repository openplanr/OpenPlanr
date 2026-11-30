import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function generateLocalClaudeGoal(root) {
  const output = resolve(root, 'dist/local-plugins/claude/goal');
  const files = new Map([
    [
      '.claude-plugin/plugin.json',
      {
        name: 'planr',
        version: '0.1.0',
        description: 'Approved-plan Goal for Claude Code',
      },
    ],
    [
      'hooks/hooks.json',
      {
        hooks: {
          Stop: [
            {
              hooks: [
                {
                  type: 'command',
                  command: `if [ -n "\${OPENPLANR_GOAL_STATE:-}" ]; then openplanr goal stop --state "$OPENPLANR_GOAL_STATE"; fi`,
                  timeout: 45,
                },
              ],
            },
          ],
        },
      },
    ],
    [
      'skills/goal/SKILL.md',
      readFileSync(resolve(root, 'skills/planr-goal/SKILL.md'), 'utf8').replace(
        /^name: planr-goal$/mu,
        'name: goal\ndisable-model-invocation: true',
      ),
    ],
  ]);
  for (const [path, value] of files) {
    const absolute = resolve(output, path);
    mkdirSync(resolve(absolute, '..'), { recursive: true });
    writeFileSync(
      absolute,
      typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`,
    );
  }
  return output;
}
