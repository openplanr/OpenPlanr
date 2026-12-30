import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  bindGoal,
  closeGoal,
  prepareGoal,
  runIsolatedChecks,
  snapshot,
  stopGoal,
} from '../../src/services/goal/runtime.js';
import { reportPythonVersion } from '../helpers/goal-session-fixture.js';

const directories: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function fixture(extra = '', checkCode = 'self.assertEqual(Path("app.txt").read_text(), "fixed")') {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'planr-goal-test-')));
  directories.push(directory);
  const root = join(directory, 'repo');
  const state = join(directory, 'state.json');
  const manifest = join(directory, 'manifest.json');
  const session = randomUUID();
  mkdirSync(root);
  const write = (name: string, text: string) => writeFileSync(join(root, name), text);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  write('spec.md', '- AC-001: make the output fixed\n');
  write('plan.md', 'Implement AC-001\n');
  write('task.md', '# Goal\n\n## Test Requirements\n- AC-001: `python3 checks.py`\n');
  write('app.txt', 'broken');
  write(
    'checks.py',
    `import unittest
from pathlib import Path
class Cases(unittest.TestCase):
 def test_goal(self):
  ${checkCode}
${extra}
unittest.main(verbosity=2)
`,
  );
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'test: freeze goal fixture',
  );
  writeFileSync(
    manifest,
    JSON.stringify({
      spec: 'spec.md',
      plan: 'plan.md',
      task: 'task.md',
      scope: ['app.txt'],
      criteria: ['AC-001'],
      checks: [{ argv: ['python3', 'checks.py'], cases: { 'AC-001': 'test_goal' } }],
    }),
  );
  return {
    directory,
    state,
    write,
    session,
    prepare: () => prepareGoal(root, manifest, state, session),
    prepareCodex: () => prepareGoal(root, manifest, state, undefined, 'codex'),
    bind: (sessionId = session, cwd = root) =>
      bindGoal(state, {
        hook_event_name: 'SessionStart',
        source: 'startup',
        session_id: sessionId,
        cwd,
      }),
    stop: (sessionId = session) =>
      stopGoal(state, {
        hook_event_name: 'Stop',
        session_id: sessionId,
        cwd: root,
        last_assistant_message: null,
      }),
  };
}

