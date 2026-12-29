---
"openplanr": minor
---

In Claude Code, `/planr:delegate` now asks which agent should do the work: a Claude helper inside your session, Codex or Cursor. The helper edits a separate Git worktree and has no shell. Codex and Cursor start only after you see the exact command and say yes, and always with their sandbox flag. Before Cursor starts, you confirm that Run Everything is off.

The Claude Code plugin no longer starts a second Claude Code. It no longer uses saved profiles, recorded runs or local models, and it no longer checks the sign-in and destination before a run. For those, run `openplanr delegate` in a terminal. The Codex and Cursor versions of the skill stay the same.
