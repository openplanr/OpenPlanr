---
'openplanr': patch
---

Pages and designs with thousands of nested elements now open for review instead of failing with a call stack error, and the HTML parser is updated to a version without a known security advisory. After the update, a page with `<` or `>` inside an attribute gets a new digest when it is bundled again, so its earlier approved reviews show as stale although the file did not change, and it has to be reviewed again.
