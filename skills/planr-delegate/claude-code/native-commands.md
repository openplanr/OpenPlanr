# Native commands for Codex and Cursor

Checked against the help of codex-cli 0.175.0 and Cursor agent 2026.11.05. Flags change between
versions: run `codex exec --help` or `agent --help` first, and stop if a flag below is missing.
Never leave out the sandbox flag, and add no flag that skips approvals or widens access.

`<dir>` is the worktree, `<brief>` the brief file and `<out>` a folder outside the worktree.

## Run

| Agent | Command |
|---|---|
| Codex | `codex exec --json -o <out>/last.md -C <dir> --sandbox workspace-write [-m <model>] - < <brief> > <out>/events.jsonl` |
| Cursor | `agent -p --trust --sandbox enabled --workspace <dir> --output-format json [--model <model>] "$(cat <brief>)" > <out>/result.json` |

## Session and correction

Record the session id: `thread_id` in Codex's `thread.started` event, or `session_id` in
Cursor's `result.json`. Send a correction only to that session, never to "the latest" one
(`--last`, `--continue`). Codex's flags come before `resume`, which refuses `-C` and
`--sandbox`.

| Agent | Command |
|---|---|
| Codex | `codex exec --json -o <out>/last.md -C <dir> --sandbox workspace-write resume <session-id> - < <correction> > <out>/events-2.jsonl` |
| Cursor | `agent -p --resume <session-id> --trust --sandbox enabled --workspace <dir> --output-format json "$(cat <correction>)" > <out>/result-2.json` |

## Several tasks

Give each task its own yes, worktree, branch and brief. Run them one at a time unless the user
asked for parallel runs and their scopes do not overlap. Integrate and test each patch before
the next one.
