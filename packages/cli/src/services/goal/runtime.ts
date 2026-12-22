import { execFileSync, type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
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

const PATH_RULE =
  'use a path relative to the checkout, with only letters, digits, dots, dashes and underscores in each name';
export const goalPath = z
  .string()
  .regex(/^[\w.-]+(?:\/[\w.-]+)*$/u, PATH_RULE)
  .refine(
    (value) => value.split('/').every((part) => part !== '.' && part !== '..' && part !== '.git'),
    PATH_RULE,
  );
export const criterion = z.string().regex(/^AC-\d+$/u, 'use an id such as AC-001');
export const checkSchema = z.strictObject({
  argv: z.tuple([
    z.literal('python3'),
    goalPath.refine(
      (name) => name.endsWith('.py') && !name.startsWith('-'),
      'use a Python file name that ends in .py',
    ),
  ]),
  cases: z.record(
    criterion,
    z
      .string()
      .regex(
        /^test_\w+$/u,
        'use the test method name alone, starting with test_, without the class name',
      ),
  ),
});
const manifestSchema = z.strictObject({
  spec: goalPath,
  plan: goalPath,
  task: goalPath,
  scope: z.array(goalPath).min(1),
  criteria: z.array(criterion).min(1),
  checks: z.array(checkSchema).min(1),
});
export const snapshotSchema = z.strictObject({
  head: z.string(),
  index: z.string(),
  files: z.record(goalPath, z.strictObject({ digest: z.string(), mode: z.number() })),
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

export type Snapshot = z.infer<typeof snapshotSchema>;
export type Manifest = z.infer<typeof manifestSchema>;
type GoalState = z.infer<typeof stateSchema>;
export type GoalHost = GoalState['host'];

export function hash(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function git(root: string, ...args: string[]): Buffer {
  return execFileSync('git', args, { cwd: root, timeout: 5000, maxBuffer: 2 ** 22 });
}

export function snapshot(root: string): Snapshot {
  const paths = git(root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z')
    .toString()
    .split('\0')
    .filter(Boolean);
  const files: Snapshot['files'] = Object.create(null);
  for (const name of [...new Set(paths)].sort()) {
    goalPath.parse(name);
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

export function equal(a: unknown, b: unknown): boolean {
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

export interface CheckSpec {
  argv: readonly [string, string];
  cases: Record<string, string>;
  sealed?: boolean;
}

export interface SealedInputs {
  directory: string;
  digests: Record<string, string>;
}

export interface CheckReceipt {
  check: string;
  status: number | null;
  tests: Record<string, string>;
}

export interface CheckRun {
  failures: string[];
  details: string[];
  receipts: CheckReceipt[];
  /** Python's full names of the tests with a result, by check label. */
  names: Record<string, string[]>;
}

export interface CheckOptions {
  /** Paths the check process may not read. */
  denyRead?: readonly string[];
  /** Report an unusable receipt from a normal exit as a failure instead of throwing. */
  tolerant?: boolean;
  /** Tests that must have a result, by check label. */
  required?: Readonly<Record<string, readonly string[]>>;
}

export const SEALED_DIRECTORY = '.planr-goal-sealed';
const FEEDBACK_LINES = 40;
const CHECK_SECONDS = 30;

// Python runs isolated (no script folder, no PYTHON* variables), then the check's folder and the
// checkout are appended after the standard library, so a patch cannot replace unittest or os.
// Results name the test only: a docstring would split a result line, or imitate one.
const BOOTSTRAP = [
  'import os, runpy, sys, unittest',
  'unittest.TextTestResult.getDescription = lambda self, test: str(test)',
  'script = sys.argv[1]',
  'sys.argv = sys.argv[1:]',
  'sys.path.extend([os.path.dirname(os.path.abspath(script)), os.getcwd()])',
  "runpy.run_path(script, run_name='__main__')",
].join('\n');
const STARTUP_MODULES = ['sitecustomize', 'usercustomize'];
let stdlib: Set<string> | null = null;

function standardModules(): Set<string> {
  stdlib ??= new Set([
    ...z
      .array(z.string())
      .parse(
        JSON.parse(
          execFileSync('python3', [
            '-I',
            '-c',
            'import json, sys; print(json.dumps(sorted(sys.stdlib_module_names)))',
          ]).toString(),
        ),
      ),
    ...STARTUP_MODULES,
  ]);
  return stdlib;
}

/** Changed files that would shadow a standard-library module from a check's import folders. */
export function shadowingFiles(changed: readonly string[], checks: readonly CheckSpec[]): string[] {
  const roots = new Set([
    '',
    ...checks
      .filter((check) => !check.sealed && check.argv[1].includes('/'))
      .map(({ argv }) => `${dirname(argv[1])}/`),
  ]);
  const modules = standardModules();
  const found: string[] = [];
  for (const name of changed) {
    for (const root of roots) {
      if (!name.startsWith(root)) continue;
      const rest = name.slice(root.length);
      const first = rest.split('/')[0];
      const module =
        rest === `${first}/__init__.py`
          ? first
          : !rest.includes('/') && first.endsWith('.py')
            ? first.slice(0, -3)
            : null;
      if (module && modules.has(module)) {
        found.push(
          `${name} shadows the Python standard library module ${module}; checks always import the standard library, so give it another name`,
        );
      }
    }
  }
  return found;
}

/** Raised when a check cannot produce a usable unittest receipt. */
export class GoalCheckError extends Error {
  constructor(
    message: string,
    readonly sealed: boolean,
  ) {
    super(message);
  }
}

/** Names a check in messages, receipts and the frozen goal. */
export function checkLabel({ argv, sealed }: CheckSpec): string {
  return sealed ? `held-out ${argv[1]}` : argv.join(' ');
}

/** Test names for a message; held-out tests that no criterion maps are counted, not named. */
function shownTests({ cases, sealed }: CheckSpec, tests: string[]): string {
  const mapped = new Set(Object.values(cases));
  const named = tests.filter((test) => !sealed || mapped.has(test));
  const hidden = tests.length - named.length;
  const count = hidden ? [`${hidden} test${hidden > 1 ? 's' : ''} that no criterion names`] : [];
  return [...named, ...count].join(', ');
}

/** Why a check run has no usable receipt, without the check's text, output or unmapped held-out names. */
function receiptProblem(
  item: CheckSpec,
  run: SpawnSyncReturns<string>,
  named: ReadonlyMap<string, string>,
  ran: number | null,
): string {
  if ((run.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT') {
    return `it did not finish within ${CHECK_SECONDS} seconds`;
  }
  if (run.error || run.signal) return 'its process was stopped before it finished';
  if (!ran) {
    return run.status === 1
      ? 'it stopped before any test ran, for example on an import error'
      : 'it ran no tests; end the file with unittest.main(verbosity=2)';
  }
  const raised = [...named].filter(([, value]) => value === 'ERROR').map(([test]) => test);
  if (raised.length) {
    return `${shownTests(item, raised)} raised an exception instead of failing an assertion`;
  }
  if (named.size !== ran) {
    return `only ${named.size} of ${ran} tests gave a readable result; end the file with unittest.main(verbosity=2), do not use subTest, give each test its own name, skip no test, and write nothing to stderr while a test runs, Python warnings included`;
  }
  return `it exited with status ${run.status}`;
}

const LOST =
  'had a result at prepare and has none now (for example it was skipped, removed or failed inside subTest)';

/** A failure for each required test without a result; a held-out check gets one that names no test. */
function lostTests(item: CheckSpec, names: string[], required: readonly string[] = []): string[] {
  const lost = required.filter((name) => !names.includes(name));
  if (item.sealed) return lost.length ? [`${checkLabel(item)}: a test ${LOST}`] : [];
  return lost.map((name) => `${checkLabel(item)}: ${name} ${LOST}`);
}

/** The failures at Stop of a run without a complete receipt. */
function incompleteFailures(
  item: CheckSpec,
  named: ReadonlyMap<string, string>,
  lost: string[],
): string[] {
  const failed = Object.entries(item.cases).filter(([, test]) => named.get(test) !== 'ok');
  const raised = [...named.values()].includes('ERROR');
  if (!item.sealed) {
    return [
      ...failed.map(([id, test]) => `${id} ${test}`),
      ...lost,
      ...(raised || !lost.length ? [`${checkLabel(item)} raised an error`] : []),
    ];
  }
  if (lost.length) return [...failed.map(([id, test]) => `${id} held-out ${test}`), ...lost];
  if (failed.length) return failed.map(([id]) => `${id} held-out check did not run`);
  return [`${checkLabel(item)} did not run`];
}

function checkReceipt(
  item: CheckSpec,
  copy: string,
  scratch: string,
  profile: string,
  baseline: boolean,
  { tolerant = false, required }: CheckOptions,
): CheckRun {
  const { argv, cases, sealed } = item;
  const failures: string[] = [];
  const script = sealed ? join(SEALED_DIRECTORY, argv[1]) : argv[1];
  const run = spawnSync(
    '/usr/bin/sandbox-exec',
    ['-p', profile, argv[0], '-I', '-B', '-c', BOOTSTRAP, script],
    {
      cwd: copy,
      env: { PATH: process.env.PATH, HOME: scratch, TMPDIR: scratch, LANG: 'C', TZ: 'UTC' },
      encoding: 'utf8',
      timeout: CHECK_SECONDS * 1000,
      maxBuffer: 2 ** 20,
    },
  );
  const results = [
    ...(run.stderr ?? '').matchAll(/^((test_\w+) \([^)]+\)) \.\.\. (ok|FAIL|ERROR)$/gmu),
  ];
  const named = new Map(results.map((match) => [match[2], match[3]]));
  const fullNames = [...new Map(results.map((match) => [match[2], match[1]])).values()];
  const names = { [checkLabel(item)]: fullNames };
  const receipt = { check: checkLabel(item), status: run.status, tests: Object.fromEntries(named) };
  const tail = () =>
    `${argv.join(' ')}:\n${(run.stderr ?? '').trimEnd().split('\n').slice(-FEEDBACK_LINES).join('\n')}`;
  const ran = /Ran (\d+) tests?/u.exec(run.stderr ?? '')?.[1];
  const lost = lostTests(item, fullNames, required?.[checkLabel(item)]);
  const incomplete =
    !named.size || named.size !== Number(ran) || ![0, 1].includes(run.status ?? -1);
  if (tolerant && !baseline && !run.error && !run.signal) {
    if (incomplete || [...named.values()].includes('ERROR')) {
      return {
        failures: incompleteFailures(item, named, ran ? lost : []),
        details: sealed ? [] : [tail()],
        receipts: [receipt],
        names,
      };
    }
  }
  if (run.error || run.signal || incomplete || [...named.values()].includes('ERROR')) {
    throw new GoalCheckError(
      `Goal check did not produce a complete unittest receipt: ${checkLabel(item)}: ${receiptProblem(item, run, named, ran ? Number(ran) : null)}`,
      Boolean(sealed),
    );
  }
  const disagrees = (run.status === 0) !== [...named.values()].every((value) => value === 'ok');
  if (disagrees && (baseline || !tolerant)) {
    throw new GoalCheckError(
      `Goal check exit disagrees with the unittest receipt: ${checkLabel(item)}`,
      Boolean(sealed),
    );
  }
  const mappedTests = new Set(Object.values(cases));
  const unmapped = [...named].filter(([test, value]) => value === 'FAIL' && !mappedTests.has(test));
  if (baseline && unmapped.length) {
    const many = unmapped.length > 1;
    const tests = sealed
      ? `${unmapped.length} test${many ? 's' : ''}`
      : unmapped.map(([test]) => test).join(', ');
    throw new GoalCheckError(
      `Goal baseline regression failed: ${checkLabel(item)}: ${tests} ${many ? 'fail' : 'fails'} on the unchanged code but no criterion names ${many ? 'them' : 'it'}`,
      Boolean(sealed),
    );
  }
  for (const [id, test] of Object.entries(cases)) {
    const expected = baseline ? 'FAIL' : 'ok';
    if (named.get(test) === expected) continue;
    const absent = baseline && !named.has(test) ? ' (the file has no test with that name)' : '';
    failures.push(`${id} ${sealed ? 'held-out ' : ''}${test}${absent}`);
  }
  failures.push(...lost);
  if (disagrees) {
    failures.push(
      `${checkLabel(item)} exited with status ${run.status}, which disagrees with the results it printed`,
    );
  } else if (
    !baseline &&
    run.status !== 0 &&
    Object.values(cases).every((test) => named.get(test) === 'ok')
  ) {
    failures.push(checkLabel(item));
  }
  const details = !baseline && !sealed && failures.length ? [tail()] : [];
  return { failures, details, receipts: [receipt], names };
}

/** Runs checks against a read-only copy of the candidate under macOS sandbox restrictions. */
export function runIsolatedChecks(
  root: string,
  checks: readonly CheckSpec[],
  candidate: Snapshot,
  baseline: boolean,
  sealed?: SealedInputs,
  options: CheckOptions = {},
): CheckRun {
  if (process.platform !== 'darwin') throw new Error('Local Goal checks require macOS isolation');
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'openplanr-goal-')));
  const copy = join(directory, 'checkout');
  const scratch = join(directory, 'scratch');
  try {
    mkdirSync(copy);
    mkdirSync(scratch);
    for (const [name, file] of Object.entries(candidate.files)) {
      const bytes = readFileSync(join(root, name));
      if (hash(bytes) !== file.digest)
        throw new Error(`Goal candidate changed while copying ${name}`);
      const target = join(copy, name);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, bytes, { mode: file.mode, flag: 'wx' });
    }
    const sealedBytes = Object.entries(sealed?.digests ?? {}).map(([name, digest]) => {
      const bytes = readFileSync(join(sealed?.directory ?? '', name));
      if (hash(bytes) !== digest) throw new Error(`Goal held-out check changed: ${name}`);
      return [name, bytes] as const;
    });
    const denied = (options.denyRead ?? [])
      .filter((path) => existsSync(path))
      .map((path) => realpathSync(path))
      .map((path) => ` (deny file-read* (subpath ${JSON.stringify(path)}))`)
      .join('');
    const profile = `(version 1) (allow default) (deny network*)${denied} (deny file-write* (require-not (subpath ${JSON.stringify(scratch)})))`;
    const run = (item: CheckSpec) => checkReceipt(item, copy, scratch, profile, baseline, options);
    const runs = checks.filter((item) => !item.sealed).map(run);
    if (sealed) {
      mkdirSync(join(copy, SEALED_DIRECTORY));
      for (const [name, bytes] of sealedBytes) {
        writeFileSync(join(copy, SEALED_DIRECTORY, name), bytes, { mode: 0o444, flag: 'wx' });
      }
    }
    runs.push(...checks.filter((item) => item.sealed).map(run));
    if (!equal(snapshot(root), candidate)) throw new Error('Goal candidate changed during checks');
    return {
      failures: runs.flatMap((item) => item.failures),
      details: runs.flatMap((item) => item.details),
      receipts: runs.flatMap((item) => item.receipts),
      names: Object.assign({}, ...runs.map((item) => item.names)),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function isolatedChecks(state: GoalState, candidate: Snapshot, baseline: boolean): string[] {
  return runIsolatedChecks(state.root, state.manifest.checks, candidate, baseline).failures;
}

export function statePath(root: string, input: string): string {
  const parent = realpathSync(dirname(resolve(input)));
  const absolute = join(parent, input.split(sep).at(-1) ?? '');
  const rel = relative(root, absolute);
  if (rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))) {
    throw new Error('Goal state must be kept outside the worker checkout');
  }
  return absolute;
}

export async function assertCoverage(root: string, manifest: Manifest): Promise<void> {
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
