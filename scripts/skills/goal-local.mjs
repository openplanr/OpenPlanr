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
  return writeLocalPlugin(output, files);
}

function writeLocalPlugin(output, files) {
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

export function generateLocalCodexGoal(root) {
  const output = resolve(root, 'dist/local-plugins/codex/goal');
  const description = 'Approved-plan Goal for Codex';
  const skill = readFileSync(resolve(root, 'skills/planr-goal/SKILL.md'), 'utf8')
    .replace(/^name: planr-goal$/mu, 'name: goal')
    .replace('Claude Code Goal verifier', 'Codex Goal verifier')
    .replace('$ARGUMENTS', 'the user prompt');
  const command = (action) => ({
    type: 'command',
    command: `if [ -n "\${OPENPLANR_GOAL_STATE:-}" ]; then openplanr goal ${action} --state "$OPENPLANR_GOAL_STATE"; else printf '{}\\n'; fi`,
    timeout: 45,
  });
  return writeLocalPlugin(
    output,
    new Map([
      [
        '.claude-plugin/marketplace.json',
        {
          name: 'openplanr-goal-local',
          owner: { name: 'OpenPlanr' },
          plugins: [
            { name: 'planr', source: './planr', version: '0.1.0', description, strict: true },
          ],
        },
      ],
      [
        'planr/.codex-plugin/plugin.json',
        { name: 'planr', version: '0.1.0', description, skills: './skills/' },
      ],
      ['planr/skills/goal/SKILL.md', skill],
      ['planr/skills/goal/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n'],
      [
        'planr/hooks/hooks.json',
        {
          hooks: {
            SessionStart: [{ matcher: 'startup', hooks: [command('bind')] }],
            Stop: [{ hooks: [command('stop')] }],
          },
        },
      ],
    ]),
  );
}
