---
name: planr-delegate
description: Coordinate an explicitly requested implementation with Claude Code, Codex or Cursor, then independently review and integrate its observed changes. Use when the user asks another coding agent to implement.
license: MIT
---

# OpenPlanr Delegate

Hand one implementation task at a time to the agent the user chooses. If the user named none, ask:
**Which agent should do this: a Claude helper in this session, Codex or Cursor?** Then follow that
section. Ordinary implementation stays with `planr-ship`.

On every route, only a clear yes to the question you asked counts. If the answer hesitates, adds a
condition or is otherwise unclear, start, apply and remove nothing, and ask again. The agent's report
is a claim: check the diff, the scope and the tests yourself. If a changed file is out of scope or a
test is red, apply nothing. Once the agent has started, every stop keeps the worktree. Commit only if
the user asks. Never open or print the user's agent settings. Saved profiles and local models work only
through `openplanr delegate` in a terminal: say so and stop, and never use a cloud model instead.

## Codex or Cursor

Run `openplanr --version`. If it is missing or below {{SKILL_CLI_MINIMUM}}, say "Codex and Cursor
need the `openplanr` package, version {{SKILL_CLI_MINIMUM}} or later: please install or update it."
and stop. Do not start them in another way.

Each step is `openplanr delegate <action> --input <file> --json`, with one JSON object in a file
outside the repository. If `ok` is false, show `problem` and `recovery`. Correct your input or stop.

1. Run `prepare` with `repositoryRoot`, `engine` (`codex` or `cursor`), `request` (one text with the
   goal, expected behavior with examples and tests to add), `scopePaths`, `selectedFiles` to read,
   `selectedPaths` for uncommitted files it needs, `model` if the user named one, `checks` for the tests,
   `[]` if there are none, and `preparation` for setup, both like
   `[{"executable":"npm","args":["test"],"cwd":"."}]`.
2. Show `result.presentation.approval` word for word, ask for approval and end your turn. If the
   field is missing, stop: the package is too old.
3. Then follow `next` in each answer. It names the command and input for a yes, a no, a correction,
   a rejection and the cleanup. Run `dispatch` and `resume` in the background.
4. When `next` names a diff, read all of it before you accept.

## Claude helper

The helper is `planr:planr-delegate-worker`, or `planr-delegate-worker` if the project has its own
copy. No other agent type and no second `claude` process replaces it.

1. Show the task, the files in scope, the test command, the base commit, the branch
   `planr-delegate/<slug>`, the worktree `.claude/worktrees/<slug>`, any uncommitted work that is not
   in it, the helper's tools (Read, Glob, Grep, Edit, Write), and this: "Depending on your settings,
   you may not be asked before the worker edits a file. The worker may then also write outside this
   project." Ask for approval and end your turn.
2. `git worktree add -b planr-delegate/<slug> .claude/worktrees/<slug> <base commit>`
3. **Before every start and every correction, also after a resumed session,** run
   `git rev-parse --show-toplevel`. If it is not the worktree, call `EnterWorktree` with its `path`,
   never `cd`, and check again. If it refuses, `cd` back to the user's checkout and call it once
   more. If you are still not in the worktree, stop.
4. Start one helper, without a name or `isolation`, with the user's `model` if named. Its brief has the
   goal, the files in scope, the expected behavior, the tests to add and the worktree's real full path.
5. Run `git -C <worktree> add -A`, read the whole `git -C <worktree> diff --cached <base commit>` and
   run the tests in the worktree. Show the changed files and the exit code, ask whether to accept, and
   end your turn. A correction needs a new yes and goes to the same helper.
6. Once accepted, call `ExitWorktree` with `action` `keep` if you are in the worktree. In the user's
   checkout, pipe `git -C <worktree> diff --cached --binary <base commit>` to `git apply --check`, then
   to `git apply`, and run the tests again. On a conflict, stop. Ask before you remove the worktree
   and its branch.

End with the outcome, the changed files, each test with its exit code, and any worktree that is left.
