# Changelog

## 0.66.0

### Minor Changes

- 3783192: Recorded delegation can return a scoped patch review when a worker finishes or returns from a correction. The review identifies the exact Git revisions to inspect before running independent checks and accepting the change. The initial handoff also gives the worker concrete cases that distinguish correct behavior from plausible regressions.
- 3783192: Small text-only delegation tasks can deliver the complete required context in one verified index read. Larger tasks retain the existing indexed file workflow.
- 78605db: Add preview contracts for specs that describe recurring work: `workflow-spec` and `workflow-definition`, both 1.26.0.

### Patch Changes

- 059a919: When a review frame times out while loading, its diagnostics now report an elapsed time of at least the load deadline, to within a millisecond, instead of sometimes a shorter one.
- 0f3ffd2: The artifact review and protocol docs now list every secret a live room's private recovery file holds: the room key, the read capability, the reviewer, owner-verdict and management capabilities, and the owner signer.
- 3783192: Codex profile verification recognizes an endpoint listed after other settings in the selected provider's configuration.
- d0eca55: Update parse5 to 8.1.1 (GHSA-wp8c-jm64-5g84): unpaired low surrogates and very deep nesting no longer throw, and pages with `<` or `>` in an attribute, `&#13;` or an interrupted character reference can get a new digest when bundled again, which makes their earlier reviews stale.
- 5b85291: The planning graph now reads an ADR's status from a `## Status` section when the file has no frontmatter and no `- Status:` line.
- 7eebf95: Update radix-ui to 1.9.1, `@types/react` to 19.3.4 and `@expo-google-fonts/inter` to 0.4.3. The Inter font file is unchanged; newly rendered diagrams record version 0.4.3 in their assets file.
  
  In the diagram and design studios on narrow windows, pressing Escape while an input method is composing text no longer closes the Review and Screens side panels.
- 5c82a17: Update the conformance examples' lockfiles to Vite 8.3.7; installing the package does not install Vite.
- f922db8: Read object entries in inline planning lists consistently across the CLI and dashboard. Dashboard detail, editor link, and operating origin reads report verification failures and preserve recovery for temporary errors.

## 0.65.0

### Minor Changes

- 3de6110: Expose a read-only, actor-bound Planning diagnostics endpoint with an exact graph revision, safe source errors and explicit response limits. Add the shared diagnostics contract and connect the Data health tab to verified findings, with loading, empty, error and stale states that retain filters, focus and scroll during refresh.
- 3de6110: Add a read-only `/api/planning/file-link` dashboard route that resolves a file an item declares to a bound editor link, with safe error codes.
- 3aa8c4e: The protocol projection manifest (`lib/generated/protocol-projection.json`, schema 2.0.0) no longer records a `sha256` per entry; each projected file is checked against its source instead. `registry/v1.5.0/commands.json` and `registry/v1.5.0/skills.json` now declare `protocolVersion` 1.25.0 and carry no `documentDigest`, and `schemas/v1.25.0` adds the matching catalog schemas.

### Patch Changes

- 3de6110: The dashboard graph reader keeps artifacts with any id prefix and reports a skipped planning file as an `unrecognized-identity` diagnostic.
- 3de6110: The diagnostics route reports a source path with a colon, a percent sign, a control character or a backslash instead of failing the response. A file whose name or id cannot be a node id, such as one with a backslash or a control character, is reported as an unrecognized identity instead of failing the graph, detail and diagnostics routes. A file link for an artifact whose own file name a link cannot use now says so instead of asking for a refresh.
- 3de6110: Discover Markdown artifacts in canonical planning directories by valid frontmatter IDs as well as ID-prefixed filenames, including slug-named files. Keep documentation without artifact identities, hidden files, error reports, sprint notes, and noncanonical directories out of the graph.
  
  When two files claim the same id, the file named after the id wins, then the lexically smallest path, and `openplanr graph` prints each skipped duplicate with both paths on stderr.
- 3de6110: Read legacy ADR headings and metadata bullets while preserving frontmatter precedence, exclude documentation from graph discovery, and resolve unique scoped references. Add separate validated read diagnostics for unresolved references, dependency cycles, duplicate identities, and invalid authored sprint dates without rewriting source data.

## 0.64.3

### Patch Changes

- 253bbc9: `openplanr delegate probe` and `profile-preview` report each engine's sign-in state as `identity`, read from Claude Code's, Codex's and Cursor's own status commands without account details. The delegate skill now takes profiles, sign-in and local routing from the CLI and runs a saved profile through `openplanr delegate`. Company review, doctor and the plugin README describe sign-in as staying in each vendor's CLI and in `openplanr`.

## 0.64.2

### Patch Changes

- c66dc80: Database introspection and GitHub context use the host's connectors instead of local client sign-ins. Tracker sync runs only through the host's connection.

## 0.64.1

### Patch Changes

- 02f9abd: Delegate offers saved delegate profiles, including local-model profiles, when choosing the engine. Company review and browser QA guidance no longer mention environment-token overrides or inferring credentials.
- c99e3f8: Delegate no longer inspects credential environment variables; it reads the engine's sign-in status instead.

## 0.64.0

### Minor Changes

- 2314041: The Delegate skill now hands work to Claude Code, Codex or Cursor with written steps, so the OpenPlanr plugins for Claude Code, Codex and Cursor no longer ship its scripts and Delegate needs neither Node nor the CLI.
  
  - It creates a git worktree for the task, writes a brief with the scope and your repository's real checks, and runs `codex exec`, `claude -p` or Cursor's `agent` there with edit permission.
  - It reads the diff itself, runs the checks, and applies only in-scope changes to your checkout. The delegated agent never commits.
  - It stops and tells you when the CLI is missing or signed out, when an API key is set in your environment that you did not choose, when the agent edits outside the scope, or when a check fails.
  - A profile is a native config directory and a model, such as `CODEX_HOME` or `CLAUDE_CONFIG_DIR`. Delegate checks who is signed in with the CLI's own status command and never reads credentials.
  
  The new `openplanr delegate` command keeps the recorded flow (context capsule, worktree custody, recorded checks and exact-session resume). Delegate uses it when `openplanr` 3.7.0 or later is installed and you want that record. With `--json`, each command prints `ok`, `contract`, its result and a `next` step, or a `code`, `problem` and `recovery` on failure. Runs you started with an earlier version finish on the code that prepared them.
  
  In that command, the coding agent no longer inherits your whole environment. It gets the basics (paths, locale, terminal, proxy and certificates), its config directory and the routing variables delegation reads, and nothing else (no key, token or custom header) unless a saved profile lists it in `allowedEnv`. A check gets the variables named in its `env` list, such as `"env": ["DATABASE_URL"]`. Toolchain variables such as `JAVA_HOME`, `VIRTUAL_ENV`, `CARGO_HOME`, `NVM_DIR` and `npm_config_*` are no longer passed to checks or the agent either; when a check fails for one, the result says to add it to that check's `env` or the profile's `allowedEnv`.

### Patch Changes

- e5cb862: `openplanr github` and `openplanr doctor` now start their child processes with a limited environment instead of the full one. `openplanr delegate prune` reports nothing to prune when no run has been recorded yet, and a missing run store gives a clear error elsewhere. Protocol v1 checks accept `executable`, and the environment hint after a failed apply appears only when a check failed for a missing toolchain.
- 2e652da: `openplanr-pipeline reopen-ship` now asks the owner to confirm. Run it in a terminal and type `REOPEN SHIP <receipt hash>` when prompted. It refuses `--json` and non-interactive calls with `E_SHIP_OWNER_INTERACTIVE_REQUIRED` instead of reopening shipped work unconfirmed.
  
  Plan review errors no longer point to a command that does not exist.
- d5c88b2: New `openplanr sync tracker` command. It shows which GitHub repository `gh` resolves, previews a batch of issue changes, and with `--apply` creates, updates, closes or reopens each issue through `gh`.
  
  - Every change is checked before any runs, and unknown fields are refused.
  - `--json` returns each change as `planned`, `applied`, `failed` or `not-run`, plus a `next` step. A run that fails part way names the changes to run again.
  - `gh` gets only the variables it needs: its own sign-in, `PATH`, home, locale and proxy settings. Other variables, such as unrelated tokens, never reach it.
  
  The sync skill now calls this command instead of a bundled script, so the OpenPlanr plugins for Claude Code, Codex and Cursor no longer ship a script for sync. If `openplanr` is missing, the skill tells you and runs the command once through `npx` at this exact version, or gives the install command (install only on Codex). Syncing through your coding agent's own tracker connection needs no CLI, as before.
  
  Install commands in the design and plan skills and the plugin README now name an exact `openplanr` version, and the Prisma stack reference runs `prisma` through your project's package manager.

## 0.63.0

### Minor Changes

- e907c78: The design skills now run local design work through `openplanr design`. The OpenPlanr plugins for Claude Code, Codex and Cursor no longer ship a design runtime of their own.
  
  - Design, Design Loop and Design Review check `openplanr design capabilities --json` before they ask you anything. On Claude Code, Design builds on Claude's hosted design canvas when it's available, and that needs no CLI.
  - Without a working CLI, the skills still write the design document, its sources and `design-spec.md`, marked unverified, then tell you what to run:
    - `openplanr` not found: `npm install -g openplanr`
    - an older `openplanr`: `npm install -g openplanr@latest`
    - `openplanr` installed with `--omit=optional`: `npm install -g openplanr` without that flag
  - Design Review of a hosted canvas design works from the canvas comments.
  - Plan reads a local design handoff with `openplanr design handoff`.
  - In Codex's default sandbox the design studio can't start. The skills tell you how to run it: in your own terminal, or with Codex's local network and `~/.planr` write access turned on.
  
  Removing a working feature normally waits for a major release. This one ships in a minor release as a deliberate exception: if you used the local design studio from the plugin without the CLI, install it with `npm install -g openplanr` and run the skill again.

### Patch Changes

- 83529dd: You can now work on a local design from the CLI with `openplanr design`:
  
  - `inspect`, `validate` and `render` check and render a design document.
  - `open` starts the local design studio, and `studio status` and `studio stop` report or stop it from another terminal, including a studio a design skill started.
  - `view-context`, `export`, `verify` and `handoff` report what the studio shows, export standalone HTML, record a browser check and read the review handoff.
  - `fonts fetch` downloads open-license fonts into the design.
  - `capabilities --json` reports which design command contract your install serves.
  
  These commands need the optional `planr-pipeline` package. Without it, `openplanr design capabilities` still succeeds and reports `E_DESIGN_RUNTIME_MISSING`, and the other commands stop with that code. Reinstall with `npm install -g openplanr`, without `--omit=optional`.
  
  `openplanr artifact open` on a design gives the same reinstall step when that package is missing.
- 83529dd: An approved design review handoff now stays current when only the design renderer changes, for example after an upgrade. Plan and the studio's Handoff Center agree on this, so you can still assemble the implementation package without approving again. The handoff still goes out of date when the design's sources, `design-spec.md` or review feedback change. Browser verification of the new render is reported separately, as before.

## 0.62.0

### Minor Changes

- 6a629c8: Render bar, line and scatter diagrams with labelled axes and data marks from their series values. Preserve chart content in SVG, HTML and PNG, with explicit diagnostics for unsupported axis mappings and editable exports.
- 807f3e5: Render radar charts as closed series polygons and polar charts as value-scaled sectors with radial grids, category labels and legends. Reject negative values and report unsupported editable chart exports explicitly.

### Patch Changes

- 7cee602: The design skills now share through the `openplanr` CLI. Their bundled scripts no longer read a shared review's owner keys or contact the share service: `design.mjs share`, `publish`, `sync` and `manage`, the studio's Share dialog, feedback sync and handoff decisions on a shared design all run `openplanr artifact` for the network step. Local design work is unchanged and needs no CLI.
  
  - Without the CLI, sharing stops with `E_DESIGN_SHARE_CLI_REQUIRED` and asks you to run `npm install -g openplanr`. Feedback inspection still works and reports that sync was skipped, and the studio's Share dialog says the CLI is needed.
  - If the skills and the CLI use different sharing formats, sharing refuses with `E_DESIGN_SHARE_RUNTIME_MISMATCH` and names which one to update. An older CLI is refused the same way.
  - Existing shares keep working. The CLI reads the same owner records, sends to the same address, and `OPENPLANR_SHARE_BASE` still chooses the origin for a new share.
  - The studio syncs a shared design every 15 seconds only while its page is visible, and no longer polls designs that are not shared.
  - A recovery file exported without `--output` goes to a new file in `PLANR_HOME/design-recovery`, a private folder next to the owner keys, from the CLI and from the studio's Share dialog. The file holds the owner keys, so keep it private when you move it.
  - If the CLI does not answer within a few seconds, the studio keeps working and reports that the CLI did not respond. Changing the category or decision on a hosted reviewer's comment is refused, and nothing is saved, until sharing can run, instead of being saved locally and never sent.
  - On Windows the skills start the CLI's own script from the `openplanr.cmd` that npm installs.
- 103c244: You can now manage a shared design from the CLI, the same way the local studio does:
  
  - `openplanr artifact status <design-document>` shows the review link and whether the current revision is published.
  - `openplanr artifact manage <design-document> --action ...` rotates the reviewer access token, pauses or resumes comments, revokes or deletes the review, prints the reviewer token, and writes or restores a private recovery file. Rotate, revoke, delete and restore ask first; `--yes` confirms them.
  - `openplanr artifact feedback <design-document>` syncs a shared design, then inspects, exports, imports, selects or resolves its feedback.
  - `openplanr artifact handoff <design-document> --action ...` now inspects and updates a handoff as well as drafting it. On a shared design, category and disposition changes also reach the review.
  
  If the optional `planr-pipeline` package is missing, these commands say so with `E_DESIGN_SHARE_PIPELINE_MISSING` instead of failing with a generic error.
  
  `design.mjs <command> --help` and `-h` now print help wherever they appear. Before, `design.mjs share --help` ran the share command instead of printing help.
- 8a7403c: The design skills now ship a smaller review stage and contract set. Their copy of the review stage leaves out link sharing, the hosted viewer and live rooms, and their scripts no longer bundle the sharing and hosted workspace contracts or the paste and workspace schemas. The studio, prototype, walkthrough and feedback rail work as before, and sharing still runs through the `openplanr` CLI. A portable HTML export from the skills no longer shows a Share button, which could only report that sharing was unavailable.
  
  `@openplanr/protocol` adds a `large-object-limits` entry point, so you can read the resource limits without loading the sharing contracts.
- 6d86c9a: The npm package, README and plugin descriptions now say what OpenPlanr is: the open harness around your coding agent, with plans as files in your repo, checks before you merge, and a record of what shipped. The package keywords drop `sprint` and `user-story` and add `code-review` and `agent-harness`. Commands and behavior are unchanged.

## 0.61.0

### Minor Changes

- 818ff59: Adds typed enum and boolean screen props and variant instance values to design documents (schema 1.1.0).

### Patch Changes

- 1354de0: Bounds runtime version probes and reports stalled launchers as unknown instead of missing. Explicit or saved runtime choices probe only the selected runtime.
- ae8c1fe: Includes the updated canvas gesture handling.
- bc70471: Updates the conformance example projects to patched vitest and vite.
- 1354de0: Native role metadata references the generated Claude agents and their scoped identities, marks QA and specification activation as conditional, and keeps task type and agent in prepared Ship context.
- 3b7b87d: The studio minimap no longer forces a layout each time it redraws during a pinch zoom.

## 0.60.0

### Minor Changes

- b00c4b4: Add portable versioned shape libraries, shared canvas and export geometry, searchable catalog entries, and atomic editable patterns. Preserve legacy document formats and exact undo across library promotion. Gate new library creation until compatible readers are available.
- af98d66: Ctrl/Cmd+wheel zoom in the diagram editor uses the same zoom curve as the design studio. Hosts can reach the editor's canvas controller through `MountedEditor.canvas` to fit diagrams around their own controls.

## 0.59.1

### Patch Changes

- 2c96482: - The dashboard's command palette button and Operate inbox tabs now have accessible names that match their visible text, so voice control and screen readers find them by what's on screen.
  - The diagram studio fits the drawing after its toolbar finishes laying out, so the first view no longer opens slightly zoomed out.
  - The dashboard and the diagram and design studios now bundle React 19.3 and radix-ui 1.8.
- c3329c0: The plan skill's ID helper now accepts only the planning folder your `.planr/config.json` configures, including an empty one in a new project. For any other folder it stops with an error naming the config it checked and the folder it expects, instead of offering `US-001` and `T-001`. It no longer creates the folder when reserving IDs.
- b4583a7: In the dark compact diagram toolbar, the Save icon now changes color together with its hover background, so it stays readable throughout the hover.
- 299a81c: The JSON Schema validator now enforces `exclusiveMinimum`, `maxProperties`, `dependentRequired` and `unevaluatedProperties`. Data that breaks these constraints in the packaged schemas is rejected. A schema keyword or `format` the validator doesn't support is now reported as an error instead of being ignored.
- 08c8b4c: The JSON Schema validator now reports a `$ref` it cannot resolve, or one that loops, even inside `not`, `if`, `anyOf` or `oneOf`, where it used to pass silently. A supported keyword with a malformed value, such as `minimum: "3"` or `required: "id"`, is now an error instead of being ignored.
  
  A schema that refers to itself now validates data that nests through it, such as a tree of nodes, instead of reporting a circular reference.

## 0.59.0

### Minor Changes

- 0b4992c: Add revision-aware company workspace contracts for project and artifact catalogs, fixed-revision guest access, publication recovery, and project archive and restore. Browser consumers can validate these records while existing contracts remain readable.

### Patch Changes

- 0b4992c: Expose the shared authored diagram review projection for browser callers without filesystem dependencies, preserving graph, geometry and validated source identity while excluding private source correspondence.
- 0b4992c: Studio and diagram toolbars switch to a compact layout when their controls stop fitting rather than at a fixed width, list actions before view tools so visual and keyboard order match, keep titles readable beside navigation controls, and return keyboard focus to the menu trigger when the layout reflows.
- 0b4992c: Retain independent diagram edits during concurrent saves, require explicit overlap choices, and preserve exact retries through recovery. Trusted hosts can present one comparison dialog without changing standalone editing.

## 0.58.0

### Minor Changes

- 625c09f: Drop Node.js 20, which reached end of life in April 2026. This is a breaking CLI change: `openplanr` now requires Node.js `^22.13.0 || >=23.5.0`, and the pipeline and Protocol require Node.js 22.13.0 or later.
  
  Run `node -v` to check your version. If it reports v20, or a 22 release below 22.13, install Node.js 24 LTS or Node.js 22.13 or later, then rerun the installer or `npm install --global openplanr`.
  
  On Node.js 20 the install scripts stop before installing anything with `E_NODE_VERSION: OpenPlanr requires Node.js ^22.13.0 || >=23.5.0; found v20.x.y.` `npm install --global openplanr` only warns about the engines range, and `openplanr` then stops before loading anything with `E_NODE_VERSION: OpenPlanr requires Node.js ^22.13.0 || >=23.5.0; found 20.x.y.` `openplanr-pipeline doctor` fails its Node.js check with `Node 20.x.y does not satisfy engines.node >=22.13.0`, and the delegate skill's probe reports that Node 22 or later is required.
- a2f5967: Remove the `planr` and `planr-pipeline` commands. They were kept for one release after the rename to `openplanr`; this is a breaking change for anything that still runs them.
  
  Replace `planr <command>` with `openplanr <command>` or the short alias `opr <command>`, and `planr-pipeline <command>` with `openplanr-pipeline <command>`, in scripts, shell aliases and CI. Upgrading with `openplanr upgrade apply`, the installer or `npm install --global openplanr` removes the old `planr` and `planr-pipeline` links. Then run `openplanr doctor`: if it reports installed skills or rules that still run `planr`, rerun `openplanr setup` for the hosts it names, or update the plugin, and restart the agent. The `planr` npm package is a different product; don't install it to restore the old command.
  
  Skill names such as `/planr:plan`, the `planr` plugin, the `planr-pipeline` npm package and the `.planr/` folder are unchanged.

### Patch Changes

- 7038c01: Keep Studio view controls centered in their workspace and actions usable on narrow screens and with enlarged text. Shared dialogs, drawers and menus preserve keyboard focus, while changing views retains prototype state, camera position and annotation drafts.
- 50fb215: The plan skill now ends with the host's ship command, `/planr:ship T-NNN` in Claude Code, `$planr:ship T-NNN` in Codex or the `planr-ship` rule in Cursor, instead of `/planr-ship` and `$planr-ship`. The pipeline's plan procedures point to `/planr:plan` instead of the retired `planr spec decompose` command.
- 2ed98ac: After a CLI upgrade, `openplanr upgrade status` reports `agents-behind` instead of `incompatible` when only your coding agents need updating, and lists the commands to run. When a file in an installed runtime package was edited, `openplanr runtime update` and `openplanr setup` name the file and stop, and `openplanr doctor --fix` restores the package from the CLI after you confirm, backing up the changed files first; `upgrade status` points there instead of at a step that would fail. Error messages keep relative paths such as `skills/delegate/scripts/context.mjs` intact.

## 0.57.0

### Minor Changes

- ac4c5c4: The design engine's OpenAI provider is removed, together with `design-engine setup`, `evolve`, `--provider openai`, image quality checks and vision attribute extraction. claude-svg, already the default, remains: your coding agent authors the SVG and the engine reads no API key.
  
  - `--model`, `--image-model`, `--size`, `--quality` and `--from-image` are gone.
  - `iterate` and `record` refuse sessions made with the OpenAI provider; start a new session for those designs.
  - `doctor --json` no longer reports `auth`, `openai` or `providers.openai`.
  - If you saved a key with `design-engine setup`, delete `openai_api_key` from `~/.planr/credentials.json`.
  - Doctor no longer reads project `.env` files.

### Patch Changes

- ac4c5c4: The database agent no longer reads `DB_PASSWORD` or passes any password or connection string. It connects only where the database client signs in on its own: a PostgreSQL service with `~/.pgpass`, a MySQL login path, MongoDB OIDC, X.509 or AWS authentication or a local server without authentication, or a trusted MSSQL connection. Without one, it asks you to set one up or run the scan yourself.
- 96f616b: `delegate` classifies credentials by syntax. Member references such as `config!.apiKey` in code, type annotations ending in `;` or `,`, and self-describing test values such as `test_secret_must_be_…` now reach the delegated agent unchanged, while recognizable credentials, private keys and credential files stay blocked. A blocked source lists masked findings with location, rule and confidence; for an optional source they appear only in the prepare preview, never in the delegated context. After you confirm that a specific finding is not a credential, `prepare` accepts it through `credentialResolutions` for those exact bytes only, and the preview lists every accepted resolution.
- ac4c5c4: The sync, sprint and status skills reach GitHub and Linear through your coding agent's own connection, or the GitHub CLI when it is signed in, and name the connection to add when one is missing. They no longer use the Linear token that `openplanr linear` stores; `openplanr linear` keeps working in a terminal. After `openplanr sprint apply`, the sprint skill updates the issue linked to each changed item.
- d2ef7a8: The Claude Code plugin pre-approves no tools: the seven Operate review skills drop their `allowed-tools` grant, so the package qualifies as instructions-only and every write follows your normal permission prompts. An Operate lens run on its own now creates the same `.planr/operate/<date>-<slug>/` cycle `planr-operate` creates, with a one-lens roster, so the dashboard lists it.
  
  Role agents are simpler and current: descriptions no longer route by task file names or pipeline step numbers, legacy role names are gone, and most roles inherit the session's tools. The QA agent denies the file-editing tools and the DevOps agent keeps no shell; both boundaries are documented as what the host enforces. Plan decomposes a story into coherent, independently verifiable tasks split by ownership instead of a fixed one-or-two-task count.
- ac4c5c4: Local Studio and review servers take their control token in a dedicated header. A Studio started by the previous version is still listed, reused, exported from and stopped. Older OpenPlanr versions cannot use a Studio started by this one, so stop running Studios with `openplanr server stop --all --yes` before switching to an older version, including an older `npx` run or a project-local install. If an older version reports "Local Studio owner state is unsafe or malformed", stop the Studio with this version. If no Studio is running, delete the `state-*.json` and `instance-*.json` files in `~/.planr/artifact-daemon/` (under `PLANR_HOME` when it is set).
- 58430d8: Local Studio previews now give prototypes the bounded prototype-state API and each screen's logical id, so prototypes that keep state across screens work in local review. Stored artifacts are unchanged.

## 0.56.0

### Minor Changes

- d4f1cc8: OpenPlanr no longer writes into a `.planr/` folder it didn't create. When that folder has no OpenPlanr `config.json` but holds other planning files, `openplanr init`, project setup, provenance appends and design taste updates stop and list what they found. Move or rename that folder, or use OpenPlanr in another repository.

### Patch Changes

- 9557ccf: `@openplanr/protocol/names` exports `PLANNING_FOLDER` and `CLI_COMMAND`, the planning folder and command names. The CLI, the pipeline and the bundled sync skill read them from there instead of spelling them out. Output is unchanged.
- d4f1cc8: The command is now `openplanr`, with `opr` as its short alias. `planr` keeps working in this release and prints a one-line notice; it will be removed in the next release, so switch scripts, shell aliases and CI to `openplanr` or `opr`. `openplanr doctor` reports installed skills that still use the old command and how to refresh them. Skill names such as `/planr:plan`, the `planr` plugin and the `.planr/` folder are unchanged.
- 28bee48: The pipeline command is now `openplanr-pipeline`. `planr-pipeline` keeps working in this release and prints a one-line notice; it will be removed in the next release, so switch scripts to `openplanr-pipeline`.
- 54dda4d: The estimation guide that `openplanr init` writes no longer documents the removed `estimate` command, and the pipeline's SHIP procedure and docs call `openplanr-pipeline` instead of the removed pipeline command.

## 0.55.11

### Patch Changes

- 9b44c2d: Align Design Studio mode controls with header actions, including consistent phone touch targets and visible hover, selected and keyboard-focus states.

## 0.55.10

### Patch Changes

- 5c51ad8: Improve offline Studio and review runtime packaging while preserving existing designs and installations. Verify packaged files before publication and restore the previous package if an update fails.
  
  Use profile-specific authentication for local model diagnostics.

## 0.55.9

### Patch Changes

- 06e419f: Block Delegate runs when inspected routing conflicts with a pinned destination,
  and show safe native failure details, observed tool progress and live elapsed time.
  Local metadata checks use bounded authenticated reads without generating requests
  or loading models. Preview reports the actual context inventory and profile changes.
  
  Accept runner actions on the command line or in stdin JSON. Allow explicit cleanup
  of unchanged, never-started owned runs while retaining edits, sessions and recovery
  evidence.
- 9ff2e13: Ship complete, readable browser scripts in skill packages instead of arbitrary
  byte fragments. Verify that executable resources parse independently and retain
  offline behavior, source provenance and compatibility with older packages.
- db8c0b9: Skill cards and summaries consistently use OpenPlanr branding and clearly report
  completed work, useful deliverables, checks and remaining action. Activation
  descriptions come from each skill's frontmatter. Setup and doctor accept recorded
  skill discovery modes through an additive runtime-lock contract while preserving
  legacy locks and native namespaces.
- 78e1dd3: Share operational Design and review-validation resources within native skill
  suites and keep standalone downloads self-contained. Plan carries only its
  planning and handoff-inspection dependencies. Generated-output cleanup preserves
  modified and unknown files across upgrades and branch changes. Maintainer guides
  remain in the source workspace rather than the installed pipeline package.
