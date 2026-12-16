---
"openplanr": patch
---

`openplanr backlog add --files` now rejects entries with spaces so a trailing description is not stored as a path. Put the description first, use `--title`, or end the path list with `--`.
