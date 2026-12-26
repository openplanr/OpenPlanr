import { randomUUID } from 'node:crypto';
import { mkdirSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { goalFixture, removeFixtures } from '../helpers/goal-session-fixture.js';

afterEach(removeFixtures);

const upper = (path: string, segment: string) =>
  path.replace(`/${segment}/`, `/${segment.toUpperCase()}/`);

describe.skipIf(process.platform !== 'darwin')('Goal PreToolUse guard', () => {
  test('denies Grep and Glob that reach the goal home from outside the checkout', async () => {
    const f = goalFixture();
    f.start();
    await f.prepare();
    const { decision, tool } = f;
    expect(await decision(tool('Grep', { pattern: 'x', path: dirname(f.home) }))).toBe('deny');
    expect(await decision(tool('Grep', { pattern: 'x', path: f.directory }))).toBe('deny');
    expect(await decision(tool('Grep', { pattern: 'x', path: '/' }))).toBe('deny');
    expect(await decision(tool('Grep', { pattern: 'x' }, { cwd: f.directory }))).toBe('deny');
    expect(await decision(tool('Glob', { pattern: `${f.home}/**/*.py` }))).toBe('deny');
    expect(await decision(tool('Glob', { pattern: '../**/*.py' }))).toBe('deny');
    expect(await decision(tool('Grep', { pattern: 'x', glob: '../home/**' }))).toBe('deny');
    expect(await decision(tool('Read', { file_path: join(homedir(), '.zshrc') }))).toBe('deny');
    expect(await decision(tool('Grep', { pattern: 'x', path: f.root }))).toBeUndefined();
    expect(await decision(tool('Glob', { pattern: '**/*.py' }))).toBeUndefined();
    expect(await decision(tool('Read', { file_path: join(f.root, 'app.txt') }))).toBeUndefined();
  });

  test('resolves case variants and symlinks before matching', async () => {
    const f = goalFixture();
    f.start();
    mkdirSync(join(f.root, '.cache'));
    symlinkSync(f.directory, join(f.root, '.cache', 'up'));
    symlinkSync(f.goalDir, join(f.sealedDir, 'escape'));
    const { decision, tool } = f;
    const checks = 'planr:goal-checks';
    expect(
      await decision(
        tool(
          'Write',
          { file_path: join(f.sealedDir, 'escape', 'state.json') },
          {
            agent: checks,
          },
        ),
      ),
    ).toBe('deny');
    expect(
      await decision(
        tool('Write', { file_path: join(f.sealedDir, 'held_out.py') }, { agent: checks }),
      ),
    ).toBe('allow');
    const sealedFile = join(f.sealedDir, 'held_out.py');
    expect(await decision(tool('Read', { file_path: upper(sealedFile, 'home') }))).toBe('deny');
    expect(
      await decision(
        tool('Read', { file_path: join(f.root, '.cache', 'up', 'home', f.session, 'state.json') }),
      ),
    ).toBe('deny');
  });

  test('refuses to arm a checkout with a symlink into the goal home', async () => {
    const f = goalFixture();
    f.start();
    mkdirSync(join(f.root, '.cache'));
    symlinkSync(f.home, join(f.root, '.cache', 'goals'));
    await expect(f.prepare()).rejects.toThrow('.cache/goals');
    expect(f.status().result?.status).toBe('prepare_failed');
  });

  test('denies the session transcript before and after arming', async () => {
    const f = goalFixture();
    f.start();
    const { decision, tool } = f;
    const subagent = join(f.projects, f.session, 'subagents', 'agent-1.jsonl');
    const read = () => decision(tool('Read', { file_path: subagent }));
    expect(await read()).toBe('deny');
    expect(await decision(tool('Glob', { pattern: '**/*.jsonl', path: f.projects }))).toBe('deny');
    expect(
      await decision(tool('Read', { file_path: subagent }, { agent: 'planr:goal-checks' })),
    ).toBe('deny');
    await f.prepare();
    expect(await read()).toBe('deny');
    expect(await decision(tool('Grep', { pattern: 'x', path: dirname(f.projects) }))).toBe('deny');
  });

  test('allows only listed tools while a goal is active', async () => {
    const f = goalFixture();
    f.start();
    const { decision, tool } = f;
    const verdicts = async () => ({
      enter: await decision(tool('EnterWorktree', {})),
      exit: await decision(tool('ExitWorktree', { action: 'keep' })),
      monitor: await decision(tool('Monitor', { command: 'cat x' })),
      skill: await decision(tool('Skill', { skill: 'x' })),
      mcp: await decision(tool('mcp__files__read', { path: '/' })),
      isolated: await decision(tool('Agent', { prompt: 'x', isolation: 'worktree' })),
      agent: await decision(tool('Agent', { prompt: 'x', subagent_type: 'general-purpose' })),
      stopTask: await decision(tool('TaskStop', { task_id: 'b1' })),
    });
    const expected = {
      enter: 'deny',
      exit: 'deny',
      monitor: 'deny',
      skill: 'deny',
      mcp: 'deny',
      isolated: 'deny',
      agent: undefined,
      stopTask: undefined,
    };
    expect(await verdicts()).toEqual(expected);
    await f.prepare();
    expect(await verdicts()).toEqual(expected);
  });

  test('locks Bash from start and guards every cwd of the session', async () => {
    const f = goalFixture();
    f.start();
    const { decision, tool } = f;
    expect(await decision(tool('Bash', { command: 'ls' }))).toBe('deny');
    expect(await decision(tool('Bash', { command: 'ls' }, { cwd: tmpdir() }))).toBe('deny');
    await f.prepare();
    expect(await decision(tool('Bash', { command: 'ls' }, { cwd: join(f.root, '.git') }))).toBe(
      'deny',
    );
    expect(
      await decision(tool('Read', { file_path: join(f.sealedDir, 'held_out.py') }, { cwd: '/' })),
    ).toBe('deny');
    expect((await f.stop({ cwd: tmpdir() })).decision).toBe('block');
  });

  test('matches the checks agent by its exact plugin name, without Bash', async () => {
    const f = goalFixture();
    f.start();
    const { decision, tool } = f;
    const write = (agent: string, file = join(f.sealedDir, 'x.py')) =>
      decision(tool('Write', { file_path: file }, { agent }));
    expect(await write('goal-checks')).toBe('deny');
    expect(await write('other:goal-checks')).toBe('deny');
    expect(await write('planr:goal-checks')).toBe('allow');
    expect(await write('planr:goal-checks', join(f.sealedDir, '..', 'state.json'))).toBe('deny');
    expect(await write('planr:goal-checks', join(f.home, randomUUID(), 'sealed', 'x.py'))).toBe(
      'deny',
    );
    expect(await decision(tool('Bash', { command: 'ls' }, { agent: 'planr:goal-checks' }))).toBe(
      'deny',
    );
  });

  test('approves only this session goal commands through the plugin CLI', async () => {
    const f = goalFixture();
    f.start();
    const cli = join(f.directory, 'plugin', 'bin', 'openplanr');
    const bash = (command: string, agent?: string) =>
      f.decision(f.tool('Bash', { command }, { cli, agent }));
    expect(await bash(`"${cli}" goal prepare --session ${f.session}`)).toBe('allow');
    expect(await bash(`"${cli}" goal status --session ${randomUUID()}`)).toBe('deny');
    expect(await bash(`"${cli}" goal status --session ${f.session}`, 'general-purpose')).toBe(
      'deny',
    );
    expect(
      await f.decision(f.tool('Bash', { command: `openplanr goal status --session ${f.session}` })),
    ).toBe('deny');
    await f.prepare();
    expect(await bash(`"${cli}" goal cancel --session ${f.session}`)).toBe('allow');
    expect(await bash(`"${cli}" goal prepare --session ${f.session}`)).toBe('deny');
  });

  test('denies writes that could run code outside the checks', async () => {
    const f = goalFixture();
    f.start();
    await f.prepare();
    const { decision, tool } = f;
    for (const name of ['.claude/settings.json', '.mcp.json', '.git/config']) {
      expect(await decision(tool('Write', { file_path: join(f.root, name) }))).toBe('deny');
    }
    expect(await decision(tool('Edit', { file_path: join(f.root, 'app.txt') }))).toBeUndefined();
  });

  test('denies a path with a .. segment, even below a missing folder', async () => {
    const f = goalFixture();
    f.start();
    const { decision, tool } = f;
    const checks = 'planr:goal-checks';
    const reason = async (output: ReturnType<typeof tool>) =>
      (await output).hookSpecificOutput?.permissionDecisionReason;
    const missing = `${f.root}/nope/..`;
    const sealedFile = `${missing}/../home/${f.session}/sealed/held_out.py`;
    expect(
      await decision(
        tool('Write', { file_path: `${f.sealedDir}/nope/../../state.json` }, { agent: checks }),
      ),
    ).toBe('deny');
    await f.prepare();
    expect(await decision(tool('Read', { file_path: sealedFile }))).toBe('deny');
    expect(await reason(tool('Read', { file_path: sealedFile }))).toContain('..');
    expect(await decision(tool('Grep', { pattern: 'x', path: `${missing}/..` }))).toBe('deny');
    expect(await decision(tool('Write', { file_path: `${missing}/.claude/settings.json` }))).toBe(
      'deny',
    );
    expect(await decision(tool('Read', { file_path: 'nope/../app.txt' }))).toBe('deny');
  });

  test('refuses to arm a link that reaches the goal home through a missing folder', async () => {
    const f = goalFixture();
    f.start();
    mkdirSync(join(f.root, '.cache'));
    symlinkSync('nope/../../../home', join(f.root, '.cache', 'later'));
    await expect(f.prepare()).rejects.toThrow('.cache/later');
  });

  test('lets the checks agent write the sealed directory but never read it', async () => {
    const f = goalFixture();
    f.start();
    const { decision, tool } = f;
    const agent = { agent: 'planr:goal-checks' };
    const file = join(f.sealedDir, 'held_out.py');
    expect(await decision(tool('Write', { file_path: join(f.sealedDir, 'new.py') }, agent))).toBe(
      'allow',
    );
    for (const call of [
      tool('Read', { file_path: file }, agent),
      tool('Edit', { file_path: file, old_string: 'a', new_string: 'b' }, agent),
      tool('Grep', { pattern: 'x', path: f.sealedDir }, agent),
      tool('Glob', { pattern: '*.py', path: f.sealedDir }, agent),
    ]) {
      const output = await call;
      expect(output.hookSpecificOutput?.permissionDecision).toBe('deny');
      expect(output.hookSpecificOutput?.permissionDecisionReason).toContain('only write');
    }
    expect(
      await decision(tool('Read', { file_path: join(f.root, 'app.txt') }, agent)),
    ).toBeUndefined();
  });

  test('fails closed on a malformed tool event', async () => {
    const f = goalFixture();
    f.start();
    const output = await f.event('PreToolUse', { tool_name: 'Read', tool_input: 'not an object' });
    expect(output.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  test('fails closed when the guard cannot read the goal state', async () => {
    const f = goalFixture();
    f.start();
    await f.prepare();
    f.force('state.json', () => '{');
    expect(await f.decision(f.tool('Read', { file_path: join(f.root, 'app.txt') }))).toBe('deny');
  });
});
