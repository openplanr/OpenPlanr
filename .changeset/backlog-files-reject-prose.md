---
"openplanr": patch
---

`openplanr backlog add` and `backlog update` now refuse a `--files` entry that contains spaces unless that path exists in the project, so a description containing spaces is no longer stored as a path. `backlog add` now keeps text given together with `--title` as the description, placed first, right after `add`, or after `--`; if `--data` also has a description, the command stops with an error.
