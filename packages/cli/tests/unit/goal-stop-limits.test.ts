import type { SpawnSyncOptions, SpawnSyncReturns } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { codeFixture, printedPrepare, removeFixtures } from '../helpers/goal-session-fixture.js';

type Spawned = SpawnSyncReturns<string>;
const spawned = vi.hoisted(() => ({
  options: [] as SpawnSyncOptions[],
  after: null as ((count: number, run: unknown) => unknown) | null,
}));

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  return {
    ...actual,
    spawnSync: (file: string, args: string[], options: SpawnSyncOptions) => {
      const run = actual.spawnSync(file, args, options);
      spawned.options.push(options);
      return spawned.after?.(spawned.options.length, run) ?? run;
    },
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  spawned.options.length = 0;
  spawned.after = null;
  removeFixtures();
});

async function armed(budget?: number) {
  const f = codeFixture();
  f.start();
  await f.prepare(budget ? { ...f.manifest, budget: { attempts: budget } } : f.manifest);
  spawned.options.length = 0;
  return f;
}
const soon = (seconds: number) => Date.now() + seconds * 1000;
const SLEEP = 'print("secret-input-91", file=sys.stderr, flush=True)\n time.sleep(60)';
const NOT_RUN =
  'it was not run for lack of time, because the checks of one Stop share 200 seconds; this does not mean that the patch is wrong';

/** Moves the clock past the time a Stop allows its checks. */
function exhaustTime() {
  const later = Date.now() + 199_500;
  vi.spyOn(Date, 'now').mockImplementation(() => later);
}

