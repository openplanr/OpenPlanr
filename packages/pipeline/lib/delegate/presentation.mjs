const MAX_VISIBLE_PATHS = 12;

// Persisted totals cover finished attempts. A running attempt contributes its
// live wall time only to this read projection, never to the stored accumulator.
export function liveExecutionTiming(record, now = Date.now()) {
  const timing = record.executionTiming;
  if (!timing) return null;
  const started = Date.parse(timing.last?.startedAt);
  const active =
    ['running', 'resuming'].includes(record.status) &&
    timing.last?.status === 'running' &&
    !timing.last?.finishedAt &&
    Number.isFinite(started);
  const liveDurationMs = active ? Math.max(0, now - started) : 0;
  return {
    ...timing,
    durationMs: (Number.isFinite(timing.durationMs) ? timing.durationMs : 0) + liveDurationMs,
    ...(active ? { live: true, last: { ...timing.last, durationMs: liveDurationMs } } : {}),
  };
}

function taskLabel(selector) {
  return selector === undefined
    ? 'Task unavailable'
    : selector
      ? `Task ${selector}`
      : 'Direct request';
}

function visiblePaths(paths = []) {
  const selected = paths.slice(0, MAX_VISIBLE_PATHS);
  const remaining = paths.length - selected.length;
  return remaining
    ? `${selected.join(', ')} (+${remaining} more; inspect changedPaths)`
    : selected.join(', ');
}

