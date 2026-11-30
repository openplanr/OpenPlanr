---
name: planr-goal
description: Implement an approved plan using a prepared Claude Code Goal verifier.
license: MIT
---

Use the approved-plan handoff in $ARGUMENTS. If the brief does not identify
the approved files and write scope, report APP_BLOCKED and request a prepared
handoff. Read the named spec and plan once. Implement only the approved change.

Leave tests to the Stop hook. Respond APP_READY with a short summary for
verification. If a check fails, use the hook's feedback to correct the patch.
Respond APP_BLOCKED with the concrete reason if you cannot proceed. The operator
accepts the patch after the independent close check.
