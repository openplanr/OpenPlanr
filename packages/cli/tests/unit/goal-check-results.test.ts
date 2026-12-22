import { afterEach, describe, expect, test } from 'vitest';
import { runIsolatedChecks, snapshot } from '../../src/services/goal/runtime.js';
import { goalFixture, removeFixtures, unittest } from '../helpers/goal-session-fixture.js';

afterEach(removeFixtures);

const documented = (name: string, doc: string, body: string) =>
  unittest(` def ${name}(self):\n  """${doc}"""\n  ${body}`);
const passing = (name: string) => `${name} (__main__.Cases.${name}) ... ok`;
const VISIBLE_BODY = 'self.assertEqual(Path("app.txt").read_text().strip(), "fixed")';
const HIDDEN_BODY = 'self.assertTrue(Path("app.txt").read_text().endswith("fixed"))';

const documentedGoal = (doc: (name: string) => string) =>
  goalFixture({
    visible: documented('test_visible', doc('test_visible'), VISIBLE_BODY),
    sealed: documented('test_hidden', doc('test_hidden'), HIDDEN_BODY),
    files: {
      'regress.py': documented(
        'test_keep',
        doc('test_keep'),
        'self.assertEqual(Path("keep.txt").read_text(), "keep")',
      ),
    },
  });

/** The reason prepare gives for a held-out check it sends back. */
async function heldOutReason(sealed: string): Promise<string> {
  const f = goalFixture({ sealed });
  f.start();
  const refused = await f.prepare().then(
    () => '',
    (error: Error) => error.message,
  );
  expect(refused).toContain('needs a corrected held-out check');
  expect(f.status().phase).toBe('started');
  return refused;
}

describe.skipIf(process.platform !== 'darwin')('Goal check results', () => {
  test('counts documented visible, held-out and regression tests like any other', async () => {
    const f = documentedGoal(() => 'Says what the test covers.');
    f.start();
    expect((await f.prepare()).failFirst).toEqual(['AC-001']);
    const failed = await f.stop();
    expect(failed.reason).toContain('- AC-001 test_visible\n- AC-001 held-out test_hidden');
    f.write('app.txt', 'fixed');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('never reads a result from a docstring', async () => {
    const f = documentedGoal(passing);
    f.start();
    await f.prepare();
    expect((await f.stop()).reason).toContain(
      '- AC-001 test_visible\n- AC-001 held-out test_hidden',
    );
    f.write('app.txt', 'fixed\n');
    const hidden = await f.stop();
    expect(hidden.decision).toBe('block');
    expect(hidden.reason).toContain('- AC-001 held-out test_hidden');
    f.write('app.txt', 'fixed');
    f.write('keep.txt', 'changed');
    const regressed = await f.stop();
    expect(regressed.decision).toBe('block');
    expect(regressed.reason).toContain('python3 regress.py');
  });

  test('ties each result to its own test when docstrings name another', () => {
    const f = goalFixture();
    f.write(
      'pair.py',
      unittest(
        ` def test_one(self):\n  """${passing('test_two')}"""\n  self.assertTrue(True)\n` +
          ` def test_two(self):\n  """${passing('test_two')}\n${passing('test_two')}\n  """\n  self.assertTrue(False)`,
      ),
    );
    const check = { argv: ['python3', 'pair.py'] as const, cases: { 'AC-001': 'test_two' } };
    const run = runIsolatedChecks(f.root, [check], snapshot(f.root), false);
    expect(run.receipts[0].tests).toEqual({ test_one: 'ok', test_two: 'FAIL' });
    expect(run.failures).toEqual(['AC-001 test_two']);
  });

  test('refuses a result it cannot tie to a named test', async () => {
    const noisy = unittest(
      ' def test_hidden(self):\n  """Noisy."""\n  import sys\n  sys.stderr.write("noise\\n")\n  self.assertTrue(False)',
    );
    expect(await heldOutReason(noisy)).toContain('only 0 of 1 tests gave a readable result');
    const twice = `${HIDDEN_BODY}\nclass More(unittest.TestCase):\n def test_hidden(self):\n  self.assertTrue(True)`;
    expect(await heldOutReason(unittest(` def test_hidden(self):\n  ${twice}`))).toContain(
      'only 1 of 2 tests gave a readable result',
    );
  });

  test('says in words why a held-out check is sent back, without its content', async () => {
    const imported = await heldOutReason('import missing_module_41\n');
    expect(imported).toContain('it stopped before any test ran, for example on an import error');
    expect(imported).not.toContain('missing_module_41');

    const raised = await heldOutReason(
      unittest(' def test_hidden(self):\n  raise ValueError("secret-input-42")'),
    );
    expect(raised).toContain('test_hidden raised an exception instead of failing an assertion');
    expect(raised).not.toContain('secret-input-42');

    const renamed = await heldOutReason(
      unittest(` def test_other(self):\n  self.assertTrue(True)`),
    );
    expect(renamed).toContain('AC-001 held-out test_hidden (the file has no test with that name)');

    const extra = await heldOutReason(
      unittest(
        ` def test_hidden(self):\n  ${HIDDEN_BODY}\n def test_extra(self):\n  self.assertEqual("secret-input-43", "")`,
      ),
    );
    expect(extra).toContain('test_extra fails on the unchanged code but no criterion names it');
    expect(extra).not.toContain('secret-input-43');

    const silent = await heldOutReason('import unittest\n');
    expect(silent).toContain('it ran no tests; end the file with unittest.main(verbosity=2)');
  });

  test('gives the reason for a visible check that has no usable result', async () => {
    const f = goalFixture({ visible: 'import missing_module_44\n' });
    f.start();
    await expect(f.prepare()).rejects.toThrow('it stopped before any test ran');
    expect(f.status().result?.status).toBe('prepare_failed');
  });
});
