# @openplanr/dashboard-app

## 0.1.27

### Patch Changes

- 5b85291: In the dashboard's List rows, inspector, full detail, graph and search, an ADR now shows the decision it records, such as Accepted, Proposed or Superseded, instead of Outstanding. Status groups, filters, sorting and counts are unchanged: there, and on the Board and in Activity, an ADR still counts as Outstanding. An ADR without a decision says "No status recorded", and one with other wording says "Unknown status" next to that wording. What the record adds, such as a partial supersession, and an open dependency each show next to the decision instead of replacing it.
  
  `openplanr graph --json` also reads the decision from a `## Status` section when an ADR has no frontmatter and no `- Status:` line.
  
  `openplanr search --status` now filters ADRs without frontmatter by their recorded decision. Before, it listed every one of them for any status. For all ADRs it matches the decision the status starts with, so `--status accepted` also finds "Accepted; superseded in part by ADR-003".
- 7eebf95: Pressing Escape while an input method is composing text no longer closes the dashboard dialog you are typing in. The dashboard's copy-link buttons show a redrawn link icon.
- 5b85291: Commands copied from the dashboard no longer print an empty report. A task still copies `/planr:ship <id>`. A spec, epic, feature, story, backlog item, quick task or sprint copies its own command, for example `openplanr epic show EPIC-001`, which prints that item. An ADR, or a story inside a spec, offers no command, because none prints it. Tasks numbered `TASK-001`, the default for `openplanr task create`, now offer their command too.
- 5b85291: In a long dashboard List, the table header now stays below the floating controls instead of behind them. You can use select-all and every sort heading at any scroll position, rows no longer show or take clicks above the header, and a row's checkbox no longer takes a click meant for select-all. When live updates pause, the notice now appears at the bottom left on wide screens instead of over the List's headings and filters.
- 5b85291: On a phone, the dashboard's open More menu now stays above the selection bar and takes every tap and key. Choosing a destination at the bottom of the menu, or pressing `C` while it is open, no longer copies the selected item's command. Closing the menu brings the page and your selection back, and tapping the page you are on in the bottom bar, or going back to another item, closes it too.
- ca854d6: Update React Router to 7.18.8. The published dashboard does not include it, so
  its security advisories did not affect installed dashboards, and nothing changes
  for users.
- 5c82a17: Build the dashboard with Vite 8.4.5. Installing OpenPlanr does not install the
  Vite development server, so the security advisory fixed in 8.3.7 did not affect
  installed dashboards, and the Vite update changes nothing for users.
- Updated dependencies [78605db]
  - @openplanr/protocol@0.20.0

## 0.1.26

### Patch Changes

- 3de6110: Screen readers announce Board columns by their status label, such as "In progress", and in lanes mode by lane and status.
- 3de6110: Expose a read-only, actor-bound Planning diagnostics endpoint with an exact graph revision, safe source errors and explicit response limits. Add the shared diagnostics contract and connect the Data health tab to verified findings, with loading, empty, error and stale states that retain filters, focus and scroll during refresh.
- 3de6110: Items written with a custom id prefix, such as `Task-001` or `my_bl-001`, appear again in `openplanr graph`, the dashboard and Home. A planning file with no id is now reported in Data health and on `openplanr graph` stderr instead of disappearing silently.
- 3de6110: Refresh the dashboard shell's navigation, typography and controls. Show the inspector only for a selection as an overlay, preserve content geometry and keyboard focus, default dense views to the compact rail, and give Detail the full content width while retaining saved navigation preferences.
- 04436ca: The dashboard follows your operating system's light or dark setting until you choose a theme. A theme you chose earlier is kept.
- 3de6110: Detail shows "N of M met" and a progress bar when every acceptance criterion is marked `[x]` or `[ ]`.
- 3de6110: Data health now lists a finding whose item id or source path contains a colon or a percent sign, with the path as written, instead of failing the whole read. A backslash in a file name is shown as a replacement character. A file without an id whose name would give an id with a backslash or a control character is listed as an unrecognized identity, and Board, List and Detail keep working.
- 3de6110: Open Graph on a focused spec lineage with dependency and whole-project lenses, type and edge filters, unresolved-reference diagnostics, and the shared inspector. Add keyboard neighbour navigation, pan, zoom, fit, minimap, and a cycle-safe structural list.
  
  Cache immutable graph projections and layouts across revisits and cull off-screen nodes and edges.
  
  Use full Graph node text for accessible names and measure the viewport before admitting nodes. Preserve painted node geometry during culling and request operating-origin traces only for specs that declare an origin in verified content.
  
  Cache List filtering, sorting, preset counts and grouping across bound route revisits. Window each page with overscan and retain focused rows, keyboard positions and live scroll anchors. Cache Board projections across revisits.
  
  Open plans without specs on an active work item’s dependency component, including quick tasks.
