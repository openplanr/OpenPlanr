---
"openplanr": patch
"@openplanr/dashboard-app": patch
---

Commands copied from the dashboard no longer print an empty report. A task still copies `/planr:ship <id>`. A spec, epic, feature, story, backlog item, quick task or sprint copies its own command, for example `openplanr epic show EPIC-001`, which prints that item. An ADR, or a story inside a spec, offers no command, because none prints it. Tasks numbered `TASK-001`, the default for `openplanr task create`, now offer their command too.
