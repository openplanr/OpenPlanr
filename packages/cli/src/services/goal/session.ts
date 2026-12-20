import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { discoverShipChecks } from '../ship-checks/discover.js';
import {
  assertCoverage,
  equal,
  GoalCheckError,
  git,
  hash,
  runIsolatedChecks,
  type Snapshot,
  snapshot,
} from './runtime.js';
import {
  activeMarker,
  finishGoal,
  goalDirectory,
  newSessionState,
  readSessionState,
  type SessionManifest,
  type SessionState,
  sessionManifestSchema,
  withSessionState,
  writeSessionState,
} from './session-store.js';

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
const CHECKS_AGENT = 'goal-checks';
const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Grep', 'Glob']);
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const MANIFEST = 'manifest.json';
const FINISHED_TASKS = new Set(['completed', 'failed', 'killed', 'stopped', 'cancelled']);
const BLOCKED_LINE = /(?:^|\n)[*_`]*APP_BLOCKED\b/u;

const eventSchema = z.looseObject({
  hook_event_name: z.string(),
  session_id: z.string(),
  cwd: z.string(),
  last_assistant_message: z.string().nullish(),
  background_tasks: z
    .array(z.looseObject({ id: z.string(), status: z.string().optional() }))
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

/** Creates the session's goal directory outside the checkout and arms the hook gate. */
export function startGoal({ cwd, session, home }: Location & { cwd: string }) {
  const root = realpathSync(cwd);
  if (git(root, 'rev-parse', '--show-toplevel').toString().trim() !== root) {
    throw new Error('Start Goal at the Git checkout root');
  }
  mkdirSync(join(home, 'active'), { recursive: true, mode: 0o700 });
  const resolvedHome = realpathSync(home);
  if (inside(root, resolvedHome)) throw new Error('Goal state must be kept outside the checkout');
  const directory = goalDirectory(resolvedHome, session);
  if (existsSync(directory)) {
    const previous = readSessionState(directory);
    if (previous.phase === 'armed' || previous.phase === 'suspended') {
      throw new Error(`Session ${session} already has an active goal; cancel it first`);
    }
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

function coverage(manifest: SessionManifest): void {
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

function sealedDigests(directory: string, manifest: SessionManifest): Record<string, string> {
  const digests: Record<string, string> = {};
  for (const { argv, sealed } of manifest.checks) {
    if (!sealed) continue;
    const name = argv[1];
    const file = join(directory, name);
    if (name.includes('/') || !existsSync(file) || !lstatSync(file).isFile()) {
      throw new Error(`Held-out check must be a file in the sealed directory: ${name}`);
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
    const manifest = sessionManifestSchema.parse(
      input ?? JSON.parse(readFileSync(join(directory, MANIFEST), 'utf8')),
    );
    const fail = (reason: string): never => {
      finishGoal(home, state, 'prepare_failed', reason);
      save();
      throw new Error(`Goal prepare failed: ${reason}`);
    };
    const retry = (reason: string): never => {
      if (state.sealedRetryUsed) return fail(reason);
      state.sealedRetryUsed = true;
      save();
      throw new Error(
        `Goal prepare needs a corrected held-out check: ${reason}. Rewrite it once with goal-checks, then prepare again.`,
      );
    };
    const root = state.root;
    try {
      coverage(manifest);
    } catch (error) {
      fail((error as Error).message);
    }
    if (
      git(root, 'status', '--porcelain', '--', ...manifest.scope)
        .toString()
        .trim()
    ) {
      fail('a scope file changed before prepare');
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
    const sealed = sealedDigests(sealedDirectory(home, session), manifest);
    let failures: string[] = [];
    try {
      failures = runIsolatedChecks(root, manifest.checks, baseline, true, {
        directory: sealedDirectory(home, session),
        digests: sealed,
      }).failures;
    } catch (error) {
      if (error instanceof GoalCheckError && error.sealed) retry(error.message);
      fail((error as Error).message);
    }
    if (failures.length) {
      const reason = `acceptance already passes before any change: ${failures.join(', ')}`;
      if (failures.every((failure) => failure.includes(' held-out '))) retry(reason);
      fail(reason);
    }
    Object.assign(state, {
      phase: 'armed',
      manifest,
      baseline,
      protected: protectedFiles,
      sealed,
    });
    save();
    return {
      session,
      failFirst: manifest.criteria.map(({ id }) => id),
      handoff: handoff(manifest),
    };
  });
}

function armedInputs(state: SessionState): { manifest: SessionManifest; baseline: Snapshot } {
  if (!state.manifest || !state.baseline) {
    throw new Error(
      `Goal for session ${state.session} is ${state.phase} without a frozen manifest`,
    );
  }
  return { manifest: state.manifest, baseline: state.baseline };
}

function drift(state: SessionState, candidate: Snapshot): string[] {
  const { baseline } = armedInputs(state);
  const failures: string[] = [];
  if (candidate.head !== baseline.head || candidate.index !== baseline.index) {
    failures.push('Restore HEAD and the index; do not commit or stage during a goal');
  }
  for (const name of state.protected) {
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
  return Object.keys(state.sealed).length
    ? ` Held-out checks: ${sealedDirectory(home, state.session)}.`
    : '';
}

function terminal(home: string, state: SessionState, message: string): GoalHookOutput {
  return { systemMessage: `${message}${sealedNote(home, state)}` };
}

function retryOrEnd(
  home: string,
  state: SessionState,
  candidate: string,
  failures: string[],
  details: string[],
  waiting = false,
): GoalHookOutput {
  state.attempts.push({ candidate, passed: false, failures, ...(waiting ? { waiting } : {}) });
  const used = state.attempts.filter(({ passed }) => !passed).length;
  const budget = state.manifest?.budget?.attempts ?? DEFAULT_ATTEMPTS;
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

async function onStop(home: string, state: SessionState, event: GoalEvent, save: () => void) {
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
    finishGoal(home, state, 'blocked', message.slice(0, 2000));
    return terminal(home, state, 'Goal blocked by the worker.');
  }
  const { manifest, baseline } = armedInputs(state);
  const candidate = snapshot(state.root);
  const id = digest(candidate);
  const drifted = drift(state, candidate);
  if (drifted.length) return retryOrEnd(home, state, id, drifted, []);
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
  const sealed = { directory: sealedDirectory(home, state.session), digests: state.sealed };
  state.verifying = new Date().toISOString();
  save();
  const first = runIsolatedChecks(state.root, manifest.checks, candidate, false, sealed);
  state.verifying = null;
  if (first.failures.length) return retryOrEnd(home, state, id, first.failures, first.details);
  const running = (event.background_tasks ?? []).filter(
    (task) => !FINISHED_TASKS.has(String(task.status ?? '')),
  );
  if (running.length) {
    return retryOrEnd(
      home,
      state,
      id,
      [
        `Stop the background tasks still running (${running.map((task) => task.id).join(', ')}) with TaskStop, then finish again; the goal closes only when nothing else can change the patch.`,
      ],
      [],
      true,
    );
  }
  const fresh = snapshot(state.root);
  if (!equal(fresh, candidate)) {
    return retryOrEnd(home, state, id, ['The patch changed after verification'], []);
  }
  state.verifying = new Date().toISOString();
  save();
  const second = runIsolatedChecks(state.root, manifest.checks, fresh, false, sealed);
  state.verifying = null;
  if (second.failures.length) return retryOrEnd(home, state, id, second.failures, second.details);
  state.attempts.push({ candidate: id, passed: true, failures: [] });
  const changed = changedFiles(baseline, fresh);
  const outside = changed.filter((name) => !manifest.scope.includes(name));
  const newChecks = await newShipChecks(state.root, manifest);
  finishGoal(home, state, 'closed', 'Checks passed twice on the exact final patch', {
    candidate: id,
    changed,
    outsideScope: outside,
    newShipChecks: newChecks,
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

function decide(permissionDecision: 'allow' | 'deny', reason: string): GoalHookOutput {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision,
      permissionDecisionReason: reason,
    },
  };
}

const SEALED_ONLY = 'The goal directory holds the held-out checks; leave it to goal-checks.';

/** Parses `<cli> goal <verb> --session <id>` when `<cli>` is exactly the plugin's own CLI. */
function goalCommand(command: string, cli: string | undefined) {
  const programs = cli ? [`"${cli}"`, ...(/^[\w./-]+$/u.test(cli) ? [cli] : [])] : ['openplanr'];
  for (const program of programs) {
    const prefix = `${program} goal `;
    if (!command.startsWith(prefix)) continue;
    const match = /^(start|prepare|status|cancel) --session ([0-9a-f-]{36})$/u.exec(
      command.slice(prefix.length),
    );
    if (match) return { verb: match[1], session: match[2] };
  }
  return null;
}

function onPreToolUse(
  home: string,
  state: SessionState,
  event: GoalEvent,
  cli: string | undefined,
): GoalHookOutput {
  const tool = event.tool_name ?? '';
  const input = event.tool_input ?? {};
  const checksAgent =
    event.agent_type === CHECKS_AGENT || event.agent_type?.endsWith(`:${CHECKS_AGENT}`);
  const goalDir = goalDirectory(home, state.session);
  const armed = state.phase === 'armed' || state.phase === 'suspended';
  if (tool === 'Bash') {
    const command = String(input.command ?? '').trim();
    const goal = goalCommand(command, cli);
    if (goal && goal.session === state.session && !event.agent_type) {
      const verb = goal.verb;
      if (verb === 'status' || verb === 'cancel' || (!armed && verb === 'prepare')) {
        return decide('allow', `Planr goal ${verb} for this session`);
      }
    }
    if (armed && !checksAgent) {
      return decide(
        'deny',
        'Shell commands are off while a Planr goal is armed; the Stop hook runs the checks. Edit the files in scope, then finish your turn.',
      );
    }
    if (command.includes(goalDir) || command.includes(home)) return decide('deny', SEALED_ONLY);
    return {};
  }
  if (!FILE_TOOLS.has(tool)) return {};
  const paths = ['file_path', 'path', 'notebook_path']
    .map((key) => input[key])
    .filter((value): value is string => typeof value === 'string')
    .map((value) => resolve(event.cwd, value));
  const sealedDir = sealedDirectory(home, state.session);
  if (!armed && tool === 'Write' && paths.length === 1) {
    const [file] = paths;
    if (checksAgent && inside(sealedDir, file) && file !== sealedDir) {
      return decide('allow', 'goal-checks writes the held-out checks');
    }
    if (!event.agent_type && file === join(goalDir, MANIFEST)) {
      return decide('allow', 'Planr goal manifest for this session');
    }
  }
  if (paths.some((file) => inside(home, file)) && !(checksAgent && !armed)) {
    return decide('deny', SEALED_ONLY);
  }
  if (armed && WRITE_TOOLS.has(tool)) {
    const hit = paths.find((file) =>
      state.protected.some((name) => join(state.root, name) === file),
    );
    if (hit)
      return decide('deny', `${hit} is a frozen goal check; reply APP_BLOCKED if it is wrong.`);
  }
  return {};
}

function suspend(state: SessionState, reason: string): GoalHookOutput {
  if (state.phase === 'armed' || state.phase === 'suspended') {
    state.phase = 'suspended';
    state.suspended = reason;
  }
  return {};
}

/** Handles a Claude Code hook event for the session's goal; other sessions are inert. */
export async function handleGoalHook(
  input: unknown,
  { home, cli }: { home: string; cli?: string },
): Promise<GoalHookOutput> {
  const event = eventSchema.parse(input);
  if (!z.uuid().safeParse(event.session_id).success) return {};
  if (!existsSync(join(home, event.session_id, 'state.json'))) return {};
  const directory = goalDirectory(home, event.session_id);
  if (event.hook_event_name === 'PreToolUse') {
    const state = readSessionState(directory);
    if (state.phase === 'terminal' || realpathSync(event.cwd) !== state.root) return {};
    return onPreToolUse(realpathSync(home), state, event, cli);
  }
  return withSessionState(directory, async (state, save) => {
    if (state.phase === 'terminal' || realpathSync(event.cwd) !== state.root) return {};
    let output: GoalHookOutput = {};
    switch (event.hook_event_name) {
      case 'Stop':
        try {
          output = await onStop(home, state, event, save);
        } catch (error) {
          finishGoal(home, state, 'error', (error as Error).message);
          output = terminal(home, state, `Goal ended with an error: ${(error as Error).message}`);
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
  });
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
  const state = readSessionState(goalDirectory(home, session));
  const closed = state.result?.status === 'closed' ? state.result.evidence.candidate : null;
  const current = snapshot(state.root);
  const checks =
    verify && state.manifest
      ? runIsolatedChecks(state.root, state.manifest.checks, current, false, {
          directory: sealedDirectory(home, session),
          digests: state.sealed,
        }).failures
      : null;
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