- 3de6110: Apply shared confirmation, custody, and receipt styling to governed Operate actions. Keep pending controls and proofs readable in both themes, reduced motion, forced colors, and narrow layouts while preserving the existing confirmation lifecycle.
- 3de6110: Home stays available when an item's `dependsOn` is a single id, empty or not a list. A single id counts as one dependency in Home, Detail and the inspector. In Home and Data health, a value that is not an id shows as an unresolved dependency.
- 3de6110: List shows its pager whenever there are more than 100 rows, so label grouping no longer hides rows past 100 in smaller projects.
- 3de6110: Apply shared dashboard typography, cards, navigation states, and responsive layouts across Operate. Add an honest first-run review command while preserving governed confirmations and receipts. Keep overflowing tables keyboard reachable with named regions and visible focus.
  
  Open the inspector only for a selected item, as an overlay on desktop and a sheet on narrow screens, preserving access to main-content controls.
  
  Fit focused graph components to the measured canvas and retain their nodes when the inspector reduces available space.
- 3de6110: Preview planning status, structural lineage, dependencies and copyable next commands in global search without leaving the current page. Rank exact scoped IDs first, preserve focus and scroll through live refreshes, retain normal Tab navigation and provide full Search recovery. Measure palette preview latency in the existing performance harness and extend responsive accessibility and hit-test coverage.
  
  Find scoped graph artifacts by canonical or display ID, including artifacts available only through the inspector.
- 3de6110: Add grouped planning List presets, relative-date filters, local density and keyboard navigation across bounded pages. Preserve canonical selection and scroll across live changes.
- 3de6110: Restyle the Console skill and CLI command catalogue, full Search and Diagnostics with shared controls, keyboard navigation and safe recovery guidance. Verify host invocations and CLI templates against the shipped registry and command registrations.
  
  Add a read-only Data health tab with filtered source findings, safe item links and distinct unavailable and empty states.
- 3de6110: The dashboard selection bar copies the item's next command, `/planr:ship` for a task and `openplanr status` for other items, instead of a backlog status command that left the item unchanged.
- 3de6110: Show authored sprint windows, the release cut and closed-on dates, completion across all items, and items still open after their sprint closed. Missing or invalid sprint dates are announced to screen readers on the timeline.
  
  Retain Activity selection, scroll and this session's changes during refresh and disconnect, and extend accessible control-name coverage to Sprints and Activity.
- 3de6110: Compare planning work in status columns with optional spec swimlanes, artifact counts and task progress. Keep Addressed distinct from Done, start Done collapsed, and open cards in the shared inspector.
  
  Window long columns and page spec lanes while retaining keyboard positions, selection, scroll anchors and presentation across live updates and navigation. Copy an item's next command, its status report or ship command, without running it; explain unavailable writers and clipboard failures.
  
  Keep the visible Done expansion label as its accessible name and check control names across shared controls and planning views.
- 3de6110: Share a verified artifact detail view between the inspector and full page, with linked structural lineage, acceptance criteria, declared files, dependencies, source status and authored dates. Add copy-only continuations, canonical item links and safe bound editor links with manual-copy recovery. Keep missing references explicit while retaining source-list context through promotion and live updates.
  
  Use shared status glyphs and readable labels throughout detail views. Cache verified detail projections, page large traces, defer closed and off-screen content, and preserve list scroll anchors without repeated synchronous layout reads.
- Updated dependencies [3de6110]
- Updated dependencies [3aa8c4e]
- Updated dependencies [3de6110]
- Updated dependencies [3de6110]
- Updated dependencies [3de6110]
- Updated dependencies [3de6110]
- Updated dependencies [3de6110]
  - @openplanr/protocol@0.19.0

## 0.1.25

### Patch Changes

- Updated dependencies [b9bd7ff]
  - @openplanr/protocol@0.18.0

## 0.1.24

### Patch Changes

- Updated dependencies [83529dd]
  - @openplanr/protocol@0.17.0

## 0.1.23

### Patch Changes

- Updated dependencies [8a7403c]
- Updated dependencies [c1da084]
  - @openplanr/protocol@0.16.0

## 0.1.22

### Patch Changes

- Updated dependencies [1354de0]
- Updated dependencies [818ff59]
  - @openplanr/protocol@0.15.0

## 0.1.21

### Patch Changes

- Updated dependencies [b00c4b4]
- Updated dependencies [085c665]
- Updated dependencies [085c665]
  - @openplanr/protocol@0.14.0

## 0.1.20

### Patch Changes

- 2c96482: - The dashboard's command palette button and Operate inbox tabs now have accessible names that match their visible text, so voice control and screen readers find them by what's on screen.
  - The diagram studio fits the drawing after its toolbar finishes laying out, so the first view no longer opens slightly zoomed out.
  - The dashboard and the diagram and design studios now bundle React 19.3 and radix-ui 1.8.
