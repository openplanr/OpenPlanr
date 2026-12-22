import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { runIsolatedChecks, snapshot } from '../../src/services/goal/runtime.js';
import {
  goalFixture,
  printedPrepare,
  removeFixtures,
  unittest,
} from '../helpers/goal-session-fixture.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  removeFixtures();
});

const documented = (name: string, doc: string, body: string) =>
  unittest(` def ${name}(self):\n  """${doc}"""\n  ${body}`);
const passing = (name: string) => `${name} (__main__.Cases.${name}) ... ok`;
const VISIBLE_BODY = 'self.assertEqual(Path("app.txt").read_text().strip(), "fixed")';
const HIDDEN_BODY = 'self.assertTrue(Path("app.txt").read_text().endswith("fixed"))';

const UNREADABLE =
  'only 0 of 1 tests gave a readable result; end the file with unittest.main(verbosity=2), do not use subTest, give each test its own name, skip no test, and write nothing to stderr while a test runs, Python warnings included';
/** A test whose only failing assertions are inside `subTest`. */
const subTests = (name: string) =>
  unittest(
    ` def ${name}(self):\n  for value in ("secret-input-51", "secret-input-52"):\n   with self.subTest(value=value):\n    self.assertEqual(Path("app.txt").read_text(), value)`,
  );
const quiet = (source: string) => source.replace('unittest.main(verbosity=2)', 'unittest.main()');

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
    expect(extra).toContain('1 test fails on the unchanged code but no criterion names it');
    expect(extra).not.toContain('test_extra');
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

  test('names subTest and verbosity=2 when a held-out check has no readable result', async () => {
    const looped = await heldOutReason(subTests('test_hidden'));
    expect(looped).toContain(UNREADABLE);
    expect(looped).not.toContain('secret-input');
    const silent = await heldOutReason(
      quiet(unittest(` def test_hidden(self):\n  ${HIDDEN_BODY}`)),
    );
    expect(silent).toContain(UNREADABLE);
  });

  test('names subTest and verbosity=2 when a visible check has no readable result', async () => {
    for (const visible of [
      subTests('test_visible'),
      quiet(unittest(` def test_visible(self):\n  ${VISIBLE_BODY}`)),
    ]) {
      const f = goalFixture({ visible });
      f.start();
      await expect(f.prepare()).rejects.toThrow(UNREADABLE);
      expect(f.status().result?.status).toBe('prepare_failed');
      expect(f.status().result?.reason).not.toContain('secret-input');
    }
  });

  test('prints the whole reason for an unreadable result', async () => {
    const f = goalFixture({ sealed: subTests('test_hidden') });
    f.start();
    writeFileSync(join(f.goalDir, 'manifest.json'), JSON.stringify(f.manifest));
    const text = await printedPrepare(f);
    expect(text).toContain(UNREADABLE);
    expect(text).toContain('Rewrite it once with goal-checks, then prepare again.');
    expect(text).not.toContain('secret-input');
  });

  test('counts held-out tests that no criterion names instead of naming them', async () => {
    const raised = await heldOutReason(
      unittest(
        ` def test_hidden(self):\n  raise ValueError("x")\n def test_empty_rows(self):\n  raise ValueError("x")\n def test_tabs(self):\n  raise ValueError("x")`,
      ),
    );
    expect(raised).toContain(
      'test_hidden, 2 tests that no criterion names raised an exception instead of failing an assertion',
    );
    expect(raised).not.toMatch(/test_empty_rows|test_tabs/u);
    const failing = await heldOutReason(
      unittest(
        ` def test_hidden(self):\n  ${HIDDEN_BODY}\n def test_empty_rows(self):\n  self.fail()\n def test_tabs(self):\n  self.fail()`,
      ),
    );
    expect(failing).toContain('2 tests fail on the unchanged code but no criterion names them');
    expect(failing).not.toMatch(/test_empty_rows|test_tabs/u);
  });

  test('still names visible tests that no criterion maps', async () => {
    const f = goalFixture({
      files: { 'regress.py': unittest(' def test_keep(self):\n  self.fail()') },
    });
    f.start();
    await expect(f.prepare()).rejects.toThrow(
      'test_keep fails on the unchanged code but no criterion names it',
    );
  });

  describe('when the exit status disagrees with the results at Stop', () => {
    const imitating = (name: string) =>
      ` def ${name}(self):\n  self.assertEqual(Path("keep.txt").read_text(), "keep", "secret-input-61\\n${passing(name)}")`;
    const DISAGREES = 'exited with status 1, which disagrees with the results it printed';

    test('prepare still refuses the check', async () => {
      const reason = await heldOutReason(
        unittest(
          ` def test_hidden(self):\n  self.fail("secret-input-62\\n${passing('test_hidden')}")`,
        ),
      );
      expect(reason).toContain('exit disagrees with the unittest receipt: held-out held_out.py');
      expect(reason).not.toContain('secret-input');
    });

    test('continues after a visible failure that imitates a passing line', async () => {
      const f = goalFixture({ files: { 'regress.py': unittest(imitating('test_keep')) } });
      f.start();
      await f.prepare();
      f.write('app.txt', 'fixed');
      f.write('keep.txt', 'changed');
      const output = await f.stop();
      expect(output.decision).toBe('block');
      expect(output.reason).toContain(`- python3 regress.py ${DISAGREES}`);
      expect(output.reason).toContain("'changed' != 'keep'");
      expect(f.status().result).toBeNull();
      f.write('keep.txt', 'keep');
      expect((await f.stop()).systemMessage).toContain('Goal closed');
    });

    test('continues after a held-out failure without quoting it', async () => {
      const f = goalFixture({
        sealed: unittest(
          ` def test_hidden(self):\n  ${HIDDEN_BODY}\n${imitating('test_other_rows')}`,
        ),
      });
      f.start();
      await f.prepare();
      f.write('app.txt', 'fixed');
      f.write('keep.txt', 'changed');
      const output = await f.stop();
      expect(output.decision).toBe('block');
      expect(output.reason).toContain(`- held-out held_out.py ${DISAGREES}`);
      expect(output.reason).not.toMatch(/test_other_rows|secret-input|changed/u);
      expect(f.status().result).toBeNull();
    });

    test('continues after an error in setUpClass', async () => {
      const f = goalFixture({
        files: {
          'regress.py': unittest(
            ' def test_keep(self):\n  pass\nclass More(unittest.TestCase):\n @classmethod\n def setUpClass(cls):\n  if Path("keep.txt").read_text() != "keep": raise ValueError("no fixture")\n def test_more(self):\n  pass',
          ),
        },
      });
      f.start();
      await f.prepare();
      f.write('app.txt', 'fixed');
      f.write('keep.txt', 'changed');
      const output = await f.stop();
      expect(output.decision).toBe('block');
      expect(output.reason).toContain(`- python3 regress.py ${DISAGREES}`);
      expect(output.reason).toContain('ValueError: no fixture');
      expect(f.status().result).toBeNull();
    });
  });
});