describe.skipIf(process.platform !== 'darwin')('Goal limits at Stop', () => {
  test('a check that runs out of time is a failed attempt, then the fix closes', async () => {
    const f = await armed();
    f.patch({ hidden: SLEEP });
    const output = await f.stop({}, soon(6));
    expect(output.decision).toBe('block');
    expect(output.reason).toContain('attempt 1 of 6');
    expect(output.reason).toContain(
      '- AC-001 held-out test_hidden ran out of time\n- held-out held_out.py: it did not finish in the time left for this Stop\n',
    );
    expect(output.reason).not.toContain('secret-input');
    expect(f.status().result).toBeNull();
    f.patch();
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('what does not fit after a slow check is reported as not run', async () => {
    const f = await armed();
    f.patch({ value: SLEEP });
    const output = await f.stop({}, soon(3));
    expect(spawned.options).toHaveLength(1);
    expect(output.reason).toContain(
      '- AC-001 test_visible\n- python3 test_goal.py: it did not finish in the time left for this Stop\n',
    );
    expect(output.reason).toContain('secret-input-91');
    expect(output.reason).toContain(`- python3 regress.py: ${NOT_RUN}\n`);
    expect(output.reason).toContain(
      `- AC-001 held-out test_hidden was not run for lack of time\n- held-out held_out.py: ${NOT_RUN}\n`,
    );
    expect(f.status().result).toBeNull();
  });

  test('stops a patch that ignores the termination signal', async () => {
    const f = await armed();
    f.patch({ value: 'signal.signal(signal.SIGTERM, signal.SIG_IGN)\n time.sleep(12)' });
    const begun = Date.now();
    expect((await f.stop({}, begun + 3000)).decision).toBe('block');
    expect(Date.now() - begun).toBeLessThan(6000);
  });

  test('gives each check at most 30 seconds and shares 200 across both runs', async () => {
    const f = await armed();
    f.patch();
    spawned.after = (count) => {
      if (count === 3) exhaustTime();
      return null;
    };
    const output = await f.stop();
    expect(spawned.options).toHaveLength(3);
    for (const { timeout } of spawned.options) expect(timeout).toBe(30_000);
    expect(output.decision).toBe('block');
    expect(output.reason).toContain(`- python3 test_goal.py: ${NOT_RUN}\n`);
    expect(f.status().result).toBeNull();
  });

  test('gives a late check only the time that is left', async () => {
    const f = await armed();
    f.patch({ value: 'return "wrong"' });
    await f.stop({}, soon(10));
    for (const { timeout } of spawned.options) {
      expect(timeout).toBeGreaterThan(0);
      expect(timeout).toBeLessThanOrEqual(10_000);
    }
  });

  test.each([
    [
      'is killed',
      'os.kill(os.getpid(), signal.SIGKILL)',
      'was killed before it finished',
      'its process was stopped before it finished',
    ],
    [
      'prints more than 1 MiB',
      'sys.stderr.write("secret-input-92" * 200000)',
      'has no result, because the check printed too much',
      'it printed more than 1 MiB of output',
    ],
  ])('a check that %s is a failed attempt', async (_, body, kind, reason) => {
    const f = await armed();
    f.patch({ value: body, hidden: body });
    const output = await f.stop();
    expect(output.decision).toBe('block');
    expect(output.reason).toContain(`- AC-001 test_visible\n- python3 test_goal.py: ${reason}\n`);
    expect(output.reason).toContain(
      `- AC-001 held-out test_hidden ${kind}\n- held-out held_out.py: ${reason}\n`,
    );
    expect(output.reason?.length).toBeLessThan(12_000);
    expect(f.status().result).toBeNull();
    expect(f.status(true).verified?.passed).toBe(false);
    f.patch({ hidden: body });
    expect((await f.stop()).reason).not.toContain('secret-input');
    f.patch();
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('these failures use up the attempt budget', async () => {
    const f = await armed(1);
    f.patch({ value: 'os.kill(os.getpid(), signal.SIGKILL)' });
    await f.stop();
    expect(f.status().result?.status).toBe('budget_exhausted');
  });

  test('a check that cannot be started stays an error', async () => {
    const f = await armed();
    f.patch();
    spawned.after = () =>
      ({
        status: null,
        signal: null,
        output: null,
        stderr: null,
        error: Object.assign(new Error('spawnSync ENOENT'), { code: 'ENOENT' }),
      }) as unknown as Spawned;
    expect((await f.stop()).systemMessage).toContain('it could not be started (ENOENT)');
    expect(f.status().result?.status).toBe('error');
  });

  describe('with a child process that outlives the check', () => {
    let children: number[] = [];
    const running = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    /** Reads the process ids that this test's own checks print. */
    const collect = () => {
      children = [];
      spawned.after = (_, run) => {
        for (const [, pid] of (run as Spawned).stdout.matchAll(/^child (\d+)$/gmu)) {
          children.push(Number(pid));
        }
        return null;
      };
    };
    afterEach(() => {
      for (const pid of children.splice(0)) if (running(pid)) process.kill(pid, 'SIGKILL');
    });

    test.each([
      ['stderr', ''],
      ['the result descriptor', ', stderr=subprocess.PIPE, pass_fds=(3,)'],
    ])('one that keeps %s open fails the attempt within the limit', async (_, options) => {
      const f = await armed();
      collect();
      f.patch({
        hidden: `child = subprocess.Popen(["sleep", "60"], stdout=subprocess.PIPE${options})\n print("child", child.pid, flush=True)\n return "fixed"`,
      });
      const begun = Date.now();
      const output = await f.stop({}, begun + 5000);
      expect(Date.now() - begun).toBeLessThan(9000);
      expect(output.decision).toBe('block');
      expect(output.reason).toContain(
        '- held-out held_out.py: its tests ended, but a process they started kept its output open until the time limit\n',
      );
      expect(f.status().result).toBeNull();
      expect(children).toHaveLength(1);
      expect(running(children[0])).toBe(true);
    });

    test('one with its output redirected does not hold up the close', async () => {
      const f = await armed();
      collect();
      f.patch({
        hidden: 'os.system("sleep 60 >$TMPDIR/log 2>&1 & echo child $!")\n return "fixed"',
      });
      const output = await f.stop({}, soon(10));
      expect(output.systemMessage).toContain('Goal closed');
      expect(children).toHaveLength(2);
    });
  });

  test('prepare says when two runs of the checks cannot fit in one Stop', async () => {
    const slow = codeFixture();
    slow.start();
    const now = Date.now.bind(Date);
    let offset = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now() + offset);
    spawned.after = () => {
      offset += 34_000;
      return null;
    };
    expect(await slow.prepare()).toMatchObject({
      notice: expect.stringMatching(
        /^The checks took 10\d seconds\. A goal closes only when two runs fit in 200 seconds/u,
      ),
    });
    expect(slow.status().phase).toBe('armed');
    spawned.after = null;
    const quick = codeFixture();
    quick.start();
    expect(await quick.prepare()).not.toHaveProperty('notice');
  });

  test('prepare still ends when a visible check runs out of time', async () => {
    const f = codeFixture();
    f.start();
    writeFileSync(join(f.goalDir, 'manifest.json'), JSON.stringify(f.manifest));
    spawned.after = (count, run) =>
      count === 1
        ? {
            ...(run as Spawned),
            status: null,
            error: Object.assign(new Error('x'), { code: 'ETIMEDOUT' }),
          }
        : null;
    expect(await printedPrepare(f)).toContain('it did not finish within 30 seconds');
    expect(f.status().result?.status).toBe('prepare_failed');
  });
});
