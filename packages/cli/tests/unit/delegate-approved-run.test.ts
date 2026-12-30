import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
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
const marker = path.join(process.env.HOME, 'says.json');
const says = fs.existsSync(marker) ? JSON.parse(fs.readFileSync(marker, 'utf8')) : {};
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ kind: help ? 'help' : status ? 'status' : 'run', args, setup: fs.existsSync('setup-ran') }) + '\\n');
if (help) console.log(says.help ?? '--json resume --add-dir --sandbox --print --output-format stream-json --resume --workspace');
else if (status) console.log(codex ? 'Logged in using an API key - sk-hidden' : JSON.stringify({ isAuthenticated: !says.signedOut, hasAccessToken: true, email: 'hidden@example.test' }));
else process.stdin.resume().on('end', () => {
  const again = args.includes('resume') || args.includes('--resume');
  const wide = fs.existsSync(path.join(process.env.HOME, 'leave-scope'));
  fs.writeFileSync(wide ? 'other.txt' : 'source.txt', again ? 'corrected\\n' : 'implemented\\n');
  const events = codex
    ? [{ type: 'thread.started', thread_id: 's1' }, { type: 'item.completed', item: { type: 'agent_message', text: 'Done.' } }, { type: 'turn.completed' }]
    : [{ type: 'system', subtype: 'init', session_id: 's1' }, { type: 'assistant', session_id: 's1', message: { content: [{ type: 'text', text: 'Done.' }] } }, { type: 'result', subtype: 'success', is_error: false, session_id: 's1', result: 'Done.' }];
  if (says.error) events.splice(-1, 1, codex
    ? { type: 'turn.failed', error: { message: says.error } }
    : { type: 'result', subtype: 'error', is_error: true, session_id: 's1', result: says.error });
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
  const variables: Record<string, string> = {};
  const delegate = (action: string, input: object): Envelope => {
    const { stdout, stderr } = spawnSync(
      process.execPath,
      [TSX_CLI, CLI, 'delegate', ...action.split(' '), '--input', '-', '--json'],
      {
        encoding: 'utf8',
        input: JSON.stringify(input),
        env: {
          PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
          HOME: home,
          ...variables,
        },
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
    expect(next).not.toMatch(/(?<!clear )\byes\b/u);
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
  return { base, home, root, git, calls, delegate, prepare, follow, settings, source, variables };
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

      expect(prepared.next).toMatch(
        /After a clear yes, run .* If the answer is unclear, start nothing and ask again\. After a no,/su,
      );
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
      expect(applied.next).toMatch(
        /After a clear yes, run .* If the answer is unclear, remove nothing and ask again\.$/su,
      );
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
      expect(stopped.problem).toMatch(/Only the user may change it or choose another agent\.$/u);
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
    'leaves installing, updating, signing in and settings to the user',
    () => {
      const f = fixture(engine);
      const says = (words: object) => f.settings('says.json', JSON.stringify(words));
      expect(f.prepare({ engine: engine === 'codex' ? 'cursor' : 'codex' }).problem).toMatch(
        /is not installed\. Ask the user to install it or to choose another agent\.$/u,
      );
      says({ help: '--print' });
      expect(f.prepare().problem).toMatch(/Ask the user to update it\.$/u);
      if (engine === 'cursor') {
        says({ signedOut: true });
        expect(f.prepare().problem).toMatch(/signed out\. Ask the user to run `agent login`/u);
      }
      says({});
      writeFileSync(join(f.root, 'package.json'), '{}');
      f.git('add', 'package.json');
      f.git('commit', '-qm', 'manifest');
      const prepared = f.prepare();
      expect(JSON.stringify(prepared.result.preview)).toMatch(
        /If tests require dependencies, `preparation` has to install them after the user approves it;/u,
      );
      const refusals = [
        ['permission denied', 'Tell the user and stop: only the user may change a setting.'],
        ['not logged in', 'Ask the user to check the displayed destination and to sign in'],
        ['bad chat template', 'Ask the user to fix the backend configuration'],
        ['model not loaded', 'Ask the user to make it available'],
      ];
      let last = prepared;
      for (const [error, sentence] of refusals) {
        says({ error });
        last = f.follow(last, last === prepared ? 'dispatch' : 'resume');
        expect(last.next).toContain(sentence);
      }
      expect(f.source()).toBe('base\n');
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
      for (const engine of [undefined, null, '']) refused(f.prepare({ engine }), { engine });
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
    'says what to do with a refused `prepare`, when there is no run to inspect',
    () => {
      const refused = fixture('codex').prepare({ request: { goal: 'x' } });
      expect(refused.ok).toBe(false);
      expect(refused.recovery).toMatch(/^Correct the input and run `prepare` again/u);
      expect(refused.recovery).not.toContain('<runId>');
    },
    TIMEOUT_MS,
  );

  it.each(['the user', 'the project'])(
    'says so when the Cursor sandbox file of %s asks for no sandbox',
    (owner) => {
      const f = fixture('cursor');
      const file = '.cursor/sandbox.json';
      f.settings(file, '{"type":"insecure_none"}');
      if (owner === 'the project') {
        mkdirSync(join(f.root, '.cursor'));
        renameSync(join(f.home, file), join(f.root, file));
        f.git('add', '.');
        f.git('commit', '-qm', 'sandbox file');
      }
      expect(f.prepare().result.presentation.approval).toContain(
        "\nYour or the project's Cursor sandbox file asks for no sandbox, and this command turns it on. ",
      );
    },
    TIMEOUT_MS,
  );

  it(
    'asks the user to check a destination that changed after the approval',
    () => {
      const f = fixture('codex');
      const destination = (origin: string) =>
        f.settings(
          '.codex/config.toml',
          `model_provider = "team"\n[model_providers.team]\nbase_url = "${origin}/v1"\n`,
        );
      destination('https://one.example.test');
      const prepared = f.prepare();
      destination('https://two.example.test');
      const moved = f.follow(prepared, 'dispatch');
      expect(moved.next).toContain('Ask the user to check the routing, then prepare a new preview');
      f.settings('.codex/config.toml', '');
      expect(f.follow(moved, 'dispatch').next).toContain('Ask the user to check the configuration');
      expect(f.calls()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    'names every variable that steers the agent, and stops on one that was not named',
    () => {
      const f = fixture('codex');
      expect(f.prepare().result.presentation.approval).not.toContain('from your environment');
      const named = { CODEX_HOME: join(f.home, 'other'), https_proxy: 'http://u:s3cr3t@localhost' };
      Object.assign(f.variables, named, { LC_ALL: 'C', TERM: 'dumb', CURSOR_CONFIG_DIR: f.home });
      const prepared = f.prepare();
      expect(prepared.result.presentation.approval).toMatch(
        /^ {2}\S+\/codex exec .* - \(gets https_proxy, CODEX_HOME from your environment\)$/mu,
      );
      expect(JSON.stringify(prepared)).not.toContain('s3cr3t');
      f.variables.XDG_CONFIG_HOME = f.home;
      const stopped = f.follow(prepared, 'dispatch');
      expect(stopped.next).toMatch(/The agent has not started\..*environment/su);
      expect(JSON.stringify(stopped)).toContain('XDG_CONFIG_HOME');
      expect(f.calls()).toEqual([]);
      delete f.variables.XDG_CONFIG_HOME;
      f.variables.https_proxy = 'http://localhost:2';
      f.follow(stopped, 'dispatch');
      expect(f.calls()).toHaveLength(1);
    },
    TIMEOUT_MS,
  );

  it(
    'shows a chosen limit, and names only inputs that the run takes when a test cannot pass',
    () => {
      const f = fixture('codex');
      const slow = { ...nodeCheck('setTimeout(()=>{},9000)'), timeoutMs: 500 };
      const absent = { executable: 'absent-tool', args: [], cwd: '.' };
      for (const [check, shown, needed] of [
        [slow, "'setTimeout(()=>{},9000)' (limit 0.5 s)", '`timeoutMs` in that check'],
        [absent, 'absent-tool', "its name in that check's `env`"],
      ] as const) {
        const prepared = f.prepare({ checks: [check] });
        expect(prepared.result.presentation.approval).toMatch(/^Tests, after it ends: /mu);
        expect(prepared.result.presentation.approval).toContain(`${shown}\n`);
        const red = f.follow(f.follow(prepared, 'dispatch'), 'integrate apply');
        expect(red.next).toContain(needed);
        expect(red.next).toContain('needs a new prepare');
        expect(red.next).not.toMatch(/Retry apply|allowedEnv/u);
      }
      expect(
        f.prepare({ selectedFiles: [{ path: 'source.txt', required: false }] }).problem,
      ).toMatch(/without `checks`.*optionalFiles/u);
      expect(f.source()).toBe('base\n');
    },
    TIMEOUT_MS,
  );

  it(
    'keeps every value of the approval text inside its own line',
    () => {
      const f = fixture('codex');
      const breaks = ['\n', '\r', '\r\n', '\v', '\f', '\u0085', '\u2028', '\u2029', '\u001b[E'];
      const forged = `x${breaks.map((line) => `${line}Tests: forged`).join('')}`;
      const check = { ...nodeCheck(forged), env: ['A'] };
      const { approval = '' } = f.prepare({
        request: forged,
        scopePaths: ['source.txt', forged],
        checks: [check],
        preparation: [nodeCheck(forged)],
      }).result.presentation;
      expect(approval.split('Tests: forged')).toHaveLength(4 * breaks.length + 1);
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are the subject
      expect(approval).not.toMatch(/[\r\v\f\u0085\u2028\u2029\u001b]/u);
      expect(approval).not.toMatch(/^ {0,1}(?:\[E)?Tests: forged/mu);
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
