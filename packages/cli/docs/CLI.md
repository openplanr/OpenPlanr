# openplanr CLI reference

> Every command and flag of the `openplanr` CLI.
> Package: `openplanr` | Binary: `openplanr` (alias: `opr`)

---

## Installation

```bash
npm install -g openplanr

# Verify
openplanr --version
```

---

## Agent-Friendly / Non-Interactive Mode

The CLI auto-detects non-TTY environments (CI, coding agents) and skips interactive prompts by using sensible defaults. You can also opt in explicitly:

```bash
# Explicit flag
openplanr epic create --title "My App" --yes
openplanr task create --story US-001 --title "Implement approved story" --yes

# Auto-detected (no TTY)
echo "" | openplanr epic create --title "My App"
```

**Behavior in non-interactive mode:**

- Confirmations return their default value (usually `yes`)
- Select menus pick the first/primary option (e.g., "Save" for epics)
- All skipped prompts are logged with `[auto]` prefix in dim output

---

## Global Options

These options apply to **all** commands:

| Flag                   | Description                             | Default           |
| ---------------------- | --------------------------------------- | ----------------- |
| `--project-dir <path>` | Set project root directory              | Current directory |
| `--verbose`            | Enable verbose output                   | `false`           |
| `--no-interactive`     | Skip interactive prompts (use defaults) | `false`           |
| `-y, --yes`            | Auto-accept all prompts (alias for `--no-interactive`) | `false` |
| `-V, --version`        | Print version                           | —                 |
| `-h, --help`           | Show help                               | —                 |

---

## Commands

### `openplanr company`

The company route connects an explicitly configured workspace to selected local artifacts. Existing encrypted token shares remain separate. Sign in through the browser and choose the organization in the identity provider's consent screen:

```bash
openplanr company login
```

The normal customer flow needs no service URL or output flag. For a remote or
headless session, print the authorization URL instead of launching it:

```bash
# Print the browser URL instead of launching it; open it on this same computer
openplanr company login --no-open --timeout 300
```

Successful sign-in and sign-out show a short confirmation. To switch accounts,
run `openplanr company logout` before signing in again. Recovery and cleanup warnings
remain visible. Structured output with status details and error codes is available
for automation:

```bash
openplanr company login --json
openplanr company logout --json
```

Hosted commands use `https://api.openplanr.dev` by default. `--api-url <origin>` is an advanced override for local development, staging, and self-hosted testing; customers do not need to copy a service URL.