- e3f5d5c: Keep project skill integrations small by resolving exact verified runtime resources
  from the OpenPlanr home. Native plugins retain their complete runtime in one package.
  Setup, upgrades and doctor share the same ownership checks and preserve modified
  files, concurrent edits and retained runtime resources during recovery.
  
  Use host-neutral stack overrides with legacy compatibility. Improve installed
  invocation guidance, local Delegate profile discovery and concise result summaries.

## 0.55.8

### Patch Changes

- 390d731: Project native Claude Code, Codex and Cursor delegation to supported hosts while preserving host-native Ship and native parallel roles. The selected CLI owns investigation, implementation, checks and correction through its normal trusted configuration and permission controls. The parent owns scope, independent review, acceptance and integration. New native runs do not impose command-count or repetition limits and have no hard deadline unless one is explicitly selected.
  
  Keep complete readable context, exact-session continuation, dependency preparation, focused independent verification evidence and phase timings. Preserve concurrent edits through locked, journaled integration and retain actionable onboarding and permission diagnostics. Retained legacy runs keep their pinned helper behavior; generic adapters remain experimental under their existing protocol.
- f27d487: Make Design Studio notifications dismissible, keep repeated dismissed sync warnings closed, and clear save warnings after a successful retry while preserving unsaved drafts.
- f27d487: Make local Design Studio previews load selected screens with bounded frames, phase diagnostics and retry. Share authored sources across responsive views, support protected Studio routes and exact service lifecycle, preserve durable feedback and explicit offline imports, and add screen search, actual-size inspection and navigation links. Keep legacy artifact contracts and hosted publication limits compatible.
- 390d731: Display rendered diagram shapes directly on the studio canvas, remove the white page and shadow, and strengthen neutral shape fills while preserving saved geometry and export bytes.
- f27d487: Share large designs through resumable, authenticated resource uploads and load only the selected view's resources. Use one compact Studio header with accessible menus, colorful artifact labels, stable canvas mounts and dismissible notices. Preserve drafts and exact feedback retries across interruption, offline use and concurrent tabs. Add separate room read, write and management capabilities, owned server lifecycle commands, safe company publication recovery, a versioned diagram palette and measured text and connector quality diagnostics. Existing saved revisions remain readable; hosted services must adopt the new formats before new clients create them.
  
  CLI credentials and company sign-in metadata now honor `PLANR_HOME`. When the selected home has no prior record, private legacy files are copied without changing the originals; existing destination records stay authoritative. Migration receipts prevent deleted records from being imported again. Unsafe or incomplete records require recovery rather than being treated as absent.
  
  Trusted preview hosts can opt into review selection without remounting the authored prototype or interrupting its local form state, including canonical Diagram element targets. Native taps on passive Diagram SVG select elements while Review is enabled; returning to Interact restores authored behavior.
  
  Keep large canvases responsive across browsers while preserving layout, camera controls and preview state.
- bd60e33: Correct supported Node.js versions to match the installed production dependencies. The CLI now checks support before loading prompt modules and gives an actionable error in startup, setup, doctor, and installers. Pipeline, Artifact, and Design declare their parser's Node.js 20.19 minimum. Standalone Protocol retains its Node.js 20 import contract.

## 0.55.7
### Patch Changes

- 5c43f3a: Shared diagram reviews show the canvas status as a small caption instead of a line
  above the drawing, and space the selected element's actions as the local review does.
  The navigator names an unlabeled connection by its endpoints, such as "Owner shares the
  diagram → Reviewer opens the link". Elements without a description no longer show
  placeholder text.

## 0.55.6
### Patch Changes

- 76ef9b3: The **Share design** dialog keeps its primary button label readable in light and
  dark themes at rest, on hover, when pressed and during keyboard focus. Disabled
  buttons retain their disabled appearance instead of picking up the hover fill.
- 76ef9b3: Regenerated Mermaid copies now rename node and group IDs that are Mermaid
  keywords, such as `end`, to an unused ID with an underscore suffix. Connections
  use the renamed IDs, and the export reports a `keyword-id-renamed` fidelity
  notice. This prevents invalid Mermaid output while preserving the editable
  bundle's IDs and content.
- 76ef9b3: Share a verified diagram manifest or authored bundle as a native encrypted review:
  
  ```bash
  planr artifact share <manifest-or-bundle>
  planr artifact publish <manifest-or-bundle>
  planr artifact sync <manifest-or-bundle>
  ```
  
  The local studio's **Share diagram** dialog previews the selected title, revision,
  publication contents, destination and retention. It provides separate controls
  for copying the stable link and access token. Reviews work while the owner's
  laptop is offline and last until revoked or deleted. The native viewer preserves
  saved geometry and provides outline/search, inspection, pan/zoom, Fit, Present,
  Discussion, Revisions, and SVG/PNG or feedback exports without an HTML wrapper.
  
  Publish later revisions explicitly to the same link. Sync revision-bound feedback
  into the local ledger without changing the diagram; earlier revisions remain
  readable and do not accept new comments. Owner credentials stay outside the
  repository and ordinary command output remains credential-free.
  
  Protocol 1.15 adds `@openplanr/protocol/diagram-review-contracts`, with validators
  and TypeScript types for diagram review bundles, feedback and encrypted workspace
  records. Its six schemas are `schemas/v1.15.0/diagram-review-bundle.schema.json`,
  `diagram-review-feedback.schema.json`, `diagram-review-workspace.schema.json`,
  `diagram-workspace-create.schema.json`, `diagram-workspace-revision.schema.json`
  and `diagram-workspace-event.schema.json`. These additive contracts use payload
  `schemaVersion: "1.0.0"`; existing schema versions remain unchanged.
  
  Diagram sharing requires a compatible hosted service. An older runtime or service
  reports `E_DIAGRAM_SHARE_UNSUPPORTED`. Existing HTML reviews and design links keep
  working and are not migrated or republished automatically.

## 0.55.5
### Patch Changes

- fcc1c89: Design Share stores each repeated screen, script and style once and compresses the review before encrypting it, so large designs fit the upload limit. A 13-screen design at three sizes shrank from 19 MiB to 0.24 MiB. Links shared earlier keep opening.

## 0.55.4
### Patch Changes

- 496cd13: `planr upgrade apply`, `planr runtime update` and `planr setup` now print only what changed. After an upgrade you see the new version, up to five highlights per release with a link to the full release notes (`--notes full` prints every entry), and one command per installed coding agent, planned by the newly installed CLI instead of the version you upgraded from. `planr runtime update` prints one line per coding agent and which ones to restart; `--verbose` adds the changed files and `--json` prints the full result.

## 0.55.3
### Patch Changes

- 0fe7327: The design studio, the design board and `planr artifact` reviews now render up to 100 MiB of HTML in total, up from 10 MiB, so a large clickable prototype renders at every frame size. Share links keep their current size limits.

## 0.55.2
### Patch Changes

- 74fd3a5: The bundled design helper in the design, design-loop, design-review and plan skills now ships as `scripts/design.mjs` plus flat sibling `scripts/design-*.mjs` modules, each under 256 KiB and unminified, so the Claude Code plugin meets the plugin directory's per-file size limit. Commands, flags and output are unchanged. The skill registry and the pipeline's protocol projection carry the new resource digests.
- b6a77c6: The `planr-sync` skill's bundled helper no longer talks to Linear or reads `PLANR_LINEAR_TOKEN`. Linear synchronization runs through the host's Linear connector or the `planr linear` CLI, which stores its own token. To migrate, run `planr linear init` once, audit with `planr linear sync --dry-run`, and create or update issues with `planr linear push <artifact-id>`. `sync.mjs linear …` now exits with `E_SYNC_USAGE` and names these commands. GitHub and local reconciliation are unchanged and still need no CLI.

## 0.55.1
### Patch Changes

- 5bd33fc: The design board no longer overwrites a board's `feedback.json` or the board token store `tokens.json` when it cannot read one: the file is kept, so earlier pins and other boards' URLs survive, and the board, the board command and `feedback resolve` report an error that names the file, without quoting it, and says how to recover. `planr-design setup` likewise leaves an unreadable `credentials.json` in place instead of replacing it, creates the file and a missing `~/.planr` owner-only from the start, and running daemons restart on the next board command (daemon version 6).
- d45f022: Diagram editor: a selected object gets a solid 2px accent outline drawn 4px outside its bounds, with no glow and no dashes, so every shape keeps its own outline. The resize handle is drawn at 8px and bend handles at a 4px radius, each inside a transparent 24px target that takes the pointer. The canvas tools are 36px buttons in a 44px bar: the pressed mode tool (Select or Pan) is solid accent, Snap is a neutral toggle whose icon shows a slash when it is off, and Zoom out and Zoom in are minus and plus icons. Status without an action floats as an 11px caption over a canvas that now runs to the bottom edge; a status that offers Retry save or Compare revisions stays a bar. Canvas objects are named as the outline names them, so an unlabelled connector reads "Start → Process". The icon set adds `minus` and `snap-off`.
- e6a0333: Diagram editor: a selected connector is traced in the accent along its own route, and its arrowheads take the accent too. The trace is one screen pixel wider than the line, never under 2px, keeps the line's dash pattern and paints under the connector's label. Before this, a selected connector without a label showed no selection on the canvas.
- 2c85b80: Diagram editor dialogs: the Delete, Connect, Layout and JSON dialogs keep their buttons in a right-aligned footer row with an 8px gap. Dialogs are at most 560px wide, with 20px padding and a 16/24 heading. The dialog and drawer scrim is one theme colour per scheme (light rgb(23 25 29 / 40%), dark rgb(5 6 8 / 64%), overridable through `--planr-color-scrim`) with no blur. In the compact layout the More menu hangs from the command bar instead of the window corner, and dialogs are capped by the editor's height rather than the window's, so a narrow or short embed keeps both inside the editor.
- ede4a77: Diagram editor: the multiple-selection inspector is flat. Align (Left, Center, Top), Distribute (Horizontal, Vertical), Structure, Clipboard and Lock are rows of equal-width buttons under sentence-case headings, and each short label keeps its full phrase ("Align left") as the accessible name. Align, Distribute, Ungroup and Move to parent are disabled with a one-line reason when they cannot apply. Deletion starts from a neutral "Delete…" or "Delete 3 objects…" button after the content; the "Danger zone" block and the reference chips are gone, and an object's reference appears only under Advanced, with a Copy button. The eyebrow above the inspector title is muted and is the editor's only uppercase text; section headings are 12px sentence case with muted icons. Selects show readable options ("Data store", "Orthogonal"), endpoint and parent pickers name objects as the outline does, and the inspector calls a connector "Connector". Selected outline rows keep ink text on a 12% accent fill with a solid accent kind chip, rows sit 2px apart, a row's kind shows in title case only when it differs from the label, the search also matches kinds ("connector"), and the search field uses the editor's magnifier icon. A disabled primary button looks like any disabled button. In the drawer layout, the inert command bar takes the drawer's backdrop, and a click on it closes the drawer. The local diagram studio now loads the artifact theme, so its colours match hosted pages; the outlined danger button has no fill, which keeps the theme's light red above 4.5:1.
- dba4395: The diagram editor regions in `lib/artifact/ui` (`diagram-editor`, `diagram-editor-canvas`, `-chrome`, `-commands`, `-dialogs`, `-inspector`, `-keyboard` and `-outline`) are now compiled from TypeScript sources at build time, and `diagram-editor.d.mts` is generated instead of hand-maintained. The `./diagram-editor` export and its declared types are unchanged. The hand-written `diagram-editor-context.d.mts` is removed; its internal types now live in the modules that implement them and in the new `diagram-editor-regions.d.mts`. The compiled modules are token-identical to the JavaScript they replace.
- 46f44b3: The artifact review controls in `lib/artifact/ui` (`annotations`, `feedback-rail`, `share-dialog`, `hosted-viewer`, `stage-mount` and `stage-payload`) are now compiled from TypeScript sources at build time, and each ships a generated `.d.mts`. The compiled modules are token-identical to the JavaScript they replace, and the review stage and diagram studio bundles are byte-identical.
- cfdd269: The artifact review stage, shell, theme tokens, renderers and bridge tools in `lib/artifact/ui` are now compiled from TypeScript sources at build time, and each ships a generated `.d.mts`; every module in the directory is now compiled. The compiled modules are token-identical to the JavaScript they replace, and the review stage bundle is byte-identical.
- b152e61: The diagram studio modules in `lib/artifact/ui` (`diagram-source-panel`, `diagram-conflicts`, `diagram-svg`, `diagram-owner-studio` and `diagram-studio`) are now compiled from TypeScript sources at build time, and `diagram-source-panel.d.mts` is generated instead of hand-maintained. The `./diagram-editor` export and its declared types are unchanged; each module now ships its own generated `.d.mts`. The compiled modules are token-identical to the JavaScript they replace.
- 9b80714: The diagram editor UI helpers in `lib/artifact/ui` (`diagram-editor-dom`, `diagram-editor-template`, `diagram-editor-host`, `diagram-editor-actions` and `diagram-editor-properties`) are now compiled from TypeScript sources at build time, and each ships a generated `.d.mts`. The package's exports and their declared types are unchanged. The compiled modules are token-identical to the JavaScript they replace.
- ec8b895: The shipped command registry carries the new digest of the `planr github` command source.
- ceeb01c: Landing now records a rollback or compensate that ends blocked or uncertain. Before, building that outcome failed with `LANDING_RECOVERY_INVALID`, so the run stayed at its recorded intent and every resume failed the same way.
- b26c196: Mermaid copy export writes labels with Mermaid's own escapes, so a copy previews again with the same labels. A label such as "Please click here" or "See href list" was exported verbatim, and the Mermaid preview then refused the copy as an unsafe construct; the first letter of `click` or `href` after whitespace is now written as a decimal entity code (`#99;lick`). Double quotes, backslashes and a `#` that would start an entity code are written as `#34;`, `#92;` and `#35;` instead of JSON escapes, which Mermaid does not read. The preview decodes decimal entity codes in labels as Mermaid does, except codes for control characters, which stay literal.
- 0ab0c3e: Dynamic artifacts load again in the local review shell on WebKit-based browsers such as Safari: WebKit applied the shell's `frame-ancestors` directive, which each blob artifact frame inherits, to the artifact frame itself, so the shell refused its own artifacts. The shell no longer sends `frame-ancestors` in its CSP header; `X-Frame-Options: DENY` still keeps it from being framed.
- 6bfa7b1: A SHIP run that needs browser QA can now record that evidence for its corrected candidate and close PASS. Recording used to fail with `E_BROWSER_QA_REPLAY_DIVERGED` because the corrected candidate's evidence was compared with the evidence recorded before the correction.
- b6d7fdb: A new comment on a local design review no longer shows "Its type is waiting to sync" and a "Retry pending categories" button: the studio now saves the comment before its type, so the type is stored on the first try.

## 0.55.0
### Minor Changes

- 6c36af3: The design-loop board shows each variant as its own image. `design-engine generate --provider openai` (also through `variants` and `evolve`) and `design-engine record` no longer write a `variant-{X}.html` React canvas and a `vendor/` copy of React 18 next to the image, so `design-engine board` no longer stops with `Artifact ./vendor/react-dom.production.min.js contains remote URL.` on the rounds they wrote. The board frames `variant-{X}.png` or `variant-{X}.svg` at the image's own size and keeps its zoom, views, pins, ratings and PNG or SVG source export. planr-pipeline no longer ships `templates/design/canvas-shell.html`, `templates/design/DesignCanvas.jsx`, `templates/design/vendor/react.production.min.js`, `templates/design/vendor/react-dom.production.min.js`, `templates/design/vendor/DesignCanvas.js`, `templates/design/vendor/fetch-vendor.mjs` or `lib/design-engine/canvas-wrap.mjs`; `discoverVariants` and `imageDimensions` are exported from `lib/design-engine/artifact-adapter.mjs`. In a session directory written by an earlier version, delete `variant-{X}.html` and `vendor/` before running `design-engine board` there. The legacy `/design` generate, handoff and review procedures (`procedures/design-step2-generate.md`, `procedures/design-step3-spec-and-handoff.md` and `procedures/design-review-loop.md`) are retired along with the template renderer only they used (`templates/design/prototype-shell.html`, `templates/design/walkthrough-shell.html`, `templates/design/vendor/pretext.js` and `templates/design/README.md`); the `/planr:design`, `/planr:design-loop` and `/planr:design-review` skills render through the design studio and never read them.
- 2dc9980: The deprecated `startDashboard` export is removed from the package root; import it from `planr-pipeline/dashboard` instead. Importing the package root no longer loads the dashboard server.

### Patch Changes

