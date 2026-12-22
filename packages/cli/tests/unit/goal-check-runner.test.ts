import { afterEach, describe, expect, test } from 'vitest';
import {
  codeFixture,
  goalFixture,
  removeFixtures,
  SEALED,
  unittest,
  VISIBLE,
} from '../helpers/goal-session-fixture.js';

afterEach(removeFixtures);

/** Two ways for code under test to run a test class with a runner of its own. */
const RUNNERS = {
  'a TextTestRunner':
    'unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(case))',
  'unittest.main':
    'unittest.main(types.SimpleNamespace(case=case), argv=["x"], exit=False, verbosity=2)',
};
const CASES = Object.entries(RUNNERS).flatMap(([name, run]) => [
  { name, when: 'at import', run },
  { name, when: 'during a test', run },
]);

async function armed() {
  const f = codeFixture();
  f.start();
  await f.prepare();
  return f;
}

describe.skipIf(process.platform !== 'darwin')('Goal check runner', () => {
  test.each(CASES)('$name that a patch starts $when adds no result', async ({ when, run }) => {
    const f = await armed();
    const top = `import types
def imitate():
 name = "test_hidden" if "held_out" in sys.argv[0] else "test_visible"
 passing = {test: lambda self: None for test in ("test_first", name)}
 case = type("Cases", (unittest.TestCase,), {"__module__": "__main__", **passing})
 ${run}
${when === 'at import' ? 'imitate()\n' : ''}`;
    const body = `${when === 'at import' ? '' : 'imitate()\n '}raise unittest.SkipTest("x")`;
    f.patch({ top, value: body, hidden: body });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('- AC-001 test_visible\n');
    expect(output.reason).toContain('- AC-001 held-out test_hidden has no result\n');
    expect(f.status().result).toBeNull();
  });

  test.each(CASES)('$name that a patch starts $when spoils no result', async ({ when, run }) => {
    const f = await armed();
    const top = `import types
class case(unittest.TestCase):
 def test_failing(self):
  self.fail("expected")
def check_itself():
 ${run}
${when === 'at import' ? 'check_itself()\n' : ''}`;
    const body = `${when === 'at import' ? '' : 'check_itself()\n '}return "fixed"`;
    f.patch({ top, value: body, hidden: body });
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('a check file that the patch runs again during a test spoils no result', async () => {
    const f = await armed();
    const top = `import runpy
runs = []
def again():
 if runs: return
 runs.append(1)
 try: runpy.run_path(sys.argv[0], run_name="__main__")
 except SystemExit: pass
`;
    f.patch({ top, value: 'again()\n return "fixed"', hidden: 'again()\n return "fixed"' });
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  describe('prepare refuses a check file that', () => {
    const END = 'end the file with unittest.main(verbosity=2)';
    const SUITE = 'unittest.defaultTestLoader.loadTestsFromTestCase(Cases)';
    const forms = [
      ['starts its own runner', `unittest.TextTestRunner(verbosity=2).run(${SUITE})`],
      [
        'starts its own runner and exits with its result',
        `raise SystemExit(not unittest.TextTestRunner(verbosity=2).run(${SUITE}).wasSuccessful())`,
      ],
      [
        'gives unittest.main a runner',
        'unittest.main(verbosity=2, testRunner=unittest.TextTestRunner(verbosity=2))',
      ],
      ['calls unittest.main in another module', 'import helper\nhelper.main()'],
    ] as const;
    const ending = (source: string, end: string) =>
      source.replace('unittest.main(verbosity=2)', end);
    const files = { 'helper.py': 'import unittest\ndef main():\n unittest.main(verbosity=2)\n' };

    test.each(forms)('%s: held-out', async (_, end) => {
      const f = goalFixture({ files, sealed: ending(SEALED, end) });
      f.start();
      const refused = await f.prepare().then(
        () => '',
        (error: Error) => error.message,
      );
      expect(refused).toContain('needs a corrected held-out check');
      expect(refused).toContain(END);
      expect(f.status().phase).toBe('started');
    });

    test.each(forms)('%s: visible', async (_, end) => {
      const f = goalFixture({ files, visible: ending(VISIBLE, end) });
      f.start();
      await expect(f.prepare()).rejects.toThrow(END);
      expect(f.status().result?.status).toBe('prepare_failed');
    });
  });

  test('accepts unittest.main in a function of the check file', async () => {
    const guarded = (source: string) =>
      source.replace(
        'unittest.main(verbosity=2)',
        'def run():\n unittest.main(verbosity=2)\nif __name__ == "__main__":\n run()',
      );
    const f = goalFixture({
      visible: guarded(VISIBLE),
      sealed: guarded(SEALED),
      files: { 'regress.py': guarded(unittest(' def test_keep(self):\n  pass')) },
    });
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });
});
