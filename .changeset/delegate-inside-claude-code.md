---
"openplanr": minor
---

In Claude Code, `/planr:delegate` now asks which agent should do the work: a Claude helper inside your session, Codex or Cursor. The helper edits a separate Git worktree and has no shell. Codex and Cursor run through `openplanr delegate`: you see one text with the task, the files in scope, the tests, the exact command and what its sandbox does not hold, and nothing starts before you say yes. They need `openplanr` 3.9.0 or later.

The Claude Code plugin no longer starts a second Claude Code, and it no longer uses saved profiles or local models. For those, run `openplanr delegate` in a terminal.

`openplanr delegate` now always runs Codex and Cursor in their sandbox, also in a terminal:

- Codex runs with `--sandbox workspace-write`. It no longer keeps `danger-full-access` from your settings, and it stops if they ask for `read-only` or your own permission profile.
- Cursor runs with `--sandbox enabled`. It stops if its approval mode is anything but the allowlist, such as Run Everything, or if a sandbox file is read-only.
- A settings file that cannot be read stops both.
- Codex and Cursor runs prepared before this update cannot be started or continued. You can still review, apply and clean them up.

Claude Code and custom engines run as before. `prepare` now accepts `checks` and `preparation` and then returns the approval text; the JSON `contract` is 2.
