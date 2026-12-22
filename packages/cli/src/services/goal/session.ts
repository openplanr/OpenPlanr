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
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { z } from 'zod';
import { discoverShipChecks } from '../ship-checks/discover.js';
import { guardTool, MANIFEST, protectedLinks, protectedRoots } from './guard.js';
import { ManifestFormatError, parseManifest } from './manifest.js';
import {
  assertCoverage,
  type CheckRun,
  equal,
  GoalCheckError,
  git,
  hash,
  runIsolatedChecks,
  type Snapshot,
  STOP_SECONDS,
  shadowingFiles,
  snapshot,
} from './runtime.js';
import {
  activeMarker,
  assertGoalCoverage,
  expireIdleGoals,
  type FrozenGoal,
  finishGoal,
  GoalLockedError,
  goalDirectory,
  newSessionState,
  readFrozen,
  readSessionState,
  type SessionManifest,
  type SessionState,
  touchActive,
  withSessionState,
  writeFrozen,
  writeSessionState,
} from './session-store.js';
import { shellsSince } from './shells.js';

export interface GoalHookOutput {
  decision?: 'block';
  reason?: string;
  systemMessage?: string;
  hookSpecificOutput?: {
    hookEventName: 'PreToolUse';
    permissionDecision: 'allow' | 'deny';
    permissionDecisionReason: string;
  };
}

interface Location {
  session: string;
  home: string;
}

