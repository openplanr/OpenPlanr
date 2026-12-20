import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { generateLocalClaudeGoal } from '../../scripts/skills/goal-local.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('local Claude Goal plugin wires the skill, checks agent and session hooks', (t) => {
  const output = join(mkdtempSync(join(tmpdir(), 'goal-local-plugin-')), 'goal');
  t.after(() => rmSync(dirname(output), { recursive: true, force: true }));
  generateLocalClaudeGoal(root, output);
  const read = (path) => readFileSync(join(output, path), 'utf8');

  const { hooks } = JSON.parse(read('hooks/hooks.json'));
  assert.deepEqual(Object.keys(hooks).sort(), [
    'Interrupt',
    'PreToolUse',
    'SessionEnd',
    'Stop',
    'StopFailure',
  ]);
  assert.equal(
    hooks.PreToolUse[0].matcher,
    'Bash|Read|Edit|Write|MultiEdit|NotebookEdit|Grep|Glob',
  );
  assert.equal(hooks.Stop[0].hooks[0].timeout, 240);
  for (const [event] of Object.entries(hooks)) {
    assert.match(
      hooks[event][0].hooks[0].command,
      /active.*exec "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/openplanr" goal hook$/u,
    );
  }

  const cli = join(output, 'bin/openplanr');
  assert.equal(statSync(cli).mode & 0o111, 0o111);
  assert.ok(read('bin/openplanr').includes(join(root, 'packages/cli/bin/openplanr.js')));

  const skill = read('skills/goal/SKILL.md');
  assert.match(skill, /^name: goal\ndisable-model-invocation: true$/mu);
  assert.ok(skill.includes(`\`"${cli}" goal start --session \${CLAUDE_SESSION_ID}\``));
  assert.ok(!skill.includes('`openplanr goal'));

  const agent = read('agents/goal-checks.md');
  assert.match(agent, /^name: goal-checks$/mu);
  assert.match(agent, /^tools: Read, Grep, Glob, Write$/mu);
});
