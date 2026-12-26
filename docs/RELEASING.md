# Releasing OpenPlanr

`openplanr`, `planr-pipeline`, and `@openplanr/protocol` are versioned independently
with [Changesets](https://changesets.dev/guide/getting-started); every other workspace
is private MIT source. Package versions never rename or reset schema and document
versions. Published versions are immutable: a correction is a new version.

## Before a change reaches main

Every change to a published package carries a changeset. Removing supported CLI
behavior requires a major CLI release with replacement instructions; the pipeline
follows its documented pre-1.0 compatibility policy. Run the full gates on the branch:

```bash
npm ci
npm audit --omit=dev --audit-level=high
./node_modules/.bin/playwright install chromium
npm run generate && git diff --exit-code HEAD --
npm run build && git diff --exit-code HEAD --
npm run lint
npm test
npm run verify
npm run changeset -- status
```

Use Node.js 24 (`.nvmrc`) for development. Supported versions are declared in
[package metadata](../package.json); CI verifies published packages on their supported Node.js 22 and 24 lines, and on Node.js 26
without blocking until it becomes LTS. `release-proof.yml` (manual) repeats the immutable package
proof on both lines. Do not freeze checks to historical version strings or edit
old schema versions to match a package bump.

The [published CLI](../packages/cli/package.json) and
[workspace tooling](../package.json) declare their own dependency compatibility.
Workspace tooling has a narrower range because of its development dependencies. Standalone
[Protocol](../packages/protocol/package.json) declares Node.js 22.13 as its floor, and
Workspace CI's static job imports it on exactly that release. Use the latest supported
LTS patch for routine work.

## Publication gates

Pull requests merge with the two [verification](../CONTRIBUTING.md#pull-request-verification)
statuses and without a merge queue. Before it installs anything, `publish-packages.yml` runs
`scripts/release-train/verified-commit.mjs`, which accepts a commit only when all of this holds:

- The commit is on `main`. Later commits on `main` do not matter.
- Exactly one pull request was merged into `main` as this commit, from a branch in this repository.
- The commit has the same Git tree as the head of that pull request.
- The newest `verify/ci` and the newest `verify/browser` status of that head are successes that
  `AsemDevs` posted before the merge. The account is matched by its GitHub id, which the script
  holds, so another verifier takes a reviewed change to the script.

Anything else is refused with the reason in the job summary. A refused commit is delayed, not
prevented: a verified pull request merged later contains its content and can publish it. Review the
refused commit before merging on top of it. If the pull request was merged moments before, GitHub may not
have linked it to the commit yet; rerun the failed job. The job also fails, with the reason in the
summary, when GitHub does not answer a call for these checks of the release commit within 60 seconds
or its answer cannot be read.

An accepted commit's job summary lists the text of its statuses and of every commit since the last
`openplanr` tag, with notes such as "Windows not checked", "fewer tests" and "CI files changed". A
listed commit whose own content does not pass the rule is marked "not verified" with the reason. When
a call for the list fails, the entry, or the whole list, reads "could not be read" with the reason.
Neither refuses the release. Read the list before approving. The statuses rest on the maintainer's account: a token
with the `repo` scope of that account can post them, merge and approve the release.

You can check any commit without publishing. The command only reads and needs a signed-in `gh`:

```bash
node scripts/release-train/verified-commit.mjs --repo openplanr/OpenPlanr --commit <full SHA>
```

The workflow publishes through npm trusted publishing
(npm 11.5.1 or later, Node 22.14 or later) with provenance. Each pending package is
independently installed, audited, rebuilt, checked for tracked drift, and packed; the
packed archive is the one published. Protocol publishes before the pipeline, and the
pipeline before a CLI that requires those registry versions. Contributor CI has
read-only permissions and no publication credentials.

Settings the train depends on: the protected `npm-release` environment with its
required reviewer, npm trusted publishers for organization `openplanr`, repository
`OpenPlanr`, workflow `publish-packages.yml`, environment `npm-release`; repository
variable `NPM_PUBLISH_ENABLED=true`; and the release GitHub App (variable
`RELEASE_APP_ID`, secret `RELEASE_APP_PRIVATE_KEY`) installed on `openplanr/OpenPlanr`
and `openplanr/marketplace` with Contents and Pull requests write access, together with
"Allow auto-merge". Without the App variable the `version` job of `version-pr.yml` and the
`marketplace` job of `publish-packages.yml` skip themselves; publish and tag steps still run.

## Release train

Publication is automated from `main`. By hand, a maintainer verifies and merges the version
PR and approves the `npm-release` environment once per release. The maintainer also merges the
marketplace PR that a CLI release opens, unless `MARKETPLACE_DIRECT_PUSH` is `true`. While Nightly is
disabled, the maintainer also runs the suites listed under [Nightly suites](#nightly-suites).

1. **Version PR.** `version-pr.yml` runs on every push to `main`. When changesets are
   pending it opens or refreshes `chore(release): version packages` (branch
   `changeset-release/main`) with `npm run version-packages:ci`: `changeset version`,
   `scripts/release-train/cli-version.mjs` (which fails unless the new CLI version is
   above every published one, see [Versions and cadence](#versions-and-cadence)),
   `scripts/release-train/sync-lockfile.mjs` (which copies the new workspace versions and
   internal ranges into `package-lock.json` without re-resolving third-party packages, so
   `npm ci` still accepts it on every supported Node line), and `npm run generate` so the
   Protocol projections and plugin manifests are inside the PR. The
   PR is opened by the release GitHub App, so Workspace CI runs on it, and `verify:pr` needs
   `--approve-commit` for it. Run the [Nightly suites](#nightly-suites) first. Merging it is
   the release decision.
2. **Publish.** `publish-packages.yml` runs on every push to `main`. Its `plan` job lists the
   public package versions that commit declares but npm does not have
   (`scripts/release-train/plan-release.mjs`); with nothing pending it ends there. Otherwise
   `verify` applies the [rule above](#publication-gates), rebuilds the exact commit,
   checks for tracked drift and packs every pending package with its publication proof;
   `publish` waits for the one `npm-release` approval, then publishes in dependency order (Protocol → pipeline →
   CLI) through npm trusted publishing, refusing any existing version with different
   bytes and waiting for each publication to be visible before its dependents
   (`scripts/release-train/publish-archives.mjs`). The same job creates the package-qualified
   annotated tags and GitHub releases (changelog section plus the publication evidence;
   only the CLI release is marked Latest).
3. **Marketplace.** `verify` holds every host plugin bundle to instructions only
   (`scripts/skills/plugin-artifact-validation.mjs`) and records the Claude plugin's SHA-256;
   `marketplace` refuses an artifact with any other digest. It then projects the generated Claude plugin into `openplanr/marketplace`
   (`plugins/planr/`, `.claude-plugin/marketplace.json`, the README plugin table), checks the
   projected tree with the same rules and the marketplace entry policy, and
   opens a PR there, or pushes to its `main` when the repository variable
   `MARKETPLACE_DIRECT_PUSH` is `true`.
4. **Fallback.** `workflow_dispatch` on `publish-packages.yml` publishes all pending
   packages or one named package and version, with the same gates. Use it too when `[skip ci]`
   in a commit message kept the workflow from starting.

One run publishes at a time, and later ones wait for it, also while it waits for its approval. At most
100 runs wait; GitHub cancels further ones and does not guarantee the order of the waiting ones. To
repeat a run that failed or was cancelled, use `gh run rerun <run id>` within 30 days; it publishes
the same commit after the same checks. The next push to `main` also publishes what is still pending,
unless it adds a changeset: `plan` fails while a version waits for npm and a changeset is pending.

## Nightly suites

`verify/ci` and `verify/browser` do not cover the suites in `nightly.yml`. While that workflow is
enabled, `version-pr.yml` starts it on the version pull request: read its result before merging.
While a maintainer has disabled it, `version-pr.yml` only warns in its job summary. Then run these
before merging, the first two in a clean, installed, generated and built checkout of
`changeset-release/main`:

```bash
npm test --workspace=openplanr
npm run verify:packed:strict
gh workflow run release-proof.yml --ref changeset-release/main
```

They cover the CLI integration suites, the packed proofs on Node.js 22 and 24 and the dependency
audit. These stay unproven: the Node.js 22 contributor suites, the packed proofs on Node.js 26, the
landing custody tests on Node.js 22 and 26, CLI coverage, Firefox and WebKit, the stuck browser
launch test, the timing traces, and the published-package first runs on Linux and Windows.

## Versions and cadence

- **Numbering.** `openplanr`, `planr-pipeline` and `@openplanr/protocol` use plain SemVer,
  taken from the changesets: `patch` for fixes, `minor` for features, `major` for breaking
  changes. `cli-version.mjs` fails the version step rather than produce a CLI version at
  or below one already published.
- **History.** `openplanr` 2.2639.0 to 2.2641.x used `<major>.<YYWW>.<n>`, numbered by
  release week; 3.0.0 returned to plain SemVer.
- **Cadence.** Merge the version PR once a week. Release a patch on another day only for
  an urgent fix.

## After publication

Every release proves three things: the registry integrity matches the packed archive,
the SLSA attestation names the released commit and workflow run, and the archive is the
one packed from that commit in the same run. That evidence lives in the npm provenance
attestation and in each GitHub release, not in a tracked file;
[verifying a release](PROVENANCE.md) explains how to check it. Re-verify by hand only
when a run is in doubt: `npm audit signatures` in a clean install, or a rebuild from the
tagged commit compared file by file. Historical `v*` tags are
preserved; new tags are package-qualified (`openplanr@2.2.1`) so independent releases
never collide.
