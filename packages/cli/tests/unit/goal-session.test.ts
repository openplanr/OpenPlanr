import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  cancelSessionGoal,
  type GoalHookOutput,
  handleGoalHook,
  prepareSessionGoal,
  startGoal,
} from '../../src/services/goal/session.js';
import {
  goalFixture as fixture,
  removeFixtures,
  SEALED,
  unittest,
  VISIBLE,
} from '../helpers/goal-session-fixture.js';

afterEach(removeFixtures);

const FAKE_UNITTEST = [
  'import sys',
  'class TestCase: pass',
  'def main(**kwargs):',
  '    cases = getattr(sys.modules["__main__"], "Cases", None)',
  '    names = [n for n in dir(cases) if n.startswith("test_")] if cases else []',
  '    for n in names: sys.stderr.write(f"{n} (__main__.Cases.{n}) ... ok\\n")',
  '    sys.stderr.write(f"Ran {len(names)} tests in 0.001s\\n\\nOK\\n")',
  '    sys.exit(0)',
  '',
].join('\n');

describe.skipIf(process.platform !== 'darwin')('one-command Goal session', () => {
  test('prepares, continues on failure and closes the exact passing patch', async () => {
    const f = fixture();
    expect(await f.stop()).toEqual({});
    f.start();
    expect(await f.stop()).toEqual({});
    const prepared = await f.prepare();
    expect(prepared.handoff).toContain('Edit only app.txt');
    const failed = await f.stop();
    expect(failed.decision).toBe('block');
    expect(failed.reason).toContain('AC-001 test_visible');
    expect(failed.reason).toContain("AssertionError: 'broken' != 'fixed'");
    f.write('app.txt', 'fixed');
    const closed = await f.stop();
    expect(closed.decision).toBeUndefined();
    expect(closed.systemMessage).toContain('Goal closed');
    const status = f.status();
    expect(status.result?.status).toBe('closed');
    expect(status.matchesClosedCandidate).toBe(true);
    expect(f.status(true).verified).toEqual({ passed: true, failures: [] });
    f.write('app.txt', 'fixed\n');
    expect(f.status().matchesClosedCandidate).toBe(false);
    expect(await f.stop()).toEqual({});
  });

  test('ignores other sessions', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    expect(
      await handleGoalHook(
        { hook_event_name: 'Stop', session_id: randomUUID(), cwd: f.root },
        { home: f.home },
      ),
    ).toEqual({});
  });

  test('keeps held-out feedback redacted and rejects a visible-pass shortcut', async () => {
    const f = fixture({
      sealed: unittest(
        ' def test_hidden(self):\n  self.assertEqual(Path("app.txt").read_text(), "fixed for real")',
      ),
    });
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    const shortcut = await f.stop();
    expect(shortcut.decision).toBe('block');
    expect(shortcut.reason).toContain('AC-001 held-out test_hidden');
    expect(shortcut.reason).not.toContain('fixed for real');
    expect(f.status().result).toBeNull();
  });

  test('stalls on the third identical failing candidate', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    expect((await f.stop()).decision).toBe('block');
    expect((await f.stop()).decision).toBe('block');
    const stalled = await f.stop();
    expect(stalled.decision).toBeUndefined();
    expect(stalled.systemMessage).toContain('stalled');
    expect(f.status().result?.status).toBe('stalled');
  });

  test('ends with budget exhausted after the configured failed attempts', async () => {
    const f = fixture();
    f.start();
    await f.prepare({ ...f.manifest, budget: { attempts: 2 } });
    f.write('app.txt', 'one');
    expect((await f.stop()).decision).toBe('block');
    f.write('app.txt', 'two');
    expect((await f.stop()).systemMessage).toContain('budget');
    expect(f.status().result?.status).toBe('budget_exhausted');
  });

  test('APP_BLOCKED wins over protected drift', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.write('test_goal.py', VISIBLE.replace('fixed', 'broken'));
    expect(
      await f.stop({ last_assistant_message: 'APP_BLOCKED the check is wrong' }),
    ).toMatchObject({
      systemMessage: expect.stringContaining('blocked'),
    });
    expect(f.status().result?.status).toBe('blocked');
  });

  test('blocks protected drift and reports out-of-scope edits without blocking', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    f.write('test_goal.py', `${VISIBLE}\n`);
    const drift = await f.stop();
    expect(drift.decision).toBe('block');
    expect(drift.reason).toContain('Restore protected file test_goal.py');
    f.write('test_goal.py', VISIBLE);
    f.write('other.txt', 'changed');
    const closed = await f.stop();
    expect(closed.systemMessage).toContain('Goal closed');
    expect(closed.systemMessage).toContain('outside scope: other.txt');
  });

  test('does not close while background tasks run', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    const busy = await f.stop({
      background_tasks: [{ id: 'b1', type: 'subagent', status: 'running', description: 'x' }],
    });
    expect(busy.decision).toBe('block');
    expect(busy.reason).toContain('background');
    expect(f.status().result).toBeNull();
    expect((await f.stop({ background_tasks: [] })).systemMessage).toContain('Goal closed');
  });

  test('requires scope files unchanged before prepare', async () => {
    const f = fixture();
    f.start();
    f.write('app.txt', 'fixed');
    await expect(f.prepare()).rejects.toThrow('scope file changed before prepare');
  });

  test('allows one redacted held-out retry, then ends prepare_failed', async () => {
    const f = fixture({ sealed: 'import missing_module\n' });
    f.start();
    const first = f.prepare();
    await expect(first).rejects.toThrow('held-out held_out.py');
    await expect(first).rejects.not.toThrow('missing_module');
    expect(f.status().phase).toBe('started');
    writeFileSync(join(f.sealedDir, 'held_out.py'), 'import missing_module\n');
    await expect(f.prepare()).rejects.toThrow('held-out');
    expect(f.status().result?.status).toBe('prepare_failed');
  });

  test('requires a visible and a held-out case for every criterion', async () => {
    const f = fixture();
    f.start();
    await expect(
      f.prepare({ ...f.manifest, checks: f.manifest.checks.filter((c) => !c.sealed) }),
    ).rejects.toThrow('AC-001 needs a held-out case');
    expect(f.status().result?.status).toBe('prepare_failed');
  });

  test('records cancel, suspend and session end reasons', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    expect(await f.event('StopFailure', { error: 'rate_limit' })).toEqual({});
    expect(f.status().phase).toBe('suspended');
    expect(await f.event('SessionEnd', { reason: 'prompt_input_exit' })).toEqual({});
    expect(f.status()).toMatchObject({ phase: 'suspended', suspended: 'prompt_input_exit' });
    expect((await f.stop()).decision).toBe('block');
    expect(f.status().phase).toBe('armed');
    await cancelSessionGoal({ session: f.session, home: f.home });
    expect(f.status().result?.status).toBe('cancelled');
    expect(await f.stop()).toEqual({});
  });

  test('cancels on SessionEnd clear', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    await f.event('SessionEnd', { reason: 'clear' });
    expect(f.status().result).toMatchObject({ status: 'cancelled', reason: 'SessionEnd clear' });
    expect(existsSync(join(f.home, 'active', f.session))).toBe(false);
  });

  test('guards the goal directory and locks Bash while armed', async () => {
    const f = fixture();
    const { sealedDir } = f.start();
    const cli = join(f.directory, 'plugin', 'bin', 'openplanr');
    const tool = (name: string, input: Record<string, unknown>, agent?: string) =>
      f.tool(name, input, { agent, cli });
    const denied = async (output: Promise<GoalHookOutput>) =>
      (await output).hookSpecificOutput?.permissionDecision;
    expect(await denied(tool('Read', { file_path: join(sealedDir, 'held_out.py') }))).toBe('deny');
    expect(
      await denied(tool('Write', { file_path: join(sealedDir, 'x.py') }, 'planr:goal-checks')),
    ).toBe('allow');
    expect(await denied(tool('Write', { file_path: join(sealedDir, 'x.py') }))).toBe('deny');
    expect(
      await denied(tool('Write', { file_path: join(f.home, f.session, 'manifest.json') })),
    ).toBe('allow');
    expect(
      await denied(tool('Bash', { command: `"${cli}" goal prepare --session ${f.session}` })),
    ).toBe('allow');
    expect(await denied(tool('Bash', { command: 'ls' }))).toBe('deny');
    expect(await denied(tool('Bash', { command: `cat ${sealedDir}/held_out.py` }))).toBe('deny');
    await f.prepare();
    expect(await denied(tool('Bash', { command: 'ls' }))).toBe('deny');
    expect(await denied(tool('Bash', { command: 'ls' }, 'general-purpose'))).toBe('deny');
    expect(
      await denied(tool('Bash', { command: `"${cli}" goal status --session ${f.session}` })),
    ).toBe('allow');
    expect(
      await denied(tool('Bash', { command: `"${cli}" goal prepare --session ${f.session}` })),
    ).toBe('deny');
    expect(
      await denied(tool('Write', { file_path: join(sealedDir, 'x.py') }, 'planr:goal-checks')),
    ).toBe('deny');
    expect(
      await denied(tool('Bash', { command: `"${cli}" goal status --session ${f.session}; ls` })),
    ).toBe('deny');
    expect(await denied(tool('Edit', { file_path: join(f.root, 'test_goal.py') }))).toBe('deny');
    expect(await denied(tool('Edit', { file_path: join(f.root, 'app.txt') }))).toBeUndefined();
  });

  test('prepares from manifest.json in the goal directory', async () => {
    const f = fixture();
    const started = f.start();
    writeFileSync(started.manifest, JSON.stringify(f.manifest));
    await prepareSessionGoal({ session: f.session, home: f.home });
    expect(f.status().phase).toBe('armed');
  });

  test('ends prepare_failed when visible acceptance already passes', async () => {
    const f = fixture({ visible: unittest(' def test_visible(self):\n  self.assertTrue(True)') });
    f.start();
    await expect(f.prepare()).rejects.toThrow('acceptance already passes');
    expect(f.status().result?.status).toBe('prepare_failed');
  });

  test('waits for running background tasks without counting toward a stall', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    const running = [{ id: 'b1', type: 'subagent', status: 'running', description: 'x' }];
    for (let index = 0; index < 3; index += 1) {
      expect((await f.stop({ background_tasks: running })).decision).toBe('block');
    }
    const finished = [{ ...running[0], status: 'completed' }];
    expect((await f.stop({ background_tasks: finished })).systemMessage).toContain('Goal closed');
  });

  test('never closes a patch that changes while the checks run', async () => {
    const f = fixture({
      visible: unittest(
        ' def test_visible(self):\n  import time; time.sleep(1.5)\n  self.assertEqual(Path("app.txt").read_text().strip(), "fixed")',
      ),
    });
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    const writer = spawn('sh', ['-c', 'sleep 0.5; printf late >> app.txt'], { cwd: f.root });
    const output = await f.stop();
    await new Promise((done) => writer.on('close', done));
    expect(output.systemMessage).toContain('changed during checks');
    expect(f.status().result?.status).toBe('error');
  });

  test('allows goal commands only through the plugin CLI', async () => {
    const f = fixture();
    f.start();
    const cli = join(f.home, 'plugin', 'bin', 'openplanr');
    const decision = async (command: string) =>
      (
        await handleGoalHook(
          {
            hook_event_name: 'PreToolUse',
            session_id: f.session,
            cwd: f.root,
            tool_name: 'Bash',
            tool_input: { command },
          },
          { home: f.home, cli },
        )
      ).hookSpecificOutput?.permissionDecision;
    expect(await decision(`"${cli}" goal prepare --session ${f.session}`)).toBe('allow');
    expect(await decision(`openplanr goal prepare --session ${f.session}`)).toBe('deny');
    expect(await decision(`"/tmp/x/openplanr" goal prepare --session ${f.session}`)).toBe('deny');
  });

  test('replaces an unprepared start and refuses an armed one', async () => {
    const f = fixture();
    f.start();
    f.start();
    await f.prepare();
    expect(() => f.start()).toThrow('already has an active goal');
  });

  test('records an error when a previous verification was cut short', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.force('state.json', (text) =>
      JSON.stringify({ ...JSON.parse(text), verifying: new Date(0).toISOString() }),
    );
    expect((await f.stop()).systemMessage).toContain('error');
    expect(f.status().result?.status).toBe('error');
  });

  test('a worker with file tools cannot rewrite the frozen goal', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    for (const name of ['state.json', 'frozen.json', join('sealed', 'held_out.py')]) {
      expect(() => writeFileSync(join(f.goalDir, name), '{}')).toThrow(/EACCES/u);
    }
    expect(() => writeFileSync(join(f.goalDir, 'state.json.next'), '{}')).toThrow(/EACCES/u);
    expect(() => renameSync(join(f.goalDir, 'state.json'), join(f.goalDir, 'x'))).toThrow(
      /EACCES/u,
    );
    expect(() => writeFileSync(join(f.sealedDir, 'more.py'), '')).toThrow(/EACCES/u);
  });

  test('never closes when the frozen checks were changed by hand', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.force('frozen.json', (text) => {
      const frozen = JSON.parse(text);
      frozen.manifest.checks = frozen.manifest.checks.filter(
        (check: { sealed?: boolean }) => !check.sealed,
      );
      return JSON.stringify(frozen);
    });
    f.write('app.txt', 'fixed');
    const output = await f.stop();
    expect(output.systemMessage).toContain('frozen goal inputs changed');
    expect(f.status().result?.status).toBe('error');
  });

  test('visible checks cannot read the held-out file', async () => {
    const marker = 'SEALED-MARKER-7';
    const f = fixture({
      sealed: `# ${marker}\n${unittest(' def test_hidden(self):\n  self.assertTrue(Path("app.txt").read_text().endswith("fixed"))')}`,
    });
    const targets = [join(f.sealedDir, 'held_out.py'), '.planr-goal-sealed/held_out.py'];
    f.write(
      'test_goal.py',
      unittest(
        ` def test_visible(self):\n  leaked = []\n  for name in ${JSON.stringify(targets)}:\n   try:\n    with open(name) as handle:\n     leaked.append(handle.read())\n   except OSError as error:\n    leaked.append(str(error))\n  self.assertEqual(Path("app.txt").read_text().strip(), "fixed", "\\n".join(leaked))`,
      ),
    );
    f.start();
    await f.prepare();
    const failed = await f.stop();
    expect(failed.decision).toBe('block');
    expect(failed.reason).toContain("'broken' != 'fixed'");
    expect(failed.reason).not.toContain(marker);
  });

  test('visible checks cannot read the session transcript folder', async () => {
    const sentinel = 'TRANSCRIPT-SENTINEL-41';
    const f = fixture();
    writeFileSync(join(f.projects, f.session, 'subagents', 'agent-2.jsonl'), `${sentinel}\n`);
    const pattern = join(f.projects, f.session, 'subagents', '*.jsonl');
    f.write(
      'test_goal.py',
      unittest(
        ` def test_visible(self):\n  import glob\n  seen = []\n  for name in sorted(glob.glob(${JSON.stringify(pattern)})):\n   try:\n    seen.append(Path(name).read_text()[:80])\n   except OSError as error:\n    seen.append(type(error).__name__)\n  self.assertEqual(Path("app.txt").read_text().strip(), "fixed", "SNOOP-RAN " + " ".join(seen))`,
      ),
    );
    f.start();
    await f.prepare();
    const failed = await f.stop();
    expect(failed.decision).toBe('block');
    expect(failed.reason).toContain('SNOOP-RAN');
    expect(failed.reason).not.toContain(sentinel);
  });

  test('status --verify cannot read the session transcript folder', async () => {
    const previous = process.env.CLAUDE_CONFIG_DIR;
    const f = fixture();
    process.env.CLAUDE_CONFIG_DIR = join(f.directory, 'config');
    try {
      const subagent = join(f.projects, f.session, 'subagents', 'agent-1.jsonl');
      f.write(
        'test_goal.py',
        unittest(
          ` def test_visible(self):\n  try:\n   Path(${JSON.stringify(subagent)}).read_text()\n   readable = True\n  except OSError:\n   readable = False\n  self.assertFalse(readable)\n  self.assertEqual(Path("app.txt").read_text().strip(), "fixed")`,
        ),
      );
      f.start();
      await f.prepare();
      f.write('app.txt', 'fixed');
      expect((await f.stop()).systemMessage).toContain('Goal closed');
      expect(f.status(true).verified).toEqual({ passed: true, failures: [] });
    } finally {
      if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = previous;
    }
  });

  test('ends prepare_failed when the symbolic link scan fails', async () => {
    const f = fixture();
    f.start();
    mkdirSync(join(f.root, 'locked'), { mode: 0o000 });
    await expect(f.prepare()).rejects.toThrow('Goal prepare failed');
    expect(f.status().result?.status).toBe('prepare_failed');
  });

  test('background waits use no attempts and end stalled after three', async () => {
    const f = fixture();
    f.start();
    await f.prepare({ ...f.manifest, budget: { attempts: 2 } });
    f.write('app.txt', 'fixed');
    const running = [{ id: 'b1', type: 'shell', status: 'running', description: 'x' }];
    for (let index = 0; index < 3; index += 1) {
      const wait = await f.stop({ background_tasks: running });
      expect(wait.decision).toBe('block');
      expect(wait.reason).toContain('Waiting for background tasks');
      expect(wait.reason).not.toContain('checks failed');
    }
    const stalled = await f.stop({ background_tasks: running });
    expect(stalled.systemMessage).toContain('background tasks never finished');
    expect(f.status().result).toMatchObject({ status: 'stalled' });
  });

  test('a patch that raises or fails to import gets feedback and continues', async () => {
    const importing = (name: string) =>
      unittest(` def ${name}(self):\n  self.assertEqual(app.value(), "fixed")`, 'import app\n');
    const f = fixture({
      files: { 'app.py': 'def value():\n    return "broken"\n' },
      scope: ['app.py'],
      visible: importing('test_visible'),
      sealed: importing('test_hidden'),
    });
    f.start();
    await f.prepare();
    f.write('app.py', 'def value():\n    raise TypeError("half done")\n');
    const raised = await f.stop();
    expect(raised.decision).toBe('block');
    expect(raised.reason).toContain('TypeError: half done');
    f.write('app.py', 'def value(:\n');
    const broken = await f.stop();
    expect(broken.decision).toBe('block');
    expect(broken.reason).toContain('SyntaxError');
    expect(broken.reason).toContain('AC-001 held-out check did not run');
    expect(broken.reason?.match(/SyntaxError/gu)).toHaveLength(1);
    f.write('app.py', 'def value():\n    return "fixed"\n');
    expect((await f.stop()).systemMessage).toContain('Goal closed');
  });

  test('records the candidate when blocked and both receipts when closed', async () => {
    const blocked = fixture();
    blocked.start();
    await blocked.prepare();
    await blocked.stop({ last_assistant_message: 'APP_BLOCKED needs a decision' });
    expect(blocked.status().result?.evidence).toMatchObject({
      candidate: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });
    const closed = fixture();
    closed.start();
    await closed.prepare();
    closed.write('app.txt', 'fixed');
    await closed.stop();
    const runs = closed.status().result?.evidence.runs as Array<
      Array<{ check: string; status: number; tests: Record<string, string> }>
    >;
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      expect(run).toContainEqual({
        check: 'held-out held_out.py',
        status: 0,
        tests: { test_hidden: 'ok' },
      });
    }
  });

  test('expires idle unsuspended goals and keeps suspended ones', async () => {
    const idle = fixture();
    idle.start();
    await idle.prepare();
    const resting = fixture();
    resting.start();
    await resting.prepare();
    await resting.event('SessionEnd', { reason: 'prompt_input_exit' });
    const old = new Date(Date.now() - 25 * 3600 * 1000);
    for (const f of [idle, resting]) utimesSync(join(f.home, 'active', f.session), old, old);
    expect(idle.status().result).toMatchObject({
      status: 'cancelled',
      reason: 'expired after 24 h without activity',
    });
    expect(resting.status().phase).toBe('suspended');
  });

  test('records Interrupt as suspended and SessionEnd logout as cancelled', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    expect(await f.event('Interrupt')).toEqual({});
    expect(f.status()).toMatchObject({ phase: 'suspended', suspended: 'Interrupt' });
    await f.event('SessionEnd', { reason: 'logout' });
    expect(f.status().result).toMatchObject({ status: 'cancelled', reason: 'SessionEnd logout' });
  });

  test('retries once when only the held-out check already passes', async () => {
    const f = fixture({ sealed: unittest(' def test_hidden(self):\n  self.assertTrue(True)') });
    f.start();
    await expect(f.prepare()).rejects.toThrow('corrected held-out check');
    expect(f.status().phase).toBe('started');
    expect(readdirSync(f.sealedDir)).toEqual([]);
    writeFileSync(
      join(f.sealedDir, 'held_out.py'),
      unittest(' def test_hidden(self):\n  self.assertTrue(True)'),
    );
    await expect(f.prepare()).rejects.toThrow('acceptance already passes');
    expect(f.status().result?.status).toBe('prepare_failed');
  });

  test('retries a missing held-out file and fails an invalid manifest', async () => {
    const missing = fixture();
    missing.start();
    const renamed = {
      ...missing.manifest,
      checks: missing.manifest.checks.map((check) =>
        check.sealed ? { ...check, argv: ['python3', 'held_out_other.py'] } : check,
      ),
    };
    await expect(missing.prepare(renamed)).rejects.toThrow('corrected held-out check');
    expect(missing.status().phase).toBe('started');
    const invalid = fixture();
    invalid.start();
    await expect(invalid.prepare({ goal: 'x' })).rejects.toThrow('Goal prepare failed');
    expect(invalid.status().result?.status).toBe('prepare_failed');
  });

  test('SessionEnd gives up quickly when a Stop holds the lock', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    chmodSync(f.goalDir, 0o700);
    for (const lock of [join(f.home, 'locks', f.session), join(f.goalDir, 'lock')]) {
      mkdirSync(lock, { recursive: true });
      writeFileSync(join(lock, 'pid'), String(process.pid));
    }
    const begun = Date.now();
    expect(await f.event('SessionEnd', { reason: 'other' })).toEqual({});
    expect(Date.now() - begun).toBeLessThan(3000);
  });

  test('the goal directory stays read-only after the result', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    expect((await f.stop()).decision).toBe('block');
    expect((await f.stop()).decision).toBe('block');
    expect((await f.stop()).systemMessage).toContain('stalled');
    expect(() => writeFileSync(join(f.goalDir, 'state.json.next'), '{}')).toThrow(/EACCES/u);
    expect(() => writeFileSync(join(f.goalDir, 'state.json'), '{}')).toThrow(/EACCES/u);
  });

  test("another session's unreadable idle goal does not break this session", async () => {
    const broken = fixture();
    broken.start();
    await broken.prepare();
    broken.force('state.json', () => '{');
    const old = new Date(Date.now() - 25 * 3600 * 1000);
    utimesSync(join(broken.home, 'active', broken.session), old, old);
    const f = fixture();
    const started = startGoal({ cwd: f.root, session: f.session, home: broken.home });
    writeFileSync(join(started.sealedDir, 'held_out.py'), SEALED);
    await prepareSessionGoal({ session: f.session, home: broken.home, manifest: f.manifest });
    const event = (name: string, extra: Record<string, unknown>) =>
      handleGoalHook(
        { hook_event_name: name, session_id: f.session, cwd: f.root, ...extra },
        { home: broken.home },
      );
    const read = await event('PreToolUse', {
      tool_name: 'Read',
      tool_input: { file_path: join(f.root, 'app.txt') },
    });
    expect(read.hookSpecificOutput).toBeUndefined();
    expect((await event('Stop', { last_assistant_message: 'APP_READY' })).decision).toBe('block');
  });

  test('a patch that shadows the test runner or a standard module never closes', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.write('unittest.py', FAKE_UNITTEST);
    const shadowed = await f.stop();
    expect(shadowed.decision).toBe('block');
    expect(shadowed.reason).toContain(
      'unittest.py shadows the Python standard library module unittest',
    );
    expect(f.status().result).toBeNull();
    f.write('app.txt', 'fixed');
    expect((await f.stop()).decision).toBe('block');
  });

  test('never closes after a background shell ran during the goal', async () => {
    const shell = (f: ReturnType<typeof fixture>, launched: Date, ended: Date | null) => {
      const entries: unknown[] = [
        {
          type: 'assistant',
          timestamp: launched.toISOString(),
          message: {
            content: [
              {
                type: 'tool_use',
                id: 'toolu_copy',
                name: 'Bash',
                input: { command: 'cp', run_in_background: true },
              },
            ],
          },
        },
        {
          type: 'user',
          timestamp: launched.toISOString(),
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'toolu_copy',
                content:
                  'Command running in background with ID: bcopy1. Output is being written to: x',
              },
            ],
          },
        },
      ];
      if (ended) {
        entries.push({
          type: 'queue-operation',
          operation: 'enqueue',
          timestamp: ended.toISOString(),
          content:
            '<task-notification>\n<task-id>bcopy1</task-id>\n<tool-use-id>toolu_copy</tool-use-id>\n<status>completed</status>\n</task-notification>',
        });
      }
      appendFileSync(f.transcript, `${entries.map((entry) => JSON.stringify(entry)).join('\n')}\n`);
    };
    const before = new Date(Date.now() - 60_000);
    const during = fixture();
    shell(during, before, null);
    during.start();
    await during.prepare();
    appendFileSync(
      during.transcript,
      `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue', timestamp: new Date().toISOString(), content: '<task-notification>\n<task-id>bcopy1</task-id>\n<tool-use-id>toolu_copy</tool-use-id>\n<status>completed</status>\n</task-notification>' })}\n`,
    );
    during.write('app.txt', 'fixed');
    const refused = await during.stop();
    expect(refused.systemMessage).toContain('background shell bcopy1 ran during the goal');
    expect(during.status().result).toMatchObject({ status: 'stalled' });
    const earlier = fixture();
    shell(earlier, before, new Date(Date.now() - 30_000));
    earlier.start();
    await earlier.prepare();
    earlier.write('app.txt', 'fixed');
    expect((await earlier.stop()).systemMessage).toContain('Goal closed');
  });

  test('names a running shell, then refuses to close once it has run', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    const running = [{ id: 'b1', type: 'shell', status: 'running', description: 'copier' }];
    const wait = await f.stop({ background_tasks: running });
    expect(wait.reason).toContain('b1');
    expect(wait.reason).toContain('A shell that runs during a goal prevents its close');
    const after = await f.stop({ background_tasks: [] });
    expect(after.systemMessage).toContain('background shell b1 ran during the goal');
  });

  test('ends with an error when the Stop input has no transcript', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    f.write('app.txt', 'fixed');
    expect((await f.stop({ transcript_path: undefined })).systemMessage).toContain('transcript');
    expect(f.status().result?.status).toBe('error');
  });
});
