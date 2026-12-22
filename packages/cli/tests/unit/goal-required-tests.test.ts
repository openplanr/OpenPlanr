import { createHash } from 'node:crypto';
import { afterEach, describe, expect, test } from 'vitest';
import { goalFixture, removeFixtures, SEALED, unittest } from '../helpers/goal-session-fixture.js';

afterEach(removeFixtures);

const LOST =
  'had a result at prepare and has none now (for example it was skipped, removed or failed inside subTest)';
const KEEP = ' def test_keep(self):\n  self.assertTrue(True)\n';
const FEATURE = 'Path("other.txt").read_text() == "other"';
const SKIPPED_CLASS = `class More(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  if not ${FEATURE}: raise unittest.SkipTest("feature missing")
 def test_more(self):
  self.assertTrue(True)`;
const SKIPPED_TEST = `class More(unittest.TestCase):
 def test_more(self):
  if not ${FEATURE}: self.skipTest("feature missing")`;
const CONDITIONAL_CLASS = `if ${FEATURE}:
 class More(unittest.TestCase):
  def test_more(self):
   self.assertTrue(True)`;
const SWAPPED_CLASS = `${CONDITIONAL_CLASS}
else:
 class Fallback(unittest.TestCase):
  def test_more(self):
   self.assertTrue(True)`;

/** An armed goal whose patch fixes app.txt and breaks what the second test class needs. */
async function patched(options: Parameters<typeof goalFixture>[0]) {
  const f = goalFixture(options);
  f.start();
  await f.prepare();
  f.write('app.txt', 'fixed');
  f.write('other.txt', 'broken');
  return f;
}
const regression = (more: string) => ({ files: { 'regress.py': unittest(KEEP + more) } });

