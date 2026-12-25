---
'planr-pipeline': patch
'@openplanr/artifact': patch
---

Update parse5 to 8.1.1 (GHSA-wp8c-jm64-5g84), so unpaired low surrogates in an HTML string no longer throw. `<` and `>` in attributes are now escaped: a page that has them gets a new digest when it is bundled again, so its earlier approved reviews show as stale although the file did not change, and it has to be reviewed again.
