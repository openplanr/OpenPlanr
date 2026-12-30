---
"openplanr": patch
"@openplanr/dashboard-app": patch
---

In the dashboard's List rows, inspector, full detail, graph and search, an ADR now shows the decision it records, such as Accepted, Proposed or Superseded, instead of Outstanding. Status groups, filters, sorting and counts are unchanged: there, and on the Board and in Activity, an ADR still counts as Outstanding. An ADR without a decision says "No status recorded", and one with other wording says "Unknown status" next to that wording. What the record adds, such as a partial supersession, and an open dependency each show next to the decision instead of replacing it.

`openplanr graph --json` also reads the decision from a `## Status` section when an ADR has no frontmatter and no `- Status:` line.

`openplanr search --status` now filters ADRs without frontmatter by their recorded decision. Before, it listed every one of them for any status. For all ADRs it matches the decision the status starts with, so `--status accepted` also finds "Accepted; superseded in part by ADR-003".
