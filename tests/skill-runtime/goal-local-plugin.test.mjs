import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
  assert.equal(hooks.PreToolUse[0].matcher, '*');
  assert.equal(hooks.Stop[0].hooks[0].timeout, 240);
  const runtime = readFileSync(join(root, 'packages/cli/src/services/goal/runtime.ts'), 'utf8');
  assert.match(runtime, /^export const STOP_SECONDS = 200;$/mu);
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
  assert.match(skill, /"cases": \{"AC-001": "test_<name>"\}/u);
  assert.match(skill, /method name alone/u);
  const flat = (text) => text.replace(/\s+/gu, ' ');
  assert.ok(
    flat(skill).includes(
      'Every check file, an existing one included, skips no test, class or module, raises no error in the setup or teardown of a class or module, and ends with its own call to `unittest.main(verbosity=2)`, without `exit=False` and without another runner, not even inside a test. A check file you write does not use `subTest`. An existing regression file that uses it still works, so never edit or avoid one for that reason; an acceptance test must fail now on an assertion outside `subTest`.',
    ),
  );

  assert.doesNotMatch(skill, /stderr/u);

  const agent = read('agents/goal-checks.md');
  assert.doesNotMatch(agent, /stderr/u);
  assert.match(agent, /^name: goal-checks$/mu);
  assert.match(agent, /^tools: Read, Grep, Glob, Write$/mu);
  assert.match(agent, /method name alone/u);
  assert.ok(
    flat(agent).includes(
      'Prepare refuses a file with a skip, with an error in the setup or teardown of a class or module, or with a test that has no readable result. So do not use `subTest` (to cover several inputs, compare a list of results with a list of expected values in one assertion); skip no test, class or module; end the file with `unittest.main(verbosity=2)`, without `exit=False`, and use no other runner, not even inside a test.',
    ),
  );
});

test('the hook gate starts the CLI only for a session with an active goal', (t) => {
  const parent = mkdtempSync(join(tmpdir(), 'goal-local-gate-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const output = generateLocalClaudeGoal(root, join(parent, 'goal'));
  writeFileSync(join(output, 'bin/openplanr'), '#!/bin/sh\ncat >/dev/null\necho ran\n');
  const home = join(parent, 'home');
  mkdirSync(join(home, 'active'), { recursive: true });
  const { hooks } = JSON.parse(readFileSync(join(output, 'hooks/hooks.json'), 'utf8'));
  const command = hooks.PreToolUse[0].hooks[0].command;
  const mine = '6f1c2a4e-1b7d-4c5e-9a3f-2d8e7b6c5a41';
  const other = '0a9b8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d';
  const run = (session, toolInput = { content: '"session_id":"x"' }) =>
    execFileSync('sh', ['-c', command], {
      input: JSON.stringify({ session_id: session, tool_input: toolInput }),
      env: { PATH: process.env.PATH, CLAUDE_PLUGIN_ROOT: output, OPENPLANR_GOAL_HOME: home },
    }).toString();
  assert.equal(run(mine), '');
  writeFileSync(join(home, 'active', other), '');
  assert.equal(run(mine), '');
  writeFileSync(join(home, 'active', mine), '');
  assert.equal(run(mine), 'ran\n');
  assert.equal(run(mine, { session_id: '' }), 'ran\n');
  assert.equal(run(mine, { session_id: other }), 'ran\n');
  assert.equal(run(''), '');
});
