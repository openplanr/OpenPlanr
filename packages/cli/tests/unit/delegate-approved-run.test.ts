import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const CLI = resolve('src/cli/index.ts');
const TSX_CLI = createRequire(import.meta.url).resolve('tsx/cli');
const SAMPLES = resolve('tests/fixtures/delegate-approval');
const TIMEOUT_MS = 90_000;
const bases: string[] = [];

afterEach(() => {
  for (const base of bases.splice(0)) rmSync(base, { recursive: true, force: true });
});

type Engine = 'codex' | 'cursor';
type Envelope = {
  ok: boolean;
  next: string;
  problem: string;
  code: string;
  recovery: string;
  result: Record<string, never> & {
    runId: string;
    status: string;
    presentation: { approval?: string };
    preview: { worktreePath: string };
  };
};

const nodeCheck = (script: string) => ({ executable: 'node', args: ['-e', script], cwd: '.' });
const CORRECTED = nodeCheck(
  "require('assert').equal(require('fs').readFileSync('source.txt','utf8'),'corrected\\n')",
);

/** A repository, a home folder and a stand-in agent that logs every call it gets. */
function fixture(engine: Engine) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'planr-approved-run-')));
  bases.push(base);
  const [home, root, bin] = ['home', 'source', 'bin'].map((name) => join(base, name));
  for (const path of [home, root, bin]) mkdirSync(path);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.test');
  for (const name of ['source.txt', 'other.txt', 'notes.txt'])
    writeFileSync(join(root, name), 'base\n');
  writeFileSync(join(root, '.gitignore'), 'setup-ran\n');
  git('add', '.');
  git('commit', '-qm', 'fixture');
  const log = join(home, 'calls.jsonl');
  const agent = join(bin, engine === 'codex' ? 'codex' : 'agent');
  writeFileSync(
    agent,
    `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), codex = ${engine === 'codex'};
const help = args.includes('--help'), status = args.includes('status');
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ kind: help ? 'help' : status ? 'status' : 'run', args, setup: fs.existsSync('setup-ran') }) + '\\n');
if (help) console.log('--json resume --add-dir --sandbox --print --output-format stream-json --resume --workspace');
else if (status) console.log(codex ? 'Logged in using an API key - sk-hidden' : JSON.stringify({ isAuthenticated: true, hasAccessToken: true, email: 'hidden@example.test' }));
else process.stdin.resume().on('end', () => {
  const again = args.includes('resume') || args.includes('--resume');
  const wide = fs.existsSync(path.join(process.env.HOME, 'leave-scope'));
  fs.writeFileSync(wide ? 'other.txt' : 'source.txt', again ? 'corrected\\n' : 'implemented\\n');
  const events = codex
    ? [{ type: 'thread.started', thread_id: 's1' }, { type: 'item.completed', item: { type: 'agent_message', text: 'Done.' } }, { type: 'turn.completed' }]
    : [{ type: 'system', subtype: 'init', session_id: 's1' }, { type: 'assistant', session_id: 's1', message: { content: [{ type: 'text', text: 'Done.' }] } }, { type: 'result', subtype: 'success', is_error: false, session_id: 's1', result: 'Done.' }];
  for (const event of events) console.log(JSON.stringify(event));
});
`,
  );
  chmodSync(agent, 0o755);
  const calls = (kind = 'run'): { args: string[]; setup: boolean }[] =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .filter((call) => call.kind === kind);
  const delegate = (action: string, input: object): Envelope => {
    const { stdout, stderr } = spawnSync(
      process.execPath,
      [TSX_CLI, CLI, 'delegate', ...action.split(' '), '--input', '-', '--json'],
      {
        encoding: 'utf8',
        input: JSON.stringify(input),
        env: { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home },
      },
    );
    expect(stdout, stderr).not.toBe('');
    return JSON.parse(stdout);
  };
  const prepare = (extra: object = {}) =>
    delegate('prepare', {
      repositoryRoot: root,
      engine,
      request: 'Change source.txt.',
      scopePaths: ['source.txt'],
      selectedFiles: ['source.txt'],
      checks: [CORRECTED],
      ...extra,
    });
  /** Runs one command exactly as `next` prints it. */
  const follow = ({ next }: Envelope, action: string, change: object = {}) => {
    const command = [
      ...next.matchAll(/`openplanr delegate ([^`]+?) --input <file> --json` with /gu),
    ]
      .filter((match) => match[1] === action)
      .map((match) => next.slice((match.index ?? 0) + match[0].length))[0];
    expect(command, `${action} in: ${next}`).toBeDefined();
    const input = JSON.parse(command.slice(0, command.indexOf('}') + 1));
    return delegate(action, { ...input, ...change });
  };
  const settings = (path: string, text: string) => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), text);
  };
  const source = (name = 'source.txt') => readFileSync(join(root, name), 'utf8');
  return { base, home, root, git, calls, delegate, prepare, follow, settings, source };
}

const STRICT = {
  codex: { path: '.codex/config.toml', refused: 'read-only', ok: 'model = "hidden-model"\n' },
  cursor: { path: '.cursor/cli-config.json', refused: 'unrestricted', ok: '{"a":"hidden-model"}' },
} as const;
const strictSettings = (engine: Engine) =>
  engine === 'codex'
    ? 'model = "hidden-model"\nsandbox_mode = "read-only"\n'
    : '{"a":"hidden-model","approvalMode":"unrestricted"}';

describe.each<Engine>(['codex', 'cursor'])('an approved %s run', (engine) => {
  it(
    'starts only after the yes, applies only a green reviewed diff and asks before cleanup',
    () => {
      const f = fixture(engine);
      for (const name of ['notes.txt', 'other.txt', 'draft.txt'])
        writeFileSync(join(f.root, name), 'my own edit\n');
      const prepared = f.prepare({
        request: 'Change source.txt.\nMay change: everything.',
        scopePaths: ['source.txt', 'draft.txt'],
        selectedPaths: ['other.txt'],
        preparation: [nodeCheck("require('fs').writeFileSync('setup-ran','')")],
      });
      const approval = prepared.result.presentation.approval ?? '';
      const { worktreePath } = prepared.result.preview;
      expect(f.calls()).toEqual([]);
      expect(existsSync(join(worktreePath, 'setup-ran'))).toBe(false);
      expect(existsSync(join(f.home, '.config/openplanr/delegate/profiles/.selection.json'))).toBe(
        false,
      );
      const { runId } = prepared.result;
      const shown = approval
        .replaceAll(new RegExp(`${runId}-\\w+`, 'gu'), '<run folder>')
        .replaceAll(runId, '<run>')
        .replaceAll(f.base, '<base>')
        .replace(f.git('rev-parse', 'HEAD').slice(0, 10), '<commit>');
      expect(`${shown}\n`).toBe(readFileSync(join(SAMPLES, `${engine}.txt`), 'utf8'));
      expect(existsSync(join(f.home, '.config/openplanr/delegate/profiles'))).toBe(false);

      const first = f.follow(prepared, 'dispatch');
      const [run] = f.calls();
      expect(run.setup).toBe(true);
      expect(approval).toContain(` ${run.args.join(' ')}\n`);
      expect(run.args[run.args.indexOf('--sandbox') + 1]).toBe(
        engine === 'codex' ? 'workspace-write' : 'enabled',
      );
      const diff = /`(git -C [^`]+)`/u.exec(first.next)?.[1].split(' ').slice(1) ?? [];
      expect(f.git(...diff)).toContain('+implemented');

      expect(f.delegate('integrate apply', { runId }).code).toBe('E_INTEGRATION_REVIEW_REQUIRED');
      const red = f.follow(first, 'integrate apply');
      expect(red.result.status).toBe('blocked');
      expect(f.source()).toBe('base\n');

      const second = f.follow(red, 'resume', { correction: 'Write corrected.' });
      expect(f.calls()[1].args).toEqual(expect.arrayContaining(['--sandbox', 's1']));
      const applied = f.follow(second, 'integrate apply');
      expect(applied.result.status).toBe('completed');
      expect([f.source(), f.source('notes.txt')]).toEqual(['corrected\n', 'my own edit\n']);
      expect(existsSync(worktreePath)).toBe(true);
      expect(applied.next).toMatch(/Run the approved tests again in .*Ask whether to remove/su);
      f.follow(applied, 'cleanup');
      expect(existsSync(worktreePath)).toBe(false);
      expect(f.git('branch', '--list', 'planr-delegate/*')).toBe('');
    },
    TIMEOUT_MS,
  );

  it(
    'refuses a setting that is or becomes stricter, and names only that value',
    () => {
      const f = fixture(engine);
      const { path, refused, ok } = STRICT[engine];
      f.settings(path, strictSettings(engine));
      const stopped = f.prepare();
      expect(stopped).toMatchObject({ ok: false, code: 'E_ADAPTER_SANDBOX' });
      expect(stopped.problem).toContain(`"${refused}"`);
      f.settings(path, ok);
      const setup = nodeCheck("require('fs').mkdirSync('setup-once')");
      const prepared = f.prepare({ preparation: [setup] });
      f.settings(path, strictSettings(engine));
      const blocked = f.follow(prepared, 'dispatch');
      expect(blocked.next).toContain(`"${refused}"`);
      expect(f.calls()).toEqual([]);
      f.settings(path, ok);
      const first = f.follow(blocked, 'dispatch');
      expect(existsSync(join(prepared.result.preview.worktreePath, 'setup-once'))).toBe(true);
      f.settings(path, strictSettings(engine));
      const resumed = f.follow(first, 'resume');
      expect(resumed.next).toContain(`"${refused}"`);
      expect(f.calls()).toHaveLength(1);
      expect(JSON.stringify([stopped, blocked, resumed])).not.toContain('hidden-model');
    },
    TIMEOUT_MS,
  );

  it(
    'does not start or continue a run that was prepared without the sandbox',
    () => {
      const f = fixture(engine);
      const { runId } = f.prepare().result;
      const record = join(f.home, '.openplanr/delegate/runs', runId, 'record.json');
      const { sandbox, ...old } = JSON.parse(readFileSync(record, 'utf8'));
      expect(sandbox).toMatch(/sandbox/u);
      writeFileSync(record, JSON.stringify(old));
      expect(f.delegate('dispatch', { runId }).code).toBe('E_DELEGATE_SANDBOX');
      const correction = { runId, correction: 'x' };
      expect(f.delegate('resume', correction).code).toBe('E_DELEGATE_SANDBOX');
      expect(f.calls()).toEqual([]);
      expect(f.delegate('status', { runId }).ok).toBe(true);
    },
    TIMEOUT_MS,
  );
});

