import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { discoverShipChecks } from '../ship-checks/discover.js';

const path = z
  .string()
  .regex(/^[\w.-]+(?:\/[\w.-]+)*$/u)
  .refine((value) =>
    value.split('/').every((part) => part !== '.' && part !== '..' && part !== '.git'),
  );
const criterion = z.string().regex(/^AC-\d+$/u);
const check = z.strictObject({
  argv: z.tuple([
    z.literal('python3'),
    path.refine((name) => name.endsWith('.py') && !name.startsWith('-')),
  ]),
  cases: z.record(criterion, z.string().regex(/^test_\w+$/u)),
});
const manifestSchema = z.strictObject({
  spec: path,
  plan: path,
  task: path,
  scope: z.array(path).min(1),
  criteria: z.array(criterion).min(1),
  checks: z.array(check).min(1),
});
const snapshotSchema = z.strictObject({
  head: z.string(),
  index: z.string(),
  files: z.record(path, z.strictObject({ digest: z.string(), mode: z.number() })),
});
const receiptSchema = z.strictObject({
  snapshot: snapshotSchema,
  passed: z.boolean(),
  failures: z.array(z.string()),
  blocked: z.boolean(),
});
const stateSchema = z.strictObject({
  root: z.string(),
  host: z.enum(['claude', 'codex']).default('claude'),
  session: z.uuid().nullable(),
  manifest: manifestSchema,
  baseline: snapshotSchema,
  stop: receiptSchema.nullable(),
  closed: z.boolean(),
});

type Snapshot = z.infer<typeof snapshotSchema>;
type Manifest = z.infer<typeof manifestSchema>;
type GoalState = z.infer<typeof stateSchema>;
export type GoalHost = GoalState['host'];

function hash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function git(root: string, ...args: string[]): Buffer {
  return execFileSync('git', args, { cwd: root, timeout: 5000, maxBuffer: 2 ** 22 });
}

function snapshot(root: string): Snapshot {
  const paths = git(root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z')
    .toString()
    .split('\0')
    .filter(Boolean);
  const files: Snapshot['files'] = Object.create(null);
  for (const name of [...new Set(paths)].sort()) {
    path.parse(name);
    const absolute = join(root, name);
    const info = lstatSync(absolute, { throwIfNoEntry: false });
    if (!info) continue;
    if (!info.isFile() || realpathSync(absolute) !== absolute || info.size > 2 ** 22) {
      throw new Error(`Expected a regular file of at most 4 MiB in the checkout: ${name}`);
    }
    files[name] = { digest: hash(readFileSync(absolute)), mode: info.mode & 0o777 };
  }
  return {
    head: git(root, 'rev-parse', 'HEAD').toString().trim(),
    index: hash(git(root, 'ls-files', '--stage', '-z')),
    files,
  };
}

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function assertScope(state: GoalState, candidate: Snapshot): void {
  if (candidate.head !== state.baseline.head || candidate.index !== state.baseline.index) {
    throw new Error('Goal checkout HEAD or index changed');
  }
  for (const name of new Set([
    ...Object.keys(state.baseline.files),
    ...Object.keys(candidate.files),
  ])) {
    if (
      !state.manifest.scope.includes(name) &&
      !equal(state.baseline.files[name], candidate.files[name])
    ) {
      throw new Error(`Protected or out-of-scope file changed: ${name}`);
    }
  }
}

function checkReceipt(
  { argv, cases }: Manifest['checks'][number],
  copy: string,
  scratch: string,
  profile: string,
  baseline: boolean,
): string[] {
  const failures: string[] = [];
  const run = spawnSync('/usr/bin/sandbox-exec', ['-p', profile, ...argv], {
    cwd: copy,
    env: {
      PATH: process.env.PATH,
      HOME: scratch,
      TMPDIR: scratch,
      PYTHONDONTWRITEBYTECODE: '1',
      LANG: 'C',
      TZ: 'UTC',
    },
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 2 ** 20,
  });
  const named = new Map(
    [...(run.stderr ?? '').matchAll(/^(test_\w+) \([^)]+\) \.\.\. (ok|FAIL|ERROR)$/gmu)].map(
      (match) => [match[1], match[2]],
    ),
  );
  if (
    run.error ||
    run.signal ||
    !named.size ||
    named.size !== Number(/Ran (\d+) tests?/u.exec(run.stderr ?? '')?.[1]) ||
    [...named.values()].includes('ERROR') ||
    ![0, 1].includes(run.status ?? -1)
  ) {
    throw new Error(`Goal check did not produce a complete unittest receipt: ${argv.join(' ')}`);
  }
  if ((run.status === 0) !== [...named.values()].every((value) => value === 'ok')) {
    throw new Error(`Goal check exit disagrees with the unittest receipt: ${argv.join(' ')}`);
  }
  const mappedTests = new Set(Object.values(cases));
  if (baseline && [...named].some(([test, value]) => value === 'FAIL' && !mappedTests.has(test))) {
    throw new Error(`Goal baseline regression failed: ${argv.join(' ')}`);
  }
  for (const [id, test] of Object.entries(cases)) {
    const expected = baseline ? 'FAIL' : 'ok';
    if (named.get(test) !== expected) failures.push(`${id} ${test}`);
  }
  if (
    !baseline &&
    run.status !== 0 &&
    Object.values(cases).every((test) => named.get(test) === 'ok')
  ) {
    failures.push(argv.join(' '));
  }
  return failures;
}

