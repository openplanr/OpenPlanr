# Local Goal

`/planr:goal <outcome>` runs one goal in the active Claude Code session. The
session prepares the checks, implements the change and closes it; no operator
step is needed. This slice is local, macOS only, and runs self-contained
Python `unittest` checks.

## Install

Build the CLI after repository generation, then generate the local plugin:

```sh
node scripts/skills/generate-v18.mjs --goal-local
```

The generator prints a directory. Load it with `claude --plugin-dir <directory>`.
Its hook and skill commands call the CLI built in this checkout. Goal state is
kept under `${XDG_STATE_HOME:-~/.local/state}/openplanr/goals/<session>/`
(`OPENPLANR_GOAL_HOME` overrides it), outside the checkout.

## What one invocation does

1. **Prepare.** The skill starts the goal, names the criteria, the write scope
   and the checks, reuses the repository's own test where one exists, and asks
   the `goal-checks` agent for one held-out case per criterion in the sealed
   directory. `openplanr goal prepare` proves that every acceptance case fails
   on an assertion and every regression passes before any edit, then freezes
   the checks and binds them to the session.
2. **Continue.** While the goal is armed, shell commands other than
   `openplanr goal status|cancel` are denied, and the frozen check files cannot
   be edited. At each Stop the hook runs the checks in a read-only copy with
   network denied. A failure returns its assertion output (held-out failures
   name only the case) and the session continues.
3. **Close.** When every check passes and no background task is running, the
   same Stop takes a fresh snapshot, reruns every check in a new copy, and
   closes only if the patch is unchanged. Ship discovery is rerun on the final
   diff and any new checks are reported, not run.

Results: `closed`, `blocked` (`APP_BLOCKED`), `stalled` (three failing Stops on
an unchanged patch), `budget_exhausted` (six failed attempts by default),
`prepare_failed`, `cancelled` (`/planr:goal cancel`, or the session cleared),
and `error`. A session that ends without a result, for example after an API
error, leaves the goal `suspended`; the next Stop in that session, such as
after `claude --resume`, resumes it. The plugin also registers `StopFailure`
and `Interrupt` hooks that suspend the goal. `openplanr goal status --session <id>`
reports the result and whether the checkout still matches the closed patch.
Edits outside the scope are reported, not blocked.

The lockdown and the fresh close protect against shortcuts such as
special-casing a visible test or a stale patch. They do not protect against a
session with hooks disabled, hand edits to the goal state, or a shell command
run before prepare that reaches the goal directory through `~` or `$HOME`.
`openplanr goal status --session <id> --verify` reruns the frozen checks on the
current checkout.

While a goal is active, the hook approves its own `prepare` (before arming),
`status` and `cancel` commands, the `goal-checks` writes into the sealed
directory and the session's manifest write, so these do not prompt. Allow
`openplanr goal start` yourself, or approve it once.

## Operator mode

`openplanr goal prepare --manifest <file> --state <file> --session <uuid>`
still prepares an approved-plan run from an operator manifest with `spec`,
`plan`, `task`, `scope`, `criteria` and `checks`. Export `OPENPLANR_GOAL_STATE`
to the worker and run `openplanr goal close --state <file>` after it exits.

## Local Codex adapter

Generate the Codex marketplace with
`node scripts/skills/generate-v18.mjs --goal-local-codex`. Use a fresh
`CODEX_HOME`, add the generated directory with
`codex plugin marketplace add <directory>`, then install
`planr@openplanr-goal-local`. Review the two generated command hooks and trust
them in that profile before starting the worker.

Prepare with `openplanr goal prepare --host codex --manifest "$manifest" --state
"$state"`. Codex assigns its session identifier. The startup hook binds the
first matching session to the proved checkout. Later sessions cannot rebind it.
Pass the state path via `OPENPLANR_GOAL_STATE` to the Codex process and set
`shell_environment_policy.exclude = ["OPENPLANR_GOAL_STATE"]`. For a fixture
under a temporary directory, set
`sandbox_workspace_write.exclude_tmpdir_env_var = true` and
`sandbox_workspace_write.exclude_slash_tmp = true` so the worker cannot write
to neighboring receipt paths. Invoke the generated Goal skill with prepare's
handoff. After Codex exits, use the same `openplanr goal close`.