- c7c15dc: Protocol 1.14 adds a successor artifact theme: `registries/artifact-theme.json` with `schemas/v1.14.0/artifact-theme.schema.json`. It uses the brand teal on light (#237a72, strong #1b5f59) and adds an `onPrimary` text colour to both palettes (#ffffff light, #07110f dark). The byte-preserved `registry/artifact-theme.json` and its v1.1.0 schema are unchanged. The generated review theme CSS and JSON now come from the successor and also set `--planr-color-on-primary`, so the light review shell and Diagram Studio use the brand teal. The diagram editor's built-in light accent and Save hover use the same values. White on the light accent rises from 4.89:1 to 5.12:1; the dark accent is unchanged. A selected Mermaid source tab keeps its fill on hover, and the review shell's Copied state uses the strong accent, so their text reaches 4.5:1 (it was 4.14:1 and 3.74:1).
- c373710: The shipped command registry carries the new digests of the CLI command files that now validate artifact ids and template names.
- c8ef5f5: `planr operate dashboard` and `planr-pipeline dashboard` now load `startDashboard` from `planr-pipeline/dashboard` instead of the deprecated package-root alias. Behavior is unchanged; the command registry and its projection record the two changed command sources.
- ef26405: Diagram editor: the command bar is one right-aligned cluster on a 16px gutter, in this order: the save state as plain 11px text in its tone colour, Undo, Redo, Inspector, Save, host actions and More. Arrange moves into More as "Auto layout…", the outline toggle is icon-only, and pressed toggles use a neutral fill instead of the accent. Both rail headers hold only underline tabs (Outline and Shapes; Properties, Review and host panels); the "Objects" and "Inspector" title rows are gone. Accessible names match the visible labels: the inspector toggle is "Inspector" (was "Properties") and the apply button is "Apply changes" (was "Apply properties"). Full-bleed tabs, outline rows, menu items and section summaries draw their focus ring inside their own box. The right rail is 288px wide (was 320px), and in the drawer layout the inspector no longer dims or blurs the canvas it edits.
- f3ca81f: Diagram editor: type, spacing, control heights and corner radii come from one token scale. Text uses 10, 11, 12, 14, 16 and 20px with integer line heights and weights 400, 500 and 600; the base text moves from 13px to 12/18px. Buttons, fields, outline rows, menu items and section headers are 36px tall (44px on phones), spacing sits on a 4px grid, and radii are 4, 8, 12 and 14px. Field borders reach 3:1 (#858e99 light, #5e6875 dark; they were 1.33:1 and 1.39:1), and every editor input's placeholder uses the muted text colour. Hosts can set `--planr-color-{interactive,input,input-border,rule-strong,primary-soft,danger-soft,warning,scrim}`, `--planr-radius-{small,medium,large}`, `--planr-font-mono` and `--planr-shadow-{sm,md,lg}`; unset, the editor keeps its own values.
- 2d3aa3f: The remaining source modules over 800 lines open with a short comment that names what the module owns and its entry points, and three module comments that misdescribed their files now match the code. Only comments change: code, exports and behaviour are unchanged, and the bundled dashboard assets differ only in their source-derived build id.
- 504bce4: Source modules over 800 lines open with a short comment that names what the module owns and its entry points, and several stale comments now match the code. Only comments change: code, exports and behaviour are unchanged, and the bundled dashboard assets differ only in their source-derived build id.
- c92639f: The package root's TypeScript declarations no longer type any export as `any`: runtime adapters, provenance events, guided interactions, operating origins, ecosystem sagas, artifact review and live rooms, and `runDesignCommand` now declare their real parameters and results, and `planr-pipeline/dashboard` declares the dashboard server. Every typed export now declares exactly the values its module ships: the root gains `detectPipelineMode`, `assertCurrentShipClosureForLanding` and the context-envelope and ship-context helpers and no longer declares the four `*StoredInvestigation` functions it never exported; `./protocol`, `./operate/runtime-v2`, `./operate/intelligence-router-v2` and `./operate/evidence-v2` are corrected the same way. The root and `./operate` declarations now compile with `skipLibCheck: false`; like `./design-lineage` and `./diagram-owner`, the root now needs `@types/node` for its server, child process and Web Crypto types. Runtime behavior is unchanged.
- ee38c54: `PLANR_HOME` now also relocates the CLI's runtime state and backups, the pipeline runtime lookup and `doctor`, and design share custody, as it already did for the design engine and the review and dashboard daemons. `OPENPLANR_HOME` is deprecated: when `PLANR_HOME` is unset it still resolves to `$OPENPLANR_HOME/.planr`, and it prints a one-time warning on stderr; when both are set, `PLANR_HOME` wins. Design share custody kept under `OPENPLANR_HOME` moves from `$OPENPLANR_HOME/design-shares` to `$OPENPLANR_HOME/.planr/design-shares`, so move that directory if you set the variable. The doctor skill documents both variables.
- 711e17f: `@openplanr/protocol/canonical-json` exports `deepFreeze` and `assertPlainData(value, label)`. The Protocol contracts, the Operate, artifact and design runtimes and the dashboard now use them instead of their own copies; what is frozen, what is rejected and every error message are unchanged.
- 7123847: The artifact sandbox guards that `lib/artifact/bridge.mjs` injects (the worker, frame and review-shell scripts) are now modules under `lib/artifact/ui/sandbox/`, bundled at generate time into `lib/artifact/ui/generated/sandbox-guards.mjs`. The injected scripts do the same things in the same order; their text is now esbuild-formatted, so each is about 11% larger.

## 0.54.0
### Minor Changes

- 7a56faf: `startDashboard` is available from `planr-pipeline/dashboard`, which loads the dashboard server without the package root. The root `startDashboard` export is deprecated; it still works and still loads the dashboard server when the root is imported.
- 07b3459: The design studio runtime is now built from ES modules under `lib/design/ui/` into a single `templates/studio/studio.js` that already contains the review experience, the Handoff Center and the review export tools. `templates/studio/enhancements.js` and `templates/studio/handoff-center.js` are no longer shipped, so hosts that concatenated them load `templates/studio/studio.js` alone. The studio mounts when the artifact stage announces itself with the new `planr:artifact-stage-mount` window event instead of polling for it every 30 ms. `window.__openPlanrDesignStudio`, `window.__openPlanrDesignExperience` and `window.__openPlanrDesignHandoffCenter` are unchanged; the internal `window.__openPlanrDesignHandoffBridge` and `globalThis.OpenPlanrDesignReviewExport` globals are no longer defined by the local studio.

### Patch Changes

- c724d3a: The dashboard contract validators in `lib/dashboard` are generated from `@openplanr/protocol` instead of maintained as separate copies. `closed-json-contract.mjs` now hashes with the Protocol's `sha256Hex` rather than `@noble/hashes`; every content hash and JCS hash is unchanged.
- 7a56faf: The dashboard server dispatches requests through an ordered route table in `lib/dashboard/server/routes.mjs`, with one module per route family and the Planning and live-event envelope contracts in `lib/dashboard/planning-envelopes.mjs`. Every route, status code, header and response body is unchanged, and `lib/dashboard/server.mjs` keeps its exports.
- 4ce826e: `planr-pipeline/diagram-editor` and `planr-pipeline/diagram-owner` re-export the corrected `@openplanr/artifact` editor declarations: the full `DiagramEditorIconName` union, `DiagramEditorHostPanel.icon`, `save()` failure `status`, `refresh()` conflict `comparison`, the standard stream-reader result union, and `grammar` typed as a `DiagramAuthoringProfile`.
- 1e78b40: A design board daemon started by the board command now keeps running after the command exits. It used to write its stderr to a pipe the command closed on exit, so its first later message, such as the notice logged when a board registers, failed with `EPIPE` and stopped it, and the printed board URL no longer answered. The daemon now writes its stderr to `daemon.log` in the daemon state directory (`~/.planr/design-daemon/`, owner-only), and the previous daemon's log is kept as `daemon.log.1`. The board command still relays the daemon's startup notices and still fails at once with the daemon's exit code and error when it cannot start.
- 245924c: The design board daemon no longer replaces an unreadable board registry with an empty one. At startup, a `boards.json` that is not valid JSON or not a map of board ids to directories is moved aside intact to `boards.json.corrupt-<timestamp>`; the board command prints the daemon's notice naming both paths and the parse failure, and the daemon starts empty. Run the board command again to re-register each board. If the registry becomes invalid while the daemon runs, board routes fail with an error naming the file, `/health` still identifies the daemon and reports the error, and the next board command restarts the daemon, which sets the registry aside. A registry the daemon cannot read at all stops it from starting, and the board command now fails at once with the daemon's exit code and error, which names the file, instead of waiting 5 seconds and reporting only a timeout. Registry saves now replace the file atomically with owner-only permissions. The daemon version is now 5, so running daemons restart on the next board command.
- c9907f2: Diagram editor: an unlabelled connector is named by its endpoints, such as "Start → Process", instead of by its internal id. The name appears in the outline, the inspector title, the delete confirmation and the status line, which now reads "Selected: Start → Process · 5 objects" for a single selection; screen readers hear "Start → Process, Connector". The Label field shows only a stored label, with the derived name as a placeholder, so applying other connector properties no longer writes the id onto the canvas as a label. The inspector header no longer repeats the selected object's id; it stays under Advanced. Delete confirmation uses real plurals ("Delete 5 objects, including 2 connectors?", "Delete 1 connector?") and lists the affected connectors by name. "Start blank" now closes the start card, which stays closed for the rest of the session once the author starts blank, applies the template or creates a shape. Field placeholders use the editor's muted text colour (4.99:1 light, 7.72:1 dark); the browser defaults fell below 4.5:1, down to 2.35:1 in WebKit.
- d0bee68: Make the shared diagram editor embeddable: responsive breakpoints follow the editor's own width instead of the window, every element id is prefixed per mount so two editors can share one document, and clicks inside host panels, the review slot, the conflict panel and the source panel no longer reach the editor's action dispatcher.
- 8ec3c42: Split the shared diagram editor into region modules (host options, template, chrome, outline, inspector, canvas, dialogs, commands, keyboard) behind the same `mountDiagramEditor` export and declaration. The editor chrome is built with DOM calls instead of an HTML string and renders the same elements, attributes and order; behaviour is unchanged. The owner runtime bundle grows from 550,201 to 562,225 bytes (116,817 gzipped), within its budget.
- 0ec2cdf: Diagram editor: a move, resize or bend drag that ends on an edit the diagram rejects, such as resizing a node past its container, now reverts to the pre-drag state and keeps the rejection visible and announced. Editing continues; previously every later edit failed with "Finish or cancel the current gesture first." until a dialog was cancelled or the page reloaded. Escape now also cancels a session gesture that no pointer drag owns.
- efdab1a: Diagram editor: Save now shows its solid primary fill while edits are pending; a group reset had made it white on the toolbar grey (1.11:1 light, 1.13:1 dark). A clean or saving Save is a neutral button at 50% opacity instead of a tinted one that looked active. Delete buttons are outlined in danger red with a soft red hover rather than a solid red fill (white on #fb7185 was 2.69:1 in dark), and hosts can set that red through the new `--planr-color-danger` custom property. Both rail headers are a fixed 44px, so the inspector header no longer shrinks when the inspector scrolls. Canvas labels use the editor's font instead of falling back to a serif where Inter is not installed; exported SVGs are unchanged.
- ca1b9d9: Diagram layout: a relation back to an earlier node no longer stretches its cycle into one layer per node. Layers follow the forward flow, and the back relation runs around the outside of the graph into the side of its target when no direct route is clear. In a top-down or bottom-up flow, a node that shares its only predecessor with its adjacent siblings is centred on that predecessor and a node linked one-to-one with its successor is centred over it; in every flow, connectors whose ports differ by less than 12 px are drawn straight, so chains read as one column. A group frame grows on its title side, or its title moves to a free gap, so no connector crosses the title. A relation that crosses a group boundary is labelled on its run between the frames, and relation labels keep clear of group and lane borders; the quality report gains a `label-frame-overlap` check that fails a label crossing a group or lane border. Renderer 1.4.0; committed sets keep verifying and change only when rerendered.
- ca1b9d9: The diagram engine gains the `openplanr` brand theme. `theme.themeId: "openplanr"` renders Ink text with teal-on-light accents on Paper in `light` mode and Paper text with Teal accents on Ink in `dark` mode; fills, strokes, group outlines, and labels are blended from those four brand tokens and every text colour meets WCAG AA. `auto` mode emits one SVG whose inline `prefers-color-scheme` stylesheet follows the viewer, while the PNG and the review studio keep the light values. The theme also sets a compact density for README embedding: the first line of a node label is a semibold title and later lines a muted subtitle, group titles use the Outfit headline face, relation labels are 15 px, and a sequence uses 184 px participants, 16 px messages, and phase titles above each rule instead of a 176 px side rail, so a set scaled to GitHub's 880 px column stays legible. Relation labels now keep off group and lane title bands, which the quality report already rejected. The manifest and asset receipt record the theme that produced a set, Mermaid rerenders keep the document's theme mode, and an unknown theme id is now rejected instead of silently rendering the default palette. `openplanr-default` output is byte-for-byte unchanged except where a relation label sat on a container title, which its quality report already failed.
- dcaeb31: The diagram editor kernel core in `lib/artifact/diagram/editor` (`session`, `clipboard`, `draft`, `recovery`, `transport`, `cancellation` and `index`) is now compiled from TypeScript sources at build time, and `index.d.mts`, the `./diagram-editor` declaration, is generated instead of hand-maintained. The `./diagram-editor` and `./diagram-owner` exports and their declared types are unchanged; each module now also ships its own generated `.d.mts`. The compiled modules are token-identical to the JavaScript they replace.
- 292e668: `lib/artifact/diagram/editor/geometry-index.mjs` and `local-owner.mjs`, with their `.d.mts` declarations, are now compiled from TypeScript sources at build time instead of hand-maintained. The shipped file list, the `./diagram-editor` and `./diagram-owner` exports and their declared types are unchanged; the compiled modules are token-identical to the JavaScript they replace and every browser bundle is byte-identical.
- c860f7c: The generated browser bundles under `templates/` start with a banner naming their generator and keep third-party license headers such as pako's in place. `lib/artifact/ui/generated/artifact-shell-assets.json` (schema 1.1.0) records a raw and gzip byte budget beside each asset digest.
- 080d66b: The packaged third-party notices now cover pako 2.1.0 (MIT and zlib), which is bundled into `templates/design/design-board-adapter.js`.
- 0b1175a: The Operate runtime reducer and the experience-projection replay check now read one Event registry (`lib/operate/runtime-foundation/event-registry.mjs`) for the handler, entity identity and parity rule of every Protocol 2.0 Event type. Event handling, replay validation and the `planr-pipeline/operate/runtime-v2` and `planr-pipeline/operate/experience-projection-v2` exports are unchanged.
- c7a64c6: The Operate runtime Event reducer applies workflow, evidence-state, intelligence and authority Events through four handler modules under `lib/operate/runtime-foundation/`. Event handling and the `planr-pipeline/operate/runtime-v2` exports are unchanged.

## 0.53.0
### Minor Changes

- 3bcf955: The design-loop engine no longer picks OpenAI just because a key is present: `auto` always resolves to the $0 `claude-svg` provider, OpenAI runs only behind an explicit `--provider openai` (defaulting to `gpt-5.5` with the `gpt-image-2.5-sunburst` image model, overridable with `--model` and `--image-model`; `--size` and `--quality` validate the documented values), the billed PNG `check` and `taste` vision calls need the same flag, and requesting OpenAI without a key fails naming `planr-design setup`.

### Patch Changes

- f864a94: Keep host controls outside the editor reachable while a responsive drawer is open, and stop showing the refresh recovery warning to read-only viewers.
- 2611ce1: Let hosts name the save state with `host.saveLabel(state)`, for example "Saved · revision 8", and start a new diagram from the process template with `createDiagramEditorDraft({ template: 'process' })`.
- 3bcf955: Regenerate the command registry and its projection for the changed `planr init` command source.

## 0.52.1
### Patch Changes

- 95e7562: Show a read-only view when the editor session can read but not write. Undo, Redo, Arrange, Save and the Shapes tab are not offered, Mermaid copies open on export, and hosts can name the view with `labels.readOnly`, for example "Revision 8 · Read only".

## 0.52.0
### Minor Changes

- 01f1cb5: Let hosted shells mount the shared diagram editor without forking it. A batch transport sends each save as one idempotent request that is resent exactly after an uncertain outcome, including after a reload, and hosts can supply their own wording, theme, command-bar actions and right-panel tabs. Losing access during a save now shows Access changed instead of a stuck Saving state. The outline draws nesting with guide lines, collapsible containers, tree keyboard navigation and drawn kind icons.
- b2e302c: Add canonical diagram creation, local owner editing, exact-base typed transaction previews, and explicit company revision adoption. Complete authored bundles now travel through reviewed publication and proposal application while preserving remote revision identity and atomic local custody; generated host guidance and command catalog cover the new workflow.

## 0.51.0
### Minor Changes

- c7f869c: Add the shared canvas-first diagram editor and local owner studio. Authors can create and edit shapes, connectors, containers and lanes with keyboard and pointer controls, bounded undo, conflict review, recoverable saving and read-only mobile inspection.
- cb8860e: Add certified, browser-safe Mermaid flowchart copy conversion with exact original source bytes, stable source correspondence, bounded diagnostics, explicit fidelity losses and acknowledgement before adoption. First-copy layouts now render valid visual snapshots for supported nested flowcharts and all certified directions; repository linking and watched synchronization are not part of this release.
- 53abef0: Add shared Mermaid copy import preview and fidelity-aware export controls to the diagram editor. Authors can inspect source ranges, proposed objects and visual snapshots, acknowledge exact losses, and adopt into a new unsaved diagram; complete bundle, Mermaid copy and quality-gated SVG exports remain distinct. Import into an existing saved diagram is unavailable until atomic source replacement is supported.

## 0.50.0
### Minor Changes

- 4ae7379: Save complete authored diagram bundles with durable retries and recovery, render persisted geometry through a shared portable scene, and export immutable SVG, PNG and review HTML snapshots. Add explicit selected-layout previews and read-only legacy migration inspection without changing legacy sources.
- f3958c5: Add a portable diagram editor session with atomic gesture previews, conditional undo,
  indexed hit testing, bounded clipboard data and refresh recovery. A separate local
  owner transport saves complete authored bundles through the existing durable store
  without granting review sessions access to drafts. Editor controls and authoring CLI
  commands remain separate upcoming work.
- d314fa2: Add portable editable diagram contracts and a shared deterministic edit kernel.
  
  Protocol 1.13 pairs semantic content, authored presentation, original source and source correspondence in one validated bundle. The new `planr-pipeline/diagram-authoring` API compiles explicit commands, previews atomic transactions, separates semantic and presentation changes, reports affected dependencies, and constructs conditional undo/redo without overwriting unrelated edits. IDs are supplied by callers; copy, deletion, containment, geometry locks and connector attachments use the same rules in Node, browsers and Workers.
  
  This is an additive foundation for editor and adapter implementations. Existing diagram rendering and review APIs remain supported. It does not add a canvas editor, persistence, company authorization or live collaboration. The CLI update carries the matching pipeline dependency.

## 0.49.1
### Patch Changes

- f1493eb: Correct Codex inspection errors to identify the CLI's bundled host package and the setup repair command.
  
  Make professional-skill catalog reads work in an isolated pipeline installation by defaulting to its bundled compatibility snapshots. Current-source inspection and evaluation now require an explicit source root instead of reading retired package host trees.
  
  Build pipeline compatibility projections from canonical workspace sources during packaging, preserving the self-contained published package. Validate generated archive contents against the existing projection manifests.

## 0.49.0
### Minor Changes

- 9924a2d: Add the five-step Design Handoff Center, including server-projected readiness,
  review resolution, implementation package composition, exact owner approval,
  and an explicit zero-effect Continue to Plan handoff.

## 0.48.0
### Minor Changes

- 6508d23: Add Protocol 1.11 contracts for design handoff readiness, implementation packages, and planning lineage. Design now exposes a deterministic fail-closed readiness compiler, while pipeline and installed OpenPlanr skill packages carry the exact generated contracts for offline validation. The new records authorize only an explicit continuation to Plan; they do not invoke Plan, Ship, Git, release, publication, or deployment actions.

### Patch Changes

- 14e2294: Reconcile every design review comment into one deterministic, revision-bound owner-decision projection. Keep resolved comments visible, block stale accepted work and unresolved blockers, normalize unambiguous legacy metadata, and verify hosted feedback replay, ordering, and receipts before reporting synchronization success.
- 0ddbd82: Bind Design implementation approval to the exact reviewed package and preserve immutable version history. Add auditable supersession and revocation, deterministic comparison, idempotent retries, crash recovery, authorization checks, and owner-only daemon actions that grant only preparation for Plan.
- d47a458: Compose compact design implementation packages from exact repository-relative references and stable numbered requirements. Add byte-stable JSON and Markdown projections, offline import/export, source verification, crash recovery, and owner-only Design Studio daemon operations without copying canonical design bodies or invoking Plan or Ship.
- 8adfbbf: Connect approved Design implementation packages to explicit host-native Plan handoffs, atomic requirement-to-acceptance-to-task lineage, task-scoped Ship context, and read-only delivery status. Preserve ordinary no-design Plan and Ship behavior while reporting stale package context honestly across generated Claude Code, Codex, ChatGPT, and Cursor skills.

## 0.47.0
### Minor Changes

- 623be19: Diagram engine: lane grammars (`swimlane`, `process`, `kanban`, `user-journey`, `story-map`, `dp-security-matrix`) now render. Lanes are titled bands perpendicular to the flow — rows under `left-right`, columns under `top-down` — each holding its members; a step's position along the flow is its relation rank so handoffs line up across lanes, and a board without relations packs its columns. Relation labels are kept on the path they name and routes no longer ride a run already used by an unrelated relation. The quality report gains `label-edge-distance`, `edge-merge` and `label-cluster-overlap`, and the studio lists lanes in its navigator.

## 0.46.0
### Minor Changes

- 43825ac: Diagram engine: relation labels now sit on the segment that belongs to their own relation (above the arrowhead into the target, or on the source's drop for a fan-in) instead of at a lane midpoint that could land under an unrelated node; inter-layer edges follow the flow axis and prefer a single turn; words are no longer split mid-glyph; flow, message and transition relations render solid and dependency and association dashed, matching common notation; routing lanes clear group frames; and the quality report gains a `label-foreign-node` warning for labels that read as another node's caption.
- f282b4e: Diagram Studio now runs on the shared OpenPlanr shell: the orbit mark and one 48px toolbar carry the title, grammar, item and connection counts, the presentation switch, the local save state and the Present, Comments and Export actions; the shell follows the system theme with a light and dark override; the navigator groups items, connections and reading guidance into collapsible sections; the canvas fits the whole diagram on open and on resize; and `n`/`p` step through the presentation. The design studio header gains the same mark.

## 0.45.4
### Patch Changes

- 81e1a1d: Rewrite the package README for integrators (who installs it, what it exports, how it relates to the skills) and update the shipped documentation to current skill invocations, without private repository names or internal planning identifiers.

## 0.45.3
### Patch Changes

- bfb0d6a: Generate the plugin manifest version from the package version so the shipped `.claude-plugin/plugin.json` can no longer lag behind the published release.

## 0.45.2
### Patch Changes

- f93a973: Regenerate the Protocol projections and skill assets for the `planr-sprint` skill, and skip `sprints/SPRINT-NNN/` refinement note directories in the dashboard's native graph reader.

## 0.45.1
### Patch Changes

- 7c0e86d: Regenerate the Protocol projections and skill assets for the `planr-openplanr` routing skill.

## 0.45.0

Versions 0.43.0 and 0.44.0 were internal release candidates and were never published; the
previous registry release is 0.42.0.

### Minor Changes

- 622ce31: Add the portable company-workspace contracts and CLI workflow for public-client
  sign-in, scoped publication previews, resumable synchronization, review handoffs,
  typed change proposals, conflict detection, and explicit local application. Keep
  repository files authoritative and require the hosted service to enforce every
  organization, project, and artifact permission server-side.
- 622ce31: Consolidate the portable OpenPlanr product into one reproducible monorepo with
  explicit package ownership, generated host adapters, preserved compatibility
  lineages, and isolated packed-package verification. Keep the CLI and pipeline
  self-contained for consumers without sibling repositories or private workspace
  dependencies.
- 622ce31: Add permanent encrypted design reviews with separately entered access tokens,
  explicit revision publishing, private local owner custody, and synchronized
  revision-bound feedback. Fix Notes dismissal and unavailable sharing controls.
- 622ce31: Restore professional Design, Design Loop and Design Review workflows with
  adaptive consultation, portable host-native skills, and a shared authored design
  document. Render canvas, interactive prototype and walkthrough views in one
  review studio with durable feedback, scoped revision recovery, responsive
  previews and offline exports. Use a standard 1440 × 1024 desktop frame, compact
  independently collapsible navigation and review rails, and an encrypted company
  review Share flow. Add an unbounded persisted camera, direct artboard movement,
  trackpad/Space/middle-button panning, cursor-centered zoom and per-view positions.
  Keep implementation guidance in compact markers and an external Notes accordion
  so product artboards remain development-ready interfaces. Open design documents
  through `planr artifact` and preserve the authored design specification in the
  separate Plan handoff.
  
  Stabilize the mobile shell around keyboard and browser-chrome changes. Use
  readable touch-sized fields, accessible action targets and a bounded welcome
  dialog without altering authored product screens or restricting browser zoom.
- 622ce31: Render sequence diagrams as readable time-ordered conversations with participant
  headers, lifelines, phases, distinct message rows, annotations, and emphasis.
  Detect overlapping rendered labels, support sequence Mermaid and Excalidraw
  round trips, and open verified diagram manifests in the native Diagram
  studio after rendering. Use one SVG camera with outline/search, fit controls,
  compact persisted comments, and verified drawing and agent review exports;
  avoid fixed document frames and nested scrolling.
- 622ce31: Shorten unified-plugin invocations to `planr:<verb>` across Codex and Claude
  Code while preserving canonical `planr-*` skill identities and Cursor rules.
  Migrate managed local installations from the former `openplanr` plugin
  namespace after the replacement package is installed.
- 622ce31: Complete the design studio's team review flow with reviewer orientation, adjustable panels, thumbnails, organized feedback, revision comparison, canvas navigation, and a read-only implementation inspector. Add revision-bound owner dispositions and explicit review handoff drafts and approvals. Preserve existing design documents and shared URLs, and package the same deterministic tools for standalone skills and hosted reviews.
  
  Bound live previews on touch devices, load the opening screen first, and release older previews while preserving review drafts. Navigation waits for an authenticated destination frame before revealing it; failed previews can be retried. Desktop canvases retain their existing loading behavior.

### Patch Changes

- 56c4b4b: Keep long layered graph diagrams renderable. Layer sequences that outgrow a
  readable flow axis, including large cycles and other strongly connected
  components, now wrap into balanced bands with band-aware relation routing, so a
  500-node ring renders as a compact scene instead of a 154,000-unit strip that
  viewers reject. Every node, relation, direction, and label is preserved. Split
  plans for large documents now satisfy the Protocol panel bounds while keeping
  every primary item exactly once, and any scene wider or taller than the new
  `MAX_DIAGRAM_SCENE_EXTENT` (16,384 units) fails early with
  `E_DIAGRAM_RESOURCE_BUDGET_EXCEEDED` and a split repair. The diagram renderer
  version is now 1.2.0; small diagrams render byte-identically.
- 528ff85: Make the local planning console easier to operate on real projects: stage dependency graphs by delivery order, contain board scrolling within each status column, present readable inspector metadata with route feedback, and turn sprint records into delivery workspaces that include scope, blockers, and current Operate context.
- a2dca23: Keep release diagnostics valid after package version updates. Runtime adapter version projections now follow the declared pipeline package version, while preserved adapter contracts and document schema versions remain unchanged. Doctor validates package identity and canonical schema ownership without requiring package version numbers in documentation prose.
- 746e568: Turn completed local Operate reviews into a structured, read-only operating
  console with distinct decision, action, lens, evidence, outcome, history, and
  recovery views. Keep the board report available as the durable audit record.

All notable changes to this plugin are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/) — with the caveat that pre-1.0 releases may contain breaking changes in minor bumps.

> **Note:** Plugin renamed from `openplanr-pipeline` to `planr-pipeline` in v0.7.0 (brand convergence on the `planr` CLI binary). Entries from v0.6.0 and earlier reference the old name verbatim.

## [0.44.0] — 2026-08-28

This is a large pre-1.0 release with breaking package-boundary changes. Consumers
of 0.42.0 must audit imports from the package root and `./protocol`, plus direct
lookups through the schema and registry wildcard exports. Consumers of
unpublished Operate 2.0 snapshots must also replace the seven retracted Operate
subpaths listed below. The main product change is that Operate is now a
skill-first review workflow instead of a governed CLI session.

### Added

- Seven evidence-bound Operate review lenses now cover strategy and finance,
  technology risk, product activation, growth and market, operations and
  customer, challenge, and chair synthesis. Each lens owns one Markdown report;
  the chair can propose follow-up actions only at a human approval gate, and the
  unified dashboard renders the resulting review workspace without requiring
  consumers to reconstruct private runtime state.
- A deterministic skill-evaluation runner executes versioned corpora and
  journeys against declared host profiles, records grader evidence, and applies
  quality thresholds, freshness checks, waiver rules, and regression gates.
  Certification is now reproducible evidence rather than a prose assertion.
- Protocol v1.4.0 now includes closed evaluation-corpus, journey, run, result,
  quality-gate, waiver, grader, and host-profile contracts. Unknown properties,
  inconsistent runtime identities, stale evidence, and incomplete coverage fail
  validation instead of being silently accepted.
- Release candidates can be proven from two deterministic package archives and
  an isolated real installation. Compatibility claims and release-ledger rows
  are derived from the exact package payload hash and installed export probes,
  preventing a version string or workspace symlink from standing in for the
  bytes consumers receive.
- Operate gained explicit role identity and rubric contracts, an executive-board
  projection, governed Assignment authority and result identities, input-custody
  proofs, and review actions whose evidence remains traceable into planning.

### Changed

- Operate role execution is now a lens-review skill graph. `planr-operate`
  prepares one shared evidence brief, dispatches the five advisory lenses, then
  the challenger and chair, and records a missing lens as absent rather than
  synthesizing its result. The former `/planr-pipeline:operate` governed
  packet/session workflow is retired, and `bin/planr-pipeline.mjs` intentionally
  exposes no Operate command. Consumers should invoke the installed skills and
  read their review artifacts instead of driving a session state machine.
- PLAN and SHIP instructions are context envelopes again: they gather the
  planning and repository evidence an implementation agent needs while
  deterministic transition, locking, Preserve, correction, receipt, and
  finalization rules remain in `lib/pipeline/`.
- The contract catalog and live-evidence contracts now belong to
  `lib/protocol/`; executive-board and trace-matrix types moved to protocol
  declarations; and the review-workspace display projection moved to
  `lib/dashboard/`. `lib/operate/` is no longer a second owner for those shared
  contracts and is public only through its declared package subpaths.
- Operate role IDs are distinct from reusable role kinds, with versioned rubrics
  and explicit review order. Custom reviewers can therefore share a lens kind
  without colliding with the canonical board identity.
- The Operate experience now renders through the unified dashboard composition,
  including empty, unavailable, legacy, and verified states under the same
  security headers and route boundary as the planning dashboard.
- Artifact-room routing now accepts the complete resource-key grammar used by
  encrypted room clients, avoiding false route rejections for valid identifiers.
- The v1.4 adapter registry no longer declares an Operate entrypoint or the
  retired operating-board, advisor-dispatch, and runtime-policy capabilities.
  Registries using those now-invalid closed-schema properties must be updated.
- Artifact-room events now require canonical event IDs and kind-specific closed
  payloads. Producers that relied on arbitrary IDs or extra payload fields must
  emit the typed event shape before upgrading.

### Fixed

- Assignment authority, role-result identity, evidence bindings, and runtime
  context claims now use one canonical digest path, so previews, replay,
  recovery, dashboard projections, and final results cannot disagree about the
  work or evidence they authorize.
- Board action creation preserves the exact human gate and planning bridge:
  review output can recommend work, but it cannot create planning artifacts or
  trigger PLAN, SHIP, deployment, publication, spending, or customer contact by
  implication.
- Custody pins were ratified after the protocol moves, and stale generated-file,
  adapter-manifest, extension-declaration, skill-documentation, dashboard, and
  package assertions were repaired so the repository suite validates the new
  ownership boundaries from a clean checkout.

### Removed

- **Breaking for consumers of unpublished Operate 2.0 snapshots:** the package
  no longer exports `planr-pipeline/operate/action-verification-v2`,
  `planr-pipeline/operate/operating-delta-v2`,
  `planr-pipeline/operate/operating-intelligence-state-v2`,
  `planr-pipeline/operate/operating-snapshots-v2`,
  `planr-pipeline/operate/operating-state-v2`,
  `planr-pipeline/operate/operating-triggers-v2`, or
  `planr-pipeline/operate/executive-board-compatibility-v2`. Their modules remain
  internal implementation details; direct package imports now fail.
- **Breaking for 0.42.0 library consumers:** the legacy Operate 1.x API was
  removed from the package root and `planr-pipeline/protocol`, including the
  advisor-brief, mandate, session, checkpoint, provider, event-chain, artifact
  generation, replay, and runtime-binding helpers. Migrate to the declared
  Protocol 2.0 exports and lens review artifacts.
- The schema wildcard no longer contains the 56 legacy `operating-*` contracts
  from v1.2.0 through v1.4.0, and the registry wildcard no longer contains
  `operating-providers.json` or `operating-roles.json`. Consumers that load those
  paths must move to the current closed Protocol 2.0 contracts and registries.
- The old governed Operate command, generated runtime packets, advisor session
  machinery, and compatibility shims were removed. Runtime adapters now install
  the lens skills and shared evidence workflow instead.

## [0.42.0] — 2026-08-05

### Changed

- `createOperatingAdvisorBrief` requires an explicit `protocolVersion`. The
  previous silent default to `1.2.0` allowed a frozen legacy contract to reach a
  Protocol v1.4 mandate in a consuming runtime, because the version guard only
  rejected an explicit disallowed value. **Breaking for library consumers**:
  callers that omitted the argument now receive
  `E_OPERATE_LEGACY_BRIEF_VERSION_REQUIRED`.
- The `1.3.0` branch of the same function is no longer dead. It was accepted at
  the version gate while the body hardcoded `1.2.0` in both the schema lookup
  and the returned artifact.

### Added

- `doctor --release` fails under `--strict` when `CHANGELOG.md` has no section
  for the version being released, and the publish workflow runs that audit
  before `npm publish`. Versions 0.37.0, 0.37.1 and 0.37.2 were tagged and
  published with no changelog entry; nothing detected it.

### Fixed

- README no longer states macOS/Linux/WSL-only support while documenting a
  Windows installer and running a Windows CI leg.
- Model references in the agent map, rules, pipeline overview, and ship command
  no longer contradict the portability claim they sit under.

## [0.41.0] — 2026-08-04

### Fixed

- The artifact review privacy scan no longer rejects prose. `planr artifact open`
  refused an HTML report whose only URL-shaped content was `file://` quoted inside
  an escaped `<code>` fragment — a whole-document substring scan doing an asset
  scan's job. The final-HTML check is now scoped to genuine asset references
  (`src`, `href`, `srcset`, CSS `url()`, and friends), which remain resolved or
  rejected exactly as before: remote and `file://` URLs in attributes still fail
  closed, and the script/style network protections are untouched. Text cannot
  trigger a fetch; assets still cannot escape the room.
- The dashboard's operate reader now distinguishes "an operating cycle exists but
  no public projection was emitted" (`legacy-state-present`, with an actionable
  upgrade hint rendered in the dashboard) from "operate never ran" (`absent`).
  Previously both looked identical, and the dashboard had never been able to
  display a cycle produced by the current CLI.


The Operating Board can now record a conflict between a proposed action and a
published product commitment, not only between two proposed actions. A real board
run hit the gap head-on: the Chair found that shipping opt-in usage telemetry —
needed to measure the charter's adoption metric — would contradict the product's
published "No telemetry is added" promise, but the response schema could express
a conflict only as a tension between two `actionKeys`. With no second action to
name, the Chair had to drop the entry and demote one of the most
decision-relevant findings a board exists to surface down to a gap. This makes
that tension expressible.

### Changed

- `schemas/v1.4.0/operating-advisor-response.schema.json` — a `conflicts[]` item
  is now one of two shapes (`oneOf`, the schema family's only conditional idiom):
  the existing action-vs-action conflict, whose two-`actionKey` floor is
  unchanged, or a new action-vs-commitment conflict carrying an optional
  `commitmentRef` — `{ path, statement }`, a repository-relative document path
  reusing the family's traversal-safe path pattern plus the verbatim commitment
  text (`maxLength` 500, `additionalProperties: false`). A conflict that names a
  `commitmentRef` needs only one `actionKey`; every other conflict still needs
  two. The change is additive: no field was removed, renamed, or made stricter
  for existing payloads.

### Compatibility

- The advisor-response schema carries no in-band version const, so — unlike the
  SPEC-005 adapter-handoff bump — the gate here is the schema shape itself, keyed
  by the `v1.4.0` directory and the `operating-advisor-response@1.4.0` registry
  entry. Fail-closed is structural in both directions. A reader on the prior v1.4
  schema (or the frozen v1.2/v1.3 shapes) rejects a commitment conflict twice
  over: `additionalProperties: false` refuses the unknown `commitmentRef`, and
  the unconditional `minItems: 2` refuses its single `actionKey` — so an old
  reader can never silently accept or mis-parse the new form. A reader on the new
  schema accepts every existing conflict byte-for-byte, because an
  action-vs-action conflict is exactly the first `oneOf` branch. The frozen
  v1.2.0/v1.3.0 advisor-response schemas and their golden digests are untouched.

## [0.40.0] — 2026-08-04

Six workflows shipped two implementations each — a Claude Code command and a
portable skill that re-derived the same procedure from scratch — and a grep for
any reference from the skill back to the command returned zero. That is the
structural cause of a failure mode this project has hit repeatedly: a fix lands
on one path while the other stays broken, because every change has to land twice
and the second landing is the one that gets forgotten. This release collapses
each pair onto a single procedure file and freezes the command surface so the
duplication cannot come back.

### Added

- `registry/frozen-commands.json` — the closed, declared list of the nine
  commands that exist, each tagged with whether it has a portable skill alias.
  `tests/orchestration/frozen-command-surface.test.mjs` enforces it
  bidirectionally: a new `commands/*.md` that is not in the registry fails the
  suite, and a registry entry with no file on disk fails it too. New workflows
  ship as skills only; the alias list can shrink by attrition but never grow.
- `procedures/sync-workflow.md` — the SYNC procedure, extracted verbatim from
  the inline body of `commands/sync.md` so both runtimes can name one file.
  `tests/orchestration/sync-extraction-accounting.test.mjs` proves the
  extraction lossless against a frozen pre-extraction fixture: every line of the
  original survives in the router or the procedure, with nothing dropped.
- `scripts/check-workflow-alias-parity.mjs` (`npm run check:workflow-aliases`,
  wired into `npm test`) — asserts each convergent skill both carries the
  delegation phrase and names the **identical file path** its command reads.
  Pointing at the same file is the check; "both paths succeed" is not, since
  two independent implementations that both pass is precisely the state this
  release removes.

### Changed

- `commands/sync.md` — reduced from a 98-line inline procedure to a thin router
  that delegates to `procedures/sync-workflow.md`.
- `adapters/codex/skills/{planr-sync,planr-ship,planr-design,planr-dashboard}/SKILL.md`
  — each replaces its re-derived copy of the flow with a delegation to the one
  procedure its command reads, generalizing the pattern `planr-plan` already
  used.

### Compatibility

- No command or skill name is removed, added, or renamed — all nine commands and
  every skill still resolve, and `check:guided-adapters` is unchanged.
- `operate` is deliberately excluded from the shared-pointer set: its Claude Code
  and portable texts are runtime-differentiated by design, and collapsing them
  would change dispatch semantics rather than packaging.

## [0.39.0] — 2026-08-02

The Protocol v1.4 operating handoff learns to fan out per-role recording, renew a
session without a result, and finalize a partial board. A real credentialed run
recorded strong analysis from four of five advisory lenses and then lost all of
it: the old handoff authorized recording exactly one pending role at a time, so
four completed analyses sat behind one stalled lens until the shared lease
expired and took the finished work with it. This release fixes the contract that
allowed it.

### Changed

- `schemas/v1.4.0/operating-adapter-handoff.schema.json` — `schemaVersion`
  bumped `"1.1.0"` → `"1.2.0"` (additive contract change). The `record-required`
  handoff now authorizes a `harness.record` action for **every** pending role
  instead of only the first, so any lens can commit the instant it returns and a
  stalled sibling can no longer strand a completed one. The record write is still
  serialized against the one shared, lease-bound session — that serialization is
  the recording engine's responsibility (it records each role atomically and
  replays identical bytes idempotently); the handoff only authorizes the fan-out
  and never schedules concurrent session writes.
- `lib/operate/adapter-handoff.mjs` — `record-required` returns one record action
  per pending role; `finalize-required`/`continue-required` now accept a board
  whose roles are all **terminal** (`recorded`, `not-evaluated`, or `failed`)
  rather than requiring every role to be `recorded`, while still rejecting any
  in-flight (`pending`/`awaiting-prepare`) role so a cycle can never finalize
  mid-flight.
- `commands/operate.md`, `adapters/codex/skills/planr-operate/SKILL.md`, and
  `procedures/operate/advisor.md` (regenerated from their templates) — the record
  step now states that each result is recorded the instant its lens returns,
  independent of sibling state, replacing the ambiguous "record their results
  serially" prose that permitted a whole-board batch barrier.

### Added

- `harness.heartbeat` — an additive machine-local recovery action in the
  `record-required` and `finalize-required` states that renews the cycle
  session's lease/`expiresAt` without recording a role result, so a slow lens can
  hold the session open instead of letting the lease expire and drop finished
  work. Older protocol handoffs keep their frozen two-action `resume`/`cancel`
  recovery.
- Terminal non-recorded role statuses `not-evaluated` and `failed`, added to the
  role-status vocabulary alongside the three existing values (unchanged in
  meaning). A non-recorded terminal role carries a `statusReason` string through
  the handoff so the Chair mandate and integrity surface can state **why** a lens
  is missing rather than rendering a bare `not_evaluated`. This makes a Chair
  synthesis over a partial-but-valid board representable on the wire.

### Compatibility

- The `schemaVersion` bump is the version gate for the additive enum values: a
  writer on the new contract stamps `"1.2.0"`, so a reader pinned to the prior
  `"1.1.0"` contract fails closed on the `schemaVersion` const mismatch rather
  than silently mis-parsing a terminal status it does not recognize. Every
  Protocol v1.2 and v1.3 handoff is untouched — the frozen v1.2.0/v1.3.0 schemas
  keep their two-action recovery, three-status role vocabulary, and byte-for-byte
  golden digests.

## [0.38.0] — 2026-08-02

Protocol v1.0 artifact frontmatter learns board-sync identity: the kanbanos
hosted board (a planr sync target, like Linear) can now write its entity id and
a content digest back into SPEC, User Story, and Task files after a successful
push — the same write-back pattern the OpenPlanr CLI Linear integration uses
for `linearId`.

### Added

- `schemas/v1.0.0/{spec,story,task}.schema.json` — two OPTIONAL, sync-tool-owned
  frontmatter fields on all three sync-target artifact types: `kanbanosId`
  (opaque hosted-board entity id, `^[A-Za-z0-9_-]{8,128}$`) and `contentHash`
  (digest at last successful sync, reusing the exact
  `^sha256:[a-f0-9]{64}$` shape from `operating-evidence-index-item@1.3.0`).
  The amendment is additive and backward-compatible: existing artifacts stay
  valid byte-for-byte, `schemaVersion` stays `"1.0.0"`, and
  `additionalProperties: false` still rejects unknown fields. There is
  deliberately **no rank/ordering field** — board ordering is board-sovereign
  presentation state and rank churn never enters files (governance rule,
  ADR-012).
- `docs/adrs/ADR-012-board-sync-identity-fields.md` — mechanism choice
  (v1.0.0 amendment over a dual-version schema dir, which the single-directory
  conformance resolver does not support), the writer contract (only sync tools
  write the fields; humans and planning agents never author them by hand), and
  the no-rank governance rule.
- `tests/schema/board-sync-identity.test.mjs` + `tests/fixtures/valid-{spec,story,task}-board-sync.json`
  — artifacts with and without the fields both validate; malformed
  `contentHash` values (wrong algorithm, uppercase hex, truncated digest),
  non-opaque `kanbanosId` values, and unknown sync fields (`rank`,
  `kanbanosRank`, …) are rejected.

### Changed

- `docs/protocol/spec-artifacts.md` and `docs/protocol/README.md` document the
  board-sync identity fields, the writer contract, and the no-rank rule.
- Version ceremony to 0.38.0 across all seven surfaces + regenerated assets.

## [0.36.1] — 2026-08-01

### Fixed

- Regenerated the canonical Claude, Codex, and Cursor Operating Board guidance
  for the v1.3 mandate-only workflow. Runtime adapters no longer instruct users
  or agents to call the retired source registry, JSON/CSV file-import,
  collector-budget, evidence-diagnostic, false-positive-classification, or
  dispatch-override surfaces.
- Clarified the compatibility boundary: frozen v1.2 provider fields remain
  readable for existing artifacts, while new v1.3 cycles delegate bounded
  read-only investigation to the native runtime and mint evidence only from
  validated citations.

## [0.36.0] — 2026-08-01

The Operating Board pivots from shipping curated evidence to a model toward
shipping a **mandate** — the lens question, declared read boundaries, the required
response schema, and the citation requirement. The agent investigates with its own
read tools; evidence becomes an OUTPUT the engine resolves from the returned
citations. This release publishes the contract half.

### Added

- `schemas/v1.3.0/operating-mandate.schema.json` — a new additive Protocol v1.3
  artifact and the unit of dispatch, replacing role packs and mission packets. It
  carries `roleId`, `lensQuestion`, `mandate` prose, an `investigationMandate`
  (`examine` + `sufficientGrounding`), declared `boundaries`
  (`roots`/`sensitivityCeiling`/`forbiddenPaths`), the `responseSchema` reference
  (`operating-advisor-response@1.3.0`), and the `citationRequirement`. It carries
  **no evidence body and no evidence index** — `additionalProperties: false` so no
  evidence field can be added silently. Built by
  `createOperatingMandate(roleId, options)` in `lib/operate/mandate.mjs`, whose
  `boundaries.roots` come from the caller's declared workspace roots (a gitignored
  `.planr/` tree is fully citable when declared), never an evidence-derived subset.
- `conformance/verify-operating-mandate-vocabulary.mjs` — FR5's check: every
  role's investigation mandate is expressible and every declared vocabulary term
  names a producer a citation can satisfy (repository path, git revision, planr
  artifact, or verified advisor result), and the three previously unsatisfiable
  claim types (`user-surface`, `market-signal`, `operations-evidence`) no longer
  exist to fail.

### Changed

- `registry/operating-roles.json` — each role's `minimumEvidence` claim-type
  matching is replaced by an `investigationMandate` object in the vocabulary a
  citation can satisfy, deleting the three unsatisfiable claim types by
  construction. The `dispatchMode` (pack|mission) selector is retired: a single
  mandate is now the only unit of dispatch. `operating-role-registry@1.3.0`
  follows suit (`investigationMandate` required; `minimumEvidence`/`dispatchMode`
  removed). The frozen v1.2 role registry is untouched.
- `lib/operate/adapter-handoff.mjs` and
  `schemas/v1.3.0/operating-adapter-handoff.schema.json` — the v1.3 record
  dispatch points at the role's mandate (`dispatch.mandatePointer`,
  `/data/mandates/<role>`) instead of a mission packet, names the generated
  `operating-<role>` agent, and resolves `isolation` to exactly two values:
  `enforced-read-only-bounded` when the runtime can carry the mandate and enforce
  bounded read-only tools, or `unsupported` when it cannot. The
  `fail-closed-structured-provider` fallback is retired — a runtime that cannot
  carry a mandate is declared unsupported for operate, never silently degraded.
  The frozen v1.2 pack dispatch (`rolePackPointer`, `enforced-empty-tools`) is
  unchanged.