function shellWord(value) {
  return /^[\w@%+=:,./-]+$/u.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

function commandText({ executable, args, cwd = '.', env = [], timeoutMs }) {
  const command = [executable, ...args].map(shellWord).join(' ');
  return `${command}${cwd === '.' ? '' : ` (in ${cwd})`}${env.length ? ` (gets ${env.join(', ')} from your environment)` : ''}${timeoutMs ? ` (limit ${timeoutMs / 1000} s)` : ''}`;
}

const commandList = (commands) => commands.map(commandText).join('; ') || 'none';

const SIGN_IN = Object.freeze({
  account: 'your account. Usage counts there.',
  'api-key': 'API key. This run is billed to it.',
  'signed-out': 'signed out. Sign in before you say yes.',
  'not-required': 'not needed for this destination.',
});

const ENGINE_APPROVAL = Object.freeze({
  codex: {
    name: 'Codex',
    provider: 'OpenAI',
    limits: `Its sandbox allows writes in the worktree, the --add-dir folder, temporary folders and the extra write folders in your or the project's Codex settings.
This replaces the sandbox setting in your or the project's Codex configuration. Neither asks for a stricter one. Settings managed by an organization were not checked.
Network is off unless your or the project's settings turn it on.
Commands that your or the project's Codex rules allow run outside the sandbox.`,
    read: "Codex's help, its sign-in state and your and the project's Codex settings",
  },
  cursor: {
    name: 'Cursor',
    provider: 'Cursor',
    limits: `Its sandbox allows writes in the worktree, the project's Git data, the --add-dir folder, temporary folders and the extra write folders in your or the project's sandbox file.
This replaces the sandbox setting in your or the project's Cursor configuration. Run Everything is off and neither sandbox file is read-only. Team settings were not checked.
Network is off for its commands, except where Cursor or the settings allow it.
Commands and file writes allowed in Cursor's or in Claude Code's settings, yours or the project's, are not held by the sandbox. Your yes confirms that no rule there allows every command or every file.
--trust accepts the worktree as a trusted folder.`,
    read: "Cursor's help, its sign-in state, and your and the project's approval and sandbox settings",
  },
});

/** The question a caller shows unchanged before a Codex or Cursor run starts. */
export function approvalText(input) {
  // No value can start a line of its own, also not through a terminal control character.
  const inLine = (_, v) => v?.replaceAll?.(/\r\n|[^\P{Cc}\t]|[\u2028\u2029]/gu, '\n  ') ?? v;
  const text = JSON.stringify(input);
  const { commands, capsule, custody, files, preview, command, agent } = JSON.parse(text, inLine);
  const { name, provider, limits, read } = ENGINE_APPROVAL[agent.profile.kind];
  const { destination, integrationScopePaths, inventory } = preview;
  const setup = commands.preparation.length > 0;
  const tests = commands.checks.length > 0;
  const outside = `Setup and tests run in the worktree as ordinary commands, outside ${name}'s sandbox. They can have side effects.\n`;
  const place =
    destination.class === 'native-managed'
      ? `${provider}, or wherever your ${name} settings send it`
      : destination.origin;
  return `${name} will do this task. It has not started.

Task: ${capsule.request ?? taskLabel(capsule.selector)}
May change: ${(integrationScopePaths ?? []).join(', ')}. If any other file changes, nothing is applied.
Setup, before ${name} starts: ${commandList(commands.preparation)}
${tests ? `Tests, after it ends: ${commandList(commands.checks)}` : 'Tests: none'}
${setup || tests ? outside : ''}Base commit: ${custody.initialHead.slice(0, 10)}. Uncommitted files copied and committed there without your Git hooks: ${files.copied.join(', ') || 'none'}${files.left.length ? `. Changed files in scope that are not copied: ${files.left.join(', ')}` : ''}
Files given to read: ${inventory.map(({ path }) => path).join(', ') || 'none'}
Worktree: ${custody.worktreePath}, branch ${custody.branch}
Model: ${agent.profile.argv[1] ?? `your ${name} default`}. Goes to: ${place}.
Sign-in: ${SIGN_IN[agent.identity?.state] ?? 'not recognized. This run may count on your account or be billed to an API key.'}
Command, run in the worktree with the task as input:
  ${commandText({ ...command, env: agent.environment })}

It edits files and runs commands without asking you, and can read files outside the worktree.
${limits}
${agent.executionPolicy.extensions}
The worktree keeps its edits apart from your checkout. It is not a sandbox.

Until now, only ${read} were read, and the worktree was prepared, which runs the Git filters you have set up.
After your yes: ${setup ? 'setup runs, ' : ''}${name} works${tests ? ', its diff is reviewed and the tests run' : ' and its diff is reviewed'}. If all is well, the changes are applied to your checkout without a commit${tests ? ' and the tests run again there' : ''}. You are asked before the worktree and its branch are removed.
A correction continues the same session with the same sandbox and scope, without a new question.`;
}

const unclear = (stop) => `If the answer is unclear, ${stop} nothing and ask again.`;

const step = (action, input) =>
  `run \`openplanr delegate ${action} --input <file> --json\` with ${JSON.stringify(input)}`;

const correction = (runId) =>
  `For a correction, ${step('resume', { runId, correction: '<what to change>', reviewOnCompletion: true })}.`;

const rejection = (runId) =>
  `To reject the work, ${step('close', { runId, disposition: 'abandoned' })}.`;

function closedNext(record) {
  const { runId } = record;
  if (record.cleanup?.status === 'removed')
    return 'The worktree and its branch are removed. Nothing is left to do for this run.';
  const integrated = record.disposition === 'integrated';
  const tests = record.checks.length
    ? `Run the approved tests again in ${record.repositoryRoot} and report each exit code: ${commandList(record.checks)}. `
    : '';
  return `${integrated ? `The changes are in the checkout, without a commit. ${tests}` : 'Nothing was applied. '}Ask whether to remove the worktree ${record.worktreePath} and its branch. After a clear yes, ${step('cleanup', { runId, disposition: integrated ? 'accepted' : 'abandoned' })}. ${unclear('remove')}`;
}

/** The exact next command of a run prepared with its tests; null when the general advice applies. */
export function approvedRunNext(record, { review, problem = record.diagnostic?.message } = {}) {
  const { runId } = record;
  if (['applying', 'interrupted'].includes(record.integration?.status)) return null;
  if (record.status === 'closed') return closedNext(record);
  if (record.status === 'prepared') {
    const start = step('dispatch', { runId, reviewOnCompletion: true });
    const setup = record.preparationProvenance && 'Its approved setup has run or was stopped.';
    return problem || setup
      ? `The agent has not started. ${problem ? `${problem} Once that is solved,` : `${setup} To go on after the user's clear yes,`} ${start}. ${rejection(runId)}`
      : `Show ${record.sandbox ? 'presentation.approval word for word' : 'the preview'} and ask. After a clear yes, ${start}. ${unclear('start')} After a no, ${step('abandon', { runId })}; it removes the worktree.`;
  }
  if (!['completed', 'blocked'].includes(record.status)) return null;
  if (review?.ready) {
    const { cwd, base, tip } = review.diff;
    return `Read the whole diff: \`git -C ${shellWord(cwd)} diff --no-ext-diff --no-textconv ${base} ${tip}\`. To accept it, ${step('integrate apply', { runId, reviewedTip: tip })}; it runs the approved tests and applies nothing if one fails. ${correction(runId)} ${rejection(runId)}`;
  }
  const drift = review?.violations?.filter(({ code }) => code === 'E_INTEGRATION_SOURCE_DRIFT');
  if (drift?.length)
    return `Nothing was applied. The user's checkout has other changes in the way: ${visiblePaths(drift.map(({ path, reason }) => path ?? reason))}. Name these files and leave them as they are. Once the user has moved the changes away, ${step('integrate review', { runId })}. ${rejection(runId)}`;
  if (record.status === 'completed' && !review && !problem)
    return `The agent has finished. To review its diff, ${step('integrate review', { runId })}.`;
  return `Nothing was applied. ${problem ?? 'Show the reported violations.'} ${record.backendSessionId ? `${correction(runId)} ` : ''}A wider scope needs a new prepare and a new clear yes. ${rejection(runId)}`;
}

export function preparationPresentation(preview) {
  return {
    phase: 'preview',
    headline: `${taskLabel(preview.selector)} is ready for review before dispatch.`,
    context: `${preview.inventory.length} copied file(s); ${preview.omissions.length} omission(s); ${preview.credentialResolutions?.length ?? 0} accepted credential resolution(s).`,
    writableRepository: preview.writableRepository,
    worktreePath: preview.worktreePath,
    selectedPaths: preview.selectedPaths,
    integrationScopePaths: preview.integrationScopePaths ?? null,
    integrationBoundary: preview.integrationScopePaths?.length
      ? 'Only observed changes within integrationScopePaths may be integrated; the worktree is not a filesystem sandbox.'
      : 'Legacy run has no recorded integration scope; supply explicit paths at review. The worktree is not a filesystem sandbox.',
    inventory: preview.inventory,
    omissions: preview.omissions,
    credentialResolutions: preview.credentialResolutions ?? [],
    blockers: preview.blockers ?? [],
    planning: preview.planning ?? null,
    helper: preview.helper ?? null,
    worktreeDependencies: preview.worktreeDependencies,
    timing: preview.preparationTiming ?? null,
    profile: preview.profile,
    backend: preview.backend,
    modelSelection: preview.modelSelection,
    provider: preview.provider,
    destination: preview.destination,
    ...(preview.executionPolicy ? { executionPolicy: preview.executionPolicy } : {}),
    nextAction:
      'Review required sources, optional omissions, accepted credential resolutions, planning location, integration scope, and destination before dispatch.',
  };
}

export function handoffPresentation(outcome) {
  const status = outcome.status;
  const headline =
    status === 'completed'
      ? 'Delegate finished; observed-change review and independent checks are still required.'
      : status === 'question'
        ? 'Delegate needs a decision before it can continue.'
        : 'Delegate is blocked; its session and worktree remain inspectable.';
  return {
    phase: 'handoff',
    timing: outcome.record?.executionTiming ?? null,
    status,
    headline,
    diagnostic: outcome.record?.diagnostic ?? null,
    progress: outcome.record?.nativeProgress ?? null,
    ...(status === 'question' && outcome.result?.question
      ? { question: outcome.result.question }
      : {}),
    nextAction:
      outcome.nextAction ??
      (status === 'completed'
        ? 'Inspect the worktree, then run review and apply only after accepting the observed patch.'
        : status === 'question'
          ? 'Answer the question and resume this exact run.'
          : 'Inspect the retained worktree and diagnostic.'),
  };
}

function warningText({ refs, omitted }) {
  return `Refs changed outside this run (not blocking): ${refs.join(', ')}${omitted ? ` and ${omitted} more` : ''}`;
}

function violationText({ code, path, ref, change, omitted }) {
  if (omitted) return `${code}: ${omitted} more path(s)`;
  if (!path) return ref ? `${code}: ${ref}` : code;
  return change ? `${code}: ${path} (${change})` : `${code}: ${path}`;
}

export function reviewPresentation(review) {
  return {
    phase: 'review',
    status: review.ready ? 'ready' : 'blocked',
    headline: review.ready
      ? `${review.changedPaths.length} observed file change(s) ready for human review; nothing has been integrated.`
      : 'Observed changes require attention before integration.',
    changed: visiblePaths(review.changedPaths),
    violations: review.violations.map(violationText),
    warnings: (review.warnings ?? []).map(warningText),
    nextAction: review.ready
      ? 'Inspect the retained worktree patch and then call apply with the same scope.'
      : 'Resolve the violations in the retained worktree or source before retrying.',
  };
}

export function implementationReport(result, selector) {
  const accepted = result.status === 'completed';
  const paths = result.changedPaths ?? [];
  const checks = result.checks ?? [];
  const failed = [...checks, ...(result.verification?.preparation ?? [])].filter(
    ({ status }) => status !== 'passed',
  );
  const issues = [
    ...(result.nativeWarnings ?? []),
    ...(result.cleanup?.status === 'failed'
      ? ['Owned worktree cleanup failed; integration remains accepted']
      : []),
    ...(result.violations ?? []).map(violationText),
    ...(result.warnings ?? []).map(warningText),
    ...(result.code ? [result.code] : []),
    ...failed.map(({ command, status, exitCode, timeoutMs, classification }) =>
      status === 'timed-out'
        ? `${command} timed out after ${timeoutMs} ms`
        : `${command} failed${exitCode == null ? '' : ` (exit ${exitCode})`}${classification === 'baseline-failure' ? '; also fails before applying this delta' : classification === 'regression' ? '; passes before applying this delta' : ''}`,
    ),
    ...(result.rollbackErrors ?? []).map(({ path, code }) => `Recovery needed: ${path} (${code})`),
    ...(checks.length === 0
      ? [
          'Verification incomplete: no independent checks ran',
          ...(result.reviewOnlyReason ? [result.reviewOnlyReason] : []),
        ]
      : []),
  ];
  const unselected = result.unselectedDirtyPaths ?? [];
  const unselectedNote = unselected.length
    ? ` Checks did not include ${result.unselectedDirtyCount ?? unselected.length} unselected local change(s): ${visiblePaths(unselected)}.`
    : '';
  return {
    Outcome: accepted
      ? paths.length
        ? 'Integrated as an uncommitted local diff.'
        : 'No observed delta to integrate.'
      : 'Not accepted; inspect the retained worktree and source state.',
    Task: taskLabel(selector),
    Changed: paths.length
      ? `${paths.length} observed file(s) ${accepted ? 'integrated' : 'not accepted'}: ${visiblePaths(paths)}`
      : 'No observed file changes.',
    Checks:
      (checks.length
        ? `${checks.filter(({ status }) => status === 'passed').length}/${checks.length} independent check(s) passed: ${checks
            .map(
              ({ command, status, durationMs }) =>
                `${command} (${status}${
                  durationMs === undefined ? '' : `, ${(durationMs / 1000).toFixed(1)}s`
                })`,
            )
            .join(', ')}${unselectedNote ? '.' : ''}`
        : 'No independent checks ran; verification remains unconfirmed.') + unselectedNote,
    Issues: issues.length
      ? `${issues.join('; ')}.${accepted ? '' : ` ${result.nextAction ?? ''}`}`.trim()
      : 'None found in this review.',
  };
}

export function runStatusPresentation(record, integration, processState, verificationInterrupted) {
  if (['applying', 'interrupted'].includes(record.integration?.status))
    return {
      phase: 'integration-recovery',
      nextAction:
        'Source integration is unresolved; run openplanr delegate integrate recover for this run before dispatch, resume, review, apply, or abandon.',
    };
  if (record.abandonment?.kind === 'never-started') {
    const cleaned = ['removed', 'not-created'].includes(record.cleanup?.status);
    return {
      phase: cleaned ? 'abandoned' : 'abandon-cleanup-pending',
      nextAction: cleaned
        ? 'The never-started run is closed. Its run record and capsule remain available; prepare a fresh run for new work.'
        : 'The never-started run is closed, but its worktree remains retained. Inspect the cleanup diagnostic and retry the abandon action after resolving it.',
    };
  }
  if (integration.recorded) {
    if (integration.driftPaths.length)
      return {
        phase: 'integrated-drift',
        nextAction:
          'Accepted source paths changed after integration; review those edits as separate work before attributing the final diff to the delegate.',
      };
    return {
      phase: 'integrated',
      nextAction:
        record.status === 'closed'
          ? 'Delegated integration is closed; later corrections need a new run or an explicit host-native handoff.'
          : 'The accepted local diff is recorded; close this run as integrated.',
    };
  }
  if (record.verification?.status === 'running')
    return {
      phase: verificationInterrupted ? 'verification-interrupted' : record.verification.phase,
      nextAction: verificationInterrupted
        ? 'Verification process ended before its final evidence; inspect the saved attempt and retry apply before accepting source changes.'
        : `Independent verification is running (${record.verification.phase}); wait for its recorded result before integration.`,
    };
  if (['exited', 'reused', 'deadline-expired'].includes(processState))
    return {
      phase: record.executionTiming?.last?.phase ?? 'delegate-execution',
      nextAction:
        'The dispatch process exited; run recover for this exact run ID and inspect the retained worktree.',
    };
  if (['preparing', 'running', 'resuming'].includes(record.status))
    return {
      phase: record.executionTiming?.last?.phase ?? 'delegate-execution',
      nextAction:
        'Wait for this run ID; if its host process ended, use recover and inspect the retained worktree.',
    };
  const nextActions = {
    completed: 'Review the observed worktree delta and run independent checks before integration.',
    question: 'Answer the structured question, then resume this exact run ID.',
    blocked:
      'Inspect the diagnostic and retained worktree; resume only if the exact session is available.',
    prepared: 'Present the complete preview and verified destination before dispatch.',
  };
  return {
    phase: record.status === 'completed' ? 'review-pending' : record.status,
    nextAction: nextActions[record.status] ?? 'Inspect the retained run record.',
  };
}
