---
"openplanr": patch
---

The Claude Code marketplace plugin (`/plugin install planr@openplanr`) no longer includes the `delegate` skill, so `/planr:delegate` goes away for its users on update, and its `openplanr` and `ship` skills and README no longer route work to another coding agent. The Claude Code plugin that `openplanr setup` installs, and the Codex and Cursor packages, keep `delegate`. The Claude Code plugin manifest now declares its icon.
