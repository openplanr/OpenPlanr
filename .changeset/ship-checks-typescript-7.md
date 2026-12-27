---
'openplanr': patch
---

`openplanr ship checks` now reports new TypeScript files that no tsconfig includes on TypeScript 7 projects too. It lists each tsconfig's files with the project's own `tsc`, without type-checking. When the installed TypeScript cannot list them, the new warning `TYPESCRIPT_UNSUPPORTED` says why; `TYPESCRIPT_UNAVAILABLE` now only means that the package is missing. Results on TypeScript 5 and 6 are unchanged.
