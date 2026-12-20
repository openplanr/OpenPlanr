import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import {
  cancelSessionGoal,
  type GoalHookOutput,
  goalStatus,
  handleGoalHook,
  prepareSessionGoal,
  startGoal,
} from '../../src/services/goal/session.js';

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

const unittest = (body: string) =>
  `import unittest\nfrom pathlib import Path\nclass Cases(unittest.TestCase):\n${body}\nunittest.main(verbosity=2)\n`;
const VISIBLE = unittest(
  ' def test_visible(self):\n  self.assertEqual(Path("app.txt").read_text().strip(), "fixed")',
);
const SEALED = unittest(
  ' def test_hidden(self):\n  self.assertTrue(Path("app.txt").read_text().endswith("fixed"))',
);
const REGRESSION = unittest(' def test_keep(self):\n  self.assertTrue(Path("keep.txt").exists())');

function fixture(options: { sealed?: string; visible?: string } = {}) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'planr-goal-session-')));
  directories.push(directory);
  const root = join(directory, 'repo');
  const home = join(directory, 'home');
  const session = randomUUID();
  mkdirSync(root);
  const write = (name: string, text: string) => writeFileSync(join(root, name), text);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  write('app.txt', 'broken');
  write('keep.txt', 'keep');
  write('other.txt', 'other');
  write('regress.py', REGRESSION);
  git('init', '-q');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'test: freeze goal fixture',
  );
  write('test_goal.py', options.visible ?? VISIBLE);
  const manifest = {
    goal: 'Make app.txt read fixed',
    criteria: [{ id: 'AC-001', text: 'app.txt reads fixed' }],
    scope: ['app.txt'],
    checks: [
      { argv: ['python3', 'test_goal.py'], cases: { 'AC-001': 'test_visible' } },
      { argv: ['python3', 'held_out.py'], cases: { 'AC-001': 'test_hidden' }, sealed: true },
      { argv: ['python3', 'regress.py'], cases: {} },
    ],
  };
  const start = () => {
    const started = startGoal({ cwd: root, session, home });
    writeFileSync(join(started.sealedDir, 'held_out.py'), options.sealed ?? SEALED);
    return started;
  };
  const event = (name: string, extra: Record<string, unknown> = {}) =>
    handleGoalHook({ hook_event_name: name, session_id: session, cwd: root, ...extra }, { home });
  const stop = (extra: Record<string, unknown> = {}): Promise<GoalHookOutput> =>
    event('Stop', { last_assistant_message: 'APP_READY', ...extra });
  return {
    root,
    home,
    session,
    write,
    manifest,
    start,
    prepare: (input: unknown = manifest) => prepareSessionGoal({ session, home, manifest: input }),
    event,
    stop,
    status: (verify = false) => goalStatus({ session, home, verify }),
  };
}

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

  test('ignores other sessions and other checkouts', async () => {
    const f = fixture();
    f.start();
    await f.prepare();
    expect(
      await handleGoalHook(
        { hook_event_name: 'Stop', session_id: randomUUID(), cwd: f.root },
        { home: f.home },
      ),
    ).toEqual({});
    expect(await f.stop({ cwd: tmpdir() })).toEqual({});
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
      background_tasks: [{ id: 'b1', type: 'shell', status: 'running', description: 'x' }],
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
    const tool = (name: string, input: Record<string, unknown>, agent?: string) =>
      f.event('PreToolUse', {
        tool_name: name,
        tool_input: input,
        ...(agent ? { agent_type: agent, agent_id: 'a1' } : {}),
      });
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
      await denied(tool('Bash', { command: `openplanr goal prepare --session ${f.session}` })),
    ).toBe('allow');
    expect(await denied(tool('Bash', { command: 'ls' }))).toBeUndefined();
    expect(await denied(tool('Bash', { command: `cat ${sealedDir}/held_out.py` }))).toBe('deny');
    await f.prepare();
    expect(await denied(tool('Bash', { command: 'ls' }))).toBe('deny');
    expect(await denied(tool('Bash', { command: 'ls' }, 'general-purpose'))).toBe('deny');
    expect(
      await denied(tool('Bash', { command: `openplanr goal status --session ${f.session}` })),
    ).toBe('allow');
    expect(
      await denied(tool('Bash', { command: `openplanr goal prepare --session ${f.session}` })),
    ).toBe('deny');
    expect(
      await denied(tool('Write', { file_path: join(sealedDir, 'x.py') }, 'planr:goal-checks')),
    ).toBe('deny');
    expect(
      await denied(tool('Bash', { command: `openplanr goal status --session ${f.session}; ls` })),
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
    const running = [{ id: 'b1', type: 'shell', status: 'running', description: 'x' }];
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
    expect(await decision(`openplanr goal prepare --session ${f.session}`)).toBeUndefined();
    expect(
      await decision(`"/tmp/x/openplanr" goal prepare --session ${f.session}`),
    ).toBeUndefined();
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
    const state = JSON.parse(readFileSync(join(f.home, f.session, 'state.json'), 'utf8'));
    writeFileSync(
      join(f.home, f.session, 'state.json'),
      JSON.stringify({ ...state, verifying: new Date(0).toISOString() }),
      { mode: 0o600 },
    );
    expect((await f.stop()).systemMessage).toContain('error');
    expect(f.status().result?.status).toBe('error');
  });
});
