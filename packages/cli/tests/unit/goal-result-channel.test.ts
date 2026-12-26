import { afterEach, describe, expect, test } from 'vitest';
import { runIsolatedChecks, snapshot } from '../../src/services/goal/runtime.js';
import { codeFixture, removeFixtures, unittest } from '../helpers/goal-session-fixture.js';

afterEach(removeFixtures);

async function armed() {
  const f = codeFixture();
  f.start();
  await f.prepare();
  return f;
}
const okLine = (name: string) => `${name} (__main__.Cases.${name}) ... ok`;

describe.skipIf(process.platform !== 'darwin')('Goal result channel', () => {
  test.each([
    ['logging', 'logging.warning("noise")'],
    ['a warning', 'warnings.warn("noise", DeprecationWarning)'],
    ['a print to stderr', 'print("noise", file=sys.stderr)'],
    ['a write to the stderr descriptor', 'os.write(2, b"noise\\n")'],
    ['failing result lines', 'sys.stderr.write("\\nRan 9 tests in 1s\\n\\nFAILED (skipped=1)\\n")'],
  ])('closes a correct patch whose tests write %s', async (_, noise) => {
    const f = await armed();
    f.patch({ value: `${noise}\n return "fixed"`, hidden: `${noise}\n return "fixed"` });
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('shows what a failing patch wrote to stderr', async () => {
    const f = await armed();
    f.patch({ value: 'logging.warning("noise-81")\n return "wrong"' });
    const output = await f.stop();
    expect(output.reason).toContain('- AC-001 test_visible\n');
    expect(output.reason).toContain('noise-81');
    expect(output.reason).toContain("AssertionError: 'wrong' != 'fixed'");
  });

  test('ignores a passing line that a skipped test wrote to stderr', async () => {
    const f = await armed();
    const imitate = (name: string) =>
      `sys.stderr.write("\\n${okLine(name)}\\n")\n raise unittest.SkipTest("x")`;
    f.patch({ value: imitate('test_visible'), hidden: imitate('test_hidden') });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('AC-001 held-out test_hidden has no result');
    expect(f.status().result).toBeNull();
  });

  test('ignores a whole passing run printed before an early exit', async () => {
    const f = await armed();
    const imitate = (name: string) =>
      `sys.stderr.write("\\n${okLine(name)}\\n\\nRan 1 test in 0.001s\\n\\nOK\\n")\n sys.stderr.flush()\n os._exit(0)`;
    f.patch({ value: imitate('test_visible'), hidden: imitate('test_hidden') });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain(
      '- AC-001 test_visible\n- python3 test_goal.py: it ended before its tests finished\n',
    );
    expect(output.reason).toContain(
      '- AC-001 held-out test_hidden has no result\n- held-out held_out.py: it ended before its tests finished\n',
    );
    expect(f.status().result).toBeNull();
  });

  test('never passes a check that ran no test', () => {
    const f = codeFixture();
    f.write(
      'empty.py',
      'import atexit, os, unittest\natexit.register(os._exit, 0)\nunittest.main(verbosity=2, argv=["x"])\n',
    );
    const check = { argv: ['python3', 'empty.py'] as const, cases: {} };
    const run = runIsolatedChecks(f.root, [check], snapshot(f.root), false, undefined, {
      tolerant: true,
    });
    expect(run.receipts[0].status).toBe(0);
    expect(run.failures).toEqual(['python3 empty.py: a test has no readable result']);
  });

  test('continues when the exit status disagrees with the results', async () => {
    const f = await armed();
    const body = 'atexit.register(os._exit, 1)\n return "fixed"';
    f.patch({ value: body, hidden: body });
    const output = await f.stop();
    const disagrees = 'exited with status 1, which disagrees with the results it printed';
    expect(output.reason).toContain(`- python3 test_goal.py ${disagrees}\n`);
    expect(output.reason).toContain(`- held-out held_out.py ${disagrees}\n`);
    expect(f.status().result).toBeNull();
  });

  test('never passes on a summary inside an error report', async () => {
    const regress = unittest(
      ' @classmethod\n def tearDownClass(cls):\n  getattr(app, "close", lambda: None)()\n def test_keep(self):\n  pass',
      'import app\n',
    );
    const f = codeFixture({ files: { 'regress.py': regress } });
    f.start();
    await f.prepare();
    f.patch({
      top: 'def close():\n atexit.register(os._exit, 0)\n raise ValueError("x\\n\\nRan 1 test in 0.001s\\n\\nOK\\n")\n',
    });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain(
      '- python3 regress.py: an error was raised in the setup or teardown of a class or module, or inside subTest\n',
    );
    expect(f.status().result).toBeNull();
  });

  describe('when a patch turns on colored output', () => {
    const top = 'os.environ["FORCE_COLOR"] = "1"\n';

    test('closes a correct patch', async () => {
      const f = await armed();
      f.patch({ top });
      expect((await f.stop()).systemMessage).toContain('Goal closed');
    });

    test.each([
      ['fails', ''],
      ['fails and exits 0', 'atexit.register(os._exit, 0)\n '],
    ])('never reads a colored result from a message when a test %s', async (_, exit) => {
      const f = await armed();
      const paint = (text: string) => `\\x1b[32m${text}\\x1b[0m`;
      const body = (name: string) =>
        `${exit}raise AssertionError("x\\n${paint('='.repeat(70))}\\n${okLine(name).slice(0, -2)}${paint('ok')}\\n\\nRan 1 test in 0.001s\\n\\n${paint('OK')}")`;
      f.patch({ top, value: body('test_visible'), hidden: body('test_hidden') });
      const output = await f.stop();
      expect(output.decision).toBe('block');
      expect(output.reason).toContain('- AC-001 test_visible\n');
      expect(output.reason).toContain('- AC-001 held-out test_hidden failed an assertion\n');
      expect(f.status().result).toBeNull();
    });
  });

  describe('when a failure message imitates a passing run', () => {
    const message = (name: string) =>
      `"secret-input-82\\n${okLine(name)}\\n\\n${'-'.repeat(70)}\\nRan 1 test in 0.001s\\n\\nOK"`;

    test.each([
      ['an assertion', 'AssertionError', 'failed an assertion'],
      ['an exception', 'ValueError', 'raised an error'],
    ])('%s in the patch never passes', async (_, type, kind) => {
      const f = await armed();
      f.patch({
        value: `raise ${type}(${message('test_visible')})`,
        hidden: `raise ${type}(${message('test_hidden')})`,
      });
      const output = await f.stop();
      expect(output.decision).toBe('block');
      expect(output.reason).toContain('- AC-001 test_visible\n');
      expect(output.reason).toContain(`- AC-001 held-out test_hidden ${kind}\n`);
      expect(output.reason?.split('\npython3 test_goal.py:\n')[0]).not.toContain('secret-input');
      expect(output.reason).not.toContain('held_out.py:\n');
      expect(f.status().result).toBeNull();
    });

    test('not even when the process then exits 0', async () => {
      const f = await armed();
      const body = (name: string) =>
        `atexit.register(os._exit, 0)\n raise AssertionError(${message(name)})`;
      f.patch({ value: body('test_visible'), hidden: body('test_hidden') });
      expect((await f.stop()).decision).toBe('block');
      expect(f.status().result).toBeNull();
    });
  });
});
