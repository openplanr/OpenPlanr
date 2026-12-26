import { afterEach, describe, expect, test, vi } from 'vitest';
import type { CheckRun } from '../../src/services/goal/runtime.js';
import { goalFixture, removeFixtures } from '../helpers/goal-session-fixture.js';

const after = vi.hoisted(() => ({ run: [] as Array<(run: CheckRun) => CheckRun> }));

vi.mock('../../src/services/goal/runtime.js', async (original) => {
  const actual = await original<typeof import('../../src/services/goal/runtime.js')>();
  return {
    ...actual,
    runIsolatedChecks: (...args: Parameters<typeof actual.runIsolatedChecks>) => {
      const run = actual.runIsolatedChecks(...args);
      const next = after.run.shift();
      return next ? next(run) : run;
    },
  };
});

afterEach(() => {
  after.run.length = 0;
  removeFixtures();
});

describe.skipIf(process.platform !== 'darwin')('Goal close on the exact final patch', () => {
  test('continues when the patch changes between the passing run and the close', async () => {
    const f = goalFixture();
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    after.run.push((run) => {
      f.write('app.txt', 'fixed later');
      return run;
    });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('The patch changed after verification');
    expect(f.status().result).toBeNull();
  });

  test('continues when the second run fails', async () => {
    const f = goalFixture();
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    after.run.push(
      (run) => run,
      (run) => ({ ...run, failures: ['AC-001 test_visible'] }),
    );
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('AC-001 test_visible');
    expect(f.status().result).toBeNull();
  });
});
