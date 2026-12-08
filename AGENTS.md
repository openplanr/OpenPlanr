# Working in OpenPlanr

OpenPlanr is a workspace monorepo for the CLI, protocol, skills and runtime packages.
Read [CONTRIBUTING.md](CONTRIBUTING.md) for the complete contributor workflow and
[architecture](docs/architecture/README.md) for ownership boundaries.

## Setup

- Use Node 24 from `.nvmrc` and the root npm lockfile; there is one lockfile for every workspace.
- From the root: `npm ci`, `npm run generate`, then `npm run build`. `npm ci` also installs the
  Git hooks, and `check:generated` and packed checks need generated and built output.
- Browser checks need Playwright's browser: `./node_modules/.bin/playwright install chromium`.
- Do not install independent dependency trees inside workspace packages; CI installs only the root lockfile.
- Generation writes tracked projections and ignored host distributions; review its diff.

## Checks

- While iterating: `npm run test:focused` and `npm run lint`; the full CLI suite runs
  several sharded and heavy suites.
- Run a workspace's CI-aligned tests with `npm test --workspace=<package name>`, which runs the
  tests that workspace's CI job runs; the CLI's also runs suites CI runs only nightly (see
  CONTRIBUTING). Use the name from its package metadata.
- For package/runtime changes: generate, lint, build, `npm test`, then `npm run verify`, in that
  order, because packed-package checks need the compiled exports.
- `verify` covers generated assets, boundaries, docs, focused tests and packed behavior;
  it does not replace full workspace tests or browser coverage.
- For cross-package CI parity, use `npm run verify:ci`; see CONTRIBUTING for its limits.
- UI changes need the relevant browser workflow and visual verification. Report
  missing browsers, skipped checks and unavailable services explicitly.

## Constraints

- Edit canonical skill sources under `skills/`, role sources under `agents/`,
  and domain code in its owning workspace. Do not hand-edit generated projections:
  `npm run generate` overwrites them and `check:generated` fails on the difference.
- Run `npm run check:generated` and `npm run check:boundaries` after generation; tracked files
  must reproduce from source without changes.
- Read nested instructions before changing `packages/cli` or `packages/pipeline`.
- Keep private planning, credentials and machine-specific paths out of public files; the
  repository is public and `npm run check:docs` rejects internal identifiers in docs.
- Published-package behavior changes need a changeset, from which release versions and
  changelogs are built; documentation must claim only verified behavior. Follow the existing release process, not an ad hoc publish.
- Hooks are a convenience, not evidence that the full verification passed: CI does not
  install them, the pre-push hook skips the CLI and pipeline suites, and `HUSKY=0` skips them.
- Task briefs define scope and reporting; they do not replace repository checks.
