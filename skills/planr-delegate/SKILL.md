---
name: planr-delegate
description: Coordinate an explicitly requested implementation with Claude Code, Codex or Cursor, then independently review and integrate its observed changes. Use when the user asks another coding agent to implement.
license: MIT
---

# OpenPlanr Delegate

Hand one coherent repository scope to the user's installed Claude Code, Codex or Cursor
CLI. The delegate investigates, implements, builds, tests and corrects. You own the
scope, the brief, independent review, acceptance and integration. Ordinary
implementation stays with `planr-ship`.

When regression coverage is requested, ask while writing the initial handoff:
which plausible wrong implementation would pass the obvious tests? Put one or
two concrete examples in the worker’s brief (the `request` on a recorded run),
with an input and the observable result that would distinguish each one. Choose
them from the task contract and the behavior existing callers rely on.

## Choose a destination

If the user named a runtime or profile, probe that choice directly. Otherwise ask
**Which runtime or profile should handle this task?** Use the host's structured
chooser when available. Present both routes together:

- **Another runtime.** Offer the other installed engines from `result.host.engines`
  by name (Claude Code, Codex CLI or Cursor).
- **Another profile on this runtime.** Offer named profiles from `result.profiles`
  for the current engine, local-model ones included. Keep profiles for other
  engines selectable under their runtime. Label each profile with its name,
  `kind`, `selectedModel` when known, and reported `destination.class`.

Use `openplanr delegate probe --json` for discovery when installed. Identify the
current runtime from the host. If the active profile is known, exclude it from
the alternate profiles; otherwise show names and let the user identify theirs.
If a route has no available destination, show why. If the CLI is missing, check
which native commands are installed and explain that saved profiles need OpenPlanr.
Proceed only with the destination the user chose.

When `openplanr` is available, probe the selection with
`echo '{"repositoryRoot":"<root>","engine":"<claude|codex|cursor>"}' | openplanr delegate probe --input - --json`,
or use `"profile":"<name>"` in place of `engine`. Inspect `result.selected.identity`
(missing means sign-in was not checked) and `result.selected.destination.class`.
For a local run, verify the effective destination and never fall back to a cloud model.
Without `openplanr`, a local run cannot
be confirmed: stop and ask the user to install it. Sign-in stays in each engine's own CLI.

A saved profile runs only through [the CLI path](references/openplanr-cli.md).
Pass the exact selected profile name to both probe and prepare. Use that path
also when the user requests recorded context, custody, checks or resume.
For an engine default, use the native loop below.

## Native loop

1. **Worktree.** From a clean base, `git worktree add -b planr-delegate/<slug> <dir> HEAD`
   with `<dir>` outside the checkout. Copy any uncommitted parent file the task needs,
   then commit it there with `--no-verify` as the base. Record the base commit.
2. **Brief.** Write it to a file outside the worktree: goal, current state, scope paths,
   paths not to touch, the repository's real gate commands, the report you expect back,
   and "Do not commit." Include required ignored planning files by path; never summarize
   a required source.
3. **Run.** Start the native CLI in the worktree with its edit permission and the brief,
   as [native commands](references/native-commands.md) shows. Check each command and
   flag against the installed `--help` first and name any you could not verify. No
   bypass, force, yolo or approve-all flags.
4. **Observe.** Read its final message, then `git -C <dir> add -A` and
   `git -C <dir> diff --cached --stat <base>` and the full diff. A summary is a claim,
   not evidence.
5. **Review and integrate.** Every changed path must be in scope. Run the gates
   yourself in the worktree. Send findings back to the same session; do not fix its
   work yourself. When accepted, write `git -C <dir> diff --cached --binary <base>` to a
   patch, run `git apply --check` then `git apply` in the parent checkout, and remove
   the worktree and branch. The delegate never commits; you commit only when the user
   asked. Keep the worktree on any stop.

## Stops

| Stop | Condition | Next |
|---|---|---|
| No local shell | The host cannot run commands, such as ChatGPT | Say that delegation needs a coding agent with a shell. |
| CLI missing | The engine's command is not on `PATH` | Name its install command; do not install it yourself. |
| Not signed in | The probe's `identity.state` is `signed-out`, or the run reports a sign-in failure | Show the probe's `nextAction`, or ask the user to sign in with that CLI's own login. |
| API-key sign-in | The probe's `identity.state` is `api-key` | Tell the user before running and let them choose whether to continue. |
| Not local | The user asked for a local run and the probe's `destination.class` is not `local`, or `openplanr` is not on `PATH` | Stop and ask the user to fix the routing or install `openplanr`; never fall back to a cloud model. |
| Out of scope | A changed path is outside scope or in a protected path | Send it back, or ask the user to widen the scope. |
| Gates fail | A gate exits non-zero | Send the output back to the same session; integrate nothing. |
| Patch conflict | `git apply --check` fails | Report the paths; never overwrite the user's edits. |

## Return

Lead with the outcome: integrated, sent back, or stopped (name the stop). Then the
changed files with line counts, each gate with its exit code, the delegate's own claims
labelled as claims, the worktree and branch if kept, and a `Next:` line. After an
integration the user did not ask you to commit, that line offers the exact command:
`git add <changed paths> && git commit -m "<type(scope): summary>"`.
