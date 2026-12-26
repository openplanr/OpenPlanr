import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { prepareSessionGoal } from '../../src/services/goal/session.js';
import {
  goalFixture,
  printedPrepare as printed,
  removeFixtures,
  SEALED,
  unittest,
} from '../helpers/goal-session-fixture.js';

type Fixture = ReturnType<typeof goalFixture>;

const ALREADY_PASSES = unittest(' def test_hidden(self):\n  self.assertTrue(True)');

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  removeFixtures();
});

const named = (f: Fixture, name: string) => ({
  ...f.manifest,
  checks: f.manifest.checks.map((check, index) =>
    index === 0 ? { ...check, cases: { 'AC-001': name } } : check,
  ),
});
const qualified = (f: Fixture) => named(f, 'Cases.test_visible');
const writeManifest = (f: Fixture, value: unknown) =>
  writeFileSync(
    join(f.goalDir, 'manifest.json'),
    typeof value === 'string' ? value : JSON.stringify(value),
  );
const prepareFile = (f: Fixture) => prepareSessionGoal({ session: f.session, home: f.home });

describe.skipIf(process.platform !== 'darwin')('Goal manifest format', () => {
  test('allows one corrected manifest and leaves the sealed directory alone', async () => {
    const f = goalFixture();
    f.start();
    await expect(f.prepare(qualified(f))).rejects.toThrow('needs a corrected manifest');
    expect(f.status()).toMatchObject({ phase: 'started', result: null });
    expect(readdirSync(f.sealedDir)).toEqual(['held_out.py']);
    expect((await f.prepare()).failFirst).toEqual(['AC-001']);
    expect(f.status().phase).toBe('armed');
  });

  test('ends prepare_failed on a second badly formatted manifest', async () => {
    const f = goalFixture();
    f.start();
    await expect(f.prepare(qualified(f))).rejects.toThrow('needs a corrected manifest');
    await expect(f.prepare(qualified(f))).rejects.toThrow('Goal prepare failed');
    expect(f.status().result?.status).toBe('prepare_failed');
    await expect(f.prepare()).rejects.toThrow('is terminal');
  });

  test('counts invalid JSON as the one correction', async () => {
    const f = goalFixture();
    f.start();
    writeManifest(f, '{"goal": "x",\n');
    await expect(prepareFile(f)).rejects.toThrow('manifest.json is not valid JSON');
    expect(f.status().phase).toBe('started');
    writeManifest(f, qualified(f));
    await expect(prepareFile(f)).rejects.toThrow('Goal prepare failed');
    expect(f.status().result?.status).toBe('prepare_failed');
  });

  test('keeps the manifest and held-out corrections apart, in either order', async () => {
    const manifestFirst = goalFixture({ sealed: ALREADY_PASSES });
    manifestFirst.start();
    await expect(manifestFirst.prepare(qualified(manifestFirst))).rejects.toThrow(
      'needs a corrected manifest',
    );
    await expect(manifestFirst.prepare()).rejects.toThrow('corrected held-out check');
    writeFileSync(join(manifestFirst.sealedDir, 'held_out.py'), SEALED);
    await manifestFirst.prepare();
    expect(manifestFirst.status().phase).toBe('armed');

    const heldOutFirst = goalFixture({ sealed: ALREADY_PASSES });
    heldOutFirst.start();
    await expect(heldOutFirst.prepare()).rejects.toThrow('corrected held-out check');
    writeFileSync(join(heldOutFirst.sealedDir, 'held_out.py'), SEALED);
    await expect(heldOutFirst.prepare(qualified(heldOutFirst))).rejects.toThrow(
      'needs a corrected manifest',
    );
    expect(existsSync(join(heldOutFirst.sealedDir, 'held_out.py'))).toBe(true);
    await heldOutFirst.prepare();
    expect(heldOutFirst.status().phase).toBe('armed');
  });

  test('ends at once on a missing manifest or a missing held-out case', async () => {
    const absent = goalFixture();
    absent.start();
    await expect(prepareFile(absent)).rejects.toThrow('Goal prepare failed');
    expect(absent.status().result?.status).toBe('prepare_failed');
    const uncovered = goalFixture();
    uncovered.start();
    const checks = uncovered.manifest.checks.filter((check) => !check.sealed);
    await expect(uncovered.prepare({ ...uncovered.manifest, checks })).rejects.toThrow(
      'AC-001 needs a held-out case',
    );
    expect(uncovered.status().result?.status).toBe('prepare_failed');
  });

  test('approves the manifest write after the first refusal only', async () => {
    const f = goalFixture();
    f.start();
    const write = () =>
      f.decision(f.tool('Write', { file_path: join(f.goalDir, 'manifest.json') }));
    await expect(f.prepare(qualified(f))).rejects.toThrow('needs a corrected manifest');
    expect(await write()).toBe('allow');
    await expect(f.prepare(qualified(f))).rejects.toThrow('Goal prepare failed');
    expect(await write()).not.toBe('allow');
  });

  test('reads a state file written without the manifest correction field', async () => {
    const f = goalFixture();
    f.start();
    f.force('state.json', (text) => {
      const { manifestRetryUsed, ...older } = JSON.parse(text);
      expect(manifestRetryUsed).toBe(false);
      return JSON.stringify(older);
    });
    await expect(f.prepare(qualified(f))).rejects.toThrow('needs a corrected manifest');
    await f.prepare();
    expect(f.status().phase).toBe('armed');
  });

  test('prints the field, the value and the rule for each problem', async () => {
    const f = goalFixture();
    f.start();
    writeManifest(f, {
      ...qualified(f),
      criteria: [{ id: 'AC1', text: 'app.txt reads fixed' }],
      scope: ['/srv/app.txt'],
      extra: true,
    });
    const text = await printed(f);
    expect(text).toContain('Write the whole of manifest.json again');
    const problems = text.split('\n').filter((line) => line.startsWith('- '));
    expect(problems).toEqual([
      '- criteria[0].id is "AC1": use an id such as AC-001',
      expect.stringMatching(/^- scope\[0\] is "<path>": use a path relative to the checkout/u),
      '- checks[0].cases["AC-001"] is "Cases.test_visible": use the test method name alone, starting with test_, without the class name',
      '- the manifest has the unknown key "extra": remove it',
    ]);
    expect(f.status().phase).toBe('started');
  });

  test('prints missing fields, bad keys and invalid JSON on one line each', async () => {
    const missing = goalFixture();
    missing.start();
    const { goal, ...rest } = named(missing, 'test_visible');
    expect(goal).toBeTruthy();
    const [first, ...others] = rest.checks;
    writeManifest(missing, {
      ...rest,
      checks: [{ ...first, cases: { one: 'test_visible' } }, ...others],
    });
    const text = await printed(missing);
    expect(text).toContain('- goal is missing: ');
    expect(text).toContain('- checks[0].cases has the key "one": use an id such as AC-001');

    const invalid = goalFixture();
    invalid.start();
    writeManifest(invalid, '{"goal": "a",\n "criteria": nope}\n');
    const lines = (await printed(invalid)).trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/^- manifest\.json is not valid JSON: /u);
  });

  test('keeps a long problem list inside the printed limit', async () => {
    const f = goalFixture();
    f.start();
    const scope = Array.from({ length: 40 }, (_, index) => `bad name ${index} ${'x'.repeat(200)}`);
    writeManifest(f, { ...f.manifest, scope });
    const text = await printed(f);
    expect(text.trim()).toMatch(/\n- and \d+ more$/u);
    expect(text.length).toBeLessThan(1000);
  });

  test('caps a long list of unknown keys so the rule and later problems stay readable', async () => {
    const f = goalFixture();
    f.start();
    const extra = Object.fromEntries(
      Array.from({ length: 12 }, (_, index) => [`unknown_key_${index}_${'x'.repeat(90)}`, true]),
    );
    const [first, ...others] = f.manifest.checks;
    writeManifest(f, {
      ...f.manifest,
      ...extra,
      checks: [{ ...first, surplus: 1 }, ...others],
    });
    const text = await printed(f);
    expect(text).toMatch(
      /^- the manifest has the unknown keys "unknown_key_0_x+\.\.\..* and \d+ more: remove them$/mu,
    );
    expect(text).toContain('- checks[0] has the unknown key "surplus": remove it');
    expect(text.length).toBeLessThan(1000);
  });

  test('names every unknown key when the list is short', async () => {
    const f = goalFixture();
    f.start();
    const keys = Array.from({ length: 10 }, (_, index) => `extra_${index}`);
    writeManifest(f, { ...f.manifest, ...Object.fromEntries(keys.map((key) => [key, 1])) });
    expect(await printed(f)).toContain(
      `has the unknown keys ${keys.map((key) => `"${key}"`).join(', ')}: remove them`,
    );
  });
});