function isolatedChecks(state: GoalState, candidate: Snapshot, baseline: boolean): string[] {
  if (process.platform !== 'darwin') throw new Error('Local Goal checks require macOS isolation');
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'openplanr-goal-')));
  const copy = join(directory, 'checkout');
  const scratch = join(directory, 'scratch');
  try {
    mkdirSync(copy);
    mkdirSync(scratch);
    for (const [name, file] of Object.entries(candidate.files)) {
      const bytes = readFileSync(join(state.root, name));
      if (hash(bytes) !== file.digest)
        throw new Error(`Goal candidate changed while copying ${name}`);
      const target = join(copy, name);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes, { mode: file.mode, flag: 'wx' });
    }
    const profile = `(version 1) (allow default) (deny network*) (deny file-write* (require-not (subpath ${JSON.stringify(scratch)})))`;
    const failures = state.manifest.checks.flatMap((item) =>
      checkReceipt(item, copy, scratch, profile, baseline),
    );
    if (!equal(snapshot(state.root), candidate))
      throw new Error('Goal candidate changed during checks');
    return failures;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function statePath(root: string, input: string): string {
  const parent = realpathSync(dirname(resolve(input)));
  const absolute = join(parent, input.split(sep).at(-1) ?? '');
  const rel = relative(root, absolute);
  if (rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))) {
    throw new Error('Goal state must be kept outside the worker checkout');
  }
  return absolute;
}

async function assertCoverage(root: string, manifest: Manifest): Promise<void> {
  const discovery = await discoverShipChecks({
    projectDir: root,
    task: manifest.task,
    tier: 'story',
    base: 'HEAD',
  });
  if (!discovery.complete) throw new Error('Ship check discovery is incomplete');
  const mapped = new Set<string>();
  for (const { argv, cases } of manifest.checks) {
    const approved = discovery.checks.find(
      (row) =>
        row.cwd === '.' &&
        row.command === argv.join(' ') &&
        Object.keys(cases).every((id) => row.acceptanceIds.includes(id)),
    );
    if (!approved)
      throw new Error(`Goal command is missing from Ship discovery: ${argv.join(' ')}`);
    for (const id of Object.keys(cases)) {
      if (mapped.has(id)) throw new Error(`Goal criterion is mapped more than once: ${id}`);
      mapped.add(id);
    }
  }
  const declared = [manifest.spec, manifest.plan, manifest.task].flatMap(
    (name) => readFileSync(join(root, name), 'utf8').match(/\bAC-\d+\b/gu) ?? [],
  );
  const required = new Set([...manifest.criteria, ...declared, ...discovery.acceptance]);
  if (mapped.size !== required.size || [...required].some((id) => !mapped.has(id))) {
    throw new Error('Goal requires an approved check for every declared criterion');
  }
}