- Regenerated `commands/operate.md`, the codex operate skill, and the cursor rule
  from their templates to instruct the mandate dispatch flow (dispatch the named
  `operating-<role>` agent with the mandate and the bounded read-only tool grant;
  return a schema-valid cited `operating-advisor-response@1.3.0`). The v1.2
  pack-mode / `rolePacks` instruction text is removed.
- `lib/operate/advisor-brief.mjs` — the brief's `evidence` facet is replaced by a
  mandate-sourced `boundaries` facet (permitted kinds, sensitivity ceiling, and
  the investigation mandate), no longer a role-filtered evidence set.
- Version ceremony to 0.36.0 across all seven surfaces + regenerated assets.

## [0.35.0] — 2026-08-01

### Added

- `create-epic` is now an accepted action kind in the v1.3
  `operating-route-plan` schema, added additively alongside `create-quick-task`
  so a group of related accepted findings can route to epic creation. The action
  keeps a single anchor `findingId`; the full member-finding list lives in the
  generated `.planr/epics/EPIC-NNN-<slug>.md` document, not a new schema surface.
  The existing `create-quick-task` behavior and the frozen v1.2 route surface are
  untouched — a v1.2 event still rejects a `create-epic` route
  (`schemas/v1.3.0/operating-route-plan.schema.json`).
- `schemas/v1.3.0/operating-mission-packet.schema.json` gains two additive
  optional `budgets` fields — `truncatedEvidenceItems` (boolean) and
  `evidenceItemsBeforeTruncation` (integer) — so a truncated mission packet
  records its drop loudly. `additionalProperties: false` still rejects any other
  budgets field.

### Changed

- `maxEvidenceItems` is now an enforced, loudly-reported truncation in
  `createOperatingMissionPacket` (`lib/operate/mission-packet.mjs`): when the
  caller's prioritized evidence index is longer than `maxEvidenceItems`, the
  packet keeps the first (highest-priority) entries and records
  `budgets.truncatedEvidenceItems: true` with
  `budgets.evidenceItemsBeforeTruncation`. Truncation follows caller priority
  (FR3), never the packet's canonical sort, so a capped repository walk is not
  re-starved alphabetically. The `maxInputBytes` fail-closed check now applies to
  the POST-truncation payload only, and never trips solely because the
  pre-truncation index was large. Previously `maxEvidenceItems` was recorded but
  enforced by nothing.
- `registry/operating-roles.json` per-role mission budgets are reviewed against
  real index-item byte costs: a mission packet carries pointer-sized index items
  (~1 KiB each), not pack-mode evidence bodies, so the five repository-reading
  lenses' `maxInputBytes` rises to 512 KiB (`technology-risk` to 640 KiB) to give
  the full ~1,000-item collected index real headroom; `chair` is unchanged (it
  reconciles a handful of advisor-result pointers, not a repository-scaled index).

## [0.34.0] — 2026-07-31

### Added

- The v1.3 mission-mode record action now names the generated lens agent to
  dispatch: `dispatch.agent` is `operating-<roleId>` alongside the existing
  `missionPacketPointer`, bounded read-only `toolGrant`, and `isolation`
  (`schemas/v1.3.0/operating-adapter-handoff.schema.json` gains an optional,
  pattern-bound `agent` property; `lib/operate/adapter-handoff.mjs` emits it).
  Without this field a mission handoff carried a packet pointer with no agent
  for a runtime to act on, which forced pack mode in every field run.
- Additive optional per-choice `preselected` boolean on
  `schemas/v1.2.0/guided-question.schema.json` choice items, so a guided
  questionnaire can pre-check a suggested-and-safe choice without a runtime
  fabricating an option. Existing choice documents without the field keep
  validating; `additionalProperties: false` and `required: ["id", "label"]`
  are unchanged.
- `commands/operate.md` and the codex `planr-operate` skill gain the mission
  dispatch branch: when a record action's `dispatch` carries a
  `missionPacketPointer` (not a `rolePackPointer`), dispatch the named
  `operating-<role>` subagent with only the mission packet and the bounded
  read-only tool grant, then record its v1.3 citation-bearing
  `operating-advisor-response@1.3.0`. Both surfaces also document the interim
  rule that a CLI exit code 4 on a guided-stage or authority continuation is an
  interaction handoff, not a failure, until the CLI ships its own `ok:true`
  continuation shape.

### Changed

- `registry/operating-roles.json` is published at `protocolVersion` 1.3.0 with an
  explicit per-role `dispatchMode` (`mission` for all six lenses).
- `registry/adapters.json` is modernized to `protocolVersion` 1.3.0:
  `claude-code.capabilities.operatingAdvisorDispatch` is `native-read-only` and
  `codex.capabilities.operatingAdvisorDispatch` is `structured-provider`
  (cursor stays `structured-provider`), aligning the registry with the
  fail-closed reconciliation the engine already enforces.

## [0.33.1] — 2026-07-31

### Fixed

- A `create-quick-task` route can now enter the operating event log: additive
  `operating-event@1.3.0` and `operating-record@1.3.0` schemas accept either
  route-plan version in their route branches, and `createOperatingEvent` gains
  an additive `protocolVersion` passthrough (default unchanged). The v1.2
  surface stays frozen — the same route still rejects at 1.2.0, proven in
  conformance.

## [0.33.0] — 2026-07-31

### Added

- Protocol v1.3 agentic-execution contracts: mission packets carrying an
  evidence index instead of file bodies, size-enforced at construction with a
  named role-scoped budget error; bounded read-only tool grants; citation and
  citation-resolution contracts that fail closed on any unresolvable
  component; a single-file records-log entry contract with a lossless,
  reversible directory-layout migration transform; per-role dispatch-mode
  coexistence; cadence due-date calculation; and offline decision-brief
  rendering through the artifact sandbox.
- Six generated advisory lens agents under `agents/operating/` with strictly
  read-only tool grants, produced from the canonical role registry with CI
  drift detection (`check:operating-assets`).
- Three new release-blocking conformance gates folded into
  `conformance:operate`: v1.3 contract verification, records-migration
  losslessness with entry-level schema validation, and an amendment gate
  proving 32 preserved v1.2 surfaces byte-identical.
- ADR-010 recording the agentic-execution amendment to the Operating Board
  execution model.

### Fixed

- The `/ship` procedure no longer instructs interim run-manifest rows that its
  own schema rejects; each task appends one complete record at close-out.
- The v1.3 adapter-handoff `schemaPointer` now targets a field the mission
  packet actually carries.
- Published `./protocol` type declarations cover both v1.2 and v1.3
  adapter-handoff shapes.

## [0.32.1] — 2026-07-30

### Fixed

- A bare `planr-operate` invocation now means one complete native Operating
  Board cycle: inspect, initialize only when absent, preview, dispatch the
  evidence-ready CEO/CTO/CPO/CMO/COO lenses, consolidate with Chair, and render
  the Markdown report at the human review gate.
- Guided setup now prefers the runtime's native question surface or Planr's
  attached interactive terminal and never dumps the entire questionnaire into
  chat.
- Duplicate cycle-cancellation retries reduce idempotently, allowing interrupted
  native sessions to recover without corrupting the operating projection.

## [0.32.0] — 2026-07-30

### Added

- A bounded native-advisor handoff contract for Operating Board cycles, with
  digest-bound leases, serial CEO/CTO/Chair dispatch, compact validated advisor
  responses, idempotent resume, and fail-closed finalization.
- Self-describing guided questionnaires and runtime-owned submission metadata so
  Codex, Claude Code, and Cursor can collect answers through their native
  interaction surfaces without duplicating CLI validation rules.
- Generated runtime instructions and conformance fixtures for actionable
  Markdown and JSON operating reports that can route accepted findings into
  OpenPlanr planning without invoking PLAN or SHIP automatically.

### Changed

- Runtime adapters now keep stdin connected before launch, enforce bounded EOF
  handling, and follow the CLI-owned next-action contract instead of asking
  users to manually relay internal lifecycle commands.
- Operating role guidance now separates executive judgment from deterministic
  orchestration while preserving evidence citations, route ownership, and
  safety boundaries.

## [0.30.0] — 2026-07-29

### Added

- Protocol v1.2 operating contracts: 27 additive operating schemas covering
  events, immutable records, checkpoints, the transaction journal, cycles,
  evidence, findings, decisions, gaps, routes, outcomes, providers, workspace
  manifests, and migration records.
- Operating role and provider registries, kept mechanically separate from the
  canonical nine delivery roles.
- RFC 8785/JCS canonicalization with golden vectors, hash-chained event
  reduction, and checkpoint resume for the operating event stream.
- Ecosystem release saga primitives with `drafted → preparing → prepared →
  promoting → verified → completed` and blocked, compensating, and forward-fix
  recovery.
- Read-only operating dashboard projection, generated runtime and documentation
  assets with drift detection, and operating conformance suites.

### Fixed

- Schema `$ref` containment now normalizes path separators before comparison.
  On Windows it rejected every valid cross-file reference while its traversal
  guard silently never matched.
- Generated operating assets and operating fixtures are pinned to LF so their
  byte-for-byte comparisons hold on every platform.
- The operating dashboard conformance fixture is no longer excluded by the
  `.planr/` ignore rule.

## [0.28.5] — 2026-07-22

### Fixed

- Document-mode artifact reviews now give the outer review page exclusive
  scrolling ownership, preventing artifact-authored root overflow from creating
  a second iframe scrollbar while preserving canvas-mode scrolling.

## [0.28.0] — 2026-07-16

### Added

- End-to-end encrypted live artifact review rooms with stable reviewer and
  creator-only management links, ordered real-time feedback events, expiry,
  pause/reopen controls, owner verdicts, and immutable snapshot fallback.

### Changed

- Mobile document reviews now keep responsive artifact width, readable toolbar
  controls, safe-area-aware feedback sheets, and reliable close/focus behavior.
- Artifact execution copies receive a mobile viewport when the source does not
  provide one, while authored viewport policy remains unchanged.

### Fixed

- Long document pin placement and Show pin behavior use authenticated measured
  coordinates without forcing the desktop document width onto mobile viewers.

## [0.27.1] — 2026-07-15

### Fixed

- Expose artifact stage payload creation through a DOM-free module so hosted
  viewers cannot accidentally bundle and auto-mount a second stage runtime.

## [0.27.0] — 2026-07-15

### Added

- Headless `document` and zoomable `canvas` artifact presentations with
  compatible auto-resolution and an optional digest-bound envelope field.
- Nonce-authenticated, bounded document measurements for natural outer-page
  scrolling, dynamic content height, and full-document annotation coordinates.

### Changed

- Generic local and hosted artifacts now render edge-to-edge beneath the quiet
  review toolbar with feedback closed and overlaid by default.
- Design boards explicitly retain canvas presentation, including single-variant
  reviews. Complete bundled HTML executes through an opaque-origin Blob iframe;
  private review remains distinct from standalone website hosting.

## [0.25.1] — 2026-07-12

### Fixed
- Publish the portable engine as the unscoped `planr-pipeline` package owned
  by the same npm account as the unscoped `openplanr` CLI.
- Replace the unavailable `@openplanr` organization scope across package,
  adapter, compatibility, and installation contracts.

## [0.25.0] — 2026-07-12

### Added
- Portable pipeline package with a zero-dependency engine and CLI.
- Runtime adapter and role registries, runtime-lock and ecosystem-manifest schemas.
- Append-only artifact provenance contract and deterministic PLAN/SHIP state APIs.
- Portable ecosystem workspace discovery for doctor and release checks.

### Changed
- Runtime-neutral roles use capability tiers; runtime-specific model mapping stays in adapters.
- Protocol v1.0 artifact schemas remain stable while v1.1 adds ecosystem contracts.
- Doctor now distinguishes source release audits from installed-package health,
  so the packed CLI does not require repository-only stack, ADR, or sibling data.

## [0.24.10] — 2026-07-11

### Changed — Analysis tier upgraded to Sonnet 5

The analysis / decomposition agents (`db-agent`, `designer-agent`, `specification-agent`, `qa-agent`, `devops-agent`, `doc-gen-agent`, `entity-scaffold-agent`) now pin `model: claude-sonnet-5`, up from `claude-sonnet-4-6`. The DEV-tier codegen agents (`frontend-agent`, `backend-agent`) remain on `claude-opus-4-8`.

**No context-window suffixes.** All references to the `[1m]` model selector are dropped from the docs and the generated-project `CLAUDE.md` template. Claude Opus 4.8 ships with the 1M-context window as its default, so the suffix is unnecessary — and it is not a valid identifier in agent-manifest frontmatter (which is why it must never appear there). The agent manifests were already suffix-free; this release removes the last stale references in `.claude/commands/audit.md` and `templates/CLAUDE.md.tpl`. `tests/docs/markdown-contracts.test.mjs` enforces the no-suffix contract on the DEV agents.

Adapter mirrors (`AGENTS.md`, `.cursor/rules/*`), docs (`docs/agent-model-map.md`, `docs/rules.md` R3, `docs/pipeline-overview.md`, `docs/protocol/agent-roles.md`), the plan/ship procedures, and the README pinned-strings guidance are all updated in lockstep.

### Internal

- **Refactor:** extracted shared `lib/design/{cli-parser,mime-types,path-util,schema-loader}.mjs` utilities out of the design-engine and dashboard server; consumers rewired, no behavior change (design + dashboard suites green).

**Ecosystem:** the `openplanr` CLI rule templates and the marketing site carry matching Sonnet 5 updates; the marketplace pin advances to 0.24.10.

## [0.24.9] — 2026-06-23

### Added — ecosystem doctor and release discipline

This patch adds the full `npm run doctor` health check for local environment,
version alignment, protocol docs, sibling repos, daemon state, credentials, and
release audits. `npm run doctor:versions` now delegates to the same checker with
`--versions-only`, while `--strict`, `--release`, and `--json` support merge and
release automation.

The release also adds tracked ownership and release discipline docs:
`docs/ownership-map.md`, `docs/release-checklist.md`, `docs/doctor.md`, and
`docs/ecosystem-guide.md`. Markdown contract tests now guard those docs so the
four-repo ownership model stays visible.

## [0.24.8] — 2026-06-22

### Changed — release-train stabilization and drift guards

This patch release cleans up ecosystem trust issues rather than changing runtime behavior. Package,
plugin, stack, protocol docs, compatibility docs, schemas, and fixtures now agree on
`planr-pipeline` `0.24.8`; `qa_gate_status` examples use the schema values
`passed | failed | skipped`; and protocol ownership is recorded in
`docs/adrs/ADR-001-protocol-ownership.md`.

The release also adds `npm run doctor:versions` plus markdown contract tests so stale versions,
broken procedure links, R1 stop-gate language regressions, uppercase shipped-marker status values,
and explicit Claude context-window suffixes are caught before release.

## [0.24.7] — 2026-06-21

### Changed — design-loop variants ride the same real canvas as design-review

A design-loop variant was a flat image on the stage — you couldn't freely pan/zoom to explore it the
way `/design-review` lets you on its DesignCanvas. Now each variant is **materialized as that same
canvas**: `generate`/`record` write a sibling `variant-{X}.html` (the variant image wrapped in
`canvas-shell.html`) and copy the `vendor/` runtime next to it, so the board renders every variant in
the pannable/zoomable DesignCanvas. The board **prefers `variant-{X}.html`** and degrades to the bare
image for legacy sessions, so nothing breaks; the source `variant-{X}.{svg,png}` stays on disk for
lineage/export. Pins on a canvas variant become content-anchored (they track pan/zoom) and are now
**scoped to their variant** — a pin dropped on A no longer leaks onto B/C/D. The A/B version compare
picks its UI from the snapshot type (image clip-slider for raster/vector versions, side-by-side
iframes for canvases). New helper `lib/design-engine/canvas-wrap.mjs`; the feedback handshake is
unchanged.

## [0.24.6] — 2026-06-18

### Fixed — no floating "pins hidden" bar over the design

Hiding the pin overlay popped a floating "N pins hidden · Show pins" pill into the **centre of the
stage**, covering the very design you were reviewing. It was redundant: the top-bar Show/Hide toggle
already flips to **"Pins hidden"** (eye-off icon) and is the keyboard-operable re-entry point. The
floating bar is removed — the top-bar toggle is now the single show/hide control, and the design
stays unobstructed when pins are hidden.

## [0.24.5] — 2026-06-18

### Changed — the design-loop board is unified onto the single feedback surface

The loop board still shipped the legacy inspector column (rate / notes / a duplicate pins list /
remix / regenerate / an approve dock) **alongside** the collaborative feedback rail — two feedback
surfaces, the same split we removed from review mode in v0.24.1. Loop is now the same one-panel
surface: the variants rail stays for comparison, but the inspector is gone and its still-needed
controls fold **into** the feedback rail — a collapsible **"Next round"** section (overall direction
· remix layout/colors · Regenerate · Remix · More-like) above an always-visible **Approve** dock,
both pinned below the pin inbox, which scrolls in its own section. Per-variant star ratings and
free-form notes were dropped — the collaborative pins are the feedback. The handshake is unchanged
byte-for-byte: every control keeps its id, so Regenerate/Remix/More-like still write
`feedback-pending.json` (`regenerateAction` + `remixSpec`/`preferred`) and Approve still writes
`feedback.json` with the preferred variant. New round/approve styling stays on the design-system
tokens (zero raw hex), and both modes share one compact, professional density.

### Fixed — pins stay anchored to the canvas during pan / zoom / scroll

Anchored pins on an html artifact (canvas, walkthrough) visibly shook and lagged when you panned —
the markers were repositioned off a fixed 120 ms `setInterval`, so they stuttered up to ~60 ms behind
content that pans natively (and the canvas pans via CSS transform, which fires no scroll event). The
poll is replaced with a `requestAnimationFrame` tracking loop that repositions in lockstep with the
browser's own paint, so markers stay glued frame-for-frame; the browser pauses it automatically in a
background tab. The positioning math is unchanged.

## [0.24.4] — 2026-06-18

