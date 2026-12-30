# Delegate implementation through a native coding CLI

`planr-delegate` coordinates an explicitly requested implementation with Claude Code,
Codex or Cursor. The installed native harness owns investigation, tools, permissions,
sandboxing, configuration, build/test and correction. OpenPlanr supplies complete
context, tracks the exact run/session, independently reviews and verifies the candidate,
and safely integrates accepted changes into the user's checkout.

`openplanr delegate` always starts Codex with `--sandbox workspace-write` and Cursor with
`--sandbox enabled`. A setting of the user or the project that may be stricter, Cursor's Run
Everything, or a settings file that cannot be read stops the run before it starts or continues.

Use normal signed-in CLI authentication. Fresh native runs need no named enrollment
or renewal. Choose an engine explicitly, reuse a saved choice or use the sole available
CLI. Optional profiles pin a model or alternate existing configuration. Hosted and
local models use the same workflow; local compatibility probes are diagnostic.

Before dispatch, review the engine/model selection, known provider or native-managed
routing, trusted configuration, context inventory and owned working directory.
Pinned destinations must match inspected routing. Conflicting environment and
configuration sources block dispatch with their source names and safe origins;
OpenPlanr does not silently reset native routing. Local probes use bounded,
authenticated model metadata reads. They do not generate completions or load models,
and their latency is not an estimate of task duration.
Trusted native hooks/plugins/MCP can execute or contact additional services.
OpenPlanr does not claim to sandbox those operations. Scope limits accepted changes.

The readable capsule retains required ignored planning files and binding repository
instructions. A short brief and ordered index avoid duplicating complete files in
prompts. Continue the exact recorded session with new findings; unchanged context
does not need repeated delivery. Plain native completion is accepted without a
formatting-only correction. Permission denials remain actionable and are never
worked around by silently weakening policy or changing providers.

Prepare required dependencies/build outputs once in the owned worktree. The run works
on its own branch from a base commit that holds the selected files. Parent verification
uses structured executable/argument arrays in that worktree at the reviewed branch tip;
other uncommitted parent files are not part of checks and are listed in the report.
Reviewable changes made by verification invalidate the previous review. Failures
remain blocked; baseline comparisons run in a temporary worktree at the base commit and
are explicit diagnostics. Review-only acceptance is explicitly unverified and requires
a reason.

Integration holds the checkout lock, checks scope/Preserve and the reviewed tip, runs
`git apply --check`, saves a restore ref, then runs `git apply`. A parent edit elsewhere in
a changed file merges; an overlapping edit blocks with its path. After an interrupted
apply, `recover` accepts a fully applied patch or rolls it back without overwriting
user edits.
Accepted changes remain an uncommitted local diff. Successful integration removes
only its owned worktree unless retained, keeping context, patch, evidence, report and
native session reference. Failed/interrupted worktrees remain inspectable.

Status reports live elapsed time and observed native tool activity when the harness
provides it. This is activity evidence, not proof that every reported file was read
or every proposed change was verified. Errors include recognized native reasons,
HTTP status and the inspected destination without exposing raw output or credentials.

Use the runner's explicit `abandon` action for a prepared or blocked run that has
never executed. It checks ownership, the initial checkout and all surrounding
resources before cleanup. Modified or unknown files, ignored dependencies, existing
sessions and recovery work prevent removal. The record and evidence remain available.

Private v3 run records describe this behavior. Existing profiles are unchanged and retained
runs use their original pinned helpers. Generic adapters remain experimental under
their existing versioned protocol. Ordinary `planr-ship` and frozen public contracts
remain unchanged. The `openplanr delegate` commands prepare, run and integrate these runs.

## In the Claude Code plugin

The Claude Code plugin ships its own text for `delegate`, with three choices:

- **A Claude helper** inside the session. It works in a Git worktree of the project, has Read,
  Glob, Grep, Edit and Write, and has no shell. The session runs the tests.
- **Codex** or **Cursor**, through the `openplanr delegate` commands described above, always with
  an explicit engine.

No agent starts before the user agrees. For Codex and Cursor, `prepare` reads their help, sign-in
state and settings, makes the worktree and returns the approval text: the task, the files in
scope, setup and test commands, the base commit, the exact command and what can run outside the
sandbox. Such a run keeps its worktree until the user agrees to remove it.

Without the `openplanr` package, or with a version below the one the skill names, Codex and Cursor
are not available there and the helper still is. The plugin does not use saved profiles or local
models; run `openplanr delegate` in a terminal for those.

See the canonical [skill](../../skills/planr-delegate/SKILL.md),
[onboarding](../../skills/planr-delegate/references/operator-guide.md) and
[verification contract](../../skills/planr-delegate/references/integration-review.md), and the
[Claude Code text](../../skills/planr-delegate/claude-code/delegate.md).
Live configurations are verified individually; unavailable or quota-blocked journeys
are reported as such. Merge, publication and deployment require separate release decisions.
