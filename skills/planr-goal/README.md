# Local Claude Code Goal

Build the CLI after repository generation, then run
`node scripts/skills/generate-v18.mjs --goal-local` from the checkout. The generator
prints the directory to pass to Claude Code with `--plugin-dir`. It builds a
separate local plugin for this integration.

Prepare from the root of a disposable Git checkout with the worktree's
`openplanr` executable on PATH:

```sh
openplanr goal prepare --manifest "$manifest" --state "$state" --session "$session"
```

The manifest is operator-owned JSON with `spec`, `plan`, `task`, `scope`,
`criteria` and `checks`. Paths are checkout-relative. A check has `argv` as
`["python3","checks.py"]` and `cases` as a map from acceptance ID to a named
unittest test. An empty map denotes a regression command. Each approved command
must appear in the task's Test Requirements. The check scripts must use unittest
verbose test output. This slice runs self-contained Python checks on macOS.

Keep the receipt file in an operator-controlled directory outside the checkout.
Expose its absolute path as `OPENPLANR_GOAL_STATE` to Claude Code. Start a fresh
session with the prepared UUID and the generated plugin. Trigger `/planr:goal`
with the handoff returned by prepare. Use host restrictions to give the worker
write access to the approved paths. After the worker exits, run:

```sh
openplanr goal close --state "$state"
```

The verifier runs approved checks in a read-only copy of tracked and ordinary
untracked files, with a separate writable scratch directory and network denied.
Use checkout-relative paths for project inputs. The verifier copies only the
captured checkout files. Operator custody and the host's worker permission
controls remain necessary.

## Local Codex adapter

Generate the Codex marketplace with
`node scripts/skills/generate-v18.mjs --goal-local-codex`. Use a fresh
`CODEX_HOME` and add the generated directory with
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
