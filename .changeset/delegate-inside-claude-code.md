---
"openplanr": minor
---

In Claude Code, `/delegate` now asks which agent should do the work: a Claude helper inside your session, Codex or Cursor. The helper edits a separate Git worktree and has no shell. Codex and Cursor start only after you see the exact command and say yes, and always with their sandbox on.

The Claude Code plugin no longer starts a second Claude Code, and it no longer uses saved profiles, recorded runs or local models. For those, run `openplanr delegate` in a terminal. The Codex and Cursor versions of the skill stay the same.
