---
"openplanr": patch
"planr-pipeline": patch
"@openplanr/dashboard-app": patch
---

The dashboard now shows the decision an ADR records, such as Accepted, Proposed or Superseded, instead of Outstanding. The List, inspector, full detail, graph and search all show the same words. An ADR without a decision says "No status recorded", and one with other wording says "Unknown status" next to that wording. What the record adds, such as a partial supersession, and an open dependency each show next to the decision instead of replacing it.

`openplanr graph --json` and the dashboard also read the decision from a `## Status` section when an ADR has no frontmatter and no `- Status:` line.

`openplanr search --status` now filters ADRs without frontmatter by their recorded decision. Before, it listed every one of them for any status. For all ADRs it matches the decision the status starts with, so `--status accepted` also finds "Accepted; superseded in part by ADR-003".
