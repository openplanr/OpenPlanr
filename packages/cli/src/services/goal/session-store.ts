import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { checkSchema, criterion, goalPath, snapshotSchema } from './runtime.js';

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
  phase: z.enum(['started', 'armed', 'suspended', 'terminal']),
  suspended: z.string().nullable(),
  manifest: sessionManifestSchema.nullable(),
  baseline: snapshotSchema.nullable(),
  protected: z.array(z.string()),
  sealed: z.record(z.string(), z.string()),
  sealedRetryUsed: z.boolean(),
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
    phase: 'started',
    suspended: null,
    manifest: null,
    baseline: null,
    protected: [],
    sealed: {},
    sealedRetryUsed: false,
    attempts: [],
    verifying: null,
    result: null,
  };
}

export function writeSessionState(directory: string, state: SessionState): void {
  const next = join(directory, 'state.json.next');
  writeFileSync(next, JSON.stringify(state), { mode: 0o600 });
  renameSync(next, join(directory, 'state.json'));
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

function acquire(lock: string): void {
  const deadline = Date.now() + 10_000;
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
    if (Date.now() > deadline) throw new Error(`Goal state is locked by process ${owner}: ${lock}`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  }
}

/** Runs `action` with the session's state under its lock; `save` persists the current state. */
export async function withSessionState<T>(
  directory: string,
  action: (state: SessionState, save: () => void) => T | Promise<T>,
): Promise<T> {
  const lock = join(directory, 'lock');
  acquire(lock);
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