describe.skipIf(process.platform !== 'darwin')('Goal tests that ran at prepare', () => {
  test.each([
    ['skipped', SKIPPED_CLASS],
    ['skipped in its only test', SKIPPED_TEST],
    ['no longer defined', CONDITIONAL_CLASS],
    ['replaced by a class with the same test name', SWAPPED_CLASS],
  ])('a regression class that is %s fails the attempt', async (_, more) => {
    const f = await patched(regression(more));
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('attempt 1 of 6');
    expect(output.reason).toContain(
      `- python3 regress.py: test_more (__main__.More.test_more) ${LOST}`,
    );
    expect(output.reason).toMatch(/Ran \d tests? in/u);
    expect(f.status().result).toBeNull();
    f.write('other.txt', 'other');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('a module that starts to skip fails the attempt', async () => {
    const setup = `def setUpModule():\n if not ${FEATURE}: raise unittest.SkipTest("feature missing")\n`;
    const f = await patched({
      sealed: SEALED.replace('class Cases', `${setup}class Cases`),
      files: { 'regress.py': unittest(KEEP, setup) },
    });
    const output = await f.stop();
    expect(output.reason).toContain(
      `- python3 regress.py: test_keep (__main__.Cases.test_keep) ${LOST}\n- AC-001 held-out test_hidden has no result\n- held-out held_out.py: a test ${LOST}\n`,
    );
    expect(f.status().result).toBeNull();
    f.write('other.txt', 'other');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('a dropped held-out test fails the attempt without its name', async () => {
    const sealed = SEALED.replace(
      'unittest.main',
      `${CONDITIONAL_CLASS.replaceAll('test_more', 'test_tab_rows')}\nunittest.main`,
    );
    const f = await patched({ sealed });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain(`- held-out held_out.py: a test ${LOST}\n`);
    expect(output.reason).not.toMatch(/test_tab_rows|More|Ran \d/u);
    expect(f.status().result).toBeNull();
    f.write('other.txt', 'other');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('a dropped held-out test that a criterion maps is reported by its criterion too', async () => {
    const hidden = '  self.assertTrue(Path("app.txt").read_text().endswith("fixed"))';
    const sealed = unittest(
      `${KEEP}if ${FEATURE}:\n class More(unittest.TestCase):\n  def test_hidden(self):\n ${hidden}`,
    );
    const f = await patched({ sealed });
    const output = await f.stop();
    expect(output.reason).toContain(
      `- AC-001 held-out test_hidden has no result\n- held-out held_out.py: a test ${LOST}\n`,
    );
    expect(f.status().result).toBeNull();
  });

  test('a new test may appear at Stop but must pass', async () => {
    const appearing = (body: string) =>
      regression(
        `if not ${FEATURE}:\n class More(unittest.TestCase):\n  def test_more(self):\n   ${body}`,
      );
    const failing = await (await patched(appearing('self.fail("new failure")'))).stop();
    expect(failing.decision).toBe('block');
    expect(failing.reason).toContain('new failure');
    const closing = await (await patched(appearing('self.assertTrue(True)'))).stop();
    expect(closing.systemMessage).toContain('Goal closed');
  });

  const looped = (name: string, after = '') =>
    ` def ${name}(self):\n  for value in ("other", "secret-input-71"):\n   with self.subTest(value=value):\n    self.assertTrue(${FEATURE})\n${after}`;

  test.each([
    ['alone in its file', looped('test_loop')],
    ['next to a passing test', KEEP + looped('test_loop')],
  ])('a regression subTest %s arms the goal and fails an attempt', async (_, body) => {
    const f = await patched({ files: { 'regress.py': unittest(body) } });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain(
      `- python3 regress.py: test_loop (__main__.Cases.test_loop) ${LOST}`,
    );
    expect(output.reason).not.toContain('raised an error');
    expect(f.status().result).toBeNull();
    f.write('other.txt', 'other');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('a held-out subTest failure at Stop never says that the check did not run', async () => {
    const sealed = unittest(
      looped('test_hidden', '  self.assertTrue(Path("app.txt").read_text().endswith("fixed"))'),
    );
    const f = await patched({ sealed });
    const output = await f.stop();
    expect(output.reason).toContain(
      `- AC-001 held-out test_hidden has no result\n- held-out held_out.py: a test ${LOST}\n`,
    );
    expect(output.reason).not.toMatch(/did not run|secret-input/u);
    expect(f.status().result).toBeNull();
  });

  test('status --verify requires the same tests', async () => {
    const f = goalFixture(regression(SKIPPED_CLASS));
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
    expect(f.status(true)).toMatchObject({ verified: { passed: true } });
    f.write('other.txt', 'broken');
    expect(f.status(true)).toMatchObject({
      verified: {
        passed: false,
        failures: [`python3 regress.py: test_more (__main__.More.test_more) ${LOST}`],
      },
    });
  });

  /** Rewrites the frozen goal and its recorded digest. */
  const refreeze = (
    f: ReturnType<typeof goalFixture>,
    change: (frozen: Record<string, unknown>) => unknown,
  ) => {
    let digest = '';
    f.force('frozen.json', (text) => {
      const next = JSON.stringify(change(JSON.parse(text)));
      digest = createHash('sha256').update(next).digest('hex');
      return next;
    });
    f.force('state.json', (text) => JSON.stringify({ ...JSON.parse(text), frozen: digest }));
  };

  test('refuses a goal frozen without test names', async () => {
    const f = goalFixture();
    f.start();
    await f.prepare();
    refreeze(f, ({ tests: _tests, ...older }) => older);
    f.write('app.txt', 'fixed');
    const message = 'this goal was prepared by an earlier version; start a new goal';
    expect(() => f.status(true)).toThrow(message);
    expect((await f.stop()).systemMessage).toContain(message);
    expect(f.status().result?.status).toBe('error');
  });

  test('refuses a frozen goal in which a check has no test names', async () => {
    const f = goalFixture();
    f.start();
    await f.prepare();
    refreeze(f, (frozen) => ({
      ...frozen,
      tests: { ...(frozen.tests as Record<string, string[]>), 'python3 regress.py': [] },
    }));
    f.write('app.txt', 'fixed');
    expect((await f.stop()).systemMessage).toContain('every check needs its test names');
    expect(f.status().result?.status).toBe('error');
  });
});
