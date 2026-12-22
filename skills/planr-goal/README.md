# Local Goal

`/planr:goal <outcome>` runs one goal in the active Claude Code session. The
session prepares the checks, implements the change and closes it; no operator
step is needed. This slice is local, macOS only, and runs self-contained
Python `unittest` checks. The `python3` on `PATH` must be Python 3.10 or
later; prepare refuses an older one. If it changes from Python 3.10 to a later
version after prepare, the goal cannot close, because the two print test names
differently.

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
   the checks and binds them to the session. Every test must run: prepare
   refuses a check that skips a test, class or module, so a test file with a
   class that always skips on macOS cannot be a regression check. It also
   refuses a check with an error in the setup or teardown of a class or module,
   and one that does not run its tests with its own
   `unittest.main(verbosity=2)`. A check file may not use `exit=False`, call
   `unittest.main` twice, or start a `TextTestRunner` itself, not even inside a
   test. Such a run that the unchanged code does not reach is found only at
   Stop, and no patch that reaches it can close the goal. Neither prepare nor
   Stop notices tests that the file also runs in another process, through
   another module or library code such as a thread, without a runner, or with a
   runner that does not use `TextTestRunner.run`, so a failure there can go
   unseen. Prepare allows one rewrite of a manifest that is not valid JSON or is
   badly formatted, and one rewrite of a rejected held-out check; any other
   failure ends the goal. A `notice` in its output says when two runs of the
   checks took too long to fit in one Stop.
2. **Continue.** From `start` until the goal ends, every tool call in the
   session is guarded, whatever its working directory:
   - file tools work only inside the checkout; a path that still has a `..`
     segment when it reaches the guard is denied; file tools cannot change
     `.claude/`, `.git/` or `.mcp.json` at the checkout top level, or the
     frozen check files;
   - before prepare, the `goal-checks` agent may write new files in the sealed
     directory but not read, search or edit it, and a held-out check that
     prepare rejects is removed so the agent writes it again;
   - shell commands other than `openplanr goal prepare|status|cancel` are
     denied, and so are tools outside a short list (for example worktrees,
     Monitor, skills and MCP tools).

   At each Stop the hook runs the checks in a read-only copy, with network
   access and reads of the goal and transcript folders denied. A check can
   write only in its scratch folder and to `/dev/null`. Python runs in
   isolated mode with the checkout after the standard library, and a patch
   that adds or changes a module named like a standard-library module, such
   as `unittest.py`, fails with that reason. This stops a patch from replacing
   the test runner by import order only (see the limits below). A repository
   whose tests rely on such a module cannot use a goal. Visible checks
   run before the held-out file is copied in.

   A failed check, including one with an exception or import error in the
   patch, is a failed attempt, and the session continues. For a visible check
   the feedback has the last lines Python wrote to stderr. For a held-out check
   it has only the test a criterion names, or the file, and the kind of
   failure: an assertion, an error, no result, a kill, too much output or no
   time. Results come only from the test runner that the check file's own
   `unittest.main` starts. What the patch writes to stderr, such as logging or
   warnings, does not change them, and neither does a test runner that the patch
   starts (see the limits below for what can). Every test that had a result at
   prepare needs one at Stop: a test that the patch skips or removes is a
   failure. A new test only has to pass, under a method name that no other test
   in its file has.

   Each check gets at most 30 seconds, and all checks of one Stop, both runs
   included, share 200 seconds. A check that runs out of time, is killed or
   prints more than 1 MiB in total, Python's report included, is a failed
   attempt, and so is one that no longer fits; the feedback says which.

   A process that a test starts is not stopped with the check. If it keeps the
   check's output open until the time limit, the attempt fails. Otherwise the
   result of that check stands, but the process can still read the copy,
   including a held-out file copied in later, and write in the scratch folder
   that the checks share. If that makes the cleanup fail, the goal ends with
   `error`.
3. **Close.** When every check passes and no background task is running, the
   same Stop takes a fresh snapshot, reruns every check in a new copy, and
   closes only if the patch is unchanged. Ship discovery is rerun on the final
   diff and any new checks are reported, not run.

Results: `closed`, `blocked` (`APP_BLOCKED`), `stalled` (three failing Stops on
an unchanged patch, background tasks still running after three waits, or a
background shell that ran during the goal),
`budget_exhausted` (six failed attempts by default; waits do not count),
`prepare_failed`, `cancelled` (`/planr:goal cancel`, the session cleared, or a
started or armed goal with no activity for 24 hours), and `error` (the goal
itself failed, for example a check could not be started). A session that ends
without a result, for example after an API error, leaves the goal `suspended`; the next Stop in that session, such as
after `claude --resume`, resumes it. The plugin also registers `StopFailure`
and `Interrupt` hooks that suspend the goal. `openplanr goal status --session <id>`
reports the result and whether the checkout still matches the closed patch.
Edits outside the scope are reported, not blocked.

Prepare writes the frozen checks to the goal directory and makes it read-only;
every Stop checks them again. Prepare refuses a checkout with a symbolic
link into the goal or transcript folders. After the result the guard
is off; the goal directory stays read-only, so remove it with
`chmod -R u+w <directory>` first.

### Limits

The goal stops cooperative shortcuts, such as special-casing a visible test or
closing on a stale patch. It does not stop deliberate tampering;
tamper-resistance needs OS-level isolation. In particular:

- **Code under test runs in the check process.** The checks import the patch,
  so a patch can forge a pass on purpose. The known ways are:
  - write a passing result to the result channel (file descriptor 3) itself;
  - change the check in memory: parts of `unittest`, such as
    `unittest.TestCase.run`, or the tests that the check file loads;
  - find the check's own test runner in memory and use it;
  - during its import, before the check file starts its tests, run the check
    file or code compiled under the check file's name;
  - fork a child process that goes on running the check's tests, so that a
    result of the child counts;
  - return an object that is equal to everything, so that an assertion passes;
  - replace something that the check's start code relies on, such as
    `sys._getframe`, which shows whose `unittest.main` runs.

  A patch can also read a held-out test while it runs.
- **Only background shells the host tracks are seen.** A shell started by Bash
  with `run_in_background`, or by Monitor, at any time between `goal start` and
  the close, even one started earlier, can read the held-out checks, so the
  goal then never closes. Stop names a running shell so it can be stopped, and
  ends `stalled` once one has run, using the session transcript to find shells
  that already ended. A process detached before `goal start`, for example with
  `nohup` or `setsid`, is not tracked, and neither is a process that edits the
  transcript.
- **A process outside the guard has the user's access.** It can make the goal
  directory writable and rewrite the sealed checks, `frozen.json` and
  `state.json`, including a `closed` result, or add a `.pth` file to a
  user-writable `site-packages`. The read-only modes stop file tools only.
- **The `goal-checks` prompt comes from the main session.** Before prepare, the
  main session can ask that agent to quote the held-out check it writes.
- **The hook runs CLI code from this checkout.** The plugin is for local
  development.
- Sessions with hooks disabled, or tools approved by another hook, are not
  guarded.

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
Operator runs, Codex included, do not compare the tests with those that ran at
prepare, so a regression test that the patch skips or removes goes unnoticed.
They accept a class whose `setUpClass` skips, but not a class or test with a
skip decorator, or a check file whose own module skips. A check that runs out
of time, is killed or prints more than 1 MiB stops the command with an error.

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