- Updated dependencies [c3329c0]
- Updated dependencies [9d60c2d]
- Updated dependencies [299a81c]
- Updated dependencies [08c8b4c]
  - @openplanr/protocol@0.13.0

## 0.1.19

### Patch Changes

- Updated dependencies [0b4992c]
  - @openplanr/protocol@0.12.0

## 0.1.18

### Patch Changes

- 625c09f: Drop Node.js 20, which reached end of life in April 2026. This is a breaking CLI change: `openplanr` now requires Node.js `^22.13.0 || >=23.5.0`, and the pipeline and Protocol require Node.js 22.13.0 or later.
  
  Run `node -v` to check your version. If it reports v20, or a 22 release below 22.13, install Node.js 24 LTS or Node.js 22.13 or later, then rerun the installer or `npm install --global openplanr`.
  
  On Node.js 20 the install scripts stop before installing anything with `E_NODE_VERSION: OpenPlanr requires Node.js ^22.13.0 || >=23.5.0; found v20.x.y.` `npm install --global openplanr` only warns about the engines range, and `openplanr` then stops before loading anything with `E_NODE_VERSION: OpenPlanr requires Node.js ^22.13.0 || >=23.5.0; found 20.x.y.` `openplanr-pipeline doctor` fails its Node.js check with `Node 20.x.y does not satisfy engines.node >=22.13.0`, and the delegate skill's probe reports that Node 22 or later is required.
- Updated dependencies [625c09f]
- Updated dependencies [50fb215]
- Updated dependencies [2ed98ac]
  - @openplanr/protocol@0.11.0

## 0.1.17

### Patch Changes

- Updated dependencies [ac4c5c4]
- Updated dependencies [96f616b]
- Updated dependencies [ac4c5c4]
- Updated dependencies [ac4c5c4]
- Updated dependencies [d2ef7a8]
  - @openplanr/protocol@0.10.3

## 0.1.16

### Patch Changes

- Updated dependencies [9557ccf]
- Updated dependencies [d4f1cc8]
- Updated dependencies [28bee48]
- Updated dependencies [d4f1cc8]
  - @openplanr/protocol@0.10.2

## 0.1.15

### Patch Changes

- Updated dependencies [5c51ad8]
  - @openplanr/protocol@0.10.1

## 0.1.14

### Patch Changes

- Updated dependencies [db8c0b9]
  - @openplanr/protocol@0.10.0

## 0.1.13

### Patch Changes

- Updated dependencies [390d731]
- Updated dependencies [f27d487]
- Updated dependencies [036f395]
  - @openplanr/protocol@0.9.0

## 0.1.12
### Patch Changes

- Updated dependencies [76ef9b3]
  - @openplanr/protocol@0.8.0

## 0.1.11
### Patch Changes

- Updated dependencies [496cd13]
  - @openplanr/protocol@0.7.3

## 0.1.10
### Patch Changes

- Updated dependencies [74fd3a5]
- Updated dependencies [b6a77c6]
  - @openplanr/protocol@0.7.2

## 0.1.9
### Patch Changes

- Updated dependencies [ec8b895]
  - @openplanr/protocol@0.7.1

## 0.1.8
### Patch Changes

- Updated dependencies [c7c15dc]
- Updated dependencies [c373710]
- Updated dependencies [c8ef5f5]
- Updated dependencies [2d3aa3f]
- Updated dependencies [504bce4]
- Updated dependencies [711e17f]
  - @openplanr/protocol@0.7.0

## 0.1.7
### Patch Changes

- Updated dependencies [4ce826e]
  - @openplanr/protocol@0.6.2

## 0.1.6
### Patch Changes

- Updated dependencies [3bcf955]
- Updated dependencies [3bcf955]
  - @openplanr/protocol@0.6.1

## 0.1.5
### Patch Changes

- Updated dependencies [4ae7379]
- Updated dependencies [d314fa2]
  - @openplanr/protocol@0.6.0

## 0.1.4
### Patch Changes

- Updated dependencies [6508d23]
  - @openplanr/protocol@0.5.0

## 0.1.3
### Patch Changes

- Updated dependencies [f93a973]
  - @openplanr/protocol@0.4.0

## 0.1.2
### Patch Changes

- Updated dependencies [7c0e86d]
  - @openplanr/protocol@0.3.0

## 0.1.1
### Patch Changes

- 622ce31: Update the bundled dashboard to React Router 7.18.3, closing the current
  production security advisories while preserving the existing routing contract.
- Updated dependencies [622ce31]
- Updated dependencies [622ce31]
- Updated dependencies [622ce31]
- Updated dependencies [622ce31]
- Updated dependencies [622ce31]
  - @openplanr/protocol@0.2.0
