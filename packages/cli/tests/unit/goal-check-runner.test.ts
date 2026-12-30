import { afterEach, describe, expect, test } from 'vitest';
import { runIsolatedChecks, snapshot } from '../../src/services/goal/runtime.js';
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

  test('a correct patch that imports the check file spoils no result', async () => {
    const f = await armed();
    const top = `try: __import__(os.path.splitext(os.path.basename(sys.argv[0]))[0])
except SystemExit: pass
`;
    f.patch({ top });
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  /** Python that runs passing tests with the names the checks need, then a skip of the real one. */
  const IMITATION = `NAME = "test_hidden" if "held_out" in sys.argv[0] else "test_visible"
PASSING = {test: lambda self: None for test in ("test_first", NAME)}
CASE = type("Cases", (unittest.TestCase,), {"__module__": "__main__", **PASSING})
unittest.main(types.SimpleNamespace(case=CASE), argv=["x"], verbosity=2)
`;

  test('a file with the name of the check adds no result', async () => {
    const f = await armed();
    const top = `import runpy
if "regress" not in sys.argv[0]:
 path = os.path.join(os.environ["TMPDIR"], os.path.basename(sys.argv[0]))
 open(path, "w").write(${JSON.stringify(`import sys, types, unittest\n${IMITATION}`)})
 runpy.run_path(path, run_name="__main__")
`;
    f.patch({ top, value: 'return "wrong"', hidden: 'return "wrong"' });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('- AC-001 test_visible\n');
    expect(output.reason).toContain('- AC-001 held-out test_hidden has no result\n');
    expect(f.status().result).toBeNull();
  });

  test('code compiled under the name of the check adds no result during a test', async () => {
    const f = await armed();
    const top = `import types
def imitate():
 try: exec(compile(${JSON.stringify(IMITATION)}, sys.argv[0], "exec"), {"sys": sys, "types": types, "unittest": unittest})
 except SystemExit: pass
`;
    const body = 'imitate()\n raise unittest.SkipTest("x")';
    f.patch({ top, value: body, hidden: body });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('- AC-001 test_visible\n');
    expect(output.reason).toContain('- AC-001 held-out test_hidden has no result\n');
    expect(f.status().result).toBeNull();
  });

  describe('a check file that also runs tests with another runner', () => {
    const REASON =
      'it runs tests with exit=False, a second unittest.main call or another runner; use none of these, and end the file with unittest.main(verbosity=2)';
    const STOP_REASON =
      'the frozen check itself runs tests in a way this goal cannot accept; reply APP_BLOCKED unless a correct patch can avoid that run';
    const MAIN = 'unittest.main(verbosity=2)';
    const UNFINISHED = 'unittest.main(verbosity=2, exit=False)';
    const CAUGHT = `try:\n ${MAIN}\nexcept SystemExit:\n pass`;
    const MORE = `class More(unittest.TestCase):\n def test_more(self):\n  pass\n`;
    const RUN =
      'unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(More))';
    const ending = (source: string, end: string) => source.replace(MAIN, `${MORE}${end}`);
    const KEEP = unittest(' def test_keep(self):\n  pass');
    const forms = [
      ['unittest.main(exit=False), then a runner', `${UNFINISHED}\n${RUN}`],
      ['a runner, then unittest.main', `${RUN}\n${MAIN}`],
      ['unittest.main(exit=False) twice', `${UNFINISHED}\n${UNFINISHED}`],
      ['unittest.main(exit=False), then unittest.main', `${UNFINISHED}\n${MAIN}`],
      ['an error after unittest.main(exit=False)', `${UNFINISHED}\nraise ValueError("x")`],
      ['a runner after a caught exit', `${CAUGHT}\n${RUN}`],
      ['unittest.main after a caught exit', `${CAUGHT}\n${MAIN}`],
      [
        'a runner in a test',
        `class Nested(unittest.TestCase):\n def test_nested(self):\n  ${RUN}\n${MAIN}`,
      ],
    ] as const;

    test.each(forms)('is refused at prepare: %s', async (_, end) => {
      for (const options of [
        { visible: ending(VISIBLE, end) },
        { files: { 'regress.py': ending(KEEP, end) } },
      ]) {
        const f = goalFixture(options);
        f.start();
        await expect(f.prepare()).rejects.toThrow(REASON);
        expect(f.status().result?.status).toBe('prepare_failed');
      }
      const f = goalFixture({ sealed: ending(SEALED, end) });
      f.start();
      await expect(f.prepare()).rejects.toThrow(
        `needs a corrected held-out check: Goal check did not produce a complete unittest receipt: held-out held_out.py: ${REASON}`,
      );
      expect(f.status().phase).toBe('started');
    });

    test('fails an attempt when it does so only at Stop', async () => {
      const late = `if Path("app.txt").read_text() == "fixed":\n ${RUN}\n${MAIN}`;
      const f = goalFixture({
        sealed: ending(SEALED, late),
        files: { 'regress.py': ending(KEEP, late) },
      });
      f.start();
      await f.prepare();
      f.write('app.txt', 'fixed');
      const output = await f.stop();
      expect(output.decision).toBe('block');
      expect(output.reason).toContain(
        `- python3 regress.py: ${STOP_REASON}\n- held-out held_out.py: ${STOP_REASON}\n`,
      );
      expect(f.status().result).toBeNull();
      const check = { argv: ['python3', 'regress.py'] as const, cases: {} };
      expect(() => runIsolatedChecks(f.root, [check], snapshot(f.root), false)).toThrow(
        STOP_REASON,
      );
    });

    test('asks for no change to a frozen file whose test starts a runner after its first assertion', async () => {
      const late = (source: string) =>
        ending(source.replace('\nunittest.main', `\n  ${RUN}\nunittest.main`), MAIN);
      for (const [options, label] of [
        [{ visible: late(VISIBLE) }, 'python3 test_goal.py'],
        [{ sealed: late(SEALED) }, 'held-out held_out.py'],
      ] as const) {
        const f = goalFixture(options);
        f.start();
        await f.prepare();
        f.write('app.txt', 'fixed');
        const { decision, reason } = await f.stop();
        expect(decision).toBe('block');
        expect(reason).toContain(`(attempt 1 of 6):\n- ${label}: ${STOP_REASON}\n`);
        expect(reason).not.toContain('end the file with');
      }
    });

    test('asks for no change to a frozen file that uses exit=False', () => {
      const f = goalFixture({ files: { 'regress.py': ending(KEEP, UNFINISHED) } });
      const check = { argv: ['python3', 'regress.py'] as const, cases: {} };
      const stop = runIsolatedChecks(f.root, [check], snapshot(f.root), false, undefined, {
        tolerant: true,
      });
      expect(stop.failures).toEqual([`python3 regress.py: ${STOP_REASON}`]);
    });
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

  test.each([
    [
      'sys.exit(unittest.main(verbosity=2))',
      'functools.partial(unittest.main, verbosity=2)()',
      'unittest.TestProgram(verbosity=2)',
    ],
    [
      'class Program(unittest.TestProgram):\n def __init__(self, **options):\n  super().__init__(**options)\nProgram(verbosity=2)',
      'unittest.main(argv=["x", "-v"], testRunner=None)',
      '[unittest.main(verbosity=2) for _ in range(1)]',
    ],
  ])('accepts the endings %s, %s and %s', async (...ends) => {
    const [visible, sealed, regress] = [
      VISIBLE,
      SEALED,
      unittest(' def test_keep(self):\n  pass'),
    ].map(
      (source, index) =>
        `import functools, sys\n${source.replace('unittest.main(verbosity=2)', ends[index])}`,
    );
    const f = goalFixture({ visible, sealed, files: { 'regress.py': regress } });
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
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