The API advertises its configured public OAuth client through `/.well-known/openplanr-company-auth`. The CLI uses authorization-code/S256 PKCE, a temporary `127.0.0.1` callback, issuer/state validation and discovered same-origin token endpoints. A client secret is never required. This follows [Clerk's CLI pattern](https://clerk.com/blog/adding-clerk-auth-to-your-cli) and [OAuth configuration contract](https://clerk.com/docs/guides/configure/auth-strategies/oauth/how-clerk-implements-oauth). Public-client registration and live acceptance are deployment setup; the command never registers clients automatically.

Access tokens renew before their returned expiry, with refreshes serialized across CLI processes. Token generations live in the existing OS keychain or encrypted local credential backend; the result discloses the backend. Private metadata pins that backend and supports recovery if token storage succeeds before an interrupted metadata update. An uncertain exchange never automatically reuses a possibly consumed refresh token. Sign out and sign in again when renewed authorization cannot be recovered.

Logout revokes saved refresh and access tokens before removing their local references. A remote failure preserves disabled credentials for retry. `--local-only` intentionally skips remote revocation. Partial or unknown revocation is reported when an interrupted exchange could have issued an unavailable token; review the application authorization in the identity provider. Credential-cleanup failure also remains visible and retryable. Logout does not sign out the browser. `PLANR_COMPANY_TOKEN` and `company connect --token-stdin` are explicit developer fallbacks, with no automatic renewal; an environment override must be unset separately. Never put tokens in command arguments or chat.

Publication selects one repository-relative JSON, Markdown, SVG or HTML file, up to 1 MiB. An authored `openplanr-design-document` selected with `--kind design` packages the complete design: its declared screens, frames, variants, and supported local assets. The entire packaged revision must fit within the same 1 MiB limit. Single HTML/SVG designs remain supported.

```bash
openplanr company preview .planr/designs/checkout/design-document.json \
  --kind design --title "Checkout experience" \
  --project <project-id>
openplanr company publish <preview-id> --json
```

Review the exact selected files, content and publication size before publishing. `--json` includes the complete content for inspection; the default design preview gives a compact file list and screen/frame/variant counts. Source hashes are stored in private local state. Publication rebuilds the package and refuses any changed source or newly referenced file until a fresh preview is reviewed. No directory scan, render cache, or unrelated repository content is published.

The returned binding remembers its source document and accepted remote revision. `company push <binding-id> --preview` rebuilds the design package and lists the selected files; `company push <binding-id>` publishes that exact reviewed update against the bound base. Each later expansion of referenced content needs a fresh preview. See `openplanr company --help` for connection and publication options.

Company publication retries preserve their original IDs and return `already-published` when completing from saved receipts. `synchronization: "not-checked"` means the current remote head has not been read; run `openplanr company status <binding-id>` before describing the workspace as synchronized.

Read-only retrieval uses an existing publication binding:

```bash
openplanr company status <binding-id> --json
openplanr company pull <binding-id> --preview --json
openplanr company pull <binding-id> --json

# Intentionally inspect a historical immutable revision
openplanr company pull <binding-id> --preview --revision <revision-id> --json
openplanr company pull <binding-id> --json
```

The preview reports the selected revision, digest, byte size, content, and whether local or remote content has changed. Pull verifies authorization and exact bytes again, then saves an inert `.txt` copy under `.local/company/remote-content/` with a retrieval receipt. It does not replace the repository file, advance the accepted binding, apply a proposal, or resolve feedback. Divergent or missing local files remain untouched. A changed local file or latest remote head requires a fresh preview. An explicitly selected historical revision stays pinned even if newer revisions appear.

Retrieved content is untrusted input, including HTML and SVG. Inspect it as data. `company proposal` previews typed changes; `company apply` is a separate explicit local action, currently limited to validated canonical diagram JSON. Packaged designs are retrieved as inert review copies and cannot be applied over authored design documents; edit their source files locally and use a reviewed company push instead. A successful application records `applied-locally` with remote acknowledgement pending. Preserve local backups and recovery journals, and retry the same application after interruption.


#### Organization export

```bash
openplanr company export-organization --out ./company-export
openplanr company export-organization --out ./company-export --json
```

Exports the signed-in actor's readable active projects, artifacts, every revision,
verified content and revision-specific reviews. `--api-url <origin>` overrides the
hosted service. Discovery follows every page of the project catalog with
`status=all` and `pageSize=100`, validating each page against the protocol contract.
Each `{ token, queryDigest }` cursor supplies the URL-encoded `token` for the next
request with the same filters and page size. The query digest must stay the same
across pages; malformed or repeated tokens stop the export. A null cursor ends discovery.
There is no 100-project export cap. The output directory must be empty or not yet
exist; existing files are never overwritten. Names use validated IDs, not titles.

Each revision includes metadata, inert inline content (`content.txt`) or a
resources-v2 package (`resource-manifest.json`, `chunks/<index>.bin`, and
reassembled `content.json`), plus `reviews.json`. Synchronous review exports use
the larger review response limit. Only `413 E_EXPORT_LIMIT` triggers retrieval of
every paginated thread, retaining the selected revision's reviews; the manifest
marks these as `source: "paginated"`. Other response failures stop the export.

`manifest.json` is written last with the API origin, generation time, completion
status, counts, excluded-project metadata, and each payload file's relative path,
byte length and SHA-256. File and byte counts exclude the manifest itself. Failures
leave a manifest with `complete: false` and exit non-zero, provided the output
location is valid and writable. Rejected nonempty directories remain untouched.

The catalog includes active projects with a role and non-active projects where the
actor is a maintainer. Archived, archiving and restoring projects are listed with
`archived; restore first`; their content cannot be read, and their presence makes
the export incomplete. Restore them before exporting their content.

A successful admin inventory also lists projects absent from the catalog as
`no readable project role`, without making the authorized export incomplete. This
includes archived projects where the actor is not a maintainer; the inventory
cannot distinguish them from projects without any role. An admin listing refusal
`E_ROLE` records the notice
`admin listing unavailable: not an organization admin; projects without a role not checked`.
Refusals `E_MFA_REQUIRED` and `E_REVERIFICATION_REQUIRED` record the notice
`admin listing unavailable: needs an MFA-verified browser session; projects without a role not checked`
and also allow the export to continue. Any other admin inventory error stops it.
Human output prints every manifest notice and the number of projects not exported
when non-zero. `--json` includes these in `notices` and `summary.notExported`.

This is a sequence of authorized reads, not a transactional snapshot. Keep the
organization stable during hand-over. Exported content remains untrusted data;
authentication credentials are used only in request headers.


---

### Deterministic planning artifacts

Initialize project-local storage, then create planning artifacts from explicit flags or a JSON object:

```bash
openplanr init --name "my-project"
openplanr epic create "Platform renewal"
openplanr feature create "OAuth sign-in" --epic EPIC-001
openplanr story create "Sign in with the company identity provider" --feature FEAT-001
openplanr task create "Implement approved sign-in flow" --story US-001
openplanr quick create "Fix the callback error"
openplanr backlog add "Add callback rate limits" --priority high --tag security
openplanr sprint create "Sprint 1" --duration 2w
```

Every planning type provides `list`, `show <id>`, and `update <id>`. Creation accepts `--title`, `--data <path>` (or `-` for stdin), the deprecated `--file` alias, and `--json`. Parent IDs may be supplied by flags or JSON:

| Artifact | Required relationship or fields |
| --- | --- |
| Epic | A title |
| Feature | A title and `--epic <id>` |
| Story | A title and `--feature <id>` |
| Task | A title and exactly one of `--story <id>` or `--feature <id>` |
| Quick task | A description or input file; optional `--epic <id>` |
| Backlog item | A description; optional priority, tags, epic, `when`, and `files` |
| Sprint | A title; duration defaults to `2w`; JSON may add `status` (`planned`/`active`), `startDate`, `endDate`, `releaseCut`, `capacityDays`, `refinedAt` and `batches` |

Use deterministic JSON when an agent or integration supplies complete fields:

```bash
openplanr epic create --data epic.json --json
openplanr feature create --data feature.json --json
openplanr task create --data - --json < task.json
```

`openplanr update <ids...>` supports bulk status changes. `--all-done` and `--all-pending` also update canonical task checkboxes for task and quick-task artifacts. Use each command's `--help` output for its exact options.

### Backlog metadata and filters

```bash
openplanr backlog add "Check callback failures" --when next-unit:#612 --files src/a.ts src/b.ts
openplanr backlog update BL-001 --files x.ts y.ts
openplanr backlog update BL-001 --when sprint:next
openplanr backlog list --open --files src/a.ts --json
openplanr backlog list --open --no-when
```

`add` accepts `--when <value>` and `--files <paths...>`, or the same `when` string
and `files` array in JSON `--data`. `update <id>` accepts both flags as replacements.
For `add`, put the title or description first, right after `add`, or after `--`
(`--files a.ts b.ts -- "description"`). Text given together with `--title` becomes the
description; if JSON `--data` also has a description, the command is refused. For `update`,
put the ID right after `update`. A `--files` entry containing spaces is refused unless that
path exists in the project, so a description containing spaces is not stored as a path. A
one-word description still looks like a path. For a path with spaces that does not exist
yet, use `files` in JSON `--data` with `add`; for an existing item, edit `files` in its
frontmatter. Files are distinct repo-relative paths without line numbers, absolute paths,
or `..` segments. Frontmatter uses a flow array: `files: ["src/a.ts", "src/b.ts"]`.

`when` accepts `next-unit:<ref>`, `sprint:<SPRINT-NNN or next>`, `trigger:<event>`,
and `declined:<reason>`. A next-unit reference can be a PR number, task or backlog
ID, or branch. Trigger events may be `date:YYYY-MM-DD`, `closed:<BL-NNN>`,
`merged:#<PR>`, `merged:<branch>`, `release:<pkg>@<semver>`, or other non-empty text.
`now` is a triage outcome and cannot be stored. JSON input also accepts
`unverified: true`; there is no `--unverified` flag.

`list` includes all statuses by default. `--open` excludes `closed` and `done`;
`--files` keeps items overlapping any supplied path; `--no-when` keeps items
without `when`, including blank values. Filters combine. `--json` returns
`{ "items": [...], "warnings": [...] }` with each
item's ID, title, status, project-relative path, files, and optional when. For old
items without `files`, listing derives distinct paths from body `file:line`,
`file:line:column`, or `file:line-line` evidence without rewriting the item.
Listing also accepts block-sequence `files`; an empty `files:` uses body evidence.
Invalid `when` or `files` skips that item with a warning.
Missing or unreadable `id` and `title` fall back to the filename; `status` falls back
to `open`. Each produces a warning, including for files without frontmatter. An
item is skipped if its filename cannot supply a fallback.
Other backlog schema violations warn while keeping the item. Each warning includes
the project-relative `path`, `field`, raw YAML `value` (or `"missing"`), and `message`.
The shared helper's `list --open` returns the same items and warnings.

Custom `backlog/backlog-item.md.hbs` templates receive `when`, `files`, and
`unverified` when provided. Those keys are post-written into the template's
frontmatter; omitted files become `[]` and an omitted `when` key is removed.
The custom template owns its body.

### `openplanr ids migrate`

By default each reservation creates a permanent empty marker under
`.issued-ids/`. Keep markers if anyone still uses an older CLI, skill or script.
An upgraded team can instead track one `.issued-ids` text file and a
folder-local `.gitattributes` rule. Each line holds a JSON pair such as
`["TEAM-123",42]`. The next reservation uses the highest number for each
literal prefix across records and documents, even after deletion or a failed
document write. Keep this file under version control with every reservation.
If the ledger falls below a maximum in HEAD or the Git index, allocation and
rollback stop. Reconcile each prefix with both versions before retrying.
Story reservations also count matching `<ID>-gherkin.feature` files, even
when the Markdown story is gone.

Stop all writers, reconcile outstanding branches and check for missing or
ignored planning files first. Upgrade everyone who writes to the folder.
Use a local Git checkout with writable Git metadata on the same filesystem,
and a supported Node version with built-in SQLite. Choose one configured
folder at a time with `--type backlog|epic|feature|story|task|quick|sprint`.
The same procedure works before the first item. Migration commands skip
the interactive upgrade offer and use the checkout containing the project,
ignoring inherited Git environment overrides.

```bash
openplanr ids migrate --type backlog --to compact --dry-run
openplanr ids migrate --type backlog --to compact --apply <fingerprint>
```

Review the folder, document and marker counts and per-prefix maxima. Replace
`<fingerprint>` with the preview's hash. Repeat the preview if the inventory
changes. Apply retains the previous storage and attributes in the reported
local Git backup directory. Keep that backup until verification succeeds.
The command never stages or commits anything.

Stage the old marker deletions, new ledger and folder attributes together.
`git add -u` alone can omit the replacements. For the default backlog, inspect
`git diff --cached --name-status`, `git show :.planr/backlog/.issued-ids` and
`git check-attr --cached merge -- .planr/backlog/.issued-ids`. Expect the
preview maxima and `union`. Commit as one change. Verify the same files and
rule in a fresh clone before resuming work.

Concurrent writers coordinate only within one worktree. Independent branches,
worktrees and clones can issue the same number. The scoped Git union rule
can preserve several maxima. The next reservation reduces duplicate records
to the largest value. Review merges for lost reservations and duplicate
documents, especially when formats differ. Older writers can reuse numbers
during a mixed merge. Never choose a lower maximum or discard displaced files.

If interrupted, keep writers stopped. Inspect `.issued-ids.migrating` for
the backup path. Save any partial results separately. Restore the original
storage and attributes from the backup, retaining originals still in place
if the move never happened. For a previously absent file remove only its
verified replacement. Reconcile any newer reservations before removing the
transition marker and repeating the preview. Never restore an old backup
over subsequent allocations.

To return to markers, stop writers again and run both steps below. Rollback
creates every marker through each **current** maximum, including gaps and IDs
reserved since conversion. Preview and apply both refuse more than 100,000
markers per folder or any marker Git would ignore. Check disk space and fix
ignore rules before retrying. Stage and
verify all markers and the removal of the compact rule and ledger together
before allowing older clients back.

```bash
openplanr ids migrate --type backlog --to legacy --dry-run
openplanr ids migrate --type backlog --to legacy --apply <fingerprint>
```

### `openplanr sprint` refinement

The `planr:sprint` skill judges every open item and selects a sprint; these commands store what it decides. Sprint statuses are `planned`, `active` and `closed`.

```bash
openplanr sprint create --data sprint.json --json            # name, releaseCut, capacityDays, optional batches
openplanr sprint refinement SPRINT-004 --data refinement.json # validate, store, fill the sprint body
openplanr sprint diff SPRINT-003 SPRINT-004                   # what moved between two runs
openplanr sprint apply SPRINT-004 --dry-run                   # preview the status write-back
openplanr sprint apply SPRINT-004 --yes --commit              # write it as one commit
openplanr sprint close SPRINT-004                             # record leftovers for the next run
```

| Command | Behaviour |
| --- | --- |
| `refinement <id> --data <path\|->` | Validates the refinement document (`schemaVersion: 1`, `sprintId`, `refinedAt`, `inputs`, `items[]`, `buckets{inProgress, planNext, blocked, closeOrDemote}`, `batches[]`, `refuted[]`), writes `.planr/sprints/<id>/refinement.json` and `refinement.md`, and rewrites the sprint's `## Tasks` as one checkbox per in-progress item grouped by batch (`- [ ] **BL-012** title · effort · [view](../backlog/…)`), keeping boxes that were already checked. Sets `taskIds`, `refinedAt`, `capacityDays` and `releaseCut` on the sprint. Refuses closed sprints. |
| `diff <from> <to>` | Compares two stored documents: bucket moves with score changes, added and removed items. |
| `apply <id>` | Writes each item's `targetStatus` and `targetPriority` (backlog only) and the `blockedBy` note of blocked items to the artifacts. Statuses must belong to the type's vocabulary unless `--force`. Needs `--yes` (or `--dry-run`); with `--commit` the touched files are committed as `chore(planr): refine backlog for <id>`. |
| `close <id>` | Sets `status: closed` and `closedAt`, and records `leftovers[]` (unchecked or unfinished `taskIds`) in `refinement.json` for the next run. |

Every command accepts `--json`. Failures use bounded codes such as `E_SPRINT_NOT_FOUND`, `E_SPRINT_REFINEMENT_INVALID` (with `$`-rooted diagnostics), `E_SPRINT_REFINEMENT_MISSING`, `E_SPRINT_APPLY_CONFIRMATION_REQUIRED`, `E_SPRINT_APPLY_STATUS_INVALID`, `E_SPRINT_CLOSED` and `E_SPRINT_ALREADY_CLOSED`. `openplanr status` lists the active sprint first with its release cut and checkbox progress, and `openplanr status --json` exposes it as `sprint`.


### `openplanr spec`

Spec-driven planning mode — third posture alongside agile + QT, designed for **planning *for* AI coding agents**. Each spec is a self-contained directory at `.planr/specs/SPEC-NNN-{slug}/` containing the spec doc, decomposed User Stories, decomposed Tasks, and any UI design assets. The artifact schema mirrors the [planr-pipeline](https://github.com/openplanr/OpenPlanr/tree/main/packages/pipeline) canonical protocol schemas under `schemas/v1.0.0/` — file Create/Modify/Preserve lists, Type=UI|Tech, agent assignment, DoD with build/test commands. The two products use one artifact contract; no conversion adapter ever.

The generated artifact contract and command examples in this section are the
packaged source of truth for spec-driven mode.

#### `openplanr spec init`

Activate spec-driven mode in the current project. Creates `.planr/specs/`. Adds `spec: SPEC` to `idPrefix` if missing. Idempotent.

```bash
openplanr spec init
```

---

#### `openplanr spec create`

Create a new spec — a self-contained directory with `stories/`, `tasks/`, `design/` subfolders.

```bash
openplanr spec create "Auth flow"
openplanr spec create --title "Auth flow" --slug auth --priority P0 --milestone v1.0
openplanr spec create "User Onboarding" --po @AsemDevs
```

| Option              | Description                                            | Required     |
| ------------------- | ------------------------------------------------------ | ------------ |
| `<title>` (positional) | Spec title (alternative to `--title`)               | No (one of `<title>` or `--title`) |
| `--title <str>`     | Spec title                                             | No           |
| `--slug <slug>`     | Explicit kebab-case slug; otherwise derived from title | No           |
| `--priority <p>`    | `P0` / `P1` / `P2` (default: `P1`)                     | No           |
| `--milestone <m>`   | Milestone label (e.g., `v1.0`)                         | No           |
| `--po <handle>`     | Product Owner handle                                   | No           |

**Output:** `.planr/specs/SPEC-NNN-{slug}/SPEC-NNN-{slug}.md` (plus empty `stories/`, `tasks/`, `design/` subdirs).

---

#### `openplanr spec shape`

Interactive 4-question authoring of a spec's body. Walks the PO through Context, Functional Requirements, Business Rules, and Acceptance Criteria. Optionally captures Out-of-Scope items and Decomposition Notes. Updates `status: pending → shaping`.

```bash
openplanr spec shape SPEC-001
```

**Refused in `--no-interactive` mode** — this command is interactive by design (it asks 4 sequential questions).

| Behavior | Detail |
| --- | --- |
| Question 1 | Context (opens your `$EDITOR`) |
| Question 2 | Functional Requirements (comma-separated) |
| Question 3 | Business Rules / Constraints (optional, opens `$EDITOR`) |
| Question 4 | Acceptance Criteria (comma-separated) |
| Optional | Out-of-Scope items + Decomposition Notes |
| Output | Regenerates `SPEC-NNN-{slug}.md` body from answers; preserves frontmatter (priority, milestone, po, ui_files) |

---

#### `openplanr spec validate`

Check one spec file against the specification contract. It reads the file and writes nothing.

```bash
openplanr spec validate SPEC-001
openplanr spec validate SPEC-001 --json
```

| Option     | Description                                                     | Required |
| ---------- | --------------------------------------------------------------- | -------- |
| `<specId>` | Spec ID to check                                                | Yes      |
| `--json`   | Print `{ ok, specId, file, violations[] }` instead of text      | No       |

**Rules:**
1. **`path`** — the file is `SPEC-NNN-{slug}/SPEC-NNN-{slug}.md`, and its frontmatter `id` and `slug` match that path.
2. **`frontmatter`** — the frontmatter is valid against the Protocol spec schema for the `schemaVersion` it declares (`1.0.0` or `1.7.0`): every required key (including `id`), allowed values, no unknown keys. A missing or unsupported `schemaVersion` is an error that lists the supported versions.
3. **`headings`** — the 13 contract headings, from `## Context & Goal` to `## Notes for Decomposition`, appear in order, and `## Scope Boundaries` has `### In Scope` and `### Out of Scope`. Other headings may sit between them.
4. **`acceptance-ids`** — every top-level item under `## Acceptance Criteria` starts with a unique `AC-NNN` id (a checkbox and bold markers before it are fine).

Each violation is printed with the file, the rule, and what was found. The command exits 1 when there is any violation or the spec is not found, and 0 otherwise.

---

#### `openplanr spec validate-plan`

Check a spec's stories and tasks (`stories/US-NNN-*.md` and `tasks/T-NNN-*.md` inside the spec directory). It reads the files and writes nothing. The spec file itself is checked by `spec validate`; the older `output/feats/` layout is not checked.

```bash
openplanr spec validate-plan SPEC-001
openplanr spec validate-plan SPEC-001 --json
```

| Option     | Description                                                            | Required |
| ---------- | ---------------------------------------------------------------------- | -------- |
| `<specId>` | Spec whose stories and tasks to check                                  | Yes      |
| `--json`   | Print `{ ok, specId, stories, tasks, violations[] }` instead of text   | No       |

**Rules:**
1. **`frontmatter`** — each story and task frontmatter parses as YAML and is valid against the Protocol story or task schema for its `schemaVersion` (`1.0.0` or `1.7.0`); a `specId` names this spec.
2. **`id-mismatch`** — the frontmatter `id` matches the id in the filename.
3. **`duplicate-id`** — no `US-NNN` or `T-NNN` in this spec is used by another file anywhere under the specs root, and no acceptance id repeats within a story.
4. **`reference`** — each task's `storyId` is a story in this spec, and each `acceptanceRefs` entry is declared by that story.
5. **`coverage`** — every story acceptance id is mapped by at least one task through `acceptanceRefs`.
6. **`verification`** — at least one mapped task names the acceptance id under `## Test Requirements`.
7. **`empty`** — the spec has at least one story.

The command exits 1 when there is any violation or the spec is not found, and 0 otherwise.

---

#### `openplanr spec sync`

Validate spec integrity and auto-fix safe inconsistencies. Use after manual edits, interrupted work, or when in doubt.

```bash
openplanr spec sync                       # scan all specs
openplanr spec sync SPEC-001              # scope to one spec
openplanr spec sync --dry-run             # report findings without writing fixes
```

| Option        | Description                                          | Required |
| ------------- | ---------------------------------------------------- | -------- |
| `[specId]`    | Optional spec ID to scope; default: scan all         | No       |
| `--dry-run`   | Report findings without writing fixes                | No       |

**Detection rules:**
1. **Orphaned task** — `task.storyId` points to a non-existent US in the same spec → WARN (don't auto-delete; user reviews)
2. **Story without tasks** — decomposition incomplete → WARN
3. **Missing `specId` frontmatter** on US/Task files → AUTO-FIX (insert from path)
4. **Schema version drift** — artifact's `schemaVersion` older than current → WARN (no auto-migration in v1)

---

#### `openplanr spec list`

List all specs with title, status, and decomposition counts.

```bash
openplanr spec list
```

---

#### `openplanr spec show`

Print a spec's metadata, body summary, and the full US/Task decomposition tree.

```bash
openplanr spec show SPEC-001
```

---

#### `openplanr spec status`

Decomposition state. Without args: aggregate report across all specs. With a spec ID: focused view.

```bash
openplanr spec status                # aggregate
openplanr spec status SPEC-001       # focused
```

---

#### `openplanr spec destroy`

Remove a spec entirely. Because each spec is a self-contained directory, this is a single `rm -rf`. Prompts for confirmation (use `--yes` to skip).

```bash
openplanr spec destroy SPEC-001
openplanr spec destroy SPEC-001 --yes
```

---

#### `openplanr spec attach-design`

Copy PNG mockup files into the spec's `design/` subdirectory and update
`ui_files` frontmatter on the SPEC. The `planr:plan` host skill reads these
inputs while it builds the reviewed implementation plan.

```bash
openplanr spec attach-design SPEC-001 --files login.png signup.png
```

---

#### `openplanr spec promote`

Validate that a spec is ready for handoff (has stories, tasks, and a non-trivial body), mark the spec ready-for-pipeline by writing `status: "ready-for-pipeline"` into its frontmatter, and print the next-step pipeline command.

```bash
openplanr spec promote SPEC-001
openplanr spec promote SPEC-001 --dry-run   # validate and print the handoff; write nothing
```

| Option      | Description                                                                     | Required |
| ----------- | ------------------------------------------------------------------------------- | -------- |
| `<specId>`  | Spec ID to promote                                                              | Yes      |
| `--dry-run` | Validate and print the handoff command without marking the spec ready-for-pipeline | No    |

To check a spec's structure without changing its status, use `openplanr spec validate`.

After promotion, run from any configured runtime:

```text
/planr:plan       # Claude Code
$planr:plan       # Codex
```

---

### `openplanr template list`

List all available task templates (built-in and custom).

```bash
openplanr template list
```

Shows template name, description, task count, and whether it's built-in or custom.

---

### `openplanr template show`

Preview a template's contents and variables.

```bash
openplanr template show rest-endpoint
```

| Argument | Description   | Required |
| -------- | ------------- | -------- |
| `<name>` | Template name | **Yes**  |

---

### `openplanr template use`

Generate a task list from a template with variable substitution.

```bash
openplanr template use rest-endpoint --title "User Profile API"
openplanr template use react-component --title "Dashboard Widget"
```

| Argument/Option   | Description                       | Required |
| ----------------- | --------------------------------- | -------- |
| `<name>`          | Template name                     | **Yes**  |
| `--title <title>` | Title for the generated task list | **Yes**  |

Template variables (e.g., `{{entityName}}`, `{{componentName}}`) are prompted interactively during generation.

**Built-in templates:**

| Template             | Description                                            | Variables                        |
| -------------------- | ------------------------------------------------------ | -------------------------------- |
| `rest-endpoint`      | CRUD endpoint with validation, auth, tests, docs       | `entityName`, `basePath`         |
| `react-component`    | Component, stories, tests, types                       | `componentName`                  |
| `database-migration` | Schema change, migration, rollback, seed data          | `tableName`, `changeDescription` |
| `api-integration`    | External API client, retry logic, error handling       | `serviceName`, `baseUrl`         |
| `auth-flow`          | Authentication flow with login, signup, password reset | `authProvider`                   |

**Output:** `.planr/tasks/TASK-001-<slug>.md`

---

### `openplanr template save`

Save an existing task list as a reusable custom template.

```bash
openplanr template save TASK-001 --name my-pattern
```

| Argument/Option | Description                      | Required |
| --------------- | -------------------------------- | -------- |
| `<taskId>`      | Task list ID to save as template | **Yes**  |
| `--name <name>` | Template name                    | **Yes**  |

**Output:** `.planr/templates/<name>.json`

---

### `openplanr template delete`

Remove a custom template.

```bash
openplanr template delete my-pattern
```

| Argument | Description   | Required |
| -------- | ------------- | -------- |
| `<name>` | Template name | **Yes**  |

Prompts for confirmation before deleting. Only custom templates can be deleted.

---

### `openplanr checklist show`

Display the agile development checklist.

```bash
openplanr checklist show
```

Shows the full 5-phase checklist:

1. Requirements Analysis
2. Technical Design
3. Architecture Decision Records
4. Solution Planning
5. Solution Review

---

### `openplanr checklist toggle`

Interactively toggle checklist items. Presents a multi-select prompt where you can check/uncheck items, then writes changes back to the file with a progress summary.

```bash
openplanr checklist toggle
```

---

### `openplanr checklist reset`

Reset the checklist back to its initial state.

```bash
openplanr checklist reset
```

---

### `openplanr init`

Initialize deterministic project storage in `.planr/`. Runtime installation belongs to `openplanr setup`.

```bash
openplanr init
openplanr init --name my-project
openplanr init --force
```

| Option | Description |
| --- | --- |
| `--name <name>` | Project name; defaults to the current directory name |
| `--force` | Replace an existing project configuration intentionally |

---

### `openplanr setup`, `openplanr runtime`, and `openplanr doctor`

```bash
openplanr setup
openplanr setup --runtime auto --scope user --yes
openplanr setup --dry-run
openplanr setup --minimal
openplanr runtime detect
openplanr runtime install codex --scope user
openplanr runtime update claude --scope user
openplanr runtime rollback
openplanr doctor --strict
```

Interactive setup guides coding-agent and scope selection. It installs the OpenPlanr skills bundled with the CLI. User scope is
the default; project scope requires a Git worktree or initialized OpenPlanr
project. Setup previews mutations, backs up existing bytes, preserves content
outside managed markers, writes `.planr/runtime-lock.json` only for project
installations, and is idempotent. `--minimal` skips agent integration and writes no setup files; the installed CLI already provides planning utilities.

The preview shows the OpenPlanr version, affected agents, actual destinations, plugin operations, and files to add, update and remove. The Codex choices are OpenPlanr plugin, Individual skills and Project skills; existing `--skill-mode` values remain compatible. The current OpenPlanr Cursor integration requires project scope. Recovery guidance points to a valid project setup path.

For user-scoped Claude Code setup, the preview also lists the Claude plugin
operations. After confirmation, setup registers the generated local marketplace
(`openplanr-local`) that ships inside the installed `openplanr` package and
installs or updates `planr@openplanr-local` from it, so the plugin always matches
this CLI. Setup never reads `openplanr/marketplace` for versions.
`openplanr doctor` checks the installed plugin's version and stable manifest identity
without mutating Claude Code, and warns about older `openplanr@…` and
`planr-pipeline@…` plugins. `doctor --fix` preserves saved scopes and discovery
mode while previewing owned-file, managed native plugin and stale-daemon repairs.
It asks once before applying the displayed changes using the current CLI's bundled
plugin. File repairs are grouped by agent; `--verbose` includes paths, and `--json`
includes the exact repair preview and restart requirement. Restart the affected
host to reload discovery after a native plugin change. Unrelated plugins and
modified owned files are not silently removed.
`runtime install` and `runtime update` print one line per coding agent with what
changed and which agent to restart; `--verbose` adds the changed files and
`--json` prints the full result. Restart Claude Code when setup or `runtime
update` reports a plugin change.
Use one Claude Code channel per machine; see
[installation channels](CROSS_RUNTIME_SETUP.md#installation-channels).

Use the corresponding `planr:*` skills through the installed runtime adapter.
Semantic workflows are not duplicated as utility CLI commands.

### `openplanr operate`

The public Operate namespace supports two distinct products. The installed
`$planr-operate` skill runs a guidance-first local seven-lens review with no
named-owner, receipt, evidence-ledger, or blocking-validation prerequisite.
Its optional note checker reports bounded structural diagnostics:

```bash
openplanr operate validate-note <note.md> --profile advisor|challenger|chair|board-report --contract-version 2.0.0 --json
```

Diagnostics are editing help. Missing or malformed lens output remains a
visible issue with its impact and next action; it does not discard other useful
findings or force a correction loop. `--contract-version auto` is the default;
it detects declared or structurally identifiable v1 and v2 Markdown notes.

The other `openplanr operate` commands expose the durable Protocol 2.0 stateful
runtime. For that interface, first discover the installed domains. The command
returns canonical `domainId`/`domainVersion` pairs and registered roles without
opening project runtime storage:

```bash
openplanr operate domains --json
```

Pass one exact returned identity to Cycle start. Do not substitute the protocol
version for the domain version.

```bash
openplanr operate start \
  --scope <scopeId> \
  --domain <domainId> \
  --domain-version <domainVersion> \
  --owner <humanActorId> \
  --route observe-only \
  --json
```

Codex full setup installs every canonical, manifest-owned `planr-*` skill in the Protocol registry.
The durable runtime's issued executors use this file-based packet protocol only:

```bash
openplanr operate assignment prepare <assignmentId> --actor <agentId> --runtime codex --json
openplanr operate assignment validate <packetId> --content-file <resultPath|-> --json
openplanr operate assignment submit <packetId> --content-file <resultPath|-> --json
```

`prepare` claims idempotently and returns the exact packet paths. `validate`
reports bounded schema and semantic failures with JSON pointers. `submit`
derives claimant and custody from the packet and accepts exact file or stdin
bytes. The diagnostic `claim`, `artifact`, and low-level `submit` commands are
not part of the generated executor workflow.

Useful read-only and recovery surfaces:

| Command | Purpose |
| --- | --- |
| `openplanr operate cycle <cycleId> --actor <humanActorId> --json` | Read the exact owner-bound Cycle experience |
| `openplanr operate dashboard <cycleId> --actor <humanActorId>` | Open the loopback dashboard |
| `openplanr operate recovery storage-status --json` | Inspect neutral storage and migration status |
| `openplanr operate assignment recover --json` | Clear only runtime-confirmed abandoned packets |

Failures from packet commands are bounded in both human and `--json` output;
machine output contains `ok`, `code`, and `problem` without stack traces or host
paths. For setup or command parity failures, run `openplanr doctor --strict --json`.
Use `openplanr upgrade status`, then `openplanr upgrade apply` when doctor reports an
incompatible installed CLI. `upgrade status` reports `aligned`, `upgrade-available`
(a newer CLI is published), `agents-behind` (the CLI is current; run the commands it
lists to update your coding agents) or `incompatible`.
`upgrade apply` prints the new version, up to five
highlights per release (`--notes full` prints every entry), and the command that
updates each installed coding agent. The published compatible set is read from the npm
registry's `latest` CLI document (its version and the exact `planr-pipeline` it
bundles); `OPENPLANR_ECOSYSTEM_SOURCE` points the check at another URL or file.

### `openplanr artifact`

Open, share, import, and export native diagrams, designs, and HTML reviews:

```bash
openplanr artifact <file>
openplanr artifact open <file> [--title <title>] [--root <asset-root>] [--theme auto|light|dark] [--presentation auto|document|canvas] [--port <port>] [--no-open] [--json]
openplanr artifact share <file> [--title <title>] [--root <asset-root>] [--presentation auto|document|canvas] [--snapshot] [--short] [--ttl 1d|7d|30d] [--secret-output <private-file>] [--no-open] [--json] [--yes]
openplanr artifact publish <diagram-manifest|diagram-bundle|design-document> [--yes] [--json]
openplanr artifact sync <diagram-manifest|diagram-bundle|design-document> [--json]
openplanr artifact status <design-document|private-share-file> [--json]
openplanr artifact manage <design-document> --action rotate|pause|resume|revoke|delete|access|recovery|restore [--output <new-path>] [--input <recovery-file>] [--yes] [--json]
openplanr artifact feedback <design-document> [--action inspect|export|import|select|resolve] [--format json|markdown] [--scope current|all] [--output <new-path>] [--input <file>] [--json]
openplanr artifact handoff <design-document> [--action draft|inspect|update|approve|category|disposition] [--input <file|->] [--json]
openplanr artifact share-runtime [--json]
openplanr artifact review-metadata <design-document> --revision <hosted-revision> --input <file|-> [--json]
openplanr artifact import --secret-input <private-file|-> [--output <path>] [--allow-stale] [--json] [--yes]
openplanr artifact export <session-id> [--format json|markdown] [--output <path>]
```

Diagram manifests and authoring bundles share directly to one permanent native
review per stable `/diagram/<id>` link, with a separate reviewer access token.
The local studio's **Share diagram** dialog copies the link and token separately.
Owner keys stay privately outside the repository. Publish revisions
explicitly; `sync` imports revision-bound feedback without changing the diagram.
Native diagram sharing does not accept `--snapshot`, `--short`, or `--ttl`;
export HTML first to choose the generic snapshot transport.

A shared design is managed from the same command. `status` shows the review link
and whether the current revision is published, without printing secrets. Given the
private file of a generic share instead, `status` reads it offline and prints its
transport and review link (`reviewUrl` in `--json`); it never prints owner-verdict or
management links or the deletion token, refuses a link that carries them, does not
print fragment links, and does not check whether the link was created or still exists.
Design and diagram results name their review link `url`; generic shares name theirs
`reviewUrl`. `manage`
rotates the reviewer access token, pauses or resumes comments, revokes or deletes
the review, prints the reviewer token with `--action access --json`, and writes or
restores a private recovery file. Without `--output`, the recovery file is a new
file in `PLANR_HOME/design-recovery` (folder 0700, file 0600). Rotate, revoke, delete and restore ask first;
`--yes` confirms them non-interactively. `feedback` syncs a shared design before it
inspects or exports feedback. `handoff` drafts the review handoff by default, and
its other actions update it from a JSON object; on a shared design, category and
disposition changes also publish to the review. `share-runtime` reports the CLI,
workflow package and design sharing format versions, and `review-metadata` publishes
one owner category or disposition; the bundled design helpers use both to hand sharing
to the CLI. Design sharing needs the
optional `planr-pipeline` package; without it these commands fail with
`E_DESIGN_SHARE_PIPELINE_MISSING`.

When `--root` is omitted, the artifact file's directory is the asset root. This
makes `openplanr artifact share /absolute/path/to/artifact.html` work without
changing directories or supplying a redundant root. Supported public HTTPS
dependencies are bundled into the immutable artifact automatically; runtime
network access remains blocked in the review sandbox.

Local sessions bind only to loopback. Sharing is never automatic. New generic
shares create an encrypted live review room with three separate authorities:
the review URL can comment, the owner-verdict URL plus its matching private
signer can decide, and the management URL can pause/reopen comments or delete
the room but cannot decide. Live rooms require `--secret-output`; before any
network request, the CLI makes an exact recovery bundle durable at mode 0600
with the room key, the read capability, the three scoped capabilities
(reviewer, owner-verdict, management) and the owner signer. A lost
response retries the same prepared room once. Definite no-effect rejection
revokes the bundle, while an ambiguous outcome retains it and emits only a
bounded, path-free recovery error. `--snapshot` selects the older immutable
fragment/short-link flow. Live rooms and encrypted short links expire after
seven days unless `--ttl 1d` or `--ttl 30d` is given.

A created live room or encrypted short link prints `Review link (safe to share)`
and adds `reviewUrl` to `--json`. That is the link to send. The owner-verdict and
management capabilities and the short link's deletion token stay in the private file;
`artifact status <private-file>` prints the review link again later. Fragment
links carry the encoded artifact, so they are not printed; with `--no-open` they
are written to the `--secret-output` file. When the command opens the browser, it
waits up to 30 seconds for the browser to request the link through a one-time
loopback handoff. In `--json`, `opened` is `true` only when the browser did; a
browser that cannot be launched leaves `opened: false` and the share in place, and
the warning goes to stderr.
See [Artifact review and private sharing](ARTIFACT_REVIEW.md)
for the sandbox, privacy, remote/SSH, stale-review, offline, and self-hosting
contracts.

`--presentation auto` is the default. One generic artifact resolves to the
headless `document` page; multi-variant and design-board reviews use `canvas`.
Explicit `document` or `canvas` overrides the inference, and JSON output reports
the resolved value. Artifact review bundles source and runs it inside an
invisible opaque-origin Blob sandbox; it is not standalone website publishing.

---

### `openplanr design`

Validate, render, review, export and inspect a local design document.

```bash
openplanr design capabilities [--json]
openplanr design inspect|validate|render <design-document> [--json]
openplanr design open <design-document> [--view canvas|prototype|walkthrough] [--port <port>] [--no-open] [--json]
openplanr design studio status|stop <design-document> [--instance-id <id>] [--json]
openplanr design view-context <design-document> [--request-time <timestamp>] [--json]
openplanr design export <design-document> [--view <view>] [--format html] [--output <new-path>] [--json]
openplanr design verify <design-document> --report <browser-report.json> [--json]
openplanr design handoff <design-document> [--action inspect] [--json]
openplanr design fonts fetch --family "<Name>:<weights>" [--family ...] --dest <dir> [--json]
```

`capabilities` reports the design command contract and the range of contracts this
install serves. Without the optional `planr-pipeline` package it still exits 0, with
`pipeline: null` and `E_DESIGN_RUNTIME_MISSING`; reinstall with
`npm install -g openplanr` (without `--omit=optional`). The other commands fail with
the same code in that case. `open` keeps running until you stop it, and
`studio stop` stops a design's studio from another terminal. `verify` exits 1 when
the report fails. `handoff` never changes a file: while a render is unfinished it
fails with `E_DESIGN_PUBLICATION_PENDING`, and `render` finishes it. Other failures
without their own code use `E_DESIGN_UTILITY_FAILED`. Sharing and feedback stay
under `openplanr artifact`.

---

### `openplanr rules generate`

Generate AI agent rule files for Cursor, Claude Code, and/or Codex. Two flags: **`--target`** (which runtime) and **`--scope`** (which workflow — agile or pipeline).

```bash
openplanr rules generate                                       # all targets, agile scope (default)
openplanr rules generate --target cursor                       # cursor only, agile scope
openplanr rules generate --target cursor --scope pipeline      # cursor pipeline rules (Cursor adapter for planr-pipeline)
openplanr rules generate --target codex --scope pipeline       # AGENTS.md with pipeline orchestration section
openplanr rules generate --target all --scope all              # everything for everyone
openplanr rules generate --dry-run                             # preview without writing
```

| Option              | Description                                       | Default |
| ------------------- | ------------------------------------------------- | ------- |
| `--target <target>` | `cursor`, `claude`, `codex`, or `all`             | `all`   |
| `--scope <scope>`   | `agile`, `pipeline`, or `all`                     | `agile` |
| `--dry-run`         | Show what would be generated                      | `false` |

**`--scope agile` (default — preserves existing behaviour):** generates the agile-mode rules for epic → feature → story → task workflows.

**`--scope pipeline`:** generates rule files that drive the [planr-pipeline](https://github.com/openplanr/OpenPlanr/tree/main/packages/pipeline) two-phase spec-driven workflow on the chosen runtime. Cross-runtime parity with the Claude Code plugin.

**Generated files by `target × scope`:**

| Target × Scope          | Output                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| `cursor` × `agile`      | `.cursor/rules/{agile-checklist,create-epic,create-features,create-user-story,create-task-list,implement-task-list}.mdc` (6 files) |
| `cursor` × `pipeline`   | `.cursor/rules/openplanr.mdc` + `openplanr-roles/{9 role files}.md` + deprecation aliases |
| `claude` × `agile`      | `AGENTS.md` (agile context) and a `CLAUDE.md` containing `@AGENTS.md`                                        |
| `claude` × `pipeline`   | `AGENTS.md` pipeline block with the `## OpenPlanr capabilities` skill map, and a `CLAUDE.md` containing `@AGENTS.md` |
| `codex` × `agile`       | `AGENTS.md` (agile context)                                                                                   |
| `codex` × `pipeline`    | `AGENTS.md` project policy with the `## OpenPlanr capabilities` skill map; `openplanr setup` installs the skills |
| `* × all`               | Both scopes side-by-side                                                                                      |

Claude Code and Codex share one `AGENTS.md`, so both read the same guidance; when
`claudeConfig` and `codexConfig` name different folders, each folder gets its own copy.
When both hosts are targets, each skill is shown in both forms, for example
`/planr:plan` (Codex: `$planr:plan`). Claude Code reads the guide through `CLAUDE.md`,
which `rules generate` creates as the single line `@AGENTS.md` when it is missing and
never replaces as a whole file. An existing `CLAUDE.md` that holds the managed block
from an earlier version has only that block replaced with `@AGENTS.md`; any other
`CLAUDE.md` that does not import `AGENTS.md` is left unchanged and reported. A
`CLAUDE.md` symlink to `AGENTS.md` also works.

**Cross-runtime support:** v1.0 artifacts plus v1.1 capability contracts run on
Claude Code, Cursor, and Codex. Codex uses skills and native subagents when exposed;
Cursor uses Composer handoff with sequential fallback.

---

### `openplanr ship checks`

List the checks a change needs for a tier, without running them. Sources are the
GitHub Actions workflows, husky (`.husky/pre-commit`, `.husky/pre-push`) and
pre-commit hooks, package scripts, and the task's `## Test Requirements`.

```bash
openplanr ship checks --task .planr/tasks/T-012-parser.md --json
openplanr ship checks --tier push --json
```

| Option          | Description                                                    | Default                                   |
| --------------- | -------------------------------------------------------------- | ----------------------------------------- |
| `--task <path>` | Task file whose Test Requirements to include                   | none                                      |
| `--tier <tier>` | `task`, `story`, `push` or `planning`                          | `planning` for a `.planr`-only change, else `task` |
| `--base <ref>`  | Compare against the merge base with this ref                   | `origin/HEAD`, then `main`                |
| `--json`        | Print the `openplanr-ship-checks` result (schema `1.2.0`)      | `false`                                   |

**Tiers:**

- `planning`: `openplanr spec sync --dry-run` and `openplanr sync --dry-run`, tagged
  `report-only` because both exit 0 when they report problems.
- `task`: Test Requirements commands, pre-commit hooks, and the CI build when the
  change touches a package entry point, a build script, a `tsconfig*.json` or a
  bundler config. Without a task command, the `test`, `typecheck` and `lint`
  scripts are listed as `fallback`.
- `story`: `task` plus every `run` step of the pull-request and merge-queue
  workflows whose path filters match the change.
- `push`: `story` without path filters, plus push workflows and pre-push hooks.
  When the change adds non-code files (for example JSON data or templates) to a
  package that is not `private`, it also lists
  `npm pack --dry-run --json --ignore-scripts` from that package's directory,
  tagged `package-contents`. Its `expectFiles` names the new files relative to
  the package. Run it after the build and account for each one: it, or the copy
  the build writes for it, appears in the tarball's `files`, or the package
  deliberately leaves it out. The command lists what npm would pack; it exits 0
  either way, and a package that publishes another directory (for example with
  pnpm `publishConfig.directory`) needs its own check. Files in any
  dot-directory, dotfiles and files under `test`, `tests`, `__tests__`,
  `fixture`, `fixtures` or `node_modules` folders are not listed, unless the
  package's `files` names that folder. New code files are out of scope: a
  package that ships unbuilt `.js` or `.mjs` scripts needs another check that
  they are packed.
  `--ignore-scripts` keeps `prepack`, `prepare` and `postpack` from running.

Each CI step is kept verbatim with its `cwd` (step, then job, then workflow
`working-directory`). Install steps and `uses` steps are skipped. A static matrix
is expanded; other `${{ }}` expressions are tagged `needs-review`. A check is
`tracked-only` when its command, its package script, or a script file either one
runs directly mentions `lint-staged`, `ls-files`, `--cached` or `--staged`;
deeper calls are not followed. `relatedTests` lists test files that mention a
name the change exports, a `.command()` name, or a route path.

`coverage` names changed files that a passing run may not have checked.
`trackedOnly.unseen` lists untracked files when any check is `tracked-only`
(warning `UNTRACKED_NOT_SEEN`); `git add -N` makes them visible.
`typescript.uncovered` lists new `.ts`, `.tsx`, `.mts` and `.cts` files outside
`.planr/` that no `tsconfig*.json` root file set includes (`files`, `include`,
`exclude`, `extends`, and `references` one level deep; warning `TS_NOT_COVERED`).
A file reached only through an import is still reported, and the command does
not check which tsconfig CI runs. An error that TypeScript reports while it parses
a tsconfig raises `TSCONFIG_ERROR` with its message: the first one on TypeScript 5
and 6, one of those that `tsc` prints on 7. A missing reference raises nothing, nor
does an error in the options that TypeScript finds later, such as the removed
`baseUrl` on 7. A config whose `extends` cannot be read adds no coverage; on 7,
neither does one whose `extends` leads to a syntax error or a cycle. A tsconfig with
a syntax error raises `TSCONFIG_UNREADABLE` and adds none either, and so does an
untracked one without read permission; for a tracked one, `git diff` fails and the
command exits 1.

To read tsconfigs, the command uses the `typescript` package that Node resolves
from the project root, which can be a copy in a parent directory, and that runs
the package's code:

- TypeScript 5 and 6: it loads the package and calls its compiler API.
- TypeScript 7, and any version without that API: it starts the package's `tsc`
  as a child process, which runs TypeScript's native program. It does so once per
  tsconfig with `--listFilesOnly --noResolve --types '' --pretty false`, and once
  more with `--showConfig` for a tsconfig that contains `"references"`, at most four
  at a time. The first run also overrides `explainFiles`, `diagnostics`,
  `extendedDiagnostics`, `traceResolution` and `generateTrace`. The compiler parses
  the source files but does not type-check them or write output.

The command never executes checks. When Node cannot resolve `typescript`,
`typescript` is `null` with the info diagnostic `TYPESCRIPT_UNAVAILABLE`. When the
package is there but cannot list the files, for example because its native program
is missing for the platform, `typescript` is `null` with the warning
`TYPESCRIPT_UNSUPPORTED`, which gives the reason. One `tsc` start may take 30
seconds and all of them 120; at the first failure the command stops the others. On
Windows, and on Node without `process.execve` (before 22.15, and 23 before 23.11),
a stopped `tsc` can leave its native program running until it finishes.

`complete` is `false` when any diagnostic is an `error`, for example a workflow
that fails to parse: the listed checks are then not the full CI set. The command
exits 1 for an unknown tier, a missing `--task` file or a directory outside git.

---

### `openplanr delegate`

Hand one scoped implementation to Claude Code, Codex or Cursor, then review and
integrate its observed changes. The `delegate` skill runs the native CLIs directly by
default and uses these commands when `openplanr` is installed and you want a recorded
capsule, custody, checks and resume. Delegation needs the workflow package that installs with
`openplanr` (not with `--omit=optional`).

```bash
openplanr delegate probe --json
openplanr delegate prepare --input prepare.json --json
openplanr delegate dispatch --run <runId> --json
openplanr delegate wait --run <runId> --json
echo '{"runId":"<runId>","correction":"Fix the failing test."}' | openplanr delegate resume --input - --json
echo '{"runId":"<runId>","scopePaths":["src"]}' | openplanr delegate integrate review --input - --json
openplanr delegate integrate apply --input apply.json --json
```

Set `reviewOnCompletion: true` in the JSON input to `dispatch` or `resume` to
return the observed review as soon as execution completes. A ready review includes
`diff.cwd`, `diff.base` and `diff.tip` for inspecting the exact patch. Attention
states return their usual diagnostics. The coordinator still selects independent
checks and explicitly accepts with `integrate apply`, passing the inspected tip
as `reviewedTip` to reject a different review recorded in the meantime.

| Action | Does |
| --- | --- |
| `probe` | Finds Git, the installed `claude`, `codex` and Cursor `agent` CLIs, and saved profiles, with each one's destination and sign-in |
| `profile-preview`, `profile-enroll`, `profile-remove` | Shows, saves or removes an optional profile |
| `prepare` | Builds the context capsule and owned worktree; returns the preview to confirm |
| `prepare-worktree` | Runs selected setup commands, such as `npm ci`, in the owned worktree |
| `dispatch`, `wait`, `status` | Starts the native agent, waits up to 60 seconds, reports the run |
| `resume` | Continues the recorded session with an `answer` or `correction` |
| `recover`, `close`, `cleanup`, `abandon`, `prune` | Reconciles, closes, cleans up, discards or prunes runs |
| `integrate review`, `integrate apply`, `integrate recover` | Reviews the patch, applies it as an uncommitted diff after the selected checks, or finishes an interrupted apply |

| Option | Description | Default |
| --- | --- | --- |
| `--input <file>` | The action's JSON object; `-` reads stdin (2 MiB, or 64 KiB for `integrate`) | `{}` |
| `--run <runId>` | Sets `runId`; must match any `runId` already in the input | none |
| `--json` | Print the result envelope | `false` |

With `--json`, success prints `{ "ok": true, "action", "contract", "result", "next" }`
and exits 0. `contract` is the integer JSON contract, `1` today. `result` holds the action's fields, and `next` is the command or decision
that comes next. A run that stops for attention (`status: "blocked"` or `"question"`)
is still a success. A failure prints
`{ "ok": false, "action", "contract", "code", "problem", "recovery", "runId"?, "details"? }`
and exits 1, for example `E_DELEGATE_INPUT`, `E_RUN_NOT_FOUND`, `E_CAPSULE_SECRET`
(masked findings in `details.findings`) or `E_DELEGATE_RUNTIME_MISSING`. Without
`--json`, the command prints a short summary and a `Next:` line.

`probe` (for each saved profile, and for the `engine` or `profile` in its input) and
`profile-preview` report sign-in as `identity.state`, read from the engine's own status
command (`claude auth status`, `codex login status`, `agent status`) with the profile's
configuration directory:

| `identity.state` | Means |
| --- | --- |
| `account` | Signed in with the user's own account |
| `api-key` | Signed in with an API key instead of an account |
| `signed-out` | Not signed in; `identity.nextAction` names the engine's login command |
| `provider-managed` | Claude Code routes through a cloud provider such as Bedrock or Vertex |
| `not-required` | Not signed in, but the destination is a local model server |
| `not-checked` | The status command failed, timed out or printed something unrecognized; `identity.reason` says which |

Only the state is reported. Account names, emails, organizations and account IDs from the
status command never appear in results or run records.

Each child process gets an explicit environment: paths, locale, terminal, proxy and
certificate variables. The native agent adds only the routing variables delegation reads
(for example `CLAUDE_CONFIG_DIR`, `ANTHROPIC_BASE_URL`, `CODEX_HOME`, `OPENAI_BASE_URL`,
`CURSOR_API_ENDPOINT`) and the profile's `allowedEnv`; a check adds the names in its
`env` list. Toolchain variables such as `JAVA_HOME`, `VIRTUAL_ENV`, `CARGO_HOME`,
`NVM_DIR` or `npm_config_*` are not passed either; when a check fails for one, its
`next` names the fix: list the variable in that check's `env`, or in the profile's
`allowedEnv` for the agent. A credential variable,
such as a token an MCP server reads, reaches the agent only through a profile that lists
it in `allowedEnv`; otherwise the agent uses its own login.

---

### `openplanr release collect`

Collect the commits in a release window so they can be classified. It runs Git
read commands only and writes nothing.

```bash
openplanr release collect --json                          # last tag .. HEAD
openplanr release collect --base v1.4.0 --head HEAD --json
openplanr release collect --since 2026-11-01 --json
```

| Option              | Description                                                   | Default                              |
| ------------------- | ------------------------------------------------------------- | ------------------------------------ |
| `--base <revision>` | Start of the window, exclusive                                | Last tag reachable from head         |
| `--head <revision>` | End of the window, inclusive                                  | `HEAD`                               |
| `--since <date>`    | Start the window at a `YYYY-MM-DD` date instead of a revision | none                                 |
| `--json`            | Print `{ ok, base, since, head, tags, commits, areas }`       | `false`                              |

`base` and `head` carry the revision as given and the resolved commit SHA; `base`
also has `tag` and its committer `date` (`YYYY-MM-DD`), and is `null` when the window is all history (no tag) or a date. `tags` lists the five
most recent tags. Each commit, merges excluded, has `sha`, `shortSha`, `subject`,
`body`, `type` and `scope` from a Conventional Commits subject, `breaking` (a `!`
after the type or a `BREAKING CHANGE:` or `BREAKING-CHANGE:` footer),
`breakingNotes` (each footer value with its continuation lines, up to the next footer token), `reverts` (the SHA named by `This reverts commit <sha>`) and
`files`. `areas` counts touched paths by their first two segments, highest
first, top 20.

Any Git failure other than "no tag found", such as an unknown revision or a
directory outside a repository, exits 1 with `E_RELEASE_GIT_FAILED` and the Git
error text; the command never reports an empty window instead. Passing both
`--base` and `--since` exits 1 with `E_RELEASE_RANGE_CONFLICT`, and a `--since` that is not a real calendar date with `E_RELEASE_SINCE_INVALID`.

---

### `openplanr sync`

Validate and repair cross-references across all artifacts.

```bash
openplanr sync                          # fix broken cross-references
openplanr sync --dry-run                # preview changes without writing
```

With the pipeline scope, `AGENTS.md` also receives a generated
`## OpenPlanr capabilities` section listing every skill (with its triggers) and,
when Claude Code is a target, the delegated agents, read from the shipped capability map.
Start with `/planr:openplanr` (`$planr:openplanr` in Codex) when the right
skill is unclear.

| Option      | Description                                  | Default |
| ----------- | -------------------------------------------- | ------- |
| `--dry-run` | Show what would change without writing files | `false` |

**What it checks:**

- **Stale links:** Parent links to a child file that doesn't exist on disk
- **Missing links:** Child references a parent, but parent doesn't list the child
- **Duplicates:** Same child linked more than once in a parent

Handles both story-level and feature-level task relationships.

#### `openplanr sync tracker`

Inspect a tracker, or preview and apply GitHub issue changes through the GitHub CLI
(`gh`). The `planr-sync` skill calls it when the coding agent has no tracker connection
but `gh` is signed in. Linear and other trackers sync through the coding agent's own
connection.

```bash
openplanr sync tracker github inspect --json                           # repository gh resolves
openplanr sync tracker github sync --input ops.json --json             # preview only
openplanr sync tracker github sync --input - --apply --json < ops.json # apply
openplanr sync tracker local inspect                                   # configured planning roots
```

| Option           | Description                                                   | Default |
| ---------------- | ------------------------------------------------------------- | ------- |
| `--input <path>` | JSON array of operations, relative to the project; `-` reads stdin | none |
| `--apply`        | Run the operations; without it `sync` only previews          | `false` |
| `--json`         | Machine-readable output                                       | `false` |

Operations: `{"action":"create","title":…,"body"?,"labels"?}`,
`{"action":"update","id":…,"title"?,"body"?,"labels"?}` (at least one field), and
`{"action":"close"|"reopen","id":…,"comment"?}`. `id` is an issue number, or an issue URL in
the repository `gh` resolves (another repository's URL fails with
`E_SYNC_TRACKER_FOREIGN_ISSUE`). `update` only adds `labels`; it never removes one. Every
operation is validated before any runs; unknown fields are refused.

Success (`--json`):

```json
{
  "ok": true,
  "contract": 1,
  "provider": "github",
  "action": "sync",
  "applied": true,
  "complete": true,
  "results": [
    { "index": 0, "action": "create", "title": "Add sign-in", "id": "31", "url": "https://github.com/acme/app/issues/31", "status": "applied" }
  ],
  "next": "Record each new issue's id as githubIssue in its planning file, then report the changes."
}
```

`inspect` returns `repository` (github) or `roots` and `configured` (local) in place of
`applied`, `complete` and `results`. Each result's `status` is `planned`, `applied`,
`failed` or `not-run`. An `--apply` run stops at the first failed change and exits 1
with `ok: false`, `code: "E_SYNC_TRACKER_APPLY_INCOMPLETE"`, the same `results`, and a
`recovery` that names the operations to rerun. Other failures exit 1 with the standard
`{ "ok": false, "code", "problem", "recovery" }`: `E_SYNC_TRACKER_USAGE`,
`E_SYNC_TRACKER_INPUT`, `E_SYNC_TRACKER_FOREIGN_ISSUE`, `E_SYNC_TRACKER_LINEAR`, `E_SYNC_TRACKER_GH_MISSING`,
`E_SYNC_TRACKER_GH_AUTH`, `E_SYNC_TRACKER_NOT_A_REPOSITORY`, `E_SYNC_TRACKER_NO_REMOTE`
and `E_SYNC_TRACKER_GH_FAILED`. Human output ends with a `Next:` line.

`gh` runs with an allowlisted environment: `PATH`, home, locale, temporary, XDG,
proxy and CA variables, Windows system paths, and gh's own `GH_*`/`GITHUB_*` host and
token variables, plus `GH_PROMPT_DISABLED=1`. Every other variable, such as an
unrelated `*_TOKEN`, stays out of the child.

---

### `openplanr status`

Show project planning progress with tree view, completion metrics, and color-coded progress.

```bash
openplanr status
openplanr status --all
```

| Option  | Description                       | Default                                  |
| ------- | --------------------------------- | ---------------------------------------- |
| `--all` | Show all items without truncation | `false` (truncates to 5 items per level) |

**Features:**

- Tree view grouping: epics → features → stories
- Task completion metrics: `(8/24 subtasks, 33%)`
- Color-coded progress: green (>75%), yellow (25-75%), red (<25%)
- Overall completion summary across all task lists
- Unlinked artifact detection (features/stories without parents)

---

### `openplanr graph`

Emit the OpenPlanr artifact graph. `--json` is the stable machine-readable
contract consumed by `planr-pipeline` dashboard and ecosystem conformance.

```bash
openplanr graph --json
```

| Option   | Description                         | Default |
| -------- | ----------------------------------- | ------- |
| `--json` | Output `{ nodes, edges }` as JSON   | `false` |

The JSON output follows `planr-pipeline/schemas/v1.0.0/graph.schema.json`.

---

### `openplanr config show`

Display the current deterministic project configuration.

```bash
openplanr config show
```

---

### `openplanr config set-agent`

Set the default coding agent for task implementation guidance.

```bash
openplanr config set-agent                   # interactive prompt
openplanr config set-agent cursor            # set directly
```

| Argument  | Description                    | Required     |
| --------- | ------------------------------ | ------------ |
| `[agent]` | `claude`, `cursor`, or `codex` | No (prompts) |

---

### `openplanr linear init`

Authenticate to [Linear](https://linear.app) with a personal access token, then allow one, several, or all accessible teams. When several teams are enabled, choose the default used by commands that omit `--team`. OpenPlanr saves the allowed `linear.teams` plus the backward-compatible default `linear.teamId` and `linear.teamKey` in `.planr/config.json`. The token is stored via the credentials service (or the `PLANR_LINEAR_TOKEN` environment variable) and is never written into `config.json`.

```bash
openplanr linear init
```

`openplanr linear push <artifact> --team <id-or-key>` targets any team selected during init. A push always targets one team; OpenPlanr does not duplicate an artifact across every team because each artifact has one authoritative Linear linkage.

### `openplanr linear sync`

**Two steps in one command:** (1) **bidirectional workflow status sync** for every Feature, Story, Quick task, and Backlog item with a `linearIssueId` — three-way merge between local frontmatter, Linear's workflow state, and a stored baseline; (2) run **task checklist** sync (`TASK-*.md` ↔ Linear) for all task files that share a `linearIssueId` (see `openplanr linear tasklist-sync`). Use `--verbose` to log per-artifact work.

```bash
openplanr linear sync
openplanr linear sync --dry-run
openplanr linear sync --on-conflict linear
openplanr --verbose linear sync
```

| Option | Description |
| ------ | ----------- |
| `--dry-run` | Read from Linear to compare, but do **not** write local frontmatter or Linear issue bodies. |
| `--on-conflict` | `prompt` (default), `local`, or `linear`. Applies to **both** status and checkbox conflicts. Non-interactive runs default to `linear` regardless of flag. |

**Three-way status merge**

Each artifact's status decision considers three values: `local` (current frontmatter), `remote` (Linear's current workflow state, mapped), and `base` (the last-synced value, stored in `linearStatusReconciled`). Outcomes:

| Situation | Action |
|---|---|
| `local == remote` | No change (`unchanged` counter). |
| `base == local` and `local != remote` | Linear changed since last sync → **pull** to local. |
| `base == remote` and `local != remote` | Local changed since last sync → **push** to Linear. |
| Both diverged from `base` (or `base` missing and they disagree) | **Conflict** → resolve per `--on-conflict`. |
| Backlog local is `promoted` | Never overwritten (`promoted` is local-only and implies a target pointer Linear can't know about). |

`openplanr quick update --status <v>` and `openplanr backlog update --status <v>` automatically clear `linearStatusReconciled` so the next sync sees a local change and pushes it up.

**Status sync coverage**

| Artifact | Local values | Bidirectional sync |
|---|---|---|
| feature / story | `planning` · `in-progress` · `done` | ✅ |
| quick (`QT-`) | `pending` · `in-progress` · `done` | ✅ |
| backlog (`BL-`) | `open` · `closed` · `promoted` | ✅ (never auto-overwrites `promoted`) |
| task (`TASK-`) | `pending` · `in-progress` · `done` (per-file) | ✅ push (aggregated to merged TaskList issue); pull deferred — see below |

**TASK aggregation on push.** A single Linear TaskList issue aggregates every `TASK-NNN.md` file under one feature (one issue, multiple checkbox lists merged). `openplanr linear push` resolves a single workflow stateId for that issue using the rule:

| Local task-file statuses | Linear TaskList state |
|---|---|
| All `done` | Done (`completed`) |
| Any `in-progress` | In Progress (`started`) |
| Mix of `done` + `pending` (no in-progress) | In Progress (`started`) — work has begun |
| All `pending` | Todo (`unstarted`) |

The `--all-done` flag on `openplanr task update` (see above) is the recommended path: flipping every checkbox in a task file to `[x]` and setting `status: done` makes the next `openplanr linear push FEAT-XXX` move the merged TaskList issue to Done.

**Pull-side TASK propagation** (Linear → all task files under feature) is tracked separately — partial-disagreement guards aren't trivial. `openplanr linear tasklist-sync` continues to handle per-checkbox sync as today.

**Baseline frontmatter fields** (written by sync, optional; missing = no prior sync):

- `linearStatusReconciled: "done"` — the last agreed-upon status.
- `linearStatusSyncedAt: "2026-04-23T12:34:56Z"` — ISO timestamp of the last sync.

**Audit log.** Non-interactive conflict auto-resolutions are recorded to `.planr/reports/linear-sync-conflicts-<date>.md` (same file as checkbox conflicts; each row tagged with `kind: status` or `kind: checkbox`).

**Estimate sync**

`openplanr linear push` also writes an artifact's reviewed `estimatedPoints` or `storyPoints` to Linear's native Issue estimation field, per the team's configured scale:

| Team scale | Behavior |
|---|---|
| `fibonacci` | local values snap to nearest of `{0, 1, 2, 3, 5, 8, 13, 21}`; e.g. `4 → 5`, `7 → 8` |
| `linear` | snap to `{0, 1, 2, 3, 4, 5}` |
| `exponential` | snap to `{0, 1, 2, 4, 8, 16}` |
| `tShirt` | skipped (no reliable numeric → XS/S/M/L/XL mapping); one-per-run warning |
| `notUsed` | skipped silently |

Applies to FEAT / US / QT / BL pushes. TASK is intentionally out of scope — one Linear TaskList issue aggregates multiple local `TASK-*.md` files (same rationale as the TASK status deferral), so estimate aggregation rules are tracked as a follow-up.

The team scale is auto-detected per push run and cached. Set a reviewed `estimatedPoints: <n>` in the artifact frontmatter, then `openplanr linear push` sends it.

**Status-name aliases (push side):** values like `completed`, `cancelled`, `canceled`, and `todo` on a QT/feature/story are transparently treated as `done`/`pending` so hand-edited frontmatter using Linear's native vocabulary still works.

**Zero-config auto-derive:** on every push run, `openplanr linear push` fetches the team's workflow states once and auto-derives a status→stateId map from Linear's canonical state **types** (`backlog` / `unstarted` / `started` / `completed` / `canceled`). You don't need to configure anything for basic status sync to work — the first `pending`/`open` state of each canonical type becomes the default. Configure `linear.pushStateIds` only when you want non-default routing (e.g., push `done` to "Released" instead of the first `completed` state).

**Config:** `linear.statusMap` — keys are Linear state names (e.g. `"Code Review"`), values are one of `pending`, `in-progress`, `done` for tasks/stories/features/QT, or one of `open`, `closed`, `promoted` for BL. `linear.pushStateIds` — local status → Linear workflow state UUID; takes precedence over the auto-derived defaults. For backlog, use `open`/`closed`/`promoted` keys directly (BL has no implicit coercion to the task vocabulary).

```jsonc
{
  "linear": {
    "pushStateIds": {
      "pending":     "uuid-of-Todo",
      "in-progress": "uuid-of-In-Progress",
      "done":        "uuid-of-Done",
      "open":        "uuid-of-Todo",
      "closed":      "uuid-of-Done"
    },
    "statusMap": {
      "In Review": "in-progress"
    }
  }
}
```

### `openplanr linear status`

**Local only** — no Linear API. Prints a text table: OpenPlanr id, Linear identifier, URL, last-known `status` (or em dash for epics), and a note for malformed or stale `linearIssueId` values (e.g. a workflow state uuid mistaken for an issue id).

```bash
openplanr linear status
openplanr linear status --scope EPIC-001
```

### `openplanr linear push`

Create or update Linear entities for any planning artifact, at the smallest scope the id implies. Accepts any supported prefix — `EPIC-`, `FEAT-`, `US-`, `TASK-`, `QT-`, `BL-` — and writes `linearProject*` / `linearIssue*` / `linearMilestoneId` / `linearLabelId` / `linearProjectMilestoneId` / `linearLabelIds` / `linearTaskChecklistSyncedAt` back to artifact frontmatter. Requires `openplanr linear init` and a team id in config.

```bash
openplanr linear push EPIC-001                              # full subtree: project + features + stories + tasklists + linked QT/BL
openplanr linear push FEAT-015                              # just one feature + its stories + its tasklist
openplanr linear push US-054                                # just one story
openplanr linear push TASK-015                              # just one tasklist sub-issue
openplanr linear push QT-007                                # standalone quick task (or epic-linked if QT has epicId)
openplanr linear push BL-001                                # backlog item (auto `backlog` label)
openplanr linear push EPIC-001 --dry-run                    # local preview only; no Linear API calls
openplanr linear push EPIC-001 --update-only                # only update existing linked entities
openplanr linear push FEAT-015 --push-parents               # if the parent epic isn't pushed yet, push it first (upward attachment only)
openplanr linear push FEAT-015 --no-cascade                 # push only this feature — skip its stories and tasklist
openplanr linear push EPIC-001 --no-cascade                 # push only the epic project — no features
openplanr linear push TASK-004 --push-parents               # push parent feature (no sibling stories) + this tasklist
openplanr linear push EPIC-001 --as milestone-of:<projectId># first-time mapping strategy override
```

| Argument / option           | Description                                                                                                                                    | Required |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `<artifactId>`              | Any supported prefix — `EPIC-`, `FEAT-`, `US-`, `TASK-`, `QT-`, `BL-`                                                                          | **Yes**  |
| `--dry-run`                 | Print planned creates/updates/skips from disk; does not read credentials or call Linear                                                        | No       |
| `--update-only`             | Update only objects that already have a Linear id in frontmatter; do not create new project or issues                                          | No       |
| `--push-parents`            | If a parent in the chain is not yet pushed to Linear, push it first — **upward attachment only** (does NOT push the parent's siblings)         | No       |
| `--no-cascade`              | Push only the target artifact (and minimum parent chain when `--push-parents` is set). EPIC/FEAT pushes skip their descendants. No-op for leaves. | No       |
| `--as <strategy>`           | Epic-only: mapping strategy. One of `project` \| `milestone-of:<projectId>` \| `label-on:<projectId>`                                          | No       |

**Granular vs cascading push**

| Command | Pushes |
|---|---|
| `push EPIC-001` | EPIC + all features + all stories + all tasklists + linked QT/BL (today's default) |
| `push EPIC-001 --no-cascade` | EPIC project only |
| `push FEAT-006` | FEAT + its stories + its tasklist (today's default) |
| `push FEAT-006 --no-cascade` | FEAT issue only |
| `push US-014` (parent FEAT in Linear) | US-014 sub-issue, linked to FEAT |
| `push US-014 --push-parents` (parent FEAT not in Linear) | EPIC + FEAT + US-014. **No sibling stories. No tasklist.** |
| `push TASK-004 --push-parents` (parent FEAT not in Linear) | EPIC + FEAT + this tasklist. **No stories.** |

`--push-parents` is now strictly upward attachment — pushes only what's needed for the target to land in Linear, never the parent's other children. Combine with `--no-cascade` (default for leaves) for the tightest possible push scope.

**Epic mapping strategies**

Every epic is mapped to Linear in one of three shapes, chosen once and stored in `linearMappingStrategy` on the epic's frontmatter:

| Strategy                    | Linear shape                                                                 | When it fits                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `project` (default)         | Epic = Linear Project (one-to-one, the v1 behavior)                          | Large epic with its own roadmap + independent lifecycle                                       |
| `milestone-of:<projectId>`  | Epic becomes a `ProjectMilestone` inside an existing Linear project; descendants carry `projectMilestoneId` | Epic is a phase of a larger initiative; keeps cross-epic visibility on one Linear board       |
| `label-on:<projectId>`      | Epic becomes a team-scoped label; descendants carry `labelIds` (merged with user-added labels, never stomped) | Small epic / mini-initiative that shouldn't own its own project scaffolding                   |

First-time push prompts interactively; CI consumers use `--as` or `linear.defaultEpicStrategy` in config. Re-strategizing an already-mapped epic is a separate flow and not supported here.

**Parent-chain pre-flight**

Granular pushes (`FEAT-`, `US-`, `TASK-`) refuse to run when their parent chain isn't mapped to Linear yet, with a pointer to the command that fixes it. `--push-parents` cascades up instead of bailing. `ADR-` and `SPRINT-` aren't pushable (they're not synced to Linear); the router errors with a pointer to the parent epic.

**Standalone project for QT / BL**

Quick tasks and backlog items push as top-level issues in a user-chosen standalone Linear project (`linear.standaloneProjectId`). First-time QT/BL push prompts you to pick or create one; after that it's silent. Backlog items automatically get a team-scoped `backlog` label; every issue type gets its kind label (`feature`, `story`, `task`, `quick-task`, `backlog` — overridable via `linear.typeLabels`).

**Epic-linked QT / BL**

A QT or BL file with `epicId: "EPIC-XXX"` (or legacy `parentEpic`) in frontmatter is pulled into that epic's Linear container instead of the standalone project. `openplanr linear push EPIC-XXX` cascades to every linked QT/BL. Unlinked ones stay in the standalone project. `openplanr quick create --epic` and `openplanr backlog add --epic` set the link at creation time.

**Mapping:** Epic → Linear project (or milestone / label — see strategies above); feature → top-level issue; story → sub-issue of the feature issue; per-feature merged task list → sub-issue; linked QT/BL → top-level issue in the epic's container. Optional `linear.pushStateIds` maps `pending` / `in-progress` / `done` to Linear workflow **state id** (uuid). Optional `linear.defaultProjectLead` is the Linear user id for project `leadId`. See `openplanr linear sync` for pulling status **from** Linear into frontmatter.

**Idempotency:** Re-running the command updates the same project and issues when Linear ids are already stored in frontmatter. No duplicate creates.

**Resilience:** A malformed artifact file (unparseable frontmatter, missing title, broken YAML) is skipped with a clear warning and the rest of the push proceeds — one broken file no longer aborts the whole run.

### `openplanr linear tasklist-sync`

Bidirectionally sync **checkbox** state between local `TASK-*.md` files and the corresponding Linear **TaskList** issues (`linearIssueId` in frontmatter). OpenPlanr reuses a single Linear issue for multiple task files in the same feature by using `## TASK-...` sections; a single file maps to the whole description. A three-way merge uses `linearChecklistReconciled` in each task’s frontmatter as the last known agreement; on divergence you can be prompted, or set `--on-conflict local` or `--on-conflict linear` (e.g. in CI).

```bash
openplanr linear tasklist-sync
openplanr linear tasklist-sync --on-conflict linear
```

| Argument / option        | Description | Required |
| ------------------------ | ----------- | -------- |
| `--on-conflict <mode>`   | `prompt` (default), `local`, or `linear` when local and Linear disagree | No |

---

### `openplanr github push`

Push planning artifacts to GitHub Issues. Requires `gh` CLI to be installed and authenticated (`gh auth login`).

```bash
openplanr github push EPIC-001              # push a single artifact
openplanr github push --epic EPIC-001       # push all artifacts under an epic
openplanr github push --all                 # push all artifacts
```

| Argument/Option   | Description                         | Required                                    |
| ----------------- | ----------------------------------- | ------------------------------------------- |
| `[artifactId]`    | Single artifact ID to push          | One of `[artifactId]`, `--epic`, or `--all` |
| `--epic <epicId>` | Push all artifacts under an epic    | One of `[artifactId]`, `--epic`, or `--all` |
| `--all`           | Push all artifacts across all types | One of `[artifactId]`, `--epic`, or `--all` |

**What it does:**

- Creates a GitHub Issue for each artifact with type-specific formatting (metadata tables, section ordering, collapsible details)
- Labels issues automatically (`planr:epic`, `planr:feature`, `planr:story`, `planr:task`)
- Stores the GitHub issue number in artifact frontmatter (`githubIssue: 123`) for future syncing
- On subsequent pushes, updates the existing issue instead of creating a duplicate
- If a linked issue was deleted on GitHub, gracefully creates a new one

---

### `openplanr github sync`

Bi-directional status sync between local artifacts and GitHub Issues.

```bash
openplanr github sync                       # interactive conflict resolution (both directions)
openplanr github sync --direction pull      # GitHub → local (update local status from issue state)
openplanr github sync --direction push      # local → GitHub (update issue state from local status)
openplanr github sync --direction both      # both with interactive conflict resolution (default)
```

| Option              | Description               | Default |
| ------------------- | ------------------------- | ------- |
| `--direction <dir>` | `pull`, `push`, or `both` | `both`  |

**Status mapping:**

- An issue is closed when its item is `done` and open for every other status.
- `--direction pull`: a closed issue marks its item `done`, and an open issue for a `done` item
  marks it `in-progress`. Other statuses stay as they are.
- `--direction push`: a `done` item closes its issue; any other status reopens it.
- `--direction both`: asks which side wins for each item whose status and issue state disagree.

---

### `openplanr github status`

Show sync status of all linked artifacts.

```bash
openplanr github status
```

Displays a table of all artifacts that have a `githubIssue` field, showing local status vs GitHub issue state and whether they are in sync.

---

### `openplanr report`

Generate a stakeholder report from `.planr/` artifacts and (optionally) recent
GitHub activity. The commands below define the packaged reporting surface.

```bash
openplanr report weekly                                   # markdown to .planr/reports/
openplanr report sprint --sprint SPRINT-001               # sprint summary for one sprint
openplanr report executive --format html                  # HTML wrapper around the markdown
openplanr report weekly --stdout                          # print to stdout, no file
openplanr report weekly --no-github                       # skip the gh API calls
openplanr report weekly --lint                            # run the quality linter on the output
openplanr report weekly --strict-evidence                 # fail if bullet claims lack URLs or #issue refs
openplanr report sprint --push github                     # archive as a planr:report GitHub issue
```

| Option                | Description                                                                              | Default            |
| --------------------- | ---------------------------------------------------------------------------------------- | ------------------ |
| `<type>`              | `sprint`, `weekly`, `executive`, `standup`, `retro`, `release`                           | **Required**       |
| `--sprint <id>`       | Sprint id for sprint-scoped reports (e.g. `SPRINT-001`)                                  | Active sprint      |
| `--days <n>`          | GitHub commit/PR lookback window                                                         | `7`                |
| `--no-github`         | Skip the GitHub signal collection                                                        | GitHub enabled     |
| `--format <fmt>`      | `markdown` or `html`. `pdf` exits with a clear "not bundled" message.                    | `markdown`         |
| `--output <dir>`      | Write outputs under this directory (relative to project)                                 | `.planr/reports`   |
| `--stdout`            | Print markdown to stdout instead of writing a file                                       | `false`            |
| `--lint`              | Run the report quality linter on the generated markdown                                  | `false`            |
| `--strict-evidence`   | Fail if substantive bullets under `##` (except **Evidence**) lack URLs or `#NNN` refs; skips full-line `_placeholder_` bullets | `false`            |
| `--push <targets>`    | Comma-separated channels: `github`                                                       | None               |
| `--dry-run`           | With `--push`, show actions without sending                                              | `false`            |

**Output files:** `.planr/reports/<YYYY-MM-DD>-<reportType>-report.md` (and `.html` when `--format html`, same basename). Example: `2026-04-19-weekly-report.md`.

**Configuration (`.planr/config.json`):**

```json
{
  "reports": {
    "orgName": "Acme",
    "accentColor": "#0a84ff",
    "logoUrl": "https://example.com/logo.png",
    "customSections": {
      "Compliance": "SOC2 controls verified weekly."
    }
  },
  "templateOverrides": "./reports-overrides"
}
```

All blocks are optional; the command works against a freshly initialized project.

---

### `openplanr report-linter`

Lint an existing stakeholder markdown file (or stdin) against the same rules `openplanr report --lint` runs.

```bash
openplanr report-linter ./drafts/weekly.md --type weekly
cat drafts/sprint.md | openplanr report-linter --type sprint
```

| Option         | Description                                                                          | Default    |
| -------------- | ------------------------------------------------------------------------------------ | ---------- |
| `[file]`       | Markdown file to lint. If omitted, the command reads from stdin.                     | stdin      |
| `--type <t>`   | Report type for rule selection: `sprint`, `weekly`, `executive`, `standup`, `retro`, `release` | `weekly` |

Findings include rule id, severity, message, and an optional suggestion. Coaching hints are emitted alongside. Exit code is non-zero when any error-severity finding is produced.

Default rules cover vague language, evidence density (URLs / `#issue` refs), and required sections per report type. Extend or override via `reportLinter` in `.planr/config.json`:

```json
{
  "reportLinter": {
    "rules": [
      { "id": "evidence-density", "enabled": true, "minEvidenceLinks": 1 },
      { "id": "weekly-structure", "enabled": true, "requireSections": ["Wins", "Risks", "Ask"] }
    ],
    "vaguePhrases": [
      { "pattern": "\\balmost done\\b", "alternatives": ["Completed 3 of 5 stories"] }
    ]
  }
}
```

Each `pattern` is a case-insensitive regular expression. A pattern that does not compile, or that can match empty text (such as `(soon)?` or a lone `\b`), fails config loading with `E_CONFIG_INVALID` naming the field and the pattern.

---

### `openplanr context`

Print the report context pack — artifacts, sprint state, GitHub signals, and the flat evidence index — as JSON for piping into other tools.

```bash
openplanr context --report-type weekly
openplanr context --report-type sprint --sprint SPRINT-001 --days 14
openplanr context --report-type weekly | jq '.evidence | length'
```

| Option                 | Description                                                                  | Default    |
| ---------------------- | ---------------------------------------------------------------------------- | ---------- |
| `--report-type <type>` | Logical report type for placeholders (`sprint`, `weekly`, …, `release`)      | `weekly`   |
| `--sprint <id>`        | Sprint id when relevant                                                      | Active     |
| `--days <n>`           | GitHub lookback window                                                       | `7`        |
| `--no-github`          | Omit GitHub signals from the context pack                                    | Enabled    |

The JSON payload is written to stdout; a one-line summary (`context: <n> evidence items`) is logged to stderr.

---

### `openplanr voice standup`

Convert a transcript file (or stdin) into structured standup markdown using a heuristic Yesterday / Today / Blockers parser. Live microphone capture and bundled speech-to-text are intentionally **not** part of v1 — pair this with any STT or OS dictation tool that produces text.

```bash
openplanr voice standup --file standups/2026-04-19.txt
openplanr voice standup --file t.txt --lint
openplanr voice standup --file t.txt --append-story US-029
openplanr voice standup --file t.txt --edit          # interactive: open $EDITOR before saving
openplanr voice standup --file t.txt --reload-file   # interactive: re-read file after editing externally
```

| Option                       | Description                                                                                  | Default       |
| ---------------------------- | -------------------------------------------------------------------------------------------- | ------------- |
| `--file <path>`              | Transcript text file. If omitted, the command reads stdin.                                   | stdin         |
| `--write <path>`             | Write the generated markdown to this path (relative to project, or absolute)                 | None          |
| `--edit`                     | Open the generated markdown in `$EDITOR` before output / save (interactive sessions only)    | `false`       |
| `--reload-file`              | After generating, offer to re-read `--file` from disk (interactive + `--file` only)          | `false`       |
| `--append-story <storyId>`   | Append the standup under `## Standup notes` on this story                                    | None          |
| `--lint`                     | Run the standup through the report linter                                                    | `false`       |

Per-segment audio replay is reserved (`TranscriptSegment.audioOffsetMs` exists in the schema) but not implemented in v1.

---

### `openplanr export`

Generate a consolidated planning report in markdown, JSON, or HTML format.

```bash
openplanr export                                    # markdown report in current directory
openplanr export --format html                      # self-contained HTML report
openplanr export --format json                      # machine-readable JSON
openplanr export --format html --scope EPIC-001     # only artifacts under one epic
openplanr export --output ./reports                 # custom output directory
```

| Option              | Description                                  | Default                 |
| ------------------- | -------------------------------------------- | ----------------------- |
| `--format <format>` | Output format: `markdown`, `json`, or `html` | `markdown`              |
| `--scope <epicId>`  | Only export artifacts under a specific epic  | All artifacts           |
| `--output <path>`   | Output file or directory                     | `.` (current directory) |

**Output formats:**

- **Markdown** — hierarchical report with all artifact details, nested under epics → features → stories → tasks
- **JSON** — structured data with full hierarchy, counts, and metadata for programmatic consumption
- **HTML** — self-contained file with inline CSS, collapsible `<details>` sections, color-coded status badges, and full hierarchy rendering

---


## Workflow

Use the CLI to maintain deterministic repository artifacts; invoke host skills for semantic planning and implementation:

```text
openplanr init
  └─ openplanr epic create "Platform renewal"
       └─ openplanr feature create "OAuth sign-in" --epic EPIC-001
            └─ openplanr story create "Company sign-in" --feature FEAT-001
                 └─ openplanr task create "Implement approved flow" --story US-001

openplanr backlog add "Investigate callback failures" --priority high
openplanr backlog list
openplanr backlog update BL-001 --status closed

openplanr sprint create "Sprint 1" --duration 2w
openplanr sprint list
openplanr sprint show SPRINT-001
openplanr sprint refinement SPRINT-001 --data refinement.json
openplanr sprint apply SPRINT-001 --yes --commit
openplanr sprint close SPRINT-001

openplanr sync
openplanr status
openplanr rules generate
openplanr github push --all
openplanr github sync
openplanr export --format html
```

For semantic decomposition, invoke the installed `planr:plan` skill. After reviewing the plan, invoke `planr:ship` separately.

## ID Convention

| Artifact   | Prefix   | Example      |
| ---------- | -------- | ------------ |
| Epic       | `EPIC`   | EPIC-001     |
| Feature    | `FEAT`   | FEAT-001     |
| User Story | `US`     | US-001       |
| Task List  | `TASK`   | TASK-001     |
| Quick Task | `QT`     | QT-001       |
| Backlog    | `BL`     | BL-001       |
| Sprint     | `SPRINT` | SPRINT-001   |

---

## Config File

`.planr/config.json` stores project settings:

```json
{
  "projectName": "my-project",
  "targets": ["cursor", "claude", "codex"],
  "outputPaths": {
    "agile": ".planr",
    "cursorRules": ".cursor/rules",
    "claudeConfig": ".",
    "codexConfig": "."
  },
  "idPrefix": {
    "epic": "EPIC",
    "feature": "FEAT",
    "story": "US",
    "task": "TASK",
    "quick": "QT",
    "backlog": "BL",
    "sprint": "SPRINT"
  },
  "createdAt": "2026-03-26",
  "findings": { "unattended": "report" }
}
```

`findings.unattended` decides what Ship and Investigate do with findings outside the task when nobody can answer: `report` (the default) lists them, `file` files each one as a backlog item. Settings OpenPlanr doesn't know are kept when it saves the file.