export async function prepareGoal(
  cwd: string,
  manifestPath: string,
  output: string,
  session?: string,
  host: GoalHost = 'claude',
) {
  if (host === 'claude' && !session)
    throw new Error('Claude Goal requires the worker session UUID');
  if (host === 'codex' && session !== undefined) {
    throw new Error('Codex Goal binds its session from the startup hook');
  }
  const root = realpathSync(cwd);
  if (git(root, 'rev-parse', '--show-toplevel').toString().trim() !== root) {
    throw new Error('Start Goal at the Git checkout root');
  }
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(manifestPath, 'utf8')));
  const baseline = snapshot(root);
  const protectedFiles = [
    manifest.spec,
    manifest.plan,
    manifest.task,
    ...manifest.checks.map(({ argv }) => argv[1]),
  ];
  if (protectedFiles.some((name) => !baseline.files[name] || manifest.scope.includes(name))) {
    throw new Error('Goal inputs must exist in the frozen checkout and remain read-only');
  }
  const state = stateSchema.parse({
    root,
    host,
    session: session ?? null,
    manifest,
    baseline,
    stop: null,
    closed: false,
  });
  const file = statePath(root, output);
  await assertCoverage(root, manifest);
  const failures = isolatedChecks(state, baseline, true);
  if (failures.length) throw new Error(`Goal fail-first proof is missing: ${failures.join(', ')}`);
  writeFileSync(file, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
  return {
    session: state.session,
    state: file,
    failFirst: [...manifest.criteria],
    handoff: `Read ${manifest.spec} and ${manifest.plan}. Implement the approved plan. Edit only ${manifest.scope.join(', ')}. Leave checks to Stop. Submit APP_READY or APP_BLOCKED with evidence.`,
  };
}

function withState<T>(input: string, run: (state: GoalState, save: () => void) => T): T {
  const file = resolve(input);
  const info = lstatSync(file);
  if (realpathSync(file) !== file || !info.isFile() || (info.mode & 0o077) !== 0) {
    throw new Error('Goal state must be a private regular file in operator custody');
  }
  const lock = `${file}.lock`;
  mkdirSync(lock, { mode: 0o700 });
  try {
    const state = stateSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    if (statePath(state.root, file) !== file)
      throw new Error('Goal state must be in operator custody');
    if (state.closed) throw new Error('Goal is already closed');
    return run(state, () => {
      const next = join(lock, 'state.json');
      writeFileSync(next, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
      renameSync(next, file);
    });
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

export function bindGoal(input: string, event: unknown) {
  const startup = z
    .object({
      hook_event_name: z.literal('SessionStart'),
      source: z.literal('startup'),
      session_id: z.uuid(),
      cwd: z.string(),
    })
    .parse(event);
  return withState(input, (state, save) => {
    if (
      state.host !== 'codex' ||
      state.session !== null ||
      realpathSync(startup.cwd) !== state.root
    ) {
      return {};
    }
    if (!equal(snapshot(state.root), state.baseline)) {
      throw new Error('Goal checkout changed before Codex session binding');
    }
    state.session = startup.session_id;
    save();
    return {};
  });
}

export function stopGoal(input: string, event: unknown) {
  const stop = z
    .object({
      hook_event_name: z.literal('Stop'),
      session_id: z.uuid(),
      cwd: z.string(),
      last_assistant_message: z.string().nullish(),
    })
    .parse(event);
  return withState(input, (state, save) => {
    if (stop.session_id !== state.session || realpathSync(stop.cwd) !== state.root) return {};
    const candidate = snapshot(state.root);
    assertScope(state, candidate);
    const blocked = /(?:^|\n)[*_\x60]*APP_BLOCKED\b/u.test(stop.last_assistant_message ?? '');
    if (blocked) {
      state.stop = { snapshot: candidate, passed: false, failures: [], blocked: true };
      save();
      return {};
    }
    if (state.stop && !state.stop.passed && equal(state.stop.snapshot, candidate)) return {};
    const failures = isolatedChecks(state, candidate, false);
    state.stop = { snapshot: candidate, passed: failures.length === 0, failures, blocked: false };
    save();
    return failures.length
      ? { decision: 'block', reason: `Goal checks failed: ${failures.join(', ')}` }
      : {};
  });
}

export function closeGoal(input: string) {
  return withState(input, (state, save) => {
    const candidate = snapshot(state.root);
    assertScope(state, candidate);
    if (!state.stop?.passed || !equal(state.stop.snapshot, candidate)) {
      throw new Error('Goal close requires a passing Stop receipt for the exact final patch');
    }
    const failures = isolatedChecks(state, candidate, false);
    if (failures.length) throw new Error(`Goal close verification failed: ${failures.join(', ')}`);
    state.closed = true;
    save();
    return {
      status: 'pass',
      session: state.session,
      candidate: hash(Buffer.from(JSON.stringify(candidate))),
    };
  });
}
