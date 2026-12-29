---
name: planr-delegate
description: Coordinate an explicitly requested implementation with Claude Code, Codex or Cursor, then independently review and integrate its observed changes. Use when the user asks another coding agent to implement.
license: MIT
---

# OpenPlanr Delegate

Hand one implementation task to the agent that the user chooses: a Claude helper inside this
session, Codex or Cursor. Ordinary implementation stays with `planr-ship`.

## Choose the agent

If the user named an agent, do not ask. Otherwise ask: **Which agent should do this: a Claude
helper in this session, Codex or Cursor?** Offer Codex only if `codex --version` works and
Cursor only if `agent --version` works, and never install them yourself. Then follow that one
section and leave the other alone.

On every route, only a clear yes to the approval question below counts. If the answer is unclear,
or the user says that their own or the project's setting is stricter, start nothing: say that this
route needs write access in the worktree and ask again.

The question shows every sentence in quotation marks after "these sentences:" in step 1 of its
section, and for Codex or Cursor also after "For Codex, add:" or "For Cursor, add:", only for the
chosen agent. Copy each one word for word and in full, also in a long question: do not shorten,
reword, merge or leave out any of them.

Saved profiles, recorded runs and local models are not part of this plugin. For them, the user
opens a terminal in the project, runs `openplanr --help` and picks `delegate` from the list. If
the request needs one of them, say so and stop. Never use a cloud model for a request that must
stay local.

The helper's type is `planr:planr-delegate-worker`, or `planr-delegate-worker` in a project
that has its own copy. Where the steps below say `planr:planr-delegate-worker`, use the one that
is available. If neither is available, say so and stop; no other agent type replaces it. If the
user named a Claude model such as Haiku, Sonnet or Opus, pass it as the helper's `model`.

## Claude helper

Hand one task to `planr:planr-delegate-worker`, a worker inside this session. It edits a
separate Git worktree and has only Read, Glob, Grep, Edit and Write. You own the scope, the
approvals, the review, the tests and the integration. Do not start another `claude`
process for the work, and do not edit the worker's files yourself.

`<slug>` is a short name for the task. `<folder>` is the full path of its worktree.

### 1. Ask

Read what the task needs. Then show the user, in a few lines:

- the task, the files in scope and the test command;
- the base commit (the current `HEAD`), the branch `planr-delegate/<slug>` and the worktree
  `.claude/worktrees/<slug>` in this repository;
- the worker and its tools;
- these sentences: "Depending on your settings, you may not be asked before the worker edits
  a file. The worker may then also write outside this project."

If `git status --short` is not empty, say that uncommitted work is not in the worker's copy.
If the project does not ignore `.claude/worktrees/`, say that the folder shows up in
`git status` until it is removed.

Ask for approval and end your turn. Start nothing before a yes.

### 2. Make the worktree

1. `git worktree add -b planr-delegate/<slug> .claude/worktrees/<slug> <base commit>`
2. Call `EnterWorktree` with that folder as `path`.
   Never enter it with `cd`. If `EnterWorktree` refuses, you have not entered: `cd` back to the
   user's checkout and call it again. Start no worker before it succeeds.
3. Run `git rev-parse HEAD` and show it. Stop unless it is the base commit.

### Place rule

This holds for every message while a delegation is open, also after the session was closed
and resumed. A resumed session can be back in the user's own checkout, and its workers with
it. Directly before every worker start and every correction:

1. Find the folder of the branch `planr-delegate/<slug>` in `git worktree list`.
2. Run `git rev-parse --show-toplevel`. If it is another folder, call `EnterWorktree` with
   the worktree's folder as `path`, then run the command again.
3. Go on only when both are the same folder.

Go there with `EnterWorktree`, never with `cd`. After a `cd` the folder looks right, but
Claude Code does not protect the user's checkout, and `EnterWorktree` refuses the folder you
are in. In that case `cd` back to the user's checkout first, then call `EnterWorktree`. The
same commit proves nothing, because both checkouts can be on it.

### 3. Start the worker

Start one `planr:planr-delegate-worker`. Give it no name and no `isolation`. Its brief holds
the goal, the files in scope as paths from the repository root, the expected behavior with
examples, the tests to add, "Read and edit every file under `<folder>`", and "Do not touch
other files." Write the worktree's real full path into the brief, never a placeholder.

### 4. Review

When the worker is done, run `git add -A` in the worktree and read the whole
`git diff --cached <base commit>`. Its report is a claim, not evidence. Every changed path
must be in scope. Run the test command yourself. Show the user the changed files and the
test result, ask whether to accept, and end your turn.

For a correction, from you or from the user, show again what step 1 lists, with the
correction as the task, and wait for a yes. Then follow the place rule and send the
correction to the same worker. Start a new worker only if the first one cannot continue or
the user asks for a new one. Review the whole diff again.

### 5. Integrate

After the user accepts:

1. If the session is in the worktree, call `ExitWorktree` with `action` set to `keep`.
2. In the user's checkout, run
   `git -C <folder> diff --cached --binary <base commit> | git apply --check`, then the same
   with `git apply`.
