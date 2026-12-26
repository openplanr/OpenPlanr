import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import { checkLabel, checkSchema, criterion, goalPath, hash, snapshotSchema } from './runtime.js';

export const RESULT_STATUSES = [
  'closed',
  'blocked',
  'stalled',
  'budget_exhausted',
  'prepare_failed',
  'cancelled',
  'error',
] as const;
export type GoalResultStatus = (typeof RESULT_STATUSES)[number];

const sessionCheckSchema = checkSchema.extend({ sealed: z.boolean().optional() });

export const sessionManifestSchema = z.strictObject({
  goal: z.string().min(1).max(2000),
  criteria: z.array(z.strictObject({ id: criterion, text: z.string().min(1).max(500) })).min(1),
  scope: z.array(goalPath).min(1),
  checks: z.array(sessionCheckSchema).min(1).max(3),
  budget: z.strictObject({ attempts: z.number().int().min(1).max(20) }).optional(),
  spec: goalPath.optional(),
  plan: goalPath.optional(),
  task: goalPath.optional(),
});
export type SessionManifest = z.infer<typeof sessionManifestSchema>;

const resultSchema = z.strictObject({
  status: z.enum(RESULT_STATUSES),
  reason: z.string(),
  at: z.string(),
  evidence: z.record(z.string(), z.unknown()),
});

const sessionStateSchema = z.strictObject({
  version: z.literal(1),
  session: z.uuid(),
  root: z.string(),
  startedAt: z.string(),
  phase: z.enum(['started', 'armed', 'suspended', 'terminal']),
  suspended: z.string().nullable(),
  frozen: z.string().nullable(),
  protected: z.array(z.string()),
  sealedRetryUsed: z.boolean(),
  manifestRetryUsed: z.boolean().default(false),
  shells: z.array(z.string()),
  attempts: z.array(
    z.strictObject({
      candidate: z.string(),
      passed: z.boolean(),
      failures: z.array(z.string()),
      waiting: z.boolean().optional(),
    }),
  ),
  verifying: z.string().nullable(),
  result: resultSchema.nullable(),
});
export type SessionState = z.infer<typeof sessionStateSchema>;
export type GoalResult = z.infer<typeof resultSchema>;

const frozenSchema = z.strictObject({
  manifest: sessionManifestSchema,
  baseline: snapshotSchema,
  protected: z.array(z.string()),
  sealed: z.record(z.string(), z.string()),
  tests: z.record(z.string(), z.array(z.string())),
});
export type FrozenGoal = z.infer<typeof frozenSchema>;

const FROZEN = 'frozen.json';
const IDLE_MS = 24 * 3600 * 1000;

/** Requires a visible and a held-out case for every criterion, and only declared criteria. */
export function assertGoalCoverage(manifest: SessionManifest): void {
  const ids = new Set(manifest.criteria.map(({ id }) => id));
  for (const check of manifest.checks) {
    for (const id of Object.keys(check.cases)) {
      if (!ids.has(id)) throw new Error(`Goal check maps an undeclared criterion: ${id}`);
    }
  }
  for (const id of ids) {
    const mapped = (sealed: boolean) =>
      manifest.checks.some((check) => Boolean(check.sealed) === sealed && id in check.cases);
    if (!mapped(false)) throw new Error(`${id} needs a visible acceptance case`);
    if (!mapped(true)) throw new Error(`${id} needs a held-out case`);
  }
}

/** Writes the read-only frozen inputs and returns their digest. */
export function writeFrozen(directory: string, frozen: FrozenGoal): string {
  const bytes = Buffer.from(JSON.stringify(frozenSchema.parse(frozen)));
  writeFileSync(join(directory, FROZEN), bytes, { mode: 0o400, flag: 'wx' });
  return hash(bytes);
}

/** Reads the frozen inputs, refusing any that differ from what prepare wrote. */
export function readFrozen(directory: string, state: SessionState): FrozenGoal {
  const file = join(directory, FROZEN);
  const info = lstatSync(file, { throwIfNoEntry: false });
  const bytes = info?.isFile() ? readFileSync(file) : null;
  if (!bytes || (info?.mode ?? 0) & 0o377 || hash(bytes) !== state.frozen) {
    throw new Error(`frozen goal inputs changed: ${file}`);
  }
  const stored: unknown = JSON.parse(bytes.toString('utf8'));
  if (typeof stored === 'object' && stored !== null && !('tests' in stored)) {
    throw new Error('this goal was prepared by an earlier version; start a new goal');
  }
  const frozen = frozenSchema.parse(stored);
  assertGoalCoverage(frozen.manifest);
  const sealed = frozen.manifest.checks.filter((check) => check.sealed);
  if (!sealed.length || sealed.some(({ argv }) => !frozen.sealed[argv[1]])) {
    throw new Error(`frozen goal inputs changed: every held-out check needs a digest`);
  }
  if (frozen.manifest.checks.some((check) => !frozen.tests[checkLabel(check)]?.length)) {
    throw new Error('frozen goal inputs changed: every check needs its test names');
  }
  return frozen;
}

