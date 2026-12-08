---
"openplanr": minor
---

`openplanr rules generate` now writes one shared guide to `AGENTS.md` for Claude Code and Codex, and creates `CLAUDE.md` as the single line `@AGENTS.md` instead of writing a separate guide that could drift from `AGENTS.md`. The generated guide no longer lists current epics and features.

Migration: an existing `CLAUDE.md` with the OpenPlanr managed block has only that block replaced with `@AGENTS.md`, and a notice says so. Any other `CLAUDE.md` that does not import `AGENTS.md` is left unchanged with a warning; `openplanr doctor` reports a `CLAUDE.md` that still holds a guide from an earlier version. A template override of `rules/claude/CLAUDE.md.hbs` is no longer read, and `rules generate` warns when one exists. When both Claude Code and Codex are targets, the shared guide writes skill invocations in the Claude Code form (`/planr:plan`) with a note that Codex uses `$planr:<skill>`, and lists the delegated agents. Projects that target only Claude Code now get an `AGENTS.md`, and if `claudeConfig` and `codexConfig` name different folders, each folder gets its own copy of it.