3. Run the test command there.
4. Commit there, and only if the user asked for a commit. The project's Git hooks may not
   run in the worktree, so never commit in it.
5. Ask before you remove the worktree and its branch.

### Stops

| Stop | Condition | Next |
|---|---|---|
| Wrong base | `HEAD` in the new worktree is not the approved commit | Start nothing; show both commits. |
| No safe place | The worktree is gone, `EnterWorktree` is not available even after a tool search, or the folder still differs | Say so and end your turn. Do not make a new worktree, start or message a worker, or go on in the user's checkout. |
| Out of scope | A changed path is not in scope | Send it back, or ask the user to widen the scope. |
| Tests fail | The test command fails | Send the output back to the worker; integrate nothing. |
| Patch conflict | `git apply --check` fails | Report the paths; never overwrite the user's edits. |

Keep the worktree on every stop.

## Codex or Cursor

Codex or Cursor works in its own worktree, and you stay in the user's checkout. The place rule
and the steps above are for the Claude helper only. You own the scope, the approval, the
review, the tests and the integration.

### 1. Ask for one yes

Before the yes, run nothing of that agent but `--version` and `--help`. Then show the user:

- the agent, the model or "your default there", and where the work goes: to OpenAI or Cursor,
  or wherever the user's settings there send it;
- the task, the files in scope, the test command and the base commit;
- the branch `planr-delegate/<slug>` and the worktree `<dir>`, a new folder beside the
  repository, not inside it and not in a temporary folder;
- the exact command, from [native commands](references/native-commands.md);
- any uncommitted file that you will copy into the worktree because the task needs it, and that
  you commit it there without running the project's Git hooks;
- the last step: you read the changes and run the tests, then apply the changes to the user's
  checkout, with no commit unless the user asked for one, and ask before you remove the
  worktree and its branch;
- these sentences: "It edits files and runs commands without asking you. It can read files
  outside the worktree. It runs with your normal sign-in, and may bill an API key if that is how
  you are signed in. Your own and the project's hooks, plugins and MCP servers for it load and
  can act outside the sandbox."

For Codex, add: "Its sandbox allows writes in the worktree, temporary folders and the extra
write folders in your or the project's Codex settings. Network is off unless your or the
project's settings turn it on. Commands that your or the project's Codex rules allow run outside
the sandbox. This replaces the sandbox setting in your or the project's Codex configuration: if
one of them is stricter, tell me before I start."

For Cursor, add: "Its sandbox allows writes in the worktree, the project's Git data, temporary
folders and the extra write folders in your or the project's sandbox file; a read-only setting
there is not kept. Network is off for its commands, except where Cursor or the settings allow
it. Commands and file writes allowed in Cursor's or in Claude Code's settings, yours or the
project's, are not held by the sandbox. `--trust` accepts the worktree as a trusted folder.
Please confirm both: Cursor is not set to Run Everything, and no rule in the Cursor or Claude
Code settings, yours or the project's, allows every command or every file."

Ask for approval and end your turn. Start nothing before a yes. For Cursor, a yes that does not
clearly confirm both points is not enough: ask again, and start nothing.

### 2. Run it

1. `git worktree add -b planr-delegate/<slug> <dir> <base commit>`. Copy the uncommitted files
   that the user approved into it and commit them there with `--no-verify`. The commit that is
   now in the worktree is `<base>`.
2. Write the brief to a file outside the worktree: the goal, the current state, the paths in
   scope, the paths not to touch, the real test commands, required ignored planning files by
   path, the report you expect, and "Do not commit." If the task needs regression tests, add
   one or two inputs with the result that a plausible wrong solution would get wrong.
3. Run the approved command in the background and wait until it ends. Record the session id.
4. Run `git -C <dir> add -A` and read the whole `git -C <dir> diff --cached <base>`. The
   agent's report is a claim, not evidence. Every changed path must be in scope. Run the test
   commands yourself in the worktree.
5. Send a correction to the same session with the same flags. It needs no new question unless
   the scope or its rights change. Do not fix its work yourself.
6. When the result is right, write `git -C <dir> diff --cached --binary <base>` to a patch, run
   `git apply --check` and then `git apply` in the user's checkout, and run the tests there.
   Commit only if the user asked for it. Ask before you remove the worktree and its branch.

### Stops for Codex and Cursor

| Stop | Condition | Next |
|---|---|---|
| Not installed | Its command is not on `PATH` | Name its install command; do not install it yourself. |
| Sign-in fails | The run reports a sign-in failure | Ask the user to sign in with that agent's own login. |
| Refused | The run reports a refused command or no sandbox | Show the exact message and stop. Never drop or widen a flag to get past it. |
| Out of scope | A changed path is not in scope | Send it back, or ask the user to widen the scope. |
| Tests fail | A test command fails | Send the output back to the same session; integrate nothing. |
| Patch conflict | `git apply --check` fails | Report the paths; never overwrite the user's edits. |

Keep the worktree on every stop.

## Return

Lead with the outcome: integrated, waiting for approval, or stopped, with the reason. Then
the changed files, the test command with its result, and the worktree and branch if kept.