export function defaultGoalHome(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPENPLANR_GOAL_HOME) return env.OPENPLANR_GOAL_HOME;
  return join(env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'openplanr', 'goals');
}

export function goalDirectory(home: string, session: string): string {
  return join(home, z.uuid().parse(session));
}

export function activeMarker(home: string, session: string): string {
  return join(home, 'active', session);
}

export function newSessionState(session: string, root: string): SessionState {
  return {
    version: 1,
    session,
    root,
    startedAt: new Date().toISOString(),
    phase: 'started',
    suspended: null,
    frozen: null,
    protected: [],
    sealedRetryUsed: false,
    manifestRetryUsed: false,
    shells: [],
    attempts: [],
    verifying: null,
    result: null,
  };
}

/** Writes the state; once prepared, the goal directory stays read-only between writes. */
export function writeSessionState(directory: string, state: SessionState): void {
  chmodSync(directory, 0o700);
  const next = join(directory, 'state.json.next');
  rmSync(next, { force: true });
  writeFileSync(next, JSON.stringify(state), { mode: 0o400 });
  renameSync(next, join(directory, 'state.json'));
  const mode = state.frozen ? 0o500 : 0o700;
  chmodSync(join(directory, 'sealed'), mode);
  chmodSync(directory, mode);
}

export function readSessionState(directory: string): SessionState {
  const file = join(directory, 'state.json');
  const info = lstatSync(file);
  if (!info.isFile() || realpathSync(file) !== file || (info.mode & 0o077) !== 0) {
    throw new Error(`Goal state must be a private regular file: ${file}`);
  }
  return sessionStateSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Raised when another live process holds the goal's state lock past the wait. */
export class GoalLockedError extends Error {
  constructor(owner: number, lock: string) {
    super(`Goal state is locked by process ${owner}: ${lock}`);
  }
}

function lockPath(directory: string): string {
  return join(dirname(directory), 'locks', basename(directory));
}

function acquire(lock: string, wait: number): void {
  mkdirSync(dirname(lock), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + wait;
  for (;;) {
    try {
      mkdirSync(lock, { mode: 0o700 });
      writeFileSync(join(lock, 'pid'), String(process.pid));
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const owner = Number(
      existsSync(join(lock, 'pid')) ? readFileSync(join(lock, 'pid'), 'utf8') : 0,
    );
    if (owner && !alive(owner)) {
      rmSync(lock, { recursive: true, force: true });
      continue;
    }
    if (Date.now() > deadline) throw new GoalLockedError(owner, lock);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
}

/** Runs `action` with the session's state under its lock; `save` persists the current state. */
export async function withSessionState<T>(
  directory: string,
  action: (state: SessionState, save: () => void) => T | Promise<T>,
  wait = 10_000,
): Promise<T> {
  const lock = lockPath(directory);
  acquire(lock, wait);
  try {
    const state = readSessionState(directory);
    return await action(state, () => writeSessionState(directory, state));
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

export function finishGoal(
  home: string,
  state: SessionState,
  status: GoalResultStatus,
  reason: string,
  evidence: Record<string, unknown> = {},
): GoalResult {
  state.phase = 'terminal';
  state.verifying = null;
  state.result = { status, reason, at: new Date().toISOString(), evidence };
  rmSync(activeMarker(home, state.session), { force: true });
  return state.result;
}

/** Marks the session's goal as active now, for the idle expiry. */
export function touchActive(home: string, session: string): void {
  const marker = activeMarker(home, session);
  if (existsSync(marker)) utimesSync(marker, new Date(), new Date());
}

/** Cancels started or armed goals whose session has had no hook event for 24 hours. */
export function expireIdleGoals(home: string, now = Date.now()): void {
  const active = join(home, 'active');
  if (!existsSync(active)) return;
  for (const session of readdirSync(active)) {
    if (now - statSync(join(active, session)).mtimeMs < IDLE_MS) continue;
    try {
      expire(home, goalDirectory(home, session));
    } catch (error) {
      process.stderr.write(`Could not expire idle goal ${session}: ${(error as Error).message}\n`);
    }
  }
}

function expire(home: string, directory: string): void {
  const idle = (state: SessionState) => state.phase === 'started' || state.phase === 'armed';
  if (!existsSync(join(directory, 'state.json')) || !idle(readSessionState(directory))) return;
  const lock = lockPath(directory);
  try {
    acquire(lock, 1000);
  } catch (error) {
    if (error instanceof GoalLockedError) return;
    throw error;
  }
  try {
    const state = readSessionState(directory);
    if (idle(state)) {
      finishGoal(home, state, 'cancelled', 'expired after 24 h without activity');
      writeSessionState(directory, state);
    }
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