### Fixed — the board no longer hides the design behind the empty state

On a freshly-opened board the stage showed a full-bleed "Drop your first pin" panel **over the
design** — an opaque `position:absolute; inset:0` overlay — so you couldn't see the variant/canvas
you were there to review until you interacted (and it fired in loop mode too). The stage overlay is
removed: the **design is always visible**. The invitation to pin now lives only in the feedback rail
("No feedback yet — click the design to drop the first pin"), and the **identity modal still opens on
the first pin drop** (the `withIdentity` gate), so a reviewer's session is recorded exactly when they
contribute. The loading skeleton, save-failed toast, and all-resolved states are unchanged.

## [0.24.3] — 2026-06-18

### Added — the design-review agent resolves a pin once it has fixed it

When you pin feedback on a review board and the agent addresses it, the pin used to stay `open`
— you had to mark it resolved by hand. Now the agent closes the loop itself.

- **New `cli.mjs feedback resolve --dir <dir> --id <slug> (--pins <id,…> | --all-open)`.** A thin
  client of the running board daemon: it reads the durable record, flips the targeted pins to
  `status:"resolved"` (preserving each pin's id + author so the merge keys correctly), and POSTs
  one merge. The daemon writes `feedback.json` under its per-board lock and broadcasts the change,
  so any open review tab's marker ring + rail chip flip to resolved **live** — the same effect as
  clicking Resolve on the board. Resolve is a team action (not author-scoped); unknown ids are a
  safe no-op (reported as `missing`); re-running is idempotent.
- **`/design-review` pin loop updated** — after a pinned screen is regenerated and passes the lint
  gate (and after answering `question` pins), the agent marks exactly the pins it addressed
  resolved, then reloads. Pins it deferred stay open.

## [0.24.2] — 2026-06-18

### Fixed — design boards come up cleanly in one step (no daemon-launch fumble)

Serving a `/design-review` or `/design-loop` board was slow and fragile inside an agent runtime:
`cli.mjs board` spawned the daemon as a **detached child** of the short-lived `board` command, and
a sandboxed runtime reaps that child the moment the command exits — so the daemon died right after
printing its URL, and the agent had to discover (over several attempts) that the daemon itself must
be the long-running, harness-tracked process.

- **New `cli.mjs daemon` command.** `daemon --status` reports whether a board daemon is already
  running (port / pid / version); `daemon --serve` reuses a healthy one (prints `DAEMON_PORT:` and
  exits) or boots one and stays up — meant to be launched **once** as a background task. `board`
  then reuses it (`ensureDaemon` was already reuse-first), so every board + reload after is instant.
- **Serve procedures updated** (`design-review-loop.md`, `design-loop-step3-board.md`) to the robust
  order — check `daemon --status`, launch `daemon --serve` as a background task if needed, then
  `board` — with a note on why (a sandbox reaps detached children). The blocking review/approve
  handshake is unchanged.
- `board`'s own detached-spawn is untouched as the fallback for real terminals; no behaviour change
  there.

### Fixed — canvas screens stand at the device viewport again (smart height, not collapse/clip)

A v0.24.0 change made each canvas artboard size to its **content** height, so short screens
collapsed to ~400px and the board looked broken — screens no longer met a standard viewport.
The artboard frame now uses the device frame as a **minimum** height (`min-height`), so every
screen floors at its canonical viewport — Desktop 1440×1024, Tablet 834×1194, Mobile 390×844 —
and **grows** if its content is taller (never collapsed, never clipped). Verified live: a short
screen renders at the full 1024 frame, a 1500px screen grows to 1500. (`DesignCanvas` frame +
vendored build.)

## [0.24.1] — 2026-06-18

### Fixed — review board is now the clean single-surface design (no legacy leftovers)

A `/design-review` board (`mode: review`) was still rendering the design-loop chrome
on top of the new collaborative surface — a left variants rail and a rate/notes/regenerate/
**Approve & submit** inspector — so reviewers saw two competing feedback panels and an approve
dock they didn't need. The review board now renders exactly the approved surface: **top bar +
stage + persistent feedback rail**.

- **Legacy chrome removed in review mode** (generated HTML omits it entirely; loop mode keeps the
  variant-comparison rail + inspector). Pins auto-merge to `feedback.json`; approval is the
  command's "Approve as-is" — no board button needed. A rail footer makes the auto-save + return
  flow explicit so there is no dead end where the dock used to be.
- **Which-page breadcrumb** in the top bar ("Artifact · canvas.html") replaces the variants rail.
- **Pin-drop popover** restyled to the cool-neutral design language — intent **chips**
  (fix / improve / question, colour-matched to the rail) replace the old dropdown; the target
  screen is shown inline.
- **Responsive reflow** — on narrow widths the feedback rail moves below the stage (full-width,
  scrollable) so the surface never overflows.
- Tidied a leftover teal accent in the region-marker fill (now the indigo accent).

## [0.24.0] — 2026-06-17

### Added — collaborative review board (persistent, multi-author feedback)

The design review board became a **collaborative, persistent, attributed feedback surface**.
Previously the board was single-session, single-author, and lossy: it loaded nothing on open
and a submit overwrote the whole feedback file, so a refresh, a close, or a re-serve started
empty and the next submit wiped prior pins. The collaboration layer makes the feedback file the
durable source of truth and the board a live projection of it — several reviewers can open the
same board, identify themselves once, and pin / rate / comment with every contribution
attributed, merged without data loss, and surviving refresh, close, and re-serve.

- **Persistent, attributed feedback model + non-destructive merge.** The design feedback shape
  extends additively with an `authors[]` roster and per-item `author`, a stable content-keyed
  `id`, a `status` (`open | addressed | resolved`), and threaded `replies[]`. A pure merge folds
  a contribution into the stored record by author + item id — last-write-wins per item only, so
  one reviewer's edit never deletes another's; re-submitting an unchanged item is a no-op.
- **Load + merge persistence path (daemon).** `GET /api/feedback` returns the durable record (a
  designed empty record before any submit); `POST /api/feedback` merges under the existing
  per-board mutex instead of overwriting. The "pending" round is reconciled into the durable
  store (emptied, not destructively deleted), so a stale round can never drop another author's
  pins or double-apply.
- **Lightweight author identity + deterministic avatars.** A first contribution prompts for a
  display name (no account, no password — a local review tool); the name derives an avatar of
  initials on a deterministic colour from a fixed accessible palette. The identity is remembered
  per browser and editable; each reviewer appears once in the roster.
- **Pin overlay: persistence, attribution, and a Show/Hide-all toggle.** Stored pins re-render on
  every load, attributed to their author with intent (`fix | improve | question`) and status
  styling on the marker. A single, always-discoverable Show/Hide toggle hides or shows the whole
  overlay, is keyboard-operable, and remembers its state for the session.
- **Feedback panel (inbox) + pin lifecycle.** A persistent rail lists every pin and comment,
  filterable by author, intent, and status with live counts and avatars; selecting an item jumps
  to and highlights its pin on the canvas, and vice-versa. Each pin supports a short threaded
  reply and a resolve action, so feedback is a tracked conversation, not a write-once note.
- **Live collaboration + presence (degrades cleanly).** When multiple tabs view the same board, a
  contribution from one appears in the others within about a second via the daemon event stream,
  with a presence cluster of who is viewing now. If the stream is unavailable, the board still
  loads and merges correctly on submit / refresh — never a broken state.
- **Premium, accessible, no-dead-end states.** Empty (an inviting first-pin affordance), loading
  skeleton, save-failure toast with retry (never a silent loss), stream-down badge (the board
  stays usable), and an all-resolved celebratory state are all designed. AA contrast, keyboard
  reachable, and `prefers-reduced-motion` respected throughout.
- **Backward and forward compatible.** An older, unattributed feedback file loads cleanly (legacy
  items shown as "Anonymous"), and every new write produces a file that validates against the
  design feedback JSON Schema. New tests cover the merge model, daemon GET / merge-POST,
  attribution, pin persistence, reply / resolve / delete, SSE fan-out and presence, the premium
  states, and the legacy load.

### Fixed — board shell design fidelity (design-spec §8)

The review board's base chrome (top bar, variant/inspector rails, stage, segmented Interact/Pin
toggle, export menu, approve dock) was still rendering in the legacy **warm cream/teal** skin while
only the new collaboration layer adopted the approved **cool-neutral indigo** palette — a two-skin
mismatch. The board shell is now restyled to the design-system / design-spec §1 cool-neutral skin
(same token names, cool values; radii, shadows, and hairlines aligned too), so chrome, the
collaboration layer, and the design under review all read as one coherent indigo surface. Token
values only — no class-structure or behaviour change.

### Internal — clean-code & modularity pass (no behaviour change)

A review-driven tidy-up of the design-engine sources, for public-repo readability. No runtime
behaviour changes; the full test, conformance, and a live-board smoke test all pass.

- **Shared server primitives extracted.** The port/PID/liveness lifecycle helpers moved out of the
  board daemon into `lib/design-engine/server-util.mjs`; the daemon re-exports them for
  back-compat and the dashboard server now imports them directly (dropping a dashboard→daemon
  coupling that existed only for a PID helper).
- **Board generator consolidated.** The five parallel intent/status lookup maps collapsed into one
  `INTENT_CONFIG` (a new intent is now one entry, not five), magic numbers became named constants,
  inline icons moved to an `ICONS` registry, storage keys centralised, and a `clamp()` helper
  replaced repeated `Math.min/Math.max` clamping. The live-collaboration block is encapsulated
  behind a single `live.init()` entry point, and its client-side merge helper was renamed so it no
  longer shadows the durable-store merge.
- **Test harness extracted.** The SSE test client moved to `tests/sse-client.mjs` so the
  live-collaboration tests read as intent rather than transport plumbing.
- **Comment hygiene.** Restatement / narration comments were pruned across the daemon, feedback
  model, board generator, and tests; the design-decision and contract comments were kept.
- **Internal planning metadata removed.** Spec/task identifiers (`SPEC-NNN`, `T-NNN`), design-spec
  section citations (`§N`), and internal design-screen ids were stripped from shipped source
  comments, test names, and schema descriptions — they referenced internal planning artifacts and
  some shipped into the generated board's DOM. The substantive descriptions were kept; the
  user-facing `design-spec.md` handoff references in the board's export menu were retained.

## [0.23.0] — 2026-06-17

### Added — `/planr-pipeline:sync` (spec ↔ quick-task ↔ issue-tracker reconciliation)

New read-only-by-default command that keeps the `.planr/` graph aligned with the issue tracker.
In planr the **Quick Task is the externalization handle** — it is the artifact pushed to Linear
or GitHub, so a spec is only visible to POs and managers (outside the repo) through its QT. A
shipped spec with no QT, or a QT that never reached the tracker, is invisible to everyone who
doesn't read `.planr/`. `sync` enforces the contract:

- **Every non-meta spec maps 1:1 to a Quick Task** — the wrapper QT is created (mirroring the
  spec's current evidenced status) when missing, so manager visibility starts on day one rather
  than only at ship time.
- **QT status mirrors the spec's *evidenced* state** — "done" requires ALL internal tasks `done`
  AND `qa_gate_status: PASS` in the ship marker; the spec's own `status:` field is treated as
  drift to detect, never as truth.
- **QT ↔ tracker issue stays in sync** — Linear (`linearIssueIdentifier`) and/or GitHub
  (`githubIssue`), whichever the project configures (`--tracker linear|github|auto`).
- **Safety model:** read-only audit + classified report by default; `--apply` writes only the
  SAFE class (status flips, missing wrapper QTs — all native `.planr/` file edits); `--push`
  pushes changed QTs to the tracker and commits. Every operation is idempotent; broader-than-spec
  QTs and mixed-evidence cases are listed for the human, never auto-touched; meta/ledger specs are
  auto-excluded. The push surface is discovered at runtime and degrades gracefully (prints the
  command to run) when no tracker CLI is available.

## [0.22.0] — 2026-06-16

### Added / Fixed — metadata-driven dashboard (filters, grouping, and every view)

The dashboard data layer already emitted nine artifact types
(`epic · feature · story · task · spec · backlog · quick · sprint · adr`) and five
classified statuses, but the UI hard-coded incomplete subsets in half a dozen
places — so **quick-tasks (QT) and backlog (BL) appeared on cards yet could not be
filtered or grouped**, the rail's filter panel was inert, and several views
silently dropped or under-counted whole artifact kinds. The dashboard is now fully
metadata-driven: anything present in `.planr/` is filterable, groupable, countable,
and labelled everywhere, and nothing dead-ends.

- **New shared registry** `lib/dashboard/app/metadata.js` — single source of truth
  for type labels/plurals/accents, statuses/badges, present-in-graph enumeration, a
  generic `groupBy` (with explicit "No &lt;dimension&gt;" buckets), grouping-dimension
  discovery, and `filterNodes`. Replaces the scattered hard-coded lists.
- **Rail filters are wired and data-driven.** The Status chips and Type checkboxes
  were previously decorative (no handlers); they now read one shared filter store,
  list only the statuses/types actually present (so **Quick / Backlog / Sprint /
  ADR** show up with live counts), and every browse view honours them.
- **Board "Group by"** now offers **Type** alongside Status, plus Sprint / Feature /
  Epic / Spec — all derived from the data; items missing a key land in an explicit
  bucket instead of vanishing.
- **List** uses the shared filter store (its chips were a private duplicate) and
  derives its type chips from the graph.
- **Graph** no longer drops quick/backlog/adr/sprint/orphan nodes — they render in
  an appended "Other" lane; the view honours the rail filter.
- **Overview** KPIs + status breakdown count every present type (no more
  spec/story/task-only tallies), with empty-state fallbacks.
- **Sprint** membership is any artifact carrying a matching `sprintId` (not
  task-only), so QT/BL on a sprint appear in the KPIs, burndown, and assignee table.
- **Detail** is type-aware (renders children for any parent type; QT/BL/sprint/adr
  pages are coherent) and surfaces auxiliary frontmatter.
- **Search** placeholder + result labels are derived from the types present.
- **Activity** honours the shared filter and tolerates all types/statuses.
- Tests: added `tests/dashboard/metadata.test.mjs` (registry + grouping + filtering).

## [0.21.3] — 2026-06-15

### Fixed — board rendered HTML/canvas artifacts as images (broken thumbnail + blank compare)

The board rendered artifacts as `<img>` in two places that never checked the
type — the **Versions** thumbnail and the **A/B compare** view. For an HTML/canvas
artifact (e.g. `canvas.html` in a design review) the browser can't load the file
as an image, so the version thumbnail showed a broken icon and — worse —
entering A/B compare replaced the working artifact with a blank frame and broken
`base`/`compare` images, making the design look missing. (The artifact itself was
always intact; the normal view already used an `<iframe>`.)

- **Version thumbnail** now type-guards the file like the Variants rail: SVG →
  `<object>`, raster (png/jpg/webp) → `<img>`, else (html/canvas) → `◈`.
- **A/B compare** is now type-aware: image/SVG keep the clip-slider; HTML/canvas
  versions render as two live `<iframe>`s side by side (A | B) — never a broken
  `<img>`, and actually useful for comparing two design iterations.

### Fixed — `/plan` now schema-validates its output (no more silently-invalid tasks)

The specification-agent could emit a frontmatter value outside the schema — it wrote
`status: "ready"`, which isn't in the task enum (`pending | in-progress | done |
blocked`). Nothing validated generated artifacts at decomposition time, so `/ship` later
partitioned its queue by status, matched nothing, and reported "nothing to dispatch": a
green gate you couldn't trust.

- **`/plan` schema gate (Phase C)** now runs the shipped validator
  (`conformance/runner.mjs --validate-schema <dir>`) over the spec + every `stories/US-*.md`
  + every `tasks/T-*.md` after decomposition, and **hard-fails** on any violation, naming
  the offending file + field. Deterministic — not the LLM checking itself.
- **specification-agent** now inlines the `status` enum and requires newly decomposed
  tasks to be `status: "pending"` (no `ready`/`todo`/`open` synonyms), plus the
  `type`↔`agent` correlation.

## [0.21.2] — 2026-06-15

### Fixed — the board daemon now restarts onto new code (capability-URL fix lands)

v0.21.1 stopped the board index from enumerating boards, but the daemon is a
long-lived process and `ensureDaemon` reused any running one with no version
check — so a daemon started before the update kept serving the old enumerating
index, and the registry kept accumulating every project's boards.

- **Version-aware restart** — `/health` now reports a `DAEMON_VERSION`. When a
  running daemon reports a different (or absent) version, `ensureDaemon` stops it
  and spawns a fresh one, so behaviour changes actually take effect after an
  update instead of waiting for a manual kill or reboot.
- **Registry pruning on startup** — drops boards whose dir vanished and legacy
  entries that predate capability tokens (bare slug, no `--<token>`), so the
  shared registry can no longer accumulate — or serve — other projects' boards.

## [0.21.1] — 2026-06-15

### Fixed — design boards are scoped to the design under review (capability URLs)

The board daemon is one shared, persistent server per machine. Its root `/`
enumerated **every** board from **every** project, and boards were reachable at a
guessable `/boards/<slug>/` — so a review URL (or a screenshot of the index)
leaked other projects' names.

- **Capability URL** — each board now registers under `<slug>--<token>`, where
  `token` is an unguessable 96-bit value. The URL printed by `/design` /
  `/design-loop` / `/design-review` is the credential; the bare slug 404s.
- **No enumeration** — `GET /` no longer lists boards; it points you to the exact
  URL your command printed.
- The token is persisted in the daemon state dir (under `planrHome`), keyed by
  the board dir, so the URL is stable across daemon restarts and never lands in a
  project's git tree.

## [0.21.0] — 2026-06-14

### Added — `/planr-pipeline:dashboard` (live, read-only `.planr/` dashboard)

A new standalone command that launches (or reuses) a persistent localhost server
serving a visual projection of the project graph.

- **Six views** — Overview · Graph · Board · List · Sprints · Activity — rendered
  from a typed `{ nodes, edges }` graph (`schemas/v1.0.0/graph.schema.json`) that
  covers both the agile model (epic/feature/story/task) and the spec model
  (spec/story/task).
- **One engine, one truth** — the graph data path mirrors the
  `/planr-pipeline:status` A.1/A.2 contract: delegate to the planr CLI
  (`planr graph --json` / `planr status --json`) when present and new enough,
  otherwise fall back to a native frontmatter reader. Both paths return an
  equivalent, schema-valid graph.
- **Live sync** — a debounced `.planr/` file watcher pushes minimal patches over
  an SSE stream so the dashboard updates in place (≤1s), preserving the active
  view, zoom, selection, and filters. `--no-watch` serves a static snapshot.
- **Read-only** — the server, engine, and watcher only read; there is no
  write-back to `.planr/`.
- **Conformance** — added `conformance/verify-dashboard.mjs` (palette fidelity
  against the design-system tokens, brand hygiene, and graph-schema presence) plus
  `node:test` suites for the graph schema, native↔delegate graph equivalence, the
  server routes, and the watcher debounce/scope. Wired into `npm test`.

## [0.20.0] — 2026-06-12

A field-driven release across four fronts: wide DEV dispatch, a chooseable dispatch style,
a real design↔implementation gate, and board export. Built from an exhaustive recon and
hardened through two adversarial review passes (15 findings found + fixed, then re-verified).

### Changed — `/ship` dispatches wide by default (the 1–2-agent problem, fixed)

The orchestrator was under-dispatching to 1–2 subagents not because of a cap but because of
**framing**: every loud cue said "one user story at a time, Frontend‖Backend, in order." The
DEV dispatch is reframed so **feature-flat, dispatch-every-eligible-task** is the canonical,
explicitly-instructed default:

- The queue is collected across **ALL stories** (user-story folders are not a dispatch
  boundary); the orchestrator dispatches **every** ready task (no unmet `dependsOn`) in one
  turn, rolling forward as dependencies clear instead of waiting for a whole batch. The
  Frontend‖Backend-within-one-US picture is now labelled the *smallest* case, never the
  ceiling. The host's native concurrency cap is the only throttle.
- The single-writer bookkeeping is reframed as a mechanical batched stamp/reconcile, not a
  per-dispatch throttle; "no isolation" is reframed as "decomposition makes ready tasks
  write-disjoint, so wide is *safe*." Propagated through `ship.md`, the dispatch procedure,
  `pipeline-overview.md`, `rules.md`, `compatibility-matrix.md`, `docs/protocol/commands.md`,
  `agent-model-map.md`, and `AGENTS.md`. The SPEC-014 ND1–ND4 state contract is unchanged.

### Added — dispatch style: free `native` vs deterministic `workflow`

On Claude Code multi-task, `/ship` now offers **how** the wide fan-out runs, via the cost gate
(clickable) or `--native` / `--workflow`:

- **`native`** (default) — the orchestrator emits the `Agent` calls itself; maximum flexibility.
- **`workflow`** — the orchestrator drives the **Workflow tool**, declaring the `dependsOn` DAG
  for the host to schedule deterministically and replayably. Same agents, same single-writer
  bookkeeping (the orchestrator pre-stamps every task and commits from each node's returned
  result — including the full error-report body on a block). No SPEC-014 worktree/wave machinery
  is revived; determinism comes from the host's Workflow tool.

The choice is suppressed on Cursor/Codex/unknown (no Workflow tool, no safe in-session fan-out →
per-task), recorded in the `.pipeline-shipped` marker (new optional `dispatch_style`; also fills
the previously-missing `runtime` field, and `unknown` is now a valid marker runtime) and a
`ship.dispatch-style-selected` manifest record. Cost gate reframed: wide = the **same total
tokens**, only less wall-clock (time estimate = longest dependency chain, not the sum).

### Added — design↔implementation fidelity gate (qa)

The design only ever paired to the build through `design-spec.md` tokens, and **nothing verified
the shipped UI against it** (qa didn't even read `design-spec.md` — an unmet R10). The qa-agent
now runs a Design Fidelity gate on every UI feature:

- **Artifact structure (R10)** — structurally validates `design-spec.md` itself (10 sections,
  §1 hex present, §9 ≥1 screen, §10 Open Questions cleared) and **FAILs** a UI feature whose
  designer output is missing/empty (no more fabricated "n/a" pass); "n/a" is reserved for
  genuinely backend-only features.
- **Build-fidelity lint** — lints the **compiled CSS** the build emits with
  `lib/design/lint.mjs --expect-styles` (new flag: zero parsed declarations exits 3 so "checked
  nothing" can't read as clean; bare `.css` is auto-wrapped; rem/em spacing is normalized to the
  px grid so Tailwind's rem-compiled off-grid is caught). Off-grid spacing and sub-AA contrast in
  the *shipped* styles are 0-error gates.
- **Off-palette colour check** — flags any colour literal (hex/rgb/hsl/oklch, shorthand-normalized)
  not in the §1 palette. It does **not** false-fail a screen for the palette roles it didn't use,
  and is indirection-safe (`var()`/theme keys/utility classes resolve to tokens).

### Added — PNG / HTML export on the design board

The review/loop board gains a top-bar **Export** menu — PNG of the current screen or the full
design (rasterised from the same-origin artifact iframe via the proven canvas pipeline), and an
HTML download. The copy is explicit that **PNG is a reference image** and the **HTML +
`design-spec.md` is the real design→build handoff** (a PNG is a screenshot for tickets/PRs/decks,
not the implementation substrate).

### Tested

127 unit tests + the SPEC-014 ND1–ND4 native-dispatch fixtures + both conformance suites, all
green. The dispatch rewrite, the workflow stamp lifecycle, the rebuilt fidelity gate, and the
linter hardening (`--expect-styles`, `.css` auto-wrap, rem/em) are each independently tested or
conformance-locked.

## [0.19.5] — 2026-06-11

### Changed — the /ship cost gate is a clickable AskUserQuestion, not a typed magic word

The COST ESTIMATE halt asked the user to literally type `proceed` — while the runtime has a
first-class question tool (the same one `/design` Phase B already enforces). The gate
(`ship-arguments-and-cost-gate.md` § B.3) is now a **mandatory `AskUserQuestion` tool call**
with the spend summary in the question text and clickable options: **Ship the batch**
(recommended) · **Narrow the batch** (re-estimates the subset, same as `--task T-NNN`) ·
**Skip extras** (`--no-devops`/`--no-docs`, re-gate) · **Cancel**. `--yes` still skips the
gate; runtimes without an AskUserQuestion variant (rule-generated Cursor/Codex) keep the typed
`proceed` fallback. Consent is never fabricated on either path.

## [0.19.4] — 2026-06-11

### Fixed — pins are content-anchored: exact through pan, zoom, and scroll

Field report from a canvas review: a pin dropped while panned deep into the canvas recorded
viewport ratios (`x: 0.31` of the browser window) with no screen id — meaningless to the agent
and visually drifting on every pan. Pins on iframe artifacts are now **content-anchored**:

- The click resolves the **artboard/screen element under it** — canvas `[data-dc-slot]`, then
  `[data-screen]`, then `section[id]` (the old mapper only knew walkthrough anatomy, so canvas
  pins never carried a screen id).
- Coordinates are stored **relative to that element's box** — invariant under the canvas
  transform, so the same ratio means the same spot at any pan/zoom/scroll state.
- `pin.screen` carries the anchor id, giving `/design-review` the exact artboard to regenerate.
- Markers **re-resolve the anchor's live rect** (~8×/sec) and ride along as the canvas moves,
  hiding when the anchor leaves the viewport instead of floating orphaned. The pin popover opens
  at the actual click point. Images/SVGs are unchanged (the media is the content there).

## [0.19.3] — 2026-06-11

### Changed — the board is a design tool now: rails + stage + inspector

Live review feedback: the stacked single-column board wasted the viewport and controls fought
the artwork. The board is now a three-pane shell —

- **Left rail — variants**: live thumbnails + generation state, one-click switching (also
  `←`/`→`); the versions list lives here, and picking two turns the stage into the A/B slider.
- **Stage — full-bleed**: the selected design large on a dot-grid backdrop; HTML artifacts
  (canvases, walkthroughs) fill the viewport and stay fully interactive in Interact mode.
- **Right rail — inspector**: rating + notes for the selection, a managed **pin list** (intent
  chips, screen ids, click-to-jump highlight, delete), next-round actions (overall direction,
  regenerate, remix), and the approve dock that morphs into the ✓ receipt.
- Both rails collapse (`[` / `]` or the header toggles) for a true full-screen stage; `P` still
  flips Interact/Pin. Compact 12.5px chrome; warm hairlines carry structure, teal is reserved
  for interactive elements. The feedback handshake is byte-identical.

### Fixed — canvas "view-only" banner showed inside the review board

The standalone-file warning fired in every context without a host bridge — including the review
board, where the design IS connected to its project and pins are the editing path. The banner now
additionally requires being the top-level window (a bare file open); embedded surfaces suppress
it while edit affordances stay correctly disabled. Copy reworded to route to
`/planr-pipeline:design-review <slug>`.

## [0.19.2] — 2026-06-10

### Changed — premium board UI; canvas artifacts stay fully interactive in review

Field feedback on `/design-review` with a canvas artifact: the review board's pin overlay sat
on top of the iframe and swallowed every pointer event — the canvas read as **frozen** (no
pan, no zoom, no drag). And the dark chrome + thin success banner felt sub-premium.

- **Interact / Pin modes** (header toggle, or press **P**): HTML artifacts — including
  canvases and walkthroughs — now load in **Interact** mode, where the pin layer passes
  pointer events through, so the canvas pans/zooms exactly as it does standalone. Switch to
  **Pin** to annotate (images/SVGs still default to Pin). The review-mode popover shows the
  captured screen id before you commit the pin.
- **Premium reskin** on a cream + teal palette (`#f7f3e7 · #e1f2e8 · #b4e7d9 · #7cd2c1 ·
  #4ab8a1 · #1f8f7d`): frosted sticky header + approve bar, white cards with soft teal
  elevation, mint section surfaces, refined stars/pins/popovers, single-column layout for
  review mode, and the versions panel only appears once versions actually exist.
- **Unmistakable submission:** the approve button reports progress, then the whole bar
  morphs into an animated ✓ receipt summarizing exactly what was written
  ("running with artifact · 2 ratings · 3 pins"), the banner confirms the file write, and
  the tab title gains a ✓. Regenerate/remix sends show the same summary.

Conformance locks the mode toggle + receipt into the served board. 122 tests + 2 suites green.

## [0.19.1] — 2026-06-10

### Fixed — board URLs without the trailing slash broke every relative asset

First field run of `/design-loop` surfaced it: terminal linkifiers routinely drop the
trailing slash from the printed `BOARD_URL`, and the daemon served the board page at
`/boards/<id>` anyway — so the browser resolved every relative URL against `/boards/` and
the whole board silently broke: **404 images, dead progress polling, and lost feedback
submits** (`/boards/api/feedback` → unknown board). The daemon now **301-redirects**
`/boards/<id>` → `/boards/<id>/` (the canonical form), and honors **HEAD** like GET on
static assets. Also from the same field run: when no key resolves but the project's
`.env` holds one, `doctor`/auth now print a **HINT** explaining the key is dormant by
design (the engine never auto-reads `.env` — silent-billing protection) and how to
activate it, instead of a bare `hasKey:false`. Conformance now locks the redirect, the
followed-redirect board, and HEAD behavior.

## [0.19.0] — 2026-06-10

### Added — the Design Loop Engine (`/design-loop` + `/design-review`)

An interactive, immersive design-iteration system — a proven design-shotgun flow
generalized for ANY design target, plus a planr-native pin-review loop over generated
artifacts. Zero npm dependencies (`lib/design-engine/`, plain Node ESM).

- **`/planr-pipeline:design-loop {target}`** — logos, brand sheets, screens, OG images:
  taste-aware concept list (anti-convergence enforced) → a **mandatory concept gate before
  any spend** → N parallel variant subagents (structured `VARIANT_X_DONE/FAILED/RATE_LIMITED`
  reports, tmp→cp, quality gate + one retry, sequential fallback) → a live localhost
  **board** → file-handshake feedback → session-chained iteration → approval. R1: stops at
  approval.
- **Provider abstraction with graceful degradation** — `openai` (Responses API +
  `image_generation`/gpt-image-2; iterate via `previous_response_id` so feedback *refines*;
  gpt-4o vision quality gate) and **`claude-svg`** (always available, $0: the agent authors
  exact SVG sheets against a validated contract — for logos/UI often better than diffusion).
  Auth: `~/.planr/credentials.json` → env (with the **silent-billing disclosure** when the
  key also sits in the cwd `.env`, + a not-gitignored warning) → guided `setup` with a real
  smoke test and printed proof. Keys are never echoed.
- **Board daemon v2** — persistent localhost server, board registry, `BOARD_URL:` stderr
  line, in-tab reload, per-board mutex; **pin-comments** (normalized region annotations
  with `fix|improve|question` intent), **versions rail with A/B slider diff**, **live
  per-variant progress** (file-driven `progress.json`), the proven approve bar. One
  self-contained HTML, no CDN, works offline.
- **`/planr-pipeline:design-review {slug}`** — serves an existing `finalized.html`/
  `canvas.html` through the board; every pin auto-maps to its screen/section; **only the
  pinned screen is regenerated** (HTML edits through the design system's tokens); the lint
  gate stays 0-error; on approve `finalized.json.iterations` bumps, the changed
  `design-spec.md` sections sync, and a `design.review` record lands in
  `.run-manifest.jsonl`.
- **Taste memory** — per-project profile updated on BOTH approve and reject; 5%/week
  confidence decay computed at read time; profile↔brief conflicts flagged, never silently
  resolved.
- **Schemas** (`design-feedback` incl. pins, `design-session`, `taste-profile`,
  `design-approved`) — every engine read/write validates.
- **Tests:** 121 unit (auth order + disclosure, session chaining, submit-vs-pending +
  consume-on-read, pin clamping, taste decay math, provider fallback, mocked OpenAI
  provider, sheet-contract validation) + a **full mocked-loop conformance** run
  (`conformance/verify-design-loop.mjs`, $0, no network). Docs: `docs/design-loop.md`
  (daemon protocol, feedback handshake, provider interface, 5-minute demo).

## [0.18.1] — 2026-06-10

### Added — `/planr-pipeline:status` with no slug = whole-project delivery report

`/status` was slug-only (pipeline marker + story/task counts for one feature). With **no slug** it
now produces the **whole-project delivery report** — every Spec / Backlog item / Quick Task rolled
up by status (done · promoted/superseded · outstanding) with GitHub PR + Linear cross-references and
an **Outstanding work** section. Architecture: **delegate-first** — when the planr CLI is installed
the command runs `planr status --md` verbatim (one deterministic engine, the two surfaces can't
drift; the engine lives in the CLI's `delivery-status-service`); without the CLI — or with a CLI
older than **1.7.2** (which lacks the delivery report) — it composes the same report shape natively
from `.planr/` frontmatter (read-only, never inventing a status, PR correlation via `gh` labeled
best-effort). The slug path is unchanged. Pairs with openplanr CLI **1.7.2**.

## [0.18.0] — 2026-06-08

### Added — a project design system + a "no-system → ask" gate (designs continue one feel)

planr could generate good per-feature designs but had no concept of a project-wide design
**system**, so a `/design` run with no DESIGN.md / theme fell back to a generic, **standalone**
look — which, as the user put it, "will be useless." v0.18.0 gives planr a first-class design
system and makes every design a *continuation* of it (the Atlas + Core-Asset-Protocol model,
adapted natively — no vendored dependency).

- **A design-system package** — `.planr/design-system/` (spec-driven) / `input/design-system/`
  (default), shared by every feature: `tokens.css` (portable custom properties, light+dark,
  4-point spacing, AA-verified pairs), `manifest.json` (machine tokens), `brand.md` (positioning,
  personality, voice, naming, contrast), `components.md` (per-surface recipes + premium polish).
  Resolved by `lib/design/designSystem.mjs`.
- **The no-system gate** — when none exists, `/design` preflight (**A.3.6**) fires a **mandatory
  AskUserQuestion**: **Generate one** · **Use an existing one** (a path) · **Describe the brand** ·
  **Cancel**. It never proceeds generic; whatever you pick is **persisted** and reused by every
  future `/design` + the PO designer-agent — continuity by construction. `--system` (re)generates
  the system only.
- **A design-system generator** (`procedures/design-system-generate.md`) — existing-app scan,
  brand answers, or an Advisor mode (3 directions when vague); writes the package on the 4-point
  grid with AA contrast.
- **Token + contrast adherence** — new `lib/design/contrast.mjs` (a WCAG helper parsing
  `#hex`/`rgb()`/`oklch()`, validated against a published Atlas 17.7:1 pair). The linter now
  **fails** on `contrast-below-aa` (the "faint text" defect) and **warns** on raw-color /
  non-design-system-font usage (the Atlas `_adherence` model).
- **Native anti-slop principles** (`agents/modes/shared/design-principles.md`) — no decorative
  gradients / emoji UI / fake imagery / lorem.

`npm test` → **90 green** + conformance. No new command (the gate is internal to `/design`) — the
`openplanr` skill stays **1.8.0**. Follow-up (deferred): preview-specimen HTML + a self-describing
design-system SKILL.md package.

## [0.17.0] — 2026-06-08

### Added — responsive, fluid designs across breakpoint frames (desktop / tablet / mobile)

Generated designs were rigid: a fixed 1440 max-width that shrank/centered in dead space instead of
filling the viewport, with no breakpoints. v0.17.0 makes generation genuinely responsive:

- **Fluid by default (generate step C.0.6).** Screens fill `100%` of their container with fluid
  grids (`repeat(auto-fit, minmax())`) and `fr`/`%` tracks — no `max-width: 1440` dead-space cap
  (only a readability cap on long-form prose). Density scales with the available width.
- **Container queries, not media queries.** Screens set `container-type: inline-size` on the root
  and author breakpoints with `@container` (desktop ≥1280, tablet ≥768, else mobile). This is the
  key insight: on a canvas every frame shares one browser viewport, so only a *container* query
  lets the SAME HTML reflow into a 1440 frame vs an 834 vs a 390. `BREAKPOINTS` + `RESPONSIVE_FRAMES`
  live in `lib/design/tokens.mjs`.
- **Canvas = breakpoint frames.** Each screen renders as three canonical frames — **desktop
  1440×1024, tablet 834×1194, mobile 390×844** — one section per screen, the same responsive HTML
  reflowing into each. A shared stylesheet is injected once (`DATA.css`); artboards are markup-only.
  A true Figma-style responsive board.
- **Prototype + walkthrough = live + a device toggle.** Both fill the viewport and reflow on resize,
  plus a **Fluid / Desktop / Tablet / Mobile** toggle (keys 1–4 in the prototype) that drives the
  container width — preview every breakpoint without resizing the window.

`lintCanvasData` accepts the three canonical frames and rejects anything else. `npm test` → 74 green
+ conformance. No routing change — the `openplanr` skill stays **1.8.0**.

## [0.16.2] — 2026-06-08

### Fixed — canvas focus modal opens at ACTUAL SIZE (the lightbox no longer rescales the screen)

The downloaded HTML and the canvas grid always rendered each screen at its real `1440×1024` — but
the **focus/lightbox modal** scaled the frame to *fit the window* (e.g. 80% on a 1080px-tall
display, since a 1024-tall frame + the modal's chrome doesn't fit). That made the *preview* measure
~`1153×820` and rescale on every window resize — so the modal, not the design, was "making the
width not real". Confirmed by a user: the exported screen HTML inspects as exactly `1440×1024`; only
the modal was off. Now:

- The focus modal **opens at actual size (1:1)** — the screen renders at its real `width×height` and
  **scrolls**, centered when it fits. Inspect it → real `1440×1024`. Resize the window → the frame
  stays put (only the scroll area changes); a resize can no longer "break" the dimensions.
- **Fit-to-window** becomes the opt-in (click the badge or press **0** / **f**); **1** returns to
  actual size. The `1440×1024 · 100%` badge always shows the real size.

No generation change — preview behavior only. Recompiled into the vendored `DesignCanvas.js`.

### Changed — brand hygiene (proprietary product)

A DevEx review found third-party project names woven through the canvas: the editing /
persistence bridge and a chrome attribute carried a foreign host-runtime's name, and a few
comments referenced other projects by codename. Renamed to neutral proprietary handles —
**`window.__canvasHost`** + `data-dc-chrome` — and dropped the codename references from
comments and the README. (The vendored **Pretext** text-reflow runtime keeps its name, like
React — it's an attributed third-party dependency, not our brand.) A new conformance check fails
the build if any of those names reappears in the shipped design assets.

`npm test` → 73 green + conformance. Skill stays **1.8.0**.

## [0.16.1] — 2026-06-08

### Fixed — canvas focus view labels real dimensions + adds an actual-size (1:1) toggle

The canvas focus/present view scales each screen to fit the window (like Figma zoom), so
inspecting it measured a *scaled wrapper* (e.g. `1029×732` = `1440×1024 × 0.71`) — which reads as
"the screen isn't real desktop size". It always was `1440×1024` (`transform: scale` is paint-only;
it never changes the element's box — the wrapper is sized *from* it, not the reverse), but nothing
on screen said so. Now:

- The focus view shows a **`1440×1024 · 71%` badge** — the screen's real dimensions plus the
  current zoom, so the scaling is explicit and the true size is unmistakable.
- Click the badge (or press **1**) for **actual size (1:1)** — the artboard renders at its real
  pixels and scrolls; press **0** / **f** to fit again. In 1:1 mode the inspected element measures
  the real `1440×1024`.

No generation change — purely the preview's clarity (recompiled into the vendored
`DesignCanvas.js`). `npm test` → 73 green + conformance. Skill stays **1.8.0**.

## [0.16.0] — 2026-06-08

### Added — design tokens + a deterministic linter (machine-enforced sizing/spacing)

Prompt-level self-review tightened craft but couldn't *guarantee* it — generated screens still
drifted on internal spacing (`14px` next to `12px` next to `16px`) and per-screen frame size
(760 / 700 / 820). v0.16.0 makes consistency an **engineering** property, not a vibe:

- **A fixed token vocabulary** (`lib/design/tokens.mjs`) — spacing is the **4-point grid**
  (`0`, `2`, or any multiple of 4; preferred steps 4/8/12/16/24/32/48/64), and every desktop
  screen uses **one canonical frame** `1440×1024` (`FRAMES.desktop`). The generator authors from
  this scale and reuses shared component classes, so off-scale values and same-type drift become
  *impossible* by construction (new generate step **C.0.5**).
- **A deterministic linter** (`lib/design/lint.mjs`) — parses the generated HTML/CSS and **fails**
  on `spacing-off-grid` (any padding/margin/gap/inset off the grid, in a `<style>` rule or inline)
  and, for canvas, `frame-not-canonical` (an artboard that isn't `1440×1024`); flags
  `inline-sizing-drift` as a warning. The finalize gate (**C.4.5a**) runs it and snaps every error
  to the nearest grid step, re-running until it exits 0 — verification by code, then the visual
  self-review (**C.4.5b**) for what static analysis can't see. Also a CLI:
  `node lib/design/lint.mjs <file.html>`.
- **Canonical frame** replaces v0.15.1's per-screen "full content height" — all desktop artboards
  are `1440×1024`, comparable like a real Figma file; taller content scrolls inside the screen.
- **The shells now dogfood the grid** — the linter found 12 off-grid values in our own
  prototype/walkthrough/canvas shells (6px/9px/11px/14px paddings); all fixed, and a conformance
  check keeps them clean (generated files inherit shell CSS, so the framework must obey its own
  scale).

`npm test` → 73 green + conformance (token scale, linter catches off-grid/off-frame, shells clean).
No routing change — the `openplanr` skill stays **1.8.0**.

## [0.15.1] — 2026-06-08

### Fixed — canvas designs look like real desktop screens (zoom, size, front-loaded context)

Three gaps remained after v0.15.0's "match the app" work, all surfaced by real `/design` runs
whose canvas artboards inspected as `width:1320px; height:860px` and rendered **zoomed-in**,
filling the window instead of reading as real screens:

- **The focus/present view scaled artboards UP to 2× to fill the window** — so a screen was never
  shown at real size; it was stretched to fill, which read as "zoomed in" and magnified every
  spacing imperfection. The overlay now **caps at 1:1**: a desktop screen renders at real pixels,
  shrinking only to fit the window, never enlarging.
- **Canvas artboards weren't desktop-sized.** The canvas generate step (C.4) gave the generator
  no sizing guidance, and the `DesignCanvas` fallback was phone-sized (`260×480`), so artboards
  were authored at an arbitrary width with a short fixed height that **cropped** a real scrolling
  page. C.4 now pins each artboard to **`width = VIEWPORT_W`** (the real desktop width, default
  **1440**) and **`height = the screen's full content height`** (no inner scroll; err tall), and
  the `DesignCanvas` fallback is now desktop **`1440×1024`**. (The cap + default changes are
  recompiled into the vendored `DesignCanvas.js`.)
- **App / design-system context was resolved late, in the generate step.** It was read inside C.0
  — *after* the format was chosen in Step B, bundled with escaping/manifest mechanics, and it
  never extracted a concrete desktop width. A new preflight step **A.3.5** front-loads
  **`APP_CTX`** (app shell · design tokens · component library · reference screens · **`VIEWPORT_W`**)
  **once, up front**; Step C now *consumes* it. `--dry-run` prints the resolved context.

A conformance check guards the desktop default + the front-loaded context against regression.
No routing change — the `openplanr` skill stays at **1.8.0**.

## [0.15.0] — 2026-06-07

### Added — design-craft rubric + mandatory self-review (professional polish)

Generated designs made amateur craft mistakes — inconsistent sizing (e.g. an `error` pill and
a `warn` pill different heights), off-scale spacing, sloppy alignment. The generate step had no
craft discipline and no forcing function to re-examine its own output. Two native additions
(learned from the MIT UI-UX-Pro-Max skill's execution rules + universal craft, encoded
in-plugin — **no external dependency**):

- **`agents/modes/shared/design-craft-rubric.md`** — single-sourced rules the generator applies
  *as it builds*: one spacing scale (no arbitrary `13px`/`17px`), **same-type elements the same
  size** (every pill/badge/button/card/input in a group identical), grid/baseline alignment, a
  consistent type scale, AA contrast (≥4.5:1), SVG icons (never emoji), `:focus-visible` +
  150–300ms hover, `prefers-reduced-motion`.
- **`design-step2-generate.md` § C.4.5 — mandatory self-review pass.** Before finalizing, the
  generator **audits its own artifact** against the rubric's checklist (especially sizing
  consistency, spacing, alignment) and **fixes every violation in place** — the forcing function
  that turns a first-draft layout into a professional one. (We pick the *execution* discipline
  from UI-UX-Pro-Max, not its style-selection engine, because `/design` matches the existing
  app's design system, not a fresh industry palette.)

### Fixed — generated designs now match the real app (shell, design system, desktop viewport)

Generated screens were rendering as a generic, narrow card on gray — not a real desktop view,
and ignoring the host app's shell and design system. The generate procedure only said "fill
the shell with realistic content"; it never told the generator to ground the design in the
target app. Added **`design-step2-generate.md` § C.0**:

- **Read + embed the app shell.** Find the app's layout/chrome (`app/layout.*`, `src/App.*`,
  `components/{Layout,Shell,Sidebar,Nav,Header,Topbar}.*`) and render each screen **inside it**
  (real sidebar/nav/header), not as a free-floating card (cards are only for genuine modals).
- **Match the real design system.** Read `DESIGN.md`, the CSS/Tailwind theme, the
  `ComponentLibrary`/`FrontendFramework` from `input/tech/stack.md`, and 1–2 existing
  screens; match the real colors, type scale, spacing, radii, and components.
- **Design at the real viewport.** Desktop web app → **full-bleed ~1440px** (not a narrow
  card in empty space); responsive → the app's breakpoints (375/768/1024/1440).

Also raised the walkthrough gallery's max width 1280px → **1680px** so a real ~1440px desktop
screen fits without being squished, and reinforced the same guidance in the prototype +
walkthrough shell generator contracts.

## [0.14.0] — 2026-06-07

### Fixed — `/design` no longer silently invents a spec; asks + adds standalone exploration

When `/design` ran in spec-driven mode with **no spec for the slug**, the procedure said
"abort, do not invent a spec" — but the model deviated and **silently scaffolded a tracked
`SPEC-NNN-<slug>`** into `.planr/specs/`, polluting the user's planning system with a spec
they never asked for (and inconsistently — other runs aborted on the same condition). Now the
no-spec case is a **mandatory `AskUserQuestion`** (same enforcement as Phase B):

- **A) Create a spec** — scaffold `SPEC-NNN-<slug>` as the home (explicit, user-chosen) → the planned-feature path `/plan` can consume.
- **B) Standalone exploration** — design only, into a new **`.planr/designs/<slug>/`** location; **no tracked spec is created**. (Mirrors the reference skill's spec-less design.)
- **C) Cancel.**

`--yes` assumes **standalone** (non-polluting); it never silently creates a spec. The Phase-D
handoff is standalone-aware (no false "UI tasks will now generate" when there's no spec).

### Fixed — generator resolves the plugin root instead of giving up

`$CLAUDE_PLUGIN_ROOT` is usually **unset** in the Bash subprocess, so `/design` was always
falling back to hand-authoring `finalized.json` and hand-escaping — meaning the **tested**
`lib/design` escaping + manifest validation (the real S1 XSS guard) never ran at generation
time. `design-step2-generate.md` now instructs the generator to **derive the plugin root from
a procedure file it is already reading** (`<root>/procedures/…` → `<root>/lib/design/…`) and
invoke the helpers via `node`, falling back to direct authoring only when the root is
genuinely unresolvable.

## [0.13.4] — 2026-06-07

### Fixed — `/design` Phase B now actually fires the clarification prompt

The Phase B clarification described the source/format question in prose ("if unset, ask"),
which the model could rationalize away — in practice it would **auto-decide format/source
from the brief and proceed** ("proceeding without further questions since your brief is
explicit"), never issuing a real prompt. Ported the reference implementation's enforcement into
`procedures/design-step1-clarify.md` (+ `commands/design.md`): Phase B is now a **mandatory
`AskUserQuestion` tool call** when the relevant flag is absent —

- it MUST be sent as a tool_use, never narrated as prose;
- an explicit brief is *content*, not the user's **format** (prototype/walkthrough/canvas)
  or **source** choice — a clear brief is not consent to skip the prompt;
- the recommendation is a **pre-selected default**, not a license to skip the call;
- a prompt is skipped only when both `--format` and `--from` are passed, or `--yes` assumes
  that question's stated default;
- if no `AskUserQuestion` variant is callable, **STOP** and report
  `BLOCKED — AskUserQuestion unavailable` — never silently default.

There is no system trigger that "invokes" the question — the model must choose to call the
tool, so the fix is forceful, explicit instruction that removes the skip rationalization.

## [0.13.3] — 2026-06-07

### Changed — `/design` keeps the project repo clean (scoped `.gitignore`)

Each `/design` run copied a self-contained runtime into the spec's `design/vendor/`
(~141KB React for canvas, ~30KB pretext for prototype/walkthrough) plus the generated HTML —
so designing across features committed the third-party runtime into git, per design. Now
`/design` writes a **`design/.gitignore`** that treats the rendered preview as build output:
**`design-spec.md` (the intent `/plan` consumes) + `finalized.json` are tracked**, while
`finalized.html` / `canvas.html` / `vendor/` / state / lock / temp are ignored. This scopes
only the directory `/design` generated — it never touches the developer's root `.gitignore`,
and deleting the file opts back into committing the full self-contained visual. The Phase-D
handoff states the policy.

### Changed — canvas uses a Figma-style dot grid

`templates/design/DesignCanvas.jsx` (and the compiled `vendor/DesignCanvas.js`) now render
the infinite canvas with a subtle **40px dot grid** on a clean near-white background
(`#fcfcfc`), replacing the old 120px square-line grid on warm gray. Recompiled with esbuild;
`node --check` clean, render verified.

## [0.13.2] — 2026-06-07

### Fixed — `/design` generation references the plugin root robustly (no hardcoded version path)

The Step C generate procedure referenced the `lib/design/*` helpers with bare paths, so when
the orchestrator shelled out to `node` to build `finalized.json` it hand-rolled an absolute,
**version-pinned** path (e.g. `…/planr-pipeline/0.13.0/lib/design/manifest.mjs`) — which is
wrong the moment the plugin updates. `procedures/design-step2-generate.md` now establishes a
**plugin-root handle** (`PLUG="${CLAUDE_PLUGIN_ROOT}"`, the currently-loaded install) and
invokes helpers as `node "$PLUG/lib/design/…"`, with a documented fallback (author the JSON
directly + validate against the shipped schema) when `$CLAUDE_PLUGIN_ROOT` isn't set. No
behavior change to generated artifacts.

### Fixed — stronger escaping instruction in generation

The escaping step is now explicit that **every** spec-derived string (screen titles, group
names, labels, copy, field names) must be escaped **before** it is written into the artifact,
**even when it "looks safe"** — closing the gap where a model might skip `escapeHtml` for an
"obviously harmless" title (SPEC-015 S1 hardening). The tested helper is unchanged; this
sharpens the runtime instruction.

## [0.13.1] — 2026-06-07

### Fixed — `/design` no longer dead-ends on a thin spec; it asks (DevEx)

When the structural screen resolver found **0 screens** (a spec organized as functional
requirements rather than a `## Screens` list / `ui_files:`, e.g. a `FR-A01…A19` spec),
`/design` v0.13.0 **aborted** preflight with a `Repair:` hint and forced the user to re-run
with `--from describe`. That dead-ended the whole point of the interactive flow ("the agent
triggers a question to collect what it needs"). The clarification (`AskUserQuestion`) lived
in Phase B but the abort fired in Phase A, before it could run.

Now an **interactive** run with 0 screens **asks** instead of aborting (Phase B § B.0.5):
derive the screens from the spec's requirements/flows · ground them in an existing design
doc the preflight auto-detects (`design/*.md`, e.g. `ux-flows.md`) · add a `## Screens`
section · cancel. Only a **headless** run (both `--format` and `--from` set, source not
`describe`) still aborts — it cannot prompt. The decision is a tested helper
(`lib/design/interactivity.mjs` `decideThinSpec` / `isHeadless`, + `tests/design/
interactivity.test.mjs`), not prose. The generator still never fabricates a screen list
silently (SPEC-015 F8/E3). Preflight now also detects `design/*.md` docs as a screen source.

### Fixed — task tracking no longer hard-codes the deprecated `TodoWrite` tool

Claude Code **deprecated `TodoWrite` in v2.1.142** (disabled by default in favor of the
`TaskCreate` / `TaskGet` / `TaskList` / `TaskUpdate` family). The `/plan` and `/design`
commands instructed the agent to "create a TodoWrite list," which silently no-ops on
modern Claude Code (the orchestrator fell back to inline tracking — work was unaffected,
but the progress UI was lost).

- `commands/plan.md` + `commands/design.md`: phase tracking now uses the current task
  tools (`TaskCreate` / `TaskUpdate`), with documented fallbacks — `TodoWrite` on Claude
  Code < 2.1.142, and inline tracking on Cursor/Codex or any runtime without a task tool.
- `procedures/plan-step0-preflight.md`, `plan-step1-mode-and-spec.md`,
  `plan-steps-2-through-completion.md`, `strategy-scaffold-node.md`: "TodoWrite item N"
  phrasing made tool-agnostic ("task-tracker item N"). On-disk phase verification is
  unchanged and still mandatory regardless of which (or no) task tool is present.

## [0.13.0] — 2026-06-07

### Added — `/planr-pipeline:design`: design generation before decomposition (SPEC-015)

A new **optional** command that turns a brief into a visual design **and** authors a
`design-spec.md`, so the PO Phase decomposes real UI tasks instead of silently degrading to
a Tech-only ship when no mockups exist. It runs **before** `/plan` (never inside it, never as
a post-`/plan` re-decomposition) and never auto-chains. Reviewed via `/autoplan`
(CEO → Design → Eng → DX) before implementation — see `docs/design-command-plan.md`.

- **Three formats, one shared core.** `prototype` (one interactive Pretext screen),
  `walkthrough` (multi-screen gallery; sidebar **anchor-scroll ≤8 screens**, **lazy
  screen-switching >8**), and `canvas` (Figma-like pan/zoom board, vendored React). The
  shared core is three tested helpers; the three renderers are thin shells in
  `templates/design/`.
- **Clarification with a recommended default.** Source → format is asked via
  `AskUserQuestion` with the format pre-selected from the screen count
  (`0–2 → prototype · 3+ linear → walkthrough · 3+ exploratory → canvas`), outcome-labeled.
  Supplying `--format … --from …` **skips the prompt entirely** (fully non-interactive for
  CI), plus `--yes` / `--dry-run` to match the `/plan` `/ship` flag family.
- **Loop closes via R2.** `docs/rules.md` **R2 amended**: a UI task is born when a
  `design-spec.md` **OR** a PNG exists (previously PNG-only), aligning the rule with
  `specification-agent`'s `has_design` trigger.
- **Honest canvas.** Opened without a host bridge, the canvas disables edit affordances and
  shows a view-only banner; **Export PNG/HTML stays the primary action**. React + the
  compiled `DesignCanvas` are vendored locally (SRI-pinned) so the artifact opens offline.
- **Tested core + security.** `lib/design/` (escape, recommendFormat, screens,
  walkthroughNav, manifest) with 27 unit tests; all spec-derived text is HTML-escaped /
  JSON-serialized (`escapeHtml` / `embedJson`) with an injection regression. New
  `schemas/v1.0.0/design-manifest.schema.json` (field `design_format`, not the reserved
  `format`). New `conformance/verify-design-assets.mjs` + `conformance/fixture-design/`,
  wired into `npm test`.
- **Single-sourced contract.** The 10-section `design-spec.md` template moved to
  `agents/modes/shared/design-spec-template.md`, included by both `designer-agent`
  (extraction) and the generator (authoring) so it cannot drift.

### Changed

- `/plan` prints a one-line **stdout nudge** (`procedures/design-detect-nudge.md`) when a
  feature is UI-facing but has no design — never an interactive prompt, so `--dry-run` / CI
  stay unaffected.
- `procedures/mode-detection.md` documents the new `design/` artifacts dir (both modes) and
  the one-writer precedence for `design-spec.md`.
- `commands/plan.md`, `docs/rules.md` (R1 design corollary), `docs/pipeline-overview.md`,
  `README.md` updated.

## [0.12.0] — 2026-06-01

### Changed — Native host-driven parallel dispatch for `/ship` (SPEC-014; supersedes SPEC-013)

SPEC-014 is a deliberate **reversal** of the SPEC-013 (v0.11.0) DAG-aware wave scheduler. planr-pipeline is a planning and orchestration layer, not a runtime sandbox; parallel write-safety between concurrent agents is the host runtime's concern. The DEV phase now dispatches tasks as **native parallel `Agent` calls** directly on the shared main working tree, exactly like native Claude Code parallel sub-agents.

In Claude Code's multi-task dispatch mode the orchestrator emits **one `Agent` tool-call per ready task in a single assistant turn** — a task is *ready* when every id in its `dependsOn:` list is already `done`. There is **no worktree isolation, no merge-back, and no concurrency knob**; the host's native concurrency cap is the only throttle. Codex/Cursor (`per-task`) and `single-task` (`--task T-NNN`) dispatch exactly one task per invocation, unchanged.

planr does **no** write-set inference and **no** cycle detection. The only ordering it honors is an explicit `dependsOn:` field. The lock-list survives **only as an advisory note** in the dispatch prompt — it never serializes anything.

### Removed (SPEC-013 machinery)

- **Git-worktree isolation** — no more `.planr-worktrees/<id>` directories, `planr-wt/<id>-<slug>` branches, dependency-dir symlinking, or `isolation: "worktree"` on `Agent` dispatches.
- **DAG wave serialization engine** — write-set normalization, cycle detection, lock-list-driven serialization, and greedy wave selection are gone.
- **File-scoped merge-back** + the undeclared-write guard + the forbidden-file check.
- **Startup worktree reconcile sweep** (`commands/ship.md` Step 1.10).
- **`--max-parallel N`** flag and the `$SHIP_MAX_PARALLEL` binding (and its cost-gate multiplier).
- `.gitignore` entries `planr-wt` / `.planr-worktrees`.
- The 9 SPEC-013 conformance fixtures (`conformance/fixtures/parallel-dispatch-*`, ~120 assertions) and their runner functions.

### Added

- Optional **`dependsOn`** field on the task schema (`schemas/v1.0.0/task.schema.json`) — an array of `^T-\d{3}$` task IDs. Backward-compatible: task files without it stay valid.
- 4 native-dispatch conformance fixtures (`conformance/fixtures/native-dispatch-{nd1-parallel,nd2-advisory-locklist,nd3-dependson,nd4-per-task}`) + ND1–ND4 assertions in `conformance/runner.mjs`, wired into `.github/workflows/ci-parallel-dispatch.yml`.

### Migration notes

- **`--max-parallel` is gone.** Invocations that pass `--max-parallel` no longer have an effect — remove the flag. The host's native concurrency cap is the only throttle.
- **Accepted tradeoff:** planr no longer guarantees write-isolation between parallel agents. Avoid collisions through good task decomposition, the advisory lock-list hint, and the host agent's judgment.
- **Leftover artifacts from a prior 0.11.0 run:** any `.planr-worktrees/` directories or `planr-wt/*` branches left behind are no longer managed by planr and can be cleaned up with standard git — e.g. `git worktree remove .planr-worktrees/<id>` (or `git worktree prune`) and `git branch -D planr-wt/<id>-<slug>`.

### Files touched (v0.12.0)

- `commands/ship.md`, `procedures/ship-step2-dag-dispatch.md`, `procedures/ship-arguments-and-cost-gate.md` — native dispatch; worktree/wave/`--max-parallel` removed.
- `schemas/v1.0.0/task.schema.json` — optional `dependsOn`.
- `agents/**` shared QA/correction contract — `isolation`/worktree language removed.
- `conformance/runner.mjs` + `conformance/fixtures/native-dispatch-*` *(4 new fixtures; 9 SPEC-013 fixtures deleted)*.
- `.github/workflows/ci-parallel-dispatch.yml` — runs the native-dispatch suite.
- `docs/rules.md` (R11 removed), `docs/pipeline-overview.md`, `docs/protocol/runtime-adapters.md`, `docs/compatibility-matrix.md`, `docs/feat-parallel-dispatch/` *(rewritten to native dispatch)*.
- `.claude-plugin/plugin.json` — version `0.11.0` → `0.12.0`.

## [0.11.0] — 2026-05-30

### Added — DAG-aware parallel wave dispatch for `/ship` (SPEC-013, M1)

`/planr-pipeline:ship` can now dispatch multiple Tech/UI tasks **per orchestrator turn** instead of walking the queue one task at a time. In `DISPATCH_MODE: multi-task` (the default for the Claude Code runtime) the orchestrator computes a **wave** — a batch of tasks whose declared write-sets are disjoint — and emits one `Agent` tool-call per wave member in a single turn. Sequential dispatch is preserved exactly at `--max-parallel 1` and for the `per-task`/`single-task` runtimes (Cursor/Codex are **unchanged**).

**Why:** the DEV phase was strictly serial even when a feature's tasks touched non-overlapping files. Wave dispatch drains a queue of `N` write-disjoint tasks in `ceil(N/cap)` turns instead of `N`, with no change to the QA gate or the per-task R6 correction loop.

**Three-layer write-safety model (no clobbered files):**

1. **Lock-list serialization** — an inlined Node/TS lock list (`package.json`, lockfiles, `**/index.ts`, `prisma/schema.prisma`, `**/migrations/**`) forces any two lock-touching tasks to serialize even if their declared write-sets look disjoint. Empty/absent declared write-set ⇒ serialized alone.
2. **Worktree isolation** — each wave member runs with `isolation: "worktree"` on a private branch `planr-wt/<T.id>-<short-slug>` (dir `.planr-worktrees/<T.id>`, `node_modules` symlinked from main).
3. **File-scoped merge** — the orchestrator validates the worktree diff against the task's declared Create/Modify list and applies **only** those paths via `git checkout <wt-branch> -- <files>` (never a full `git merge`). Task `.md` status fields and `.run-manifest.jsonl` stay single-writer in main; any undeclared write fails the task into R6.

**Also added:**

- `--max-parallel N` (default `4`; `1` = sequential escape hatch; `≤0`/non-numeric = two-line fatal; `>20` = soft warning). Bound as `$SHIP_MAX_PARALLEL`.
- **Crash recovery** — `commands/ship.md` Step 1.10 reconcile (`git worktree prune` + sweep of dangling `planr-wt/*` branches) plus §2a `in-progress` re-queue bring a crashed run back to a clean, re-runnable state.
- **Determinism** — id-sorted waves; byte-for-byte legacy parity at width 1; cycle precheck fails fast (dispatch nothing) on a mutually-overlapping task set.
- **Shared contract rule 4** (`agents/modes/shared/contract-create-modify-preserve.md`) — the undeclared-write rejection policy, now defined once and cross-referenced (not duplicated) by the three QA agent files.
- **Conformance** — 9 new `--verify-ship` fixtures + assertions in `conformance/runner.mjs`: G1 multi-wave, G2 floor-of-1, G3 arg-validation, G4 sequential-parity, G6 crash-recovery, G7 file-scoped-merge, plus clobber-prevention, undeclared-write, and cyclic-dep fixtures (120 assertions total). Wired into a new CI workflow (`.github/workflows/ci-parallel-dispatch.yml`).

**Proof scope (honest M1 boundary):** the conformance suite proves clobber-prevention end-state and serialization of conflicting tasks via non-overlapping manifest intervals. It does **not** prove wall-clock concurrency (the orchestrator writes the timestamps). Explicit `dependsOn:` task dependencies, an authoritative `execution-plan.json` co-wave proof, and stack-extensible lock lists are deferred to **M2/M3**.

**Files touched (v0.11.0):**

- `procedures/ship-step2-dag-dispatch.md` *(new)* — the wave scheduler (Sections 1–9: input contract, cycle detection, inlined lock list, greedy wave selection, dispatch contract, worktree setup/dep-sharing, file-scoped merge, ship.md integration, determinism).
- `commands/ship.md` — Step 1.10 (worktree reconcile) + Step 2b-multi (wave-dispatch wiring; consumes `$SHIP_MAX_PARALLEL`).
- `procedures/ship-arguments-and-cost-gate.md` — `--max-parallel` parsing/validation → `$SHIP_MAX_PARALLEL`.
- `agents/modes/shared/contract-create-modify-preserve.md` — rule 4 (undeclared-write); `agents/qa-agent.md`, `agents/modes/default/qa.md`, `agents/modes/spec-driven/qa.md` — cross-reference it (DRY).
- `conformance/runner.mjs` + `conformance/fixtures/parallel-dispatch-*` *(9 new fixtures)*.
- `docs/rules.md` (R11 Wave Write-Safety), `docs/pipeline-overview.md` (Parallel Dispatch M1), `docs/protocol/runtime-adapters.md` (Worktree Isolation), `docs/compatibility-matrix.md` (SPEC-013 row); `docs/feat-parallel-dispatch/` *(generated feature docs)*.
- `.github/workflows/ci-parallel-dispatch.yml`, `.env.example` *(new)*.
- `.claude-plugin/plugin.json` — version `0.10.0` → `0.11.0`.

**Migration:** none. The task/spec **schema is unchanged** (M1 derives every serialize edge from file-scope inference + the lock list — no new frontmatter). Existing specs authored by the `planr` CLI dispatch under the new scheduler automatically; pass `--max-parallel 1` to opt back into strictly-sequential dispatch.

**Pairs with (ecosystem alignment):** only `openplanr/marketplace` needs a matching change — bump the `planr-pipeline` `version` pin `0.10.0` → `0.11.0` (after this repo is tagged `v0.11.0`). The **`openplanr` CLI and `openplanr-skills` need no update**: the schema is unchanged, the CLI vendors no pipeline files, and the feature is Claude-Code-only (Cursor/Codex remain per-task sequential, so their generated adapter rules stay accurate).

## [0.10.0] — 2026-05-30

### Changed — Frontier model bump: Opus 4.7 → Opus 4.8 (1M context) for DEV codegen

The DEV-tier codegen agents (`frontend-agent`, `backend-agent`) now ship with `model: claude-opus-4-8[1m]` in their YAML frontmatter. The `[1m]` suffix is Anthropic's selector for the 1M-context deployment of Claude Opus 4.8 (the same syntax as `/model claude-opus-4-8[1m]`). This makes Opus 4.8 with the 1M context window the default frontier for multi-file Tech and UI codegen tasks.

**Why:** Opus 4.8 improves multi-file coordination, framework-convention adherence, and design-token application — exactly the codegen surface the DEV phase exercises. The 1M context lets `backend-agent` keep an entire feature's task chain (US + 2-3 task files + design-spec + schema.json + active stack file + correction-loop history) resident across all three R6 iterations without spilling context.

**What stays the same:**

- **Sonnet 4.6 still owns the analysis tier.** `db-agent`, `designer-agent`, `specification-agent`, `qa-agent`, `devops-agent`, `doc-gen-agent`, and the new `entity-scaffold-agent` (Step 0.2, SPEC-005) continue to use `claude-sonnet-4-6`. The cost split (Opus where reasoning over many files matters; Sonnet where structured output suffices) is unchanged.
- **R3 model-assignment rule is unchanged in spirit** — the Opus tier identifier updated; the assignment table in `docs/rules.md` and `docs/agent-model-map.md` reflects the new string.
- **Tool restrictions, frontmatter `name` / `description` fields, and agent prompts are unchanged.** Manifest-enforced tool boundaries are not affected by the model bump.
- **Cost preview heuristics in `procedures/ship-arguments-and-cost-gate.md`** still reference per-million-token pricing for both classes. If Anthropic's price card for Opus 4.8 differs from 4.7, update that single line at COST ESTIMATE block § B.2.

**Files touched (v0.10.0):**

- `agents/backend-agent.md`, `agents/frontend-agent.md` — `model:` frontmatter updated to `claude-opus-4-8[1m]`.
- `agents/entity-scaffold-agent.md` — internal cross-reference to backend-agent's model updated.
- `.claude/commands/audit.md` — AGENT AUDITOR template's `MODEL:` reference updated.
- `docs/rules.md` R3 — model-tier assignment row updated.
- `docs/agent-model-map.md` — full model-tier table + rationale section updated.
- `docs/pipeline-overview.md`, `docs/protocol/agent-roles.md`, `docs/task-anatomy.md`, `commands/ship.md` — display references updated.
- `procedures/ship-arguments-and-cost-gate.md` — cost-preview model labels updated.
- `README.md` — feature summary, agent table, "Pinned model strings" footnote, and refresh date.
- `AGENTS.md` (Codex adapter), `.cursor/rules/planr-pipeline.mdc`, `.cursor/rules/agents/{backend,specification}-agent.md` — adapter mirrors updated.
- `templates/CLAUDE.md.tpl` — generated-project agent status table updated to `claude-opus-4-8[1m]` for the two DEV agents (so installs render the current model).
- `.claude-plugin/plugin.json` — version bumped from `0.9.1` to `0.10.0`.

**Migration:** none. Existing `/planr-pipeline:plan` and `/planr-pipeline:ship` invocations pick up the new model automatically on first dispatch after install. If you've forked any agent files and pinned `claude-opus-4-7` manually, swap to `claude-opus-4-8[1m]`.

**Pairs with (ecosystem alignment):** parallel updates required in the `openplanr` CLI (its agile-mode model-tier rendering), `openplanr-skills` (skill body templates that reference the Opus tier), and `openplanr/marketplace` (the marketplace.json pin for this plugin). Those repos are out-of-tree for this changelog entry but the model identifier needs to match for consistent docs across the ecosystem.

## [0.9.1] — 2026-05-11

### Fixed — Procedure files exposed as slash commands

`commands/procedures/` moved to `procedures/` at the plugin root. The Claude Code plugin loader registers every `.md` under `commands/` as a slash command — so 19 internal procedure files (mode-detection, memory-read, strategy-*, etc.) were polluting the user's autocomplete menu alongside the 3 real commands (`plan`, `ship`, `status`).

Users now see exactly 3 commands. Internal procedures are still readable by the orchestrator via `${CLAUDE_PLUGIN_ROOT}/procedures/` — no behavioral change.

#### Files touched

- 19 procedure files moved from `commands/procedures/` → `procedures/`
- All path references updated in `commands/plan.md`, `commands/ship.md`, `commands/status.md`, `docs/protocol/runtime-adapters.md`, and 7 procedure files that cross-reference each other

## [0.9.0] — 2026-05-11

### Added — Project memory, task rationale, clarification loop, R10

See [v0.9.0 release notes](https://github.com/openplanr/planr-pipeline/releases/tag/v0.9.0).

## [0.8.0] — 2026-05-03

### Changed — Mode isolation refactor

Dual-mode prompt content has been extracted from each agent prompt body into per-mode files under `agents/modes/`. Each entry file at `agents/<role>-agent.md` is now a thin loader (≤60 lines) that preserves frontmatter (`name`, `description`, `tools`, `model`) verbatim and adds a `Read` directive listing the mode-specific files the agent should load before executing.

**What stays the same:**

- **Both modes remain first-class user surfaces.** Default mode is the lightweight solo-dev fast-feedback path; spec-driven mode is the formal team / PO-handoff path. Neither is a fallback for the other.
- The security boundary at the `tools:` frontmatter is unchanged — manifest-enforced tool restrictions on Claude Code, advisory tool restrictions on Cursor and Codex, all carried verbatim from the previous entry-file frontmatter.
- The protocol artifact contract is unchanged — SPEC, US, and Task frontmatter still conforms to v1.0.0 schema; the `.pipeline-shipped` marker is unchanged.
- Existing user invocations of `/planr-pipeline:plan` and `/planr-pipeline:ship` continue to work in either mode with no observable behaviour change.

**Token cost:** approximately 30% per-invocation reduction. Only the active mode's content loads — the entry file (small), the matched per-mode file, and any shared topics it references. The inactive mode's prompt body is not read into the agent's context.

**New layout reference:** see the "Mode isolation (introduced in v0.8.0)" section in `docs/protocol/runtime-adapters.md` for the canonical file structure and adapter mirroring guidance.

**Pairs with:** SPEC-001 (Schema Discipline v1.0.0) — shipped concurrently in v0.8.0.

#### Files touched (mode isolation)

- 7 agent entry files rewritten as thin loaders (`agents/{specification,designer,frontend,backend,qa,devops,doc-gen}-agent.md`). `agents/db-agent.md` is unchanged — it has no dual-mode content.
- 14 new per-mode files at `agents/modes/{spec-driven,default}/<role>.md`.
- 3 new shared files at `agents/modes/shared/{contract-create-modify-preserve.md, correction-loop-frontend.md, correction-loop-backend.md}`.
- New `procedures/mode-detection.md` shared between `/plan` and `/ship`.
- Updated `commands/plan.md` and `commands/ship.md` to load the shared `mode-detection` procedure.
- New `conformance/fixtures/default-mode/` fixture plus updated `conformance/runner.mjs` that auto-detects mode from fixture layout.
- Harmonized `templates/spec.md.tpl` frontmatter to v1.0.0 schema.

### Changed — Agent prompt slim-down (SPEC-004)

**`docs/rules.md` § R6** is the only normative home for the DEV correction loop (command order, three passes, dual-mode error-report paths, pointer to future `T-<id>-error-report.md`). Agent prompts and `docs/pipeline-overview.md` link to R6 instead of duplicating multi-step loop prose. `agents/specification-agent.md` defers decomposition policy to **R2/R4/G1** and artifact shape to **`schemas/v1.0.0/{story,task}.schema.json`**. `templates/error-report.md` delegates pass semantics to R6. **`agents/modes/shared/correction-loop-*.md`** and per-mode **frontend/backend** tails were rewritten to reference R6 without `Iteration 1/2/3` blocks.

#### Files touched (SPEC-004)

- `docs/rules.md`, `docs/pipeline-overview.md`, `templates/error-report.md`
- `agents/specification-agent.md`, `agents/frontend-agent.md`, `agents/backend-agent.md`
- `agents/modes/shared/correction-loop-frontend.md`, `correction-loop-backend.md`
- `agents/modes/{spec-driven,default}/{frontend,backend}.md`

### Changed — Backend agent split (SPEC-005)

**`entity-scaffold-agent`** (Sonnet 4.6) owns optional **Step 0.2** manual ORM scaffold from `output/db/schema.json` → `output/src/`. **`backend-agent`** (Opus 4.7) is **DEV-only** (Step 3 Tech tasks). **`docs/rules.md`** R3 and protocol docs list both; **`commands/plan.md`** documents Step 0.2 dispatch without changing the default `/plan` Step 2 chain.

#### Files touched (SPEC-005)

- **`agents/entity-scaffold-agent.md`** — Sonnet 4.6, Step 0.2 manual scaffold only (`output/src/`).
- **`agents/backend-agent.md`** + **`agents/modes/{spec-driven,default}/backend.md`** — DEV-only (Step 3 Tech tasks); cross-link to entity-scaffold for 0.2.
- **`commands/plan.md`** — optional Step 0.2 → **entity-scaffold-agent**.
- **`docs/rules.md`** R3, **`docs/agent-model-map.md`**, **`docs/pipeline-overview.md`**, **`docs/protocol/agent-roles.md`**, **`README.md`**, **`agents/db-agent.md`** footer chain, **`.cursor/rules/planr-pipeline.mdc`**, **`.cursor/rules/agents/backend-agent.md`**, new **`.cursor/rules/agents/entity-scaffold-agent.md`**, **`.claude-plugin/plugin.json`**.

### Changed — Split `commands/plan.md` into procedures (SPEC-003)

`commands/plan.md` is a thin orchestrator (≤100 lines plus the immutable five-strategy matrix table bound to orchestration). PO Phase sequencing lives in `${CLAUDE_PLUGIN_ROOT}/procedures/plan-step0-preflight.md`, `plan-step1-mode-and-spec.md`, and `plan-steps-2-through-completion.md`, alongside the existing `strategy-*.md`, `stage-design-assets.md`, and `restore-design-assets.md` procedures. Behaviour is intentionally unchanged versus the inlined v0.7.3 prose; conformance remains the state verifier for PLAN+SHIP workflows.

Project root `input/tech/stack.md` now declares `schemaVersion: "1.0.0"` so schema validation exits clean.

#### Files touched (plan split / SPEC-003)

- Thin `commands/plan.md` plus new `procedures/plan-step0-preflight.md`, `plan-step1-mode-and-spec.md`, `plan-steps-2-through-completion.md`.
- Existing `strategy-*.md`, `stage-design-assets.md`, `restore-design-assets.md` procedure files finalized as authoritative strategy bodies extricated from `/plan`.

### Added — Run manifest + per-task error reports (SPEC-008)

`/planr-pipeline:ship` now appends a JSONL audit trail to `<SPEC_DIR>/.run-manifest.jsonl` (spec-driven) or `output/feats/feat-{slug}/.run-manifest.jsonl` (default). One record per orchestration boundary — `ship.bootstrap`, `ship.phase1`, `ship.task:T-NNN`, `qa-gate`, `devops-bundle`, `doc-gen-bundle`, `snapshot`, `marker-write` — with `started_at`, `ended_at`, `files_written`, `files_modified`, `exit_status`, `error_summary`, optional `cost_hint`. Manifest validates against `schemas/v1.0.0/run-manifest.schema.json` (additionalProperties: false, ISO-8601 timestamps).

Per-task R6 failures now write to `<SPEC_DIR>/tasks/T-NNN-error-report.md` (matching the YAML `id` field) — never the legacy singleton `tasks/error-report.md`. `qa-agent` reads per-task reports by ID; `templates/error-report.md` documents the convention as canonical.

`/planr-pipeline:status` reads the manifest when present and surfaces per-stage timing + cost cues. The manifest is git-ignored by default (`*.run-manifest.jsonl` in `.gitignore`).

#### Files touched (SPEC-008)

- `commands/ship.md` — Step 1.6 binds manifest path; emission contract documented.
- `schemas/v1.0.0/run-manifest.schema.json` — JSON Schema draft 2020-12.
- `agents/{frontend,backend,qa}-agent.md` + `templates/error-report.md` — per-task error filename convention.
- `commands/plan.md` (status command) — manifest read + timing surface.
- `.gitignore` — `*.run-manifest.jsonl`.

### Added — Task status state machine + cross-runtime resume

T-task frontmatter now carries a `status` field with enum `pending | in-progress | done | blocked` (validated by `schemas/v1.0.0/task.schema.json`). `/ship` Step 2 reads each task's status on entry, partitions the queue, and writes status updates inline as the pipeline progresses:

- `done` → skip (already shipped)
- `pending` → enqueue (fresh)
- `in-progress` → enqueue + recover (prior run crashed mid-task)
- `blocked` → enqueue + retry (prior R6 wrote `T-NNN-error-report.md`; new attempt re-reads it)

Before dispatch: status flips to `in-progress` + `updated:` bumped. On success: `done`. On R6 failure: `blocked` with companion error report.

This is the foundation for **resume semantics across invocations, sessions, machines, and runtimes**: re-running `/ship` on the same spec naturally picks up where the prior run left off — the source of truth is the task file frontmatter, not the orchestrator's memory.

### Added — Runtime adapter detection + per-task dispatch mode (`DISPATCH_MODE`)

`/ship` Step 1.7 binds `RUNTIME` from the environment:

- `claude-code` — `${CLAUDE_PLUGIN_ROOT}` resolves
- `cursor` — `.cursor/rules/planr-pipeline.mdc` exists at project root
- `codex` — `AGENTS.md` at root contains `## Planr Pipeline Orchestration`
- `unknown` — none of the above

`/ship` Step 1.8 selects `DISPATCH_MODE` accordingly:

| Runtime | Default `DISPATCH_MODE` |
|---|---|
| `claude-code` | `multi-task` (manifest-isolated subagents per task — no cumulative-context bias) |
| `cursor` / `codex` | `per-task` (one task per invocation; the Composer/persona session can't safely isolate per-task context across many tasks) |

In `per-task` mode, `/ship` dispatches one task (oldest `pending`, otherwise oldest `blocked`), closes its status to `done` or `blocked`, and prints:

```
⏸ Task T-NNN dispatched (success | blocked).
  Remaining: N task(s) {pending: A, blocked: B}.
  Run /planr-pipeline:ship {slug} again to continue.
```

The user re-invokes per task. The status field on each T-task naturally encodes "where to continue" without any state outside the spec directory.

**Override:** `--all-tasks` forces `multi-task` regardless of runtime (advanced — only when the runtime supports isolated subagents).

**Why this fix exists:** v0.7.x users on Cursor reported `/ship` producing a status rollup instead of generating code on partially-shipped specs. Root cause: Cursor's Composer is one continuous session — without per-task fresh invocation, prior tasks' context biased the model toward "this looks already shipped." The runtime-aware default is the architectural cure.

#### Files touched (status + dispatch)

- `commands/ship.md` — new Steps 1.7 (`RUNTIME`), 1.8 (`DISPATCH_MODE`), restructured Step 2 (status-aware queue + dispatch loop + status state machine).
- `agents/{frontend,backend}-agent.md` — task isolation contract pushes back on cumulative-context bias ("you see ONE task spec, do not write status rollups, generate code not commentary").
- `docs/compatibility-matrix.md` — new capability rows + dispatch-mode caveat section.

### Migration

None. No user action required. Existing projects continue to work in whichever mode they were using.

T-task files written by older specification-agent runs that lack the `status` field will be treated as `pending` on first read in v0.8.0. The pipeline will not retroactively rewrite them — author your migration via `planr task status set <T-NNN> <state>` if you want explicit state, or just let `/ship` write the field on next dispatch.

### Pairs with

- `openplanr` (planr CLI) v1.5.2 — unchanged
- `openplanr-skills` v1.4.0 — unchanged
- `marketplace` pin — bumped to v0.8.0 in a follow-on PR

## [0.7.3] — 2026-05-02

### Fixed — Pipeline cannot silently abandon mid-execution

A real greenfield smoke test on v0.7.2 exposed three classes of bug:

1. **Mid-task abandonment.** After the scaffolder ran (and surfaced an asset-folder conflict), the pipeline silently exited without continuing to bootstrap, spec authoring, or subagent dispatch. The user was left with a Next.js project but no `.planr/`, no spec, no PO Phase agents fired.
2. **Pre-existing design assets blocking the scaffolder.** A user-staged `Designs/` folder in the project root caused `create-next-app .` to refuse the directory.
3. **Silent path-expansion fallback.** `~/Designs/foo.png` from BRIEF, when not found at `$HOME`, fell back to project-local `Designs/` — which is what created the scaffolder block in the first place.

### Changed — Orchestration Contract + per-phase verification gates

The command now opens with a mandatory **Orchestration Contract** that names exactly four phases (A: Pre-flight, B: Mode + spec body, C: Subagent dispatch, D: R1 stop) and enforces:

- **TodoWrite is mandatory** at the start of execution. Phase progress is tracked as 4 todo items; each is checked complete only after on-disk verification.
- **You are NOT done when a Bash command succeeds.** Bash success is a step result, not a phase result. The model is explicitly instructed to return to the strategy and continue with the next sub-step.
- **Per-phase verification gates** between Step 0 → Step 1, Step 1 → Step 2, Step 2 → Step 3. Each gate enumerates required on-disk outputs.
- **A Completion Contract** at Step 3 with bootstrap / spec / decomposition / subagent-dispatch / stash-cleanup checkboxes. The model cannot print success unless every checkbox passes.

### Added — Designed asset stash (`STAGE_DESIGN_ASSETS` / `RESTORE_DESIGN_ASSETS`)

`SCAFFOLD_NODE` now has an explicit pair of common procedures (Steps 0.9 and 0.10) that:

- Detect known design-asset patterns at the project root (`Designs/`, `design/`, `mockups/`, `assets/`, `wireframes/`, top-level `*.png|jpg|jpeg|svg|gif|webp`)
- Move them to `/tmp/planr-pipeline-stash/<slug>-<unix-ts>/` before the scaffolder runs
- Copy them into `<SPEC_DIR>/design/` after Step 1 creates the spec design folder
- Delete the stash dir after restore-and-verify

If the project root contains files outside the recognized patterns, the strategy aborts with a clear message asking the user to clean the directory. The pipeline does NOT improvise around unknown files — and the `/tmp` stash is no longer an emergent recovery, it's a designed step the user can audit.

On scaffolder failure between stage and restore, the recovery flow moves the stash back to its original location for clean rollback (no half-state).

### Changed — Path expansion is fail-fast, not silent-fallback

When a path from BRIEF (e.g., `~/Designs/inbox.png`) doesn't resolve to an existing file after `$HOME` expansion, the command now logs a clear warning and continues — it does NOT silently fall back to a project-local path. Silent fallback is what created the scaffolder-block bug; loud warning is product-grade.

### Added — `$ARGUMENTS` sanitization (Step 0.0)

Defensive check before any other processing:

- `$ARGUMENTS` exceeding 5,000 chars → abort (prior conversation likely got pasted in)
- `$ARGUMENTS` containing literal `/planr-pipeline:` → abort (nested invocation paste)
- `$ARGUMENTS` empty → abort with usage hint

These cost nothing on normal invocations and prevent the "wall of nested narrative" rendering observed when a user pasted prior conversation content into the slash command.

### Migration

None. v0.7.0 / v0.7.1 / v0.7.2 invocations behave identically — the new contract + gates are additive checks the model runs internally. Existing planr projects (with `.planr/` already present) hit the `CONTINUE` strategy and skip Step 0 entirely.

### Pairs with

- `openplanr` (planr CLI) v1.5.2 — unchanged
- `openplanr-skills` v1.4.0 — unchanged
- `marketplace` pin — bumped to v0.7.3 in a follow-on PR

## [0.7.2] — 2026-05-01

### Changed — Step 0 redesigned as a state machine

`commands/plan.md` Step 0 is rewritten from an imperative six-substep sequence (v0.7.1) into a state machine. Detect once, pick exactly one strategy from a five-row decision matrix, execute that strategy as a clean linear sequence.

**Why:** v0.7.1's imperative ordering bootstrapped `.planr/` and `input/tech/` *before* asking the user "scaffold first?". On consent, `npx create-next-app .` then refused to run because the directory was no longer empty. The orchestrator was observed to recover by improvising a `mv to /tmp` stash on a real greenfield run — clever, but bad UX (scary, fragile). The plugin should never put the model in a position where it has to improvise around a contradiction.

**The five strategies:**

| `HAS_PLANR` | `HAS_PACKAGE_JSON` | `BRIEF_STACK` | Strategy |
|---|---|---|---|
| ✅ | any | any | `CONTINUE` — skip Step 0, go to Step 1 |
| ❌ | ✅ | any | `BOOTSTRAP_ONLY` — write `.planr/` on top of existing project |
| ❌ | ❌ | `node` | `SCAFFOLD_NODE` — identify framework from BRIEF, run its canonical scaffolder, then bootstrap `.planr/` on top |
| ❌ | ❌ | `non-node` | `ASK_MANUAL` — clear instructions to scaffold + re-run |
| ❌ | ❌ | `none` | `ASK_STACK` — clear instructions to declare a stack |

`SCAFFOLD_NODE` is **framework-agnostic within the Node ecosystem.** It supports Next.js, NestJS, Vite (React/Vue/Svelte/Solid/Lit), Nuxt, Astro, Remix, SvelteKit, Hono, SolidStart, Fastify, Express, and any other Node framework the model identifies from BRIEF. The scaffolder command isn't hardcoded — the strategy documents the supported set + common defaults (TypeScript, no-git, npm), and the model picks the right canonical CLI for the framework BRIEF declares.

### Removed

- The "scaffold first?" consent prompt. When `BRIEF` declares a Node stack and the directory is empty, the intent is unambiguous; the system acts on it. Press Esc to abort during the announce phase.
- The `/tmp` stash improvisation path. Structurally impossible now — `create-next-app .` runs first in an empty dir, before any planr files are written.

### Added

- Common procedures `WRITE_PLANR_DIRS` and `AUTHOR_STACK_FROM_BRIEF` factored out as their own subsections, reused by `BOOTSTRAP_ONLY` and `SCAFFOLD_NODE`. Clean code, no duplication.
- Explicit `BRIEF_STACK` keyword classification table (Node / non-Node / none). Documented and easy to extend in a future patch.

### Migration

None. v0.7.1 invocations continue to work — the state machine subsumes the same behaviors with cleaner ordering. Existing planr projects (with `.planr/config.json` already written) hit `CONTINUE` and skip Step 0 entirely, identical to v0.7.0/v0.7.1's CONTINUE path.

### Pairs with

- `openplanr` (planr CLI) v1.5.2 — unchanged
- `openplanr-skills` v1.4.0 — unchanged
- `marketplace` pin — bumped to v0.7.2 in a follow-on PR

## [0.7.1] — 2026-05-01

### Added — Greenfield bootstrap, brief interpretation, plan-mode awareness, path expansion

`/planr-pipeline:plan` now works on greenfield directories with a single natural-language brief in `$ARGUMENTS`. Four improvements, all in a new **Step 0 — Pre-flight** block (runs before mode detection + input validation):

#### 0a — Brief interpretation

`$ARGUMENTS` accepts two shapes:

1. Slug only: `support-inbox`
2. Slug + brief: `support-inbox\n\nAI-augmented customer support inbox.\nTickets auto-classified by Claude (budget cap + retry).\nStack: Next.js + Prisma + Postgres + Redis.\nMockups: ~/Designs/inbox-list.png`

When a brief is present, the auto-scaffolded SPEC body is populated from the brief content (substantive Context, Functional Requirements, Business Rules, Acceptance Criteria) instead of leaving template placeholder TODOs. The pipeline then continues straight through to subagent dispatch — no second invocation needed.

#### 0b — Path expansion (universal)

`~/foo` and `~user/foo` are expanded to absolute paths via `$HOME`. Bare relative paths resolve against the project root (working directory), not `${CLAUDE_PLUGIN_ROOT}`. Fallback to unexpanded form if expansion misses. Applied in:

- `commands/plan.md` Step 0b
- `agents/designer-agent.md` PNG resolution (now also reads `<SPEC_DIR>/design/*.png` as a first-class source)

Closes the `~/Designs/` path resolution issue users hit on greenfield projects.

#### 0c — Plan Mode awareness

When the user's Claude Code session is in **Plan Mode** (read-only research mode), the pipeline writes a markdown plan describing what it WOULD do — without bootstrapping directories, scaffolding the spec, or dispatching subagents. Ends with: *"Plan mode is active. Exit Plan Mode and re-run to execute."*

#### 0d — Greenfield directory bootstrap

When `.planr/config.json` is missing, the pipeline writes a minimal config (deriving `projectName` from `package.json#name` or the directory basename) and creates `.planr/specs/` + `input/tech/` directories. No more "no `.planr/`, no DB" failures on first run.

#### 0e — Greenfield Node project ask (CONDITIONAL)

When `package.json` is missing AND the brief implies a Node-based stack, the pipeline **asks the user explicitly** before scaffolding:

> ⚠ Greenfield directory detected. Reply "scaffold first" to bootstrap the project + dependencies, OR run create-next-app yourself and re-run.

On `scaffold first`, the pipeline runs `create-next-app`, `npm install` for declared deps, and `prisma init` — then continues to PO Phase. No surprise scaffolds without consent.

#### 0f — Stack inference from brief

When `input/tech/stack.md` is missing AND the brief mentions stack components (Next.js, Prisma, Postgres, Redis, Anthropic SDK, Vitest, etc.), the pipeline auto-authors `stack.md` from the template populated with the brief's hints. Falls back to existing self-heal (template + abort) when the brief is empty or stack-less.

### Migration

None. Existing v0.7.0 invocations (slug-only `$ARGUMENTS`, pre-existing `.planr/`) work identically. The new behaviors only fire on missing inputs or natural-language briefs.

### Pairs with

- `openplanr` (planr CLI) v1.5.1+ — unchanged
- `openplanr-skills` v1.4.0 — unchanged
- `marketplace` pin — no update needed (uses tag, not specific commit)

## [0.7.0] — 2026-04-30

### Changed — Plugin renamed to `planr-pipeline`

Plugin name: `openplanr-pipeline` → `planr-pipeline`. Slash commands: `/openplanr-pipeline:plan` → `/planr-pipeline:plan` (same for `:ship`). GitHub repo: `openplanr/openplanr-pipeline` → `openplanr/planr-pipeline` (auto-redirected by GitHub).

### Why

Brand convergence on `planr` (the CLI binary). The `openplanr-` prefix was a vestige of an earlier naming era and created cognitive friction for users typing slash commands daily — your CLI is `planr`, your slash commands now match.

### Migration

Install via:

```
/plugin install planr-pipeline@openplanr
```

The old install command (`/plugin install openplanr-pipeline@openplanr`) continues to resolve via the v0.6.1 deprecation stub which prints a one-line redirect message to the new plugin.

The plugin's behaviour is **byte-for-byte identical** to v0.6.0. Only the name changed.

### Pairs with

- `openplanr` (planr CLI) v1.5.1 — generated rule filenames + slash command references updated
- `openplanr-skills` v1.4.0 — SKILL.md routing tree aligned with the new plugin name
- `marketplace` — pin updated to v0.7.0

## [0.6.0] — 2026-04-29

### Added — OpenPlanr Protocol v1.0.0 + cross-runtime parity

The pipeline plugin is now formally **one of three runtime adapters** to the OpenPlanr Protocol. The protocol is the contract; runtimes are adapters.

**New protocol docs at `docs/protocol/`:**

- `README.md` — protocol overview, version, and the runtime-as-adapter principle
- `spec-artifacts.md` — canonical schema for SPEC, US, Task, design-spec, error-report, qa-report, `.pipeline-shipped` marker
- `agent-roles.md` — 8 named role contracts (inputs, outputs, tool guardrails, model tier)
- `commands.md` — PLAN and SHIP as runtime-agnostic command contracts (R1 normative)
- `runtime-adapters.md` — per-adapter specs for Claude Code (canonical), Cursor, Codex

**New compatibility matrix at `docs/compatibility-matrix.md`** — full per-capability parity table, including caveats around tool restrictions, Stop hook absence on Cursor/Codex, and Cursor subagent dispatch versioning.

**New `runtime` field in the `.pipeline-shipped` marker** identifies which runtime executed (`claude-code`, `cursor`, or `codex`).

### How to use it

The plugin itself doesn't change behaviour — `/openplanr-pipeline:plan` and `/openplanr-pipeline:ship` work exactly as in v0.5.0. What's new is that other runtimes can now run the same pipeline:

```bash
# Generate Cursor pipeline rules
planr rules generate --target cursor --scope pipeline

# Generate Codex AGENTS.md pipeline section
planr rules generate --target codex --scope pipeline
```

(Requires planr CLI v1.5.0+.)

### Files updated

- `docs/protocol/{README,spec-artifacts,agent-roles,commands,runtime-adapters}.md` (new)
- `docs/compatibility-matrix.md` (new)
- `.claude-plugin/plugin.json` — version 0.5.0 → 0.6.0

### Migration

No action required. The plugin's behaviour is unchanged. The new docs are reference material for users adopting Cursor or Codex alongside Claude Code.

### Pairs with

- `OpenPlanr` (planr CLI) v1.5.0 — `planr rules generate --scope pipeline` ships the Cursor + Codex adapter rules
- `openplanr-skills` v1.3.0 — SKILL.md routing tree extended to multi-runtime

## [0.5.0] — 2026-04-28

### Changed — Consolidated under `/plan` + `/ship`

The plugin's user-facing surface is now exactly two slash commands. Auxiliary skills (`init`, `snapshot`, `spec`, `review`, `stack`) have been removed; their value is delivered inline:

- **Spec scaffolding** runs inside `/openplanr-pipeline:plan` (auto-scaffolds `.planr/specs/SPEC-NNN-{slug}/` when missing).
- **CLAUDE.md snapshot** runs inside `/openplanr-pipeline:ship` Step 5.
- **Spec authoring** is owned by the planr CLI (`planr spec create + shape`) for spec-driven mode, or by direct edits to the placeholder body the pipeline scaffolds.
- **Review** is direct inspection of `.planr/specs/SPEC-NNN-{slug}/{stories,tasks}/*.md` — no command needed.
- **Stack files** live at `${CLAUDE_PLUGIN_ROOT}/stacks/` and `.claude/stacks/` — copy a default to your project to override.

### Why

Two-command surface eliminates namespace collisions with Claude Code built-ins (`/init`, `/review`) and removes redundancy with the planr CLI's spec authoring commands. Cleaner mental model: install the plugin, run `/plan`, run `/ship`.

### Files updated

- Removed `skills/{init,snapshot,spec,review,stack}/` directories
- `commands/plan.md`, `commands/ship.md` — references to the removed skills replaced with inline behaviour or direct file edits
- `templates/CLAUDE.md.tpl` — points to `/ship` for refresh
- `hooks/hooks.json` — Stop hook reminder updated
- `docs/{rules,spec-anatomy,task-anatomy,us-anatomy,pipeline-overview}.md` — references updated
- `stacks/{frontend,backend,database,devops}/*.md` — header notes point to copy-to-project pattern
- `README.md` — install + walkthrough rewritten around the two commands
- `.claude-plugin/plugin.json` — version 0.4.0 → 0.5.0

### Migration

No action required for new installs.

For projects that previously ran the deleted skills:

| Old | Replacement |
|---|---|
| `/openplanr-pipeline:init {name}` | `/openplanr-pipeline:plan {name}` (auto-scaffolds spec shell) |
| `/openplanr-pipeline:snapshot` | Runs automatically at end of `/openplanr-pipeline:ship` |
| `/openplanr-pipeline:spec {name}` | `planr spec create + shape` (planr CLI) — or fill in the auto-scaffolded body manually |
| `/openplanr-pipeline:review {name}` | Open `.planr/specs/SPEC-NNN-{slug}/{stories,tasks}/*.md` directly |
| `/openplanr-pipeline:stack {category}` | Copy `${CLAUDE_PLUGIN_ROOT}/stacks/{category}/*.md` to `.claude/stacks/{category}/` and edit |

## [0.4.0] — 2026-04-27

### Added — Self-sufficient spec scaffolding

`/openplanr-pipeline:plan {slug}` now scaffolds its own `.planr/specs/SPEC-NNN-{slug}/` directory when missing. The pipeline plugin is a complete standalone Claude Code plugin — install from the marketplace, ship features end-to-end without external dependencies.

```
# First run — scaffolds the spec shell if missing, stops for editing
/openplanr-pipeline:plan auth

# (user fills in the spec body)

# Second run — decomposes with designer + specification agents
/openplanr-pipeline:plan auth

# Ship
/openplanr-pipeline:ship auth
```

planr CLI remains the canonical surface for agile mode, quick tasks, multi-spec management (`list`, `status`, `sync`, `destroy`), and bare-CLI workflows. Both products share the v1.0.0 spec schema verbatim — specs scaffolded by the pipeline can be managed by planr CLI and vice versa.

### Added — `.pipeline-shipped` execution marker

`/openplanr-pipeline:ship` writes a YAML marker file at the end of every run, recording shipped_at, pipeline version, mode, tasks executed, QA status, and which agents were invoked.

- **Default mode:** `output/feats/feat-{name}/.pipeline-shipped`
- **Spec-driven mode:** `.planr/specs/SPEC-NNN-{slug}/.pipeline-shipped`

### Files updated

- `commands/plan.md` — auto-scaffolding logic in Step 1b
- `commands/ship.md` — marker write step in Step 5.5
- `templates/spec-driven.md.tpl` (new) — minimal v1.0.0 spec template
- `.claude-plugin/plugin.json`

### Migration

No action required. Existing `.planr/specs/` directories continue to work; the pipeline now scaffolds new ones on demand.

## [0.3.1] — 2026-04-26

### Fixed — Self-healing in spec-driven mode

When a project enters spec-driven mode via planr CLI (`planr spec init` + `planr spec create`), `.planr/specs/` is created but `input/tech/stack.md` is NOT (planr doesn't own that file). Previously, running `/openplanr-pipeline:plan {slug}` against this state aborted with "input/tech/stack.md not found", forcing the user to switch tools and run `/openplanr-pipeline:init` just to get one file.

In v0.3.1, when spec mode is active AND `input/tech/stack.md` is missing, the pipeline:

1. Copies `${CLAUDE_PLUGIN_ROOT}/templates/stack.md.tpl` to `input/tech/stack.md`
2. Prints a clear "edit and re-run" message
3. Aborts gracefully — no subagent is invoked, no source code is touched

Same self-heal behavior applies to `/openplanr-pipeline:ship` (which is even more critical since the DEV phase needs `BuildCommand`/`TestCommand` from stack.md).

**Default mode is unchanged.** Missing `stack.md` in default mode still aborts with the existing "Run `/openplanr-pipeline:init`" guidance — because there, missing stack typically means missing the entire scaffolding and `/init` is the right answer.

### Why

Coordination gap surfaced by real-world testing: planr authors specs, pipeline executes them, but neither side bootstrapped the file the pipeline requires from the user. v0.3.1 closes this gap with friendly self-heal rather than hard failure.

### Files updated

- `commands/plan.md` — Self-healing block added under Step 1b spec-mode requirements
- `commands/ship.md` — Same
- `.claude-plugin/plugin.json` — version 0.3.0 → 0.3.1

### Migration

No action required. v0.3.1 is a strict superset of v0.3.0 behavior.

## [0.3.0] — 2026-04-25

### Added — Bridge to planr spec-driven mode

The pipeline now reads `.planr/specs/SPEC-NNN-{slug}/` directly when planr's spec-driven mode is active in the project. No conversion adapter, no copy step — both products share one artifact schema.

**Detection:** If `.planr/config.json` exists AND `idPrefix.spec` is set, the orchestrator commands (`/plan`, `/ship`) switch to spec-driven mode. Otherwise they fall through to the default `output/feats/feat-{name}/` layout.

**Path mapping (default mode → spec-driven mode):**

| Concept | Default | Spec-driven |
|---|---|---|
| Feature root | `output/feats/feat-{name}/` | `.planr/specs/SPEC-NNN-{slug}/` |
| US files | `output/feats/.../us-{N}/us-{N}.md` | `<SPEC_DIR>/stories/US-NNN-{slug}.md` |
| Task files | `output/feats/.../tasks/task-{M}.md` | `<SPEC_DIR>/tasks/T-NNN-{slug}.md` |
| Design spec | `output/feats/.../design-spec.md` | `<SPEC_DIR>/design/design-spec.md` |
| Error report | `output/feats/.../tasks/error-report.md` | `<SPEC_DIR>/tasks/error-report.md` |
| QA report | `output/feats/.../qa-report.md` | `<SPEC_DIR>/qa-report.md` |

In spec-driven mode, US-NNN and T-NNN IDs are scoped to their parent SPEC (not project-globally unique). Two specs can each have their own US-001.

**Optimization:** if `<SPEC_DIR>/stories/` is non-empty (the user already ran `planr spec decompose`), `/plan` skips the specification-agent step and treats the existing decomposition as authoritative.

### Files updated

- `commands/plan.md`, `commands/ship.md` — Mode-detection block + conditional path resolution
- `agents/specification-agent.md`, `designer-agent.md`, `frontend-agent.md`, `backend-agent.md`, `qa-agent.md`, `doc-gen-agent.md` — "Path Resolution" section explaining dual-mode behavior
- `agents/db-agent.md`, `devops-agent.md` — UNCHANGED (mode-agnostic by nature)
- `templates/error-report.md` — Header documents both possible "Lives at" paths
- `README.md` — "Bridge to planr spec-driven mode" subsection added
- `.claude-plugin/plugin.json` — version 0.2.0 → 0.3.0

### Migration

**No change required** for existing projects using the default `output/feats/` layout. Detection is conservative: spec mode activates ONLY when `.planr/config.json` exists with `idPrefix.spec` set.

To opt into spec-driven mode:
1. Install planr CLI: `npm i -g openplanr` (or `npx openplanr` ad hoc)
2. In your project: `planr spec init` then `planr spec create "<title>" --slug <slug>`
3. (Optional) `planr spec shape <SPEC-id>` for guided authoring
4. (Optional) `planr spec decompose <SPEC-id>` for AI-driven US + Task generation
5. From Claude Code: `/openplanr-pipeline:plan {slug}` — pipeline picks up `.planr/specs/SPEC-NNN-{slug}/` automatically

### Why this matters

Without this bridge, planr's spec-driven mode would require a conversion step before invoking the pipeline (translate `.planr/specs/` into `output/feats/`). Sharing the schema eliminates that drift permanently — planr is the authoring surface, openplanr-pipeline is the executor, both speak the same contract.

See https://github.com/openplanr/OpenPlanr/blob/main/docs/proposals/spec-driven-mode.md for the full design.

## [0.2.0] — 2026-04-25

### ⚠️ Breaking changes — slash command rename

All slash commands were renamed to single-verb form for ergonomics. The old names no longer exist. Per pre-1.0 semver, this minor bump signals a breaking change. Update any docs or scripts referencing the old names.

| v0.1.x (removed) | v0.2.0 (new) |
|---|---|
| `/openplanr-pipeline:po-phase` | `/openplanr-pipeline:plan` |
| `/openplanr-pipeline:dev-phase` | `/openplanr-pipeline:ship` |
| `/openplanr-pipeline:shape-spec` | `/openplanr-pipeline:spec` |
| `/openplanr-pipeline:discover-stack` | `/openplanr-pipeline:stack` |
| `/openplanr-pipeline:review-tasks` | `/openplanr-pipeline:review` |

Unchanged: `/openplanr-pipeline:init`, `/openplanr-pipeline:snapshot`.

### Why

The new names compose into a clean three-verb narrative — **plan, review, ship** — that reads naturally with the plugin namespace. They also drop the redundant `-phase` and `-spec`/`-stack`/`-tasks` suffixes that were carrying no information once the namespace prefix was applied.

### Migration

If you ran `/openplanr-pipeline:init` on v0.1.x, no change is needed in your project — the `input/`, `output/`, `Docs/` structure and seeded files are unchanged. Just use the new slash command names going forward.

### Other changes
- Skill directory layout follows the new names: `skills/spec/`, `skills/stack/`, `skills/review/` (was `shape-spec/`, `discover-stack/`, `review-tasks/`).
- Subagent names (`db-agent`, `specification-agent`, etc.) are unchanged — they're internal references, never typed by users.
- Stop hook message simplified: `[openplanr-pipeline] DEV phase finished` instead of redundant `/openplanr-pipeline:ship finished`.
- Cleaned up several legacy regex artifacts in agent prompts (`${CLAUDE_PLUGIN_ROOT}/stacks/ (or .claude/stacks/...)` collapsed to `${CLAUDE_PLUGIN_ROOT}/stacks/` with cleaner override semantics described once).

## [0.1.2] — 2026-04-25

### Fixed
- `templates/CLAUDE.md.tpl` was the planr CLI's auto-generated agile-planning preamble (accidentally inherited from the source repo). Replaced with a proper pipeline-framework snapshot template covering Project Identity, Phase Status, Feature Registry, Active Agents (all 8), Build Log, Known Issues, Stack Summary. Existing project `CLAUDE.md` files are NOT touched on upgrade — `/init` is idempotent and only seeds when missing.

## [0.1.1] — 2026-04-25

### Fixed
- `plugin.json` `repository` field reverted to plain string (Claude Code plugin schema validator rejects the `{type, url}` object shape that the npm/package.json convention uses). v0.1.0 was tagged but uninstallable due to this validation error.

## [0.1.0] — 2026-04-25 (yanked — broken plugin.json schema)

### Added

- Initial plugin release.
- 8 subagents with frontmatter + tool-layer rule enforcement:
  - `db-agent` (Sonnet 4.6, READ-ONLY DB introspection — SQL + Mongo)
  - `designer-agent` (Sonnet 4.6, PNG → design-spec.md, with feature-namespaced PNG resolution)
  - `specification-agent` (Sonnet 4.6, spec → US + tasks)
  - `frontend-agent` (Opus 4.7, UI codegen, 3-iteration correction loop)
  - `backend-agent` (Opus 4.7, backend codegen + scaffold mode, 3-iteration correction loop)
  - `qa-agent` (Sonnet 4.6, DoD gate, runs build/test from stack.md)
  - `devops-agent` (Sonnet 4.6, generates docker-compose / CI / Dockerfiles — **no Bash, non-deploy enforced at tool layer**)
  - `doc-gen-agent` (Sonnet 4.6, generates `Docs/feat-{name}/`)
- 2 orchestrator commands: `/openplanr-pipeline:po-phase`, `/openplanr-pipeline:dev-phase`.
- 5 skills: `/init`, `/shape-spec`, `/discover-stack`, `/review-tasks`, `/snapshot`.
- Stack library defaults: NestJS, Next.js, Prisma, MongoDB, Docker Compose. User overrides at `.claude/stacks/` always win.
- Templates: `error-report.md` (R6 failure schema), `CLAUDE.md.tpl`, `stack.md.tpl`, `spec.md.tpl`.
- Stop hook in `hooks/hooks.json` — fires a snapshot reminder if `/dev-phase` aborts before its explicit snapshot call.
- Documentation: `docs/{rules,pipeline-overview,agent-model-map,spec-anatomy,us-anatomy,task-anatomy}.md`.

### Pipeline rules enforced

- R1 — No single PO → DEV command (separate `/po-phase` and `/dev-phase` commands; mandatory human review between).
- R3 — Model assignments fixed in subagent frontmatter.
- R6 — Max 3 correction iterations per task (in `frontend-agent` and `backend-agent` prompts).
- R8 — DB Agent READ-ONLY (enforced by `tools:` frontmatter — only read-only DB clients in Bash).

### Known limitations

- macOS / Linux / WSL only. The Stop hook uses POSIX shell.
- Live end-to-end testing against a real DB is deferred (manual verification recommended after install).
- planr ↔ pipeline bridge deferred to v0.2.