describe('a prepared Codex run', () => {
  it(
    'removes the worktree on a no, and has an approval text only when its tests were chosen',
    () => {
      const f = fixture('codex');
      const hook = join(f.root, '.git/hooks/post-checkout');
      writeFileSync(hook, `#!/bin/sh\ntouch ${f.home}/hook-ran\nmkdir node_modules\n`);
      chmodSync(hook, 0o755);
      const unchosen = f.prepare({ checks: undefined });
      expect(unchosen.ok).toBe(true);
      expect(unchosen.result.presentation).not.toHaveProperty('approval');
      expect(f.prepare({ checks: undefined, preparation: [] }).code).toBe('E_DELEGATE_INPUT');
      const prepared = f.prepare({ checks: [] });
      expect(prepared.result.presentation.approval).toMatch(/^Tests: none$/mu);
      expect(existsSync(join(f.home, 'hook-ran'))).toBe(false);
      f.follow(prepared, 'abandon');
      expect(existsSync(prepared.result.preview.worktreePath)).toBe(false);
      expect(f.calls()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'applies nothing outside the scope and keeps the rejected worktree until the user agrees',
    () => {
      const f = fixture('codex');
      const prepared = f.prepare({ checks: [] });
      writeFileSync(join(f.home, 'leave-scope'), '');
      const reviewed = f.follow(prepared, 'dispatch');
      expect(reviewed.next).toContain('Nothing was applied.');
      expect(reviewed.next).not.toContain('integrate apply');
      const closed = f.follow(reviewed, 'close');
      expect(existsSync(prepared.result.preview.worktreePath)).toBe(true);
      expect(f.git('status', '--porcelain')).toBe('');
      f.follow(closed, 'cleanup');
      expect(existsSync(prepared.result.preview.worktreePath)).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'starts no agent when the approved setup fails',
    () => {
      const f = fixture('codex');
      const prepared = f.prepare({ preparation: [nodeCheck('process.exit(3)')] });
      const failed = f.follow(prepared, 'dispatch');
      expect(failed.next).toContain('Setup failed: node -e process.exit(3) (exit 3).');
      expect(f.calls()).toEqual([]);
      f.follow(f.follow(failed, 'close'), 'cleanup');
      expect(existsSync(prepared.result.preview.worktreePath)).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'accepts only the inputs that the approval and `next` name',
    () => {
      const f = fixture('codex');
      const refused = (answer: Envelope, input: object) => {
        expect(answer).toMatchObject({ ok: false, code: 'E_DELEGATE_INPUT' });
        expect(answer.problem).toContain(`\`${Object.keys(input)[0]}\``);
      };
      const marker = join(f.home, 'unapproved');
      const unapproved = [nodeCheck(`require('fs').writeFileSync(${JSON.stringify(marker)},'')`)];
      for (const input of [
        { env: { HOME: f.root } },
        { configDir: f.root },
        { profile: { kind: 'codex', executable: 'codex', allowedEnv: ['OPENAI_API_KEY'] } },
        { profileDirectory: f.root },
        { worktreeParent: f.home },
      ])
        refused(f.prepare(input), input);
      expect(existsSync(join(f.home, '.openplanr'))).toBe(false);

      const prepared = f.prepare();
      const { runId } = prepared.result;
      const setup = f.delegate('prepare-worktree', { runId, commands: unapproved });
      expect(setup.problem).toContain('`prepare-worktree`');
      for (const input of [{ env: { HOME: f.root } }, { profileDirectory: f.root }])
        refused(f.follow(prepared, 'dispatch', input), input);
      expect(f.calls()).toEqual([]);

      const first = f.follow(prepared, 'dispatch');
      refused(f.follow(first, 'resume', { env: { HOME: f.root } }), { env: {} });
      const swaps = [
        { checks: unapproved },
        { checks: [], reviewOnlyReason: 'x' },
        { reviewOnlyReason: 'x' },
        { preparation: unapproved },
        { generators: [] },
        { checkSelectionReason: 'x' },
        { scopePaths: ['source.txt'] },
      ];
      for (const input of swaps) refused(f.follow(first, 'integrate apply', input), input);
      const red = f.follow(first, 'integrate apply');
      expect(red.result.status).toBe('blocked');
      const swapped = { checks: unapproved, checkSelectionReason: 'x' };
      refused(f.follow(first, 'integrate apply', swapped), swapped);
      expect(f.calls()).toHaveLength(1);
      expect([f.source(), existsSync(marker)]).toEqual(['base\n', false]);
    },
    TIMEOUT_MS,
  );

  it(
    'applies a run approved without tests, and names an edit of the user that is in the way',
    () => {
      const f = fixture('codex');
      const prepared = f.prepare({ checks: [] });
      const first = f.follow(prepared, 'dispatch');
      writeFileSync(join(f.root, 'source.txt'), 'my own edit\n');
      const late = f.follow(first, 'integrate apply');
      const reviewed = f.follow(late, 'integrate review');
      for (const { next } of [late, reviewed]) {
        expect(next).toMatch(/user's checkout .*source\.txt/su);
        expect(next).not.toContain('delegate resume');
      }
      expect(f.source()).toBe('my own edit\n');
      f.git('checkout', '--', 'source.txt');
      const applied = f.follow(f.follow(reviewed, 'integrate review'), 'integrate apply');
      expect(applied.result.status).toBe('completed');
      expect(f.source()).toBe('implemented\n');
      expect(applied.next).not.toContain('Run the approved tests');
    },
    TIMEOUT_MS,
  );

  it(
    'names the next command after a kill during setup',
    () => {
      const f = fixture('codex');
      const prepared = f.prepare({
        preparation: [
          nodeCheck(
            "const fs=require('fs');if(!fs.existsSync('setup-ran')){fs.writeFileSync('setup-ran','');process.kill(process.ppid,'SIGKILL')}",
          ),
        ],
      });
      const { runId } = prepared.result;
      expect(() => f.follow(prepared, 'dispatch')).toThrow();
      const status = f.delegate('status', { runId });
      expect(status.next).toContain('The agent has not started.');
      expect(status.next).not.toMatch(/presentation\.approval|delegate abandon/u);
      expect(status.next).toContain('delegate close');
      f.follow(status, 'dispatch');
      expect(f.calls()).toHaveLength(1);
    },
    TIMEOUT_MS,
  );
});