const DEFAULT_ATTEMPTS = 6;
const WAIT_LIMIT = 3;
const FINISHED_TASKS = new Set(['completed', 'failed', 'killed', 'stopped', 'cancelled']);
const BLOCKED_LINE = /(?:^|\n)[*_`]*APP_BLOCKED\b/u;

const eventSchema = z.looseObject({
  hook_event_name: z.string(),
  session_id: z.string(),
  cwd: z.string(),
  transcript_path: z.string().optional(),
  last_assistant_message: z.string().nullish(),
  background_tasks: z
    .array(
      z.looseObject({ id: z.string(), type: z.string().optional(), status: z.string().optional() }),
    )
    .nullish(),
  tool_name: z.string().optional(),
  tool_input: z.record(z.string(), z.unknown()).optional(),
  agent_type: z.string().optional(),
  reason: z.string().optional(),
  error: z.string().optional(),
});
type GoalEvent = z.infer<typeof eventSchema>;

function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function digest(candidate: Snapshot): string {
  return hash(Buffer.from(JSON.stringify(candidate)));
}

function sealedDirectory(home: string, session: string): string {
  return join(goalDirectory(home, session), 'sealed');
}

function claudeProjects(): string {
  return join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
}

/** Creates the session's goal directory outside the checkout and arms the hook gate. */
export function startGoal({ cwd, session, home }: Location & { cwd: string }) {
  const root = realpathSync(cwd);
  if (git(root, 'rev-parse', '--show-toplevel').toString().trim() !== root) {
    throw new Error('Start Goal at the Git checkout root');
  }
  mkdirSync(join(home, 'active'), { recursive: true, mode: 0o700 });
  const resolvedHome = realpathSync(home);
  if (inside(root, resolvedHome)) throw new Error('Goal state must be kept outside the checkout');
  expireIdleGoals(resolvedHome);
  const directory = goalDirectory(resolvedHome, session);
  if (existsSync(directory)) {
    const previous = readSessionState(directory);
    if (previous.phase === 'armed' || previous.phase === 'suspended') {
      throw new Error(`Session ${session} already has an active goal; cancel it first`);
    }
    chmodSync(directory, 0o700);
    renameSync(directory, `${directory}.${Date.now()}`);
  }
  mkdirSync(join(directory, 'sealed'), { recursive: true, mode: 0o700 });
  writeSessionState(directory, newSessionState(session, root));
  writeFileSync(activeMarker(resolvedHome, session), root, { mode: 0o600 });
  return {
    goalDir: directory,
    sealedDir: join(directory, 'sealed'),
    manifest: join(directory, MANIFEST),
    root,
  };
}

function sealedDigests(directory: string, manifest: SessionManifest): Record<string, string> {
  const digests: Record<string, string> = {};
  for (const { argv, sealed } of manifest.checks) {
    if (!sealed) continue;
    const name = argv[1];
    const file = join(directory, name);
    if (name.includes('/') || !existsSync(file) || !lstatSync(file).isFile()) {
      throw new GoalCheckError(
        `Held-out check must be a file in the sealed directory: ${name}`,
        true,
      );
    }
    digests[name] = hash(readFileSync(file));
  }
  return digests;
}

function handoff(manifest: SessionManifest): string {
  return [
    `Goal armed: ${manifest.goal}`,
    `Edit only ${manifest.scope.join(', ')}. Do not run tests or shell commands; the Stop hook runs the frozen checks when you finish and returns any failure.`,
    'End your turn with APP_READY and a short summary, or APP_BLOCKED and the concrete reason.',
  ].join('\n');
}

/** Freezes the goal's checks after proving that acceptance fails and regressions pass. */
export async function prepareSessionGoal({
  session,
  home,
  manifest: input,
}: Location & { manifest?: unknown }) {
  const directory = goalDirectory(home, session);
  return withSessionState(directory, async (state, save) => {
    if (state.phase !== 'started') throw new Error(`Goal for session ${session} is ${state.phase}`);
    const fail = (reason: string): never => {
      finishGoal(home, state, 'prepare_failed', reason);
      save();
      throw new Error(`Goal prepare failed: ${reason}`);
    };
    const retry = (reason: string): never => {
      if (state.sealedRetryUsed) return fail(reason);
      state.sealedRetryUsed = true;
      save();
      // goal-checks cannot read the sealed directory, so it writes the corrected check afresh.
      const sealedDir = sealedDirectory(home, session);
      for (const name of readdirSync(sealedDir)) rmSync(join(sealedDir, name), { recursive: true });
      throw new Error(
        `Goal prepare needs a corrected held-out check: ${reason}. Rewrite it once with goal-checks, then prepare again.`,
      );
    };
    const rewrite = (problems: string): never => {
      if (state.manifestRetryUsed) return fail(`the manifest is badly formatted:\n${problems}`);
      state.manifestRetryUsed = true;
      save();
      throw new Error(
        `Goal prepare needs a corrected manifest. Write the whole of manifest.json again with the Write tool, then prepare again. Only one correction is allowed.\n${problems}`,
      );
    };
    const manifest = ((): SessionManifest => {
      try {
        const parsed = parseManifest(
          input === undefined
            ? { text: readFileSync(join(directory, MANIFEST), 'utf8') }
            : { value: input },
        );
        assertGoalCoverage(parsed);
        return parsed;
      } catch (error) {
        if (error instanceof ManifestFormatError) return rewrite(error.message);
        return fail((error as Error).message);
      }
    })();
    const root = state.root;
    if (
      git(root, 'status', '--porcelain', '--', ...manifest.scope)
        .toString()
        .trim()
    ) {
      fail('a scope file changed before prepare');
    }
    const links = (() => {
      try {
        return protectedLinks(root, [home, claudeProjects()]);
      } catch (error) {
        return fail(`the symbolic link scan failed: ${(error as Error).message}`);
      }
    })();
    if (links.length) {
      fail(`symbolic links in the checkout reach the goal or session folders: ${links.join(', ')}`);
    }
    const baseline = snapshot(root);
    const visible = manifest.checks.filter((check) => !check.sealed).map(({ argv }) => argv[1]);
    const protectedFiles = [
      ...visible,
      ...[manifest.spec, manifest.plan, manifest.task].filter((name) => name !== undefined),
    ];
    for (const name of protectedFiles) {
      if (!baseline.files[name] || manifest.scope.includes(name)) {
        fail(`protected input must exist and stay outside the write scope: ${name}`);
      }
    }
    if (manifest.spec && manifest.plan && manifest.task) {
      try {
        await assertCoverage(root, {
          spec: manifest.spec,
          plan: manifest.plan,
          task: manifest.task,
          scope: manifest.scope,
          criteria: manifest.criteria.map(({ id }) => id),
          checks: manifest.checks.filter((check) => !check.sealed),
        });
      } catch (error) {
        fail((error as Error).message);
      }
    }
    const sealedDir = sealedDirectory(home, session);
    let sealed: Record<string, string> = {};
    let failures: string[] = [];
    let tests: FrozenGoal['tests'] = {};
    let seconds = 0;
    try {
      sealed = sealedDigests(sealedDir, manifest);
      const begun = Date.now();
      const run = runIsolatedChecks(
        root,
        manifest.checks,
        baseline,
        true,
        { directory: sealedDir, digests: sealed },
        { denyRead: [home, claudeProjects()], refuseSkips: true },
      );
      seconds = Math.ceil((Date.now() - begun) / 1000);
      failures = run.failures;
      tests = run.names;
    } catch (error) {
      if (error instanceof GoalCheckError && error.sealed) retry(error.message);
      fail((error as Error).message);
    }
    if (failures.length) {
      const reason = `acceptance already passes before any change: ${failures.join(', ')}`;
      if (failures.every((failure) => failure.includes(' held-out '))) retry(reason);
      fail(reason);
    }
    for (const name of Object.keys(sealed)) chmodSync(join(sealedDir, name), 0o400);
    const frozen: FrozenGoal = { manifest, baseline, protected: protectedFiles, sealed, tests };
    Object.assign(state, {
      phase: 'armed',
      frozen: writeFrozen(directory, frozen),
      protected: protectedFiles,
    });
    save();
    return {
      session,
      failFirst: manifest.criteria.map(({ id }) => id),
      handoff: handoff(manifest),
      ...(2 * seconds > STOP_SECONDS
        ? {
            notice: `The checks took ${seconds} seconds. A goal closes only when two runs fit in ${STOP_SECONDS} seconds, so a correct patch may not close.`,
          }
        : {}),
    };
  });
}

function drift(frozen: FrozenGoal, candidate: Snapshot): string[] {
  const { baseline } = frozen;
  const failures: string[] = [];
  if (candidate.head !== baseline.head || candidate.index !== baseline.index) {
    failures.push('Restore HEAD and the index; do not commit or stage during a goal');
  }
  for (const name of frozen.protected) {
    if (!equal(baseline.files[name], candidate.files[name])) {
      failures.push(`Restore protected file ${name}`);
    }
  }
  return failures;
}

function changedFiles(baseline: Snapshot, candidate: Snapshot): string[] {
  return [...new Set([...Object.keys(baseline.files), ...Object.keys(candidate.files)])]
    .filter((name) => !equal(baseline.files[name], candidate.files[name]))
    .sort();
}

async function newShipChecks(root: string, manifest: SessionManifest): Promise<string[] | string> {
  try {
    const discovery = await discoverShipChecks({ projectDir: root, base: 'HEAD' });
    const frozen = new Set(manifest.checks.map(({ argv }) => argv.join(' ')));
    return discovery.checks.map(({ command }) => command).filter((command) => !frozen.has(command));
  } catch (error) {
    return `Ship discovery failed: ${(error as Error).message}`;
  }
}

function sealedNote(home: string, state: SessionState): string {
  return state.frozen ? ` Held-out checks: ${sealedDirectory(home, state.session)}.` : '';
}

function terminal(home: string, state: SessionState, message: string): GoalHookOutput {
  return { systemMessage: `${message}${sealedNote(home, state)}` };
}

function retryOrEnd(
  home: string,
  state: SessionState,
  budget: number,
  candidate: string,
  failures: string[],
  details: string[],
): GoalHookOutput {
  state.attempts.push({ candidate, passed: false, failures });
  const used = state.attempts.filter(({ passed, waiting }) => !passed && !waiting).length;
  if (used >= budget) {
    finishGoal(home, state, 'budget_exhausted', `${used} failed attempts`, {
      attempts: state.attempts,
    });
    return terminal(home, state, `Goal ended: budget exhausted after ${used} failed attempts.`);
  }
  return {
    decision: 'block',
    reason: [
      `Goal checks failed (attempt ${used} of ${budget}):`,
      ...failures.map((failure) => `- ${failure}`),
      ...details,
      'Fix the patch and finish again, or reply APP_BLOCKED with the reason. The user can stop this goal with /planr:goal cancel.',
    ].join('\n'),
  };
}

function waitOrStall(
  home: string,
  state: SessionState,
  candidate: string,
  running: string[],
  shells: boolean,
): GoalHookOutput {
  const trailing = [...state.attempts].reverse();
  const end = trailing.findIndex((attempt) => !attempt.waiting || attempt.candidate !== candidate);
  const waits = end === -1 ? trailing.length : end;
  if (waits >= WAIT_LIMIT) {
    finishGoal(home, state, 'stalled', 'background tasks never finished', {
      candidate,
      tasks: running,
    });
    return terminal(home, state, 'Goal stalled: background tasks never finished.');
  }
  const failures = [`background tasks still running: ${running.join(', ')}`];
  state.attempts.push({ candidate, passed: false, failures, waiting: true });
  return {
    decision: 'block',
    reason: [
      `Waiting for background tasks (wait ${waits + 1} of ${WAIT_LIMIT}); the checks passed.`,
      `Stop the background tasks still running (${running.join(', ')}) with TaskStop, then finish again; the goal closes only when nothing else can change the patch.`,
      ...(shells
        ? [
            'A shell that runs during a goal prevents its close: once it has run, the goal ends stalled.',
          ]
        : []),
    ].join('\n'),
  };
}

function blockedEvidence(root: string): Record<string, unknown> {
  try {
    return { candidate: digest(snapshot(root)) };
  } catch (error) {
    return { candidateError: (error as Error).message };
  }
}

async function onStop(
  home: string,
  state: SessionState,
  event: GoalEvent,
  save: () => void,
  deadline: number,
): Promise<GoalHookOutput> {
  if (state.phase === 'started') return {};
  state.phase = 'armed';
  state.suspended = null;
  if (state.verifying) {
    finishGoal(
      home,
      state,
      'error',
      'A previous verification did not finish; its hook was cancelled or timed out',
    );
    return terminal(
      home,
      state,
      'Goal ended with an error: a previous verification did not finish.',
    );
  }
  const message = event.last_assistant_message ?? '';
  if (BLOCKED_LINE.test(message)) {
    finishGoal(home, state, 'blocked', message.slice(0, 2000), blockedEvidence(state.root));
    return terminal(home, state, 'Goal blocked by the worker.');
  }
  const frozen = readFrozen(goalDirectory(home, state.session), state);
  const { manifest, baseline } = frozen;
  const budget = manifest.budget?.attempts ?? DEFAULT_ATTEMPTS;
  const candidate = snapshot(state.root);
  const id = digest(candidate);
  const drifted = drift(frozen, candidate);
  if (drifted.length) return retryOrEnd(home, state, budget, id, drifted, []);
  const trailing = state.attempts.filter((attempt) => !attempt.waiting).reverse();
  const repeats = trailing.findIndex((attempt) => attempt.passed || attempt.candidate !== id);
  if ((repeats === -1 ? trailing.length : repeats) >= 2) {
    const failures = trailing[0]?.failures ?? [];
    finishGoal(home, state, 'stalled', 'Third failing Stop on an unchanged candidate', {
      candidate: id,
      failures,
    });
    return terminal(
      home,
      state,
      'Goal stalled: the patch did not change across three failing checks.',
    );
  }
  const shadows = shadowingFiles(changedFiles(baseline, candidate), manifest.checks);
  if (shadows.length) return retryOrEnd(home, state, budget, id, shadows, []);
  const run = (current: Snapshot): CheckRun => {
    state.verifying = new Date().toISOString();
    save();
    const result = runIsolatedChecks(
      state.root,
      manifest.checks,
      current,
      false,
      { directory: sealedDirectory(home, state.session), digests: frozen.sealed },
      {
        denyRead: protectedRoots(home, event.transcript_path),
        tolerant: true,
        required: frozen.tests,
        deadline,
      },
    );
    state.verifying = null;
    return result;
  };
  const first = run(candidate);
  if (first.failures.length) {
    return retryOrEnd(home, state, budget, id, first.failures, first.details);
  }
  const running = (event.background_tasks ?? []).filter(
    (task) => !FINISHED_TASKS.has(String(task.status ?? '')),
  );
  const runningShells = running.filter((task) => task.type !== 'subagent').map((task) => task.id);
  state.shells = [...new Set([...state.shells, ...runningShells])];
  if (running.length) {
    return waitOrStall(
      home,
      state,
      id,
      running.map((task) => task.id),
      runningShells.length > 0,
    );
  }
  if (!event.transcript_path) {
    throw new Error('The Stop input has no transcript, so background shells cannot be checked');
  }
  const shells = shellsSince(event.transcript_path, state.startedAt, state.shells);
  if (shells.length) {
    const reason = `background shell ${shells.join(', ')} ran during the goal; its effect on the patch cannot be ruled out`;
    finishGoal(home, state, 'stalled', reason, { candidate: id, shells });
    return terminal(home, state, `Goal stalled: ${reason}.`);
  }
  const fresh = snapshot(state.root);
  if (!equal(fresh, candidate)) {
    return retryOrEnd(home, state, budget, id, ['The patch changed after verification'], []);
  }
  const second = run(fresh);
  if (second.failures.length) {
    return retryOrEnd(home, state, budget, id, second.failures, second.details);
  }
  state.attempts.push({ candidate: id, passed: true, failures: [] });
  const changed = changedFiles(baseline, fresh);
  const outside = changed.filter((name) => !manifest.scope.includes(name));
  const newChecks = await newShipChecks(state.root, manifest);
  finishGoal(home, state, 'closed', 'Checks passed twice on the exact final patch', {
    candidate: id,
    changed,
    outsideScope: outside,
    newShipChecks: newChecks,
    runs: [first.receipts, second.receipts],
  });
  const report = [
    `Goal closed: all checks passed twice on the exact final patch (${id.slice(0, 12)}).`,
    `Changed: ${changed.join(', ') || 'none'}${outside.length ? `; outside scope: ${outside.join(', ')}` : ''}.`,
    typeof newChecks === 'string'
      ? newChecks
      : newChecks.length
        ? `Ship discovery found checks outside this goal (not run): ${newChecks.join('; ')}.`
        : '',
  ];
  return terminal(home, state, report.filter(Boolean).join(' '));
}

function suspend(state: SessionState, reason: string): GoalHookOutput {
  if (state.phase === 'armed' || state.phase === 'suspended') {
    state.phase = 'suspended';
    state.suspended = reason;
  }
  return {};
}

function guardFailure(error: unknown): GoalHookOutput {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `The Planr goal guard failed, so the tool is denied: ${(error as Error).message}`,
    },
  };
}

function isToolEvent(input: unknown): boolean {
  return (
    typeof input === 'object' &&
    input !== null &&
    'hook_event_name' in input &&
    input.hook_event_name === 'PreToolUse'
  );
}

/**
 * Handles a Claude Code hook event for the session's goal, whatever the event's cwd.
 * The checks of a Stop end by `deadline`, so the host does not cancel the hook during a run.
 */
export async function handleGoalHook(
  input: unknown,
  {
    home: given,
    cli,
    deadline = Date.now() + STOP_SECONDS * 1000,
  }: { home: string; cli?: string; deadline?: number },
): Promise<GoalHookOutput> {
  const parsed = eventSchema.safeParse(input);
  if (!parsed.success) {
    if (isToolEvent(input)) return guardFailure(parsed.error);
    throw parsed.error;
  }
  const event = parsed.data;
  if (!z.uuid().safeParse(event.session_id).success) return {};
  if (!existsSync(join(given, event.session_id, 'state.json'))) return {};
  if (event.hook_event_name === 'PreToolUse') {
    try {
      const home = realpathSync(given);
      const directory = goalDirectory(home, event.session_id);
      touchActive(home, event.session_id);
      expireIdleGoals(home);
      const state = readSessionState(directory);
      if (state.phase === 'terminal') return {};
      return guardTool(home, state, event, cli);
    } catch (error) {
      return guardFailure(error);
    }
  }
  const home = realpathSync(given);
  const directory = goalDirectory(home, event.session_id);
  touchActive(home, event.session_id);
  expireIdleGoals(home);
  const ending = event.hook_event_name === 'SessionEnd';
  try {
    return await withSessionState(
      directory,
      async (state, save) => {
        if (state.phase === 'terminal') return {};
        let output: GoalHookOutput = {};
        switch (event.hook_event_name) {
          case 'Stop':
            try {
              output = await onStop(home, state, event, save, deadline);
            } catch (error) {
              finishGoal(home, state, 'error', (error as Error).message);
              output = terminal(
                home,
                state,
                `Goal ended with an error: ${(error as Error).message}`,
              );
            }
            break;
          case 'StopFailure':
            output = suspend(state, `StopFailure: ${event.error ?? 'unknown'}`);
            break;
          case 'Interrupt':
            output = suspend(state, 'Interrupt');
            break;
          case 'SessionEnd':
            if (event.reason === 'clear' || event.reason === 'logout') {
              finishGoal(home, state, 'cancelled', `SessionEnd ${event.reason}`);
            } else {
              output = suspend(state, event.reason ?? 'SessionEnd');
            }
            break;
          default:
            return {};
        }
        save();
        return output;
      },
      ending ? 1000 : undefined,
    );
  } catch (error) {
    if (ending && error instanceof GoalLockedError) return {};
    throw error;
  }
}

export async function cancelSessionGoal({ session, home }: Location) {
  return withSessionState(goalDirectory(home, session), (state, save) => {
    if (state.phase === 'terminal') throw new Error(`Goal for session ${session} already ended`);
    const result = finishGoal(home, state, 'cancelled', 'Cancelled with /planr:goal cancel');
    save();
    return result;
  });
}

export function goalStatus({ session, home, verify = false }: Location & { verify?: boolean }) {
  if (existsSync(home)) expireIdleGoals(realpathSync(home));
  const directory = goalDirectory(home, session);
  const state = readSessionState(directory);
  const closed = state.result?.status === 'closed' ? state.result.evidence.candidate : null;
  const current = snapshot(state.root);
  let checks: string[] | null = null;
  if (verify && state.frozen) {
    const frozen = readFrozen(directory, state);
    checks = runIsolatedChecks(
      state.root,
      frozen.manifest.checks,
      current,
      false,
      { directory: sealedDirectory(home, session), digests: frozen.sealed },
      { denyRead: [home, claudeProjects()], tolerant: true, required: frozen.tests },
    ).failures;
  }
  return {
    session,
    phase: state.phase,
    suspended: state.suspended,
    result: state.result,
    attempts: state.attempts.length,
    sealedDir: sealedDirectory(home, session),
    matchesClosedCandidate: closed === null ? null : digest(current) === closed,
    ...(checks === null ? {} : { verified: { passed: checks.length === 0, failures: checks } }),
  };
}