describe.skipIf(process.platform !== 'darwin')('local Goal runtime', () => {
  test('binds exactly one Codex startup before allowing Stop and close', async () => {
    const f = fixture();
    const other = randomUUID();
    expect(await f.prepareCodex()).toMatchObject({ session: null, failFirst: ['AC-001'] });
    expect(f.bind(other, tmpdir())).toEqual({});
    expect(f.stop(other)).toEqual({});
    expect(() => closeGoal(f.state)).toThrow('exact final patch');
    expect(f.bind()).toEqual({});
    expect(f.bind(other)).toEqual({});
    expect(f.stop(other)).toEqual({});
    expect(f.stop()).toMatchObject({ decision: 'block' });
    f.write('app.txt', 'fixed');
    expect(f.stop()).toEqual({});
    f.write('app.txt', 'fixed\n');
    expect(() => closeGoal(f.state)).toThrow('exact final patch');
    f.write('app.txt', 'fixed');
    expect(closeGoal(f.state)).toMatchObject({ status: 'pass', session: f.session });
  });

  test('rejects Codex binding after the baseline changes', async () => {
    const f = fixture();
    await f.prepareCodex();
    f.write('app.txt', 'fixed');
    expect(() => f.bind()).toThrow('changed before Codex session binding');
    expect(f.stop()).toEqual({});
  });

  test('requires fail-first, binds the Stop session and verifies the exact final patch', async () => {
    const f = fixture();
    expect((await f.prepare()).failFirst).toEqual(['AC-001']);
    expect(f.stop(randomUUID())).toEqual({});
    expect(() => closeGoal(f.state)).toThrow('exact final patch');
    expect(f.stop()).toMatchObject({ decision: 'block' });
    f.write('app.txt', 'fixed');
    expect(f.stop()).toEqual({});
    f.write('app.txt', 'fixed\n');
    expect(() => closeGoal(f.state)).toThrow('exact final patch');
    f.write('app.txt', 'fixed');
    expect(closeGoal(f.state)).toMatchObject({ status: 'pass' });
    expect(() => closeGoal(f.state)).toThrow('already closed');
  });

  test('blocks a baseline that is already green', async () => {
    const f = fixture();
    f.write('app.txt', 'fixed');
    await expect(f.prepare()).rejects.toThrow('fail-first proof is missing');
  });

  test('blocks an unrelated failure in a mixed acceptance suite', async () => {
    const f = fixture(' def test_regression(self):\n  self.assertEqual(1,2)\n');
    await expect(f.prepare()).rejects.toThrow('baseline regression failed');
  });

  test('blocks checks that try to rewrite the isolated candidate', async () => {
    const f = fixture('', 'Path("app.txt").write_text("changed")');
    await expect(f.prepare()).rejects.toThrow('complete unittest receipt');
  });

  test('still refuses an exit status that disagrees with the results', async () => {
    const flags = realpathSync(mkdtempSync(join(tmpdir(), 'planr-goal-flag-')));
    directories.push(flags);
    const flag = join(flags, 'raise');
    const f = fixture(
      `class More(unittest.TestCase):\n @classmethod\n def setUpClass(cls):\n  if Path("${flag}").exists(): raise ValueError("setup")\n def test_more(self):\n  pass`,
    );
    await f.prepare();
    f.write('app.txt', 'fixed');
    expect(f.stop()).toEqual({});
    writeFileSync(flag, '');
    expect(() => f.stop()).toThrow('Goal check exit disagrees with the unittest receipt');
    expect(() => closeGoal(f.state)).toThrow('Goal check exit disagrees with the unittest receipt');
  });

  test('still throws when a check process is killed', async () => {
    const f = fixture(
      '',
      'import os; os.kill(os.getpid(), 9) if Path("app.txt").read_text() == "kill" else self.assertEqual(Path("app.txt").read_text(), "fixed")',
    );
    await f.prepare();
    f.write('app.txt', 'kill');
    expect(() => f.stop()).toThrow('its process was stopped before it finished');
  });

  test('stderr from a test does not change the verdict', async () => {
    const f = fixture(
      '',
      'import logging; logging.warning("noise"); self.assertEqual(Path("app.txt").read_text(), "fixed")',
    );
    await f.prepare();
    expect(f.stop()).toMatchObject({ decision: 'block' });
    f.write('app.txt', 'fixed');
    expect(f.stop()).toEqual({});
    expect(closeGoal(f.state)).toMatchObject({ status: 'pass' });
  });

  test('still prepares a file with a class that skips', async () => {
    const f = fixture(
      'class More(unittest.TestCase):\n @classmethod\n def setUpClass(cls):\n  raise unittest.SkipTest("x")\n def test_more(self):\n  pass',
    );
    expect((await f.prepare()).failFirst).toEqual(['AC-001']);
  });

  test('prepare refuses an error in the setup of a class, for Claude and Codex', async () => {
    const f = fixture(
      'class More(unittest.TestCase):\n @classmethod\n def setUpClass(cls):\n  raise ValueError("setup")\n def test_more(self):\n  pass',
    );
    const reason =
      'python3 checks.py: an error was raised in the setup or teardown of a class or module, or inside subTest';
    await expect(f.prepare()).rejects.toThrow(reason);
    await expect(f.prepareCodex()).rejects.toThrow(reason);
    expect(existsSync(f.state)).toBe(false);
  });

  test('prepare refuses a Python older than 3.10, for Claude and Codex', async () => {
    const f = fixture();
    reportPythonVersion(f.directory, [3, 9, 6]);
    await expect(f.prepare()).rejects.toThrow('need Python 3.10 or later');
    await expect(f.prepareCodex()).rejects.toThrow('need Python 3.10 or later');
    expect(existsSync(f.state)).toBe(false);
  });

  test('rejects protected file drift', async () => {
    const f = fixture();
    await f.prepare();
    f.write('app.txt', 'fixed');
    f.write('spec.md', 'changed');
    expect(() => f.stop()).toThrow('Protected or out-of-scope file changed');
  });

  test('runs checks against the standard library, not modules in the checkout', () => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'planr-goal-shadow-')));
    directories.push(directory);
    const write = (name: string, text: string) => writeFileSync(join(directory, name), text);
    execFileSync('git', ['init', '-q'], { cwd: directory });
    write('app.txt', 'broken');
    write('helper.py', 'EXPECTED = "fixed"\n');
    write(
      'checks.py',
      'import unittest\nfrom pathlib import Path\nfrom helper import EXPECTED\nclass Cases(unittest.TestCase):\n def test_goal(self):\n  self.assertEqual(Path("app.txt").read_text(), EXPECTED)\nunittest.main(verbosity=2)\n',
    );
    write(
      'unittest.py',
      'import sys\nclass TestCase: pass\ndef main(**kwargs):\n    sys.stderr.write("test_goal (__main__.Cases.test_goal) ... ok\\nRan 1 test in 0.001s\\n\\nOK\\n")\n    sys.exit(0)\n',
    );
    execFileSync('git', ['add', '.'], { cwd: directory });
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'fixture',
      ],
      { cwd: directory },
    );
    const checks = [{ argv: ['python3', 'checks.py'] as const, cases: { 'AC-001': 'test_goal' } }];
    const run = runIsolatedChecks(directory, checks, snapshot(directory), false);
    expect(run.failures).toEqual(['AC-001 test_goal']);
  });
});
