---
'planr-pipeline': patch
'@openplanr/artifact': patch
---

Update parse5 to 8.1.1 (GHSA-wp8c-jm64-5g84): unpaired low surrogates and very deep nesting no longer throw, and pages with `<` or `>` in an attribute, `&#13;` or an interrupted character reference can get a new digest when bundled again, which makes their earlier reviews stale.
