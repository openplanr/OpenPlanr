# Changelog

## 3.9.0

### Minor Changes

- 0f3ffd2: `openplanr artifact share` now prints the review link to send for live rooms and encrypted short links, and a link it opens stays reachable until the browser requests it or 30 seconds pass. `openplanr artifact status <private-file>` shows that link again, and in `--json` `opened` is `true` only when the browser requested the link.
- ccfa6ef: `openplanr rules generate` now writes one shared guide to `AGENTS.md` for Claude Code and Codex, and creates `CLAUDE.md` as the single line `@AGENTS.md` instead of writing a separate guide that could drift from `AGENTS.md`. The generated guide no longer lists current epics and features.
  
  Migration: an existing `CLAUDE.md` with the OpenPlanr managed block has only that block replaced with `@AGENTS.md`, and a notice says so. Any other `CLAUDE.md` that does not import `AGENTS.md`, including a symlink to a different file, is left unchanged with a warning, and a `CLAUDE.md` that cannot be read stops the command with an error naming it; `openplanr doctor` reports a `CLAUDE.md` that still holds a guide from an earlier version. This minor release no longer reads a template override of `rules/claude/CLAUDE.md.hbs`. When one exists and Claude Code is a target, `rules generate` warns before writing any file and keeps a `CLAUDE.md` managed block unchanged; to move its content, put Claude Code-only rules in `CLAUDE.md` beside `@AGENTS.md`, outside the managed-block markers, or shared rules in an override of `rules/codex/AGENTS.md.hbs` or `rules/shared/*.hbs`, which Codex reads too (`rules/shared/implementation-guidance.md.hbs` also feeds the Cursor rules), then remove the override and rerun `rules generate` to replace the block with `@AGENTS.md`. When both Claude Code and Codex are targets, the shared guide shows every skill in both forms, for example `/planr:plan` (Codex: `$planr:plan`), and lists the delegated agents. Projects that target only Claude Code now get an `AGENTS.md`, with the OpenPlanr blocks added after any existing content, and if `claudeConfig` and `codexConfig` name different folders, each folder gets its own copy of it. Overrides of `rules/codex/AGENTS.md.hbs` now shape what Claude Code reads too, and an override of `rules/shared/host-native-guidance.md.hbs` or `rules/shared/capability-map.md.hbs` that omits `{{codexPrefix}}` shows only the Claude Code form. Updating a managed block no longer removes the blank line that follows it, and in a file with CRLF line endings the block keeps them.
- 69c6870: From 600px wide, the dashboard's navigation, tools, status and inspector float over the page instead of taking fixed columns. The menu pill holds search, find, the navigation panel toggle, keyboard shortcuts and the theme, and its view name opens a navigation panel with every view that you can pin. The tool pill carries the view's controls with their shortcuts; on the List, 1 to 3 group by spec, status or type, F focuses the filter and D switches density. The action pill shows Read-only or Governed actions, the Live state and the sidebar toggle, which marks a selection. The sidebar has Inspector and Outline tabs and opens with Enter or the toggle. The round help button shows the build, branch, totals and shortcuts in place of the status bar. Alt+[ and Alt+] open the navigation panel and the sidebar, Alt+Z hides all chrome, and F6 moves between regions. Pinned panels are remembered per project. Phones keep the top bar, bottom navigation and full-height inspector.
- 69c6870: The dashboard Graph fills the window and pans and zooms smoothly to thousands of items. Drag or scroll to move around; pinch or Ctrl/Cmd+scroll zooms around the pointer, including over cards, and never zooms the page. Below 40% zoom the Graph switches to an overview of the whole project. Lenses, type and done toggles and Fit sit in the tool pill, the focus summary in the navigation panel and the minimap in the bottom corner; clicking the minimap moves the view. F now fits the selection into view without changing the lens; focusing on an item's lineage is the Focus button in the navigation panel. On phones the Graph tools sit under the top bar and the minimap and outline are in More.
- 3783192: Recorded delegation can return a scoped patch review when a worker finishes or returns from a correction. The review identifies the exact Git revisions to inspect before running independent checks and accepting the change. The initial handoff also gives the worker concrete cases that distinguish correct behavior from plausible regressions.

### Patch Changes

- 059a919: When a review frame times out while loading, its diagnostics now report an elapsed time of at least the load deadline, to within a millisecond, instead of sometimes a shorter one.
- 253ca8f: `openplanr backlog add` and `backlog update` now refuse a `--files` entry that contains spaces unless that path exists in the project, so a description containing spaces is no longer stored as a path. `backlog add` now keeps text given together with `--title` as the description, placed first, right after `add`, or after `--`; if `--data` also has a description, the command stops with an error.
- 69dd818: Commands now report `E_CONFIG_INVALID` with the file name and JSON parser details when `.planr/config.json` contains a syntax error.
- d60b76d: Include the referenced design schemas when installing individual skills directly from the repository. Design, design-loop, design-review, and plan now include their complete declared resources without a build step.
- 5b85291: In the dashboard's List rows, inspector, full detail, graph and search, an ADR now shows the decision it records, such as Accepted, Proposed or Superseded, instead of Outstanding. Status groups, filters, sorting and counts are unchanged: there, and on the Board and in Activity, an ADR still counts as Outstanding. An ADR without a decision says "No status recorded", and one with other wording says "Unknown status" next to that wording. What the record adds, such as a partial supersession, and an open dependency each show next to the decision instead of replacing it.
  
  `openplanr graph --json` also reads the decision from a `## Status` section when an ADR has no frontmatter and no `- Status:` line.
  
  `openplanr search --status` now filters ADRs without frontmatter by their recorded decision. Before, it listed every one of them for any status. For all ADRs it matches the decision the status starts with, so `--status accepted` also finds "Accepted; superseded in part by ADR-003".
- a6264fb: The dashboard Graph fits its content again when the window grows, until you pan or zoom. The shortcut help says that F6 and Shift+F6 leave the key to the browser past the last or first region. The Graph minimap draws cards in a quiet neutral and fits both the graph and the visible area, so its viewport frame always sits inside the map. The List keeps its table, headers and page title from 900px wide while the table fits beside any pinned panels, drops the Labels column below 1200px or when it does not fit, and wraps its filter chips instead of clipping them. Actions, Cycles, Evidence, Outcomes and History show their page title first, with the counts below it. Unavailable steps on Today and Recovery look disabled and say which `openplanr operate` command to run in your terminal. The ☰ menu now holds only search, find, the navigation panel toggle, keyboard shortcuts and the theme; the view name opens the navigation panel with every view.
- 7eebf95: Pressing Escape while an input method is composing text no longer closes the dashboard dialog you are typing in. The dashboard's copy-link buttons show a redrawn link icon.
- 5b85291: Commands copied from the dashboard no longer print an empty report. A task still copies `/planr:ship <id>`. A spec, epic, feature, story, backlog item, quick task or sprint copies its own command, for example `openplanr epic show EPIC-001`, which prints that item. An ADR, or a story inside a spec, offers no command, because none prints it. Tasks numbered `TASK-001`, the default for `openplanr task create`, now offer their command too.
- 5b85291: In a long dashboard List, the table header now stays below the floating controls instead of behind them. You can use select-all and every sort heading at any scroll position, rows no longer show or take clicks above the header, and a row's checkbox no longer takes a click meant for select-all. When live updates pause, the notice now appears at the bottom left on wide screens instead of over the List's headings and filters.
- c206c87: Keep the dashboard Graph visible when reduced motion is enabled and zoom crosses into the canvas overview.
- 5b85291: On a phone, the dashboard's open More menu now stays above the selection bar and takes every tap and key. Choosing a destination at the bottom of the menu, or pressing `C` while it is open, no longer copies the selected item's command. Closing the menu brings the page and your selection back, and tapping the page you are on in the bottom bar, or going back to another item, closes it too.
- 3783192: Delegate offers installed runtimes and named profiles together when a destination is unspecified. A selected profile is used for both verification and preparation.
- 3783192: Small text-only delegation tasks can deliver the complete required context in one verified index read. Larger tasks retain the existing indexed file workflow.
- d0eca55: Pages and designs with thousands of nested elements now open for review instead of failing with a call stack error, and the HTML parser is updated to a version without a known security advisory. After the update, a page with `<` or `>` inside an attribute gets a new digest when it is bundled again, so its earlier approved reviews show as stale although the file did not change, and it has to be reviewed again.
- ca854d6: Update React Router to 7.18.8. The published dashboard does not include it, so
  its security advisories did not affect installed dashboards, and nothing changes
  for users.
- 5c82a17: Build the dashboard with Vite 8.4.5. Installing OpenPlanr does not install the
  Vite development server, so the security advisory fixed in 8.3.7 did not affect
  installed dashboards, and the Vite update changes nothing for users.
- ec81862: `openplanr ship checks` now reports new TypeScript files that no tsconfig includes on TypeScript 7 projects too. It lists each tsconfig's files with the project's own `tsc`, without type-checking. When the installed TypeScript cannot list them, the new warning `TYPESCRIPT_UNSUPPORTED` says why; `TYPESCRIPT_UNAVAILABLE` now only means that the package is missing. Results on TypeScript 5 and 6 are unchanged.
- f922db8: Read object entries in inline planning lists consistently across the CLI and dashboard. Dashboard detail, editor link, and operating origin reads report verification failures and preserve recovery for temporary errors.

## 3.8.0

### Minor Changes

- 3de6110: Update the local dashboard with self-hosted Outfit, DM Sans and Source Code Pro fonts and new light and dark brand colours.
- 5607083: Give the dashboard shell a tablet layout. Between 600 and 899px wide the navigation is a 64px icon rail with a More button that opens every other destination and the shell controls, in place of the bottom bar; pages start 24px from the rail. The List shows its item count beside the title in the top bar from 600 to 1199px. The top bar is 57px tall at every width and the phone navigation 65px. Operate Today keeps its Today, Inbox, Cycles and History tabs when it is not set up, has nothing waiting or could not be read, and on a phone the top bar links to the Inbox, with its count when Today has one. Fixes at mid and narrow widths: the search shortcut no longer spills out of the collapsed search field, a long build name in the status bar ends in an ellipsis, the last sidebar item is no longer cut off at 1440 by 900 and a shade shows when more items sit below, and on a phone Today's next-step button grows to fit its label and the action ID stays on one line.
- 3de6110: Make Home the canonical dashboard entry while retaining existing links. Add scoped Planning routes, presentation-only filter links, responsive navigation, and guarded keyboard shortcuts with browser preferences and return-context restoration.
- 3de6110: Open Graph on a focused spec lineage with dependency and whole-project lenses, type and edge filters, unresolved-reference diagnostics, and the shared inspector. Add keyboard neighbour navigation, pan, zoom, fit, minimap, and a cycle-safe structural list.
  
  Cache immutable graph projections and layouts across revisits and cull off-screen nodes and edges.
  
  Use full Graph node text for accessible names and measure the viewport before admitting nodes. Preserve painted node geometry during culling and request operating-origin traces only for specs that declare an origin in verified content.
  
  Cache List filtering, sorting, preset counts and grouping across bound route revisits. Window each page with overscan and retain focused rows, keyboard positions and live scroll anchors. Cache Board projections across revisits.
  
  Open plans without specs on an active work item’s dependency component, including quick tasks.
- 3de6110: Add grouped planning List presets, relative-date filters, local density and keyboard navigation across bounded pages. Preserve canonical selection and scroll across live changes.
- 3de6110: Restyle the Console skill and CLI command catalogue, full Search and Diagnostics with shared controls, keyboard navigation and safe recovery guidance. Verify host invocations and CLI templates against the shipped registry and command registrations.
  
  Add a read-only Data health tab with filtered source findings, safe item links and distinct unavailable and empty states.
- 3de6110: Add shared dashboard tags, status shapes, priorities and accessible controls, with keyboard command copying, inspector sheets, delayed tooltips and pausable notifications.
- 3de6110: Show authored sprint windows, the release cut and closed-on dates, completion across all items, and items still open after their sprint closed. Missing or invalid sprint dates are announced to screen readers on the timeline.
  
  Retain Activity selection, scroll and this session's changes during refresh and disconnect, and extend accessible control-name coverage to Sprints and Activity.
- 3de6110: Compare planning work in status columns with optional spec swimlanes, artifact counts and task progress. Keep Addressed distinct from Done, start Done collapsed, and open cards in the shared inspector.
  
  Window long columns and page spec lanes while retaining keyboard positions, selection, scroll anchors and presentation across live updates and navigation. Copy an item's next command, its status report or ship command, without running it; explain unavailable writers and clipboard failures.
  
  Keep the visible Done expansion label as its accessible name and check control names across shared controls and planning views.

### Patch Changes

- 3de6110: Screen readers announce Board columns by their status label, such as "In progress", and in lanes mode by lane and status.
- 3de6110: Expose a read-only, actor-bound Planning diagnostics endpoint with an exact graph revision, safe source errors and explicit response limits. Add the shared diagnostics contract and connect the Data health tab to verified findings, with loading, empty, error and stale states that retain filters, focus and scroll during refresh.
- 3de6110: Items written with a custom id prefix, such as `Task-001` or `my_bl-001`, appear again in `openplanr graph`, the dashboard and Home. A planning file with no id is now reported in Data health and on `openplanr graph` stderr instead of disappearing silently.
- 3de6110: Show both the creation and the latest edit of an item on the dashboard Activity page. An item created on one day and updated on a later day now appears as Created on its created date and as Edited on its updated date, so the counts, the chart and "Busiest specs" include both. An item created and updated on the same day still shows one Created row. An updated date earlier than the created date is ignored, so the item shows as Created on its created date.
- 3de6110: Fit the dashboard Activity page to tablets and phones. Between 600 and 1199px wide the changes come first, with "Since you opened" and "Busiest specs" below them: side by side from 900px, stacked under it, where the chart is hidden. On a phone the kinds are a row of pills you can scroll, and "More filters" opens a sheet with Type, range and Spec, showing how many are set. Each change is two lines: the ID, what changed and the time, then the title. The chart and the side cards are hidden. Below 900px, tapping a change selects it and shows its command; Open in the selection bar opens the Inspector. A quiet page at 90 days no longer offers to show 90 days, a view with several types shows "Type: N types", and an item removed while the page is open shows as removed in every row right away.
- 3de6110: Give the dashboard Activity page a new desktop layout. The title counts the changes in the chosen range, and a small chart shows the last 14 days with today highlighted. Filter by kind (Created, Status, Edited, Removed), by type, by spec, and by range (14, 30 or 90 days). Changes are grouped by day. Each row shows what kind of change it was, the item, and what changed: the new status, the edited field, or that it was added or removed. Changes that arrive while the page is open show their time; earlier days come from each item's created and updated dates and show no time. "Since you opened" lists this session's changes and says whether it's watching or reconnecting, and "Busiest specs" ranks the specs with the most changes. Select a row to see its command and press C to copy it. Removed items stay in the list, struck through, and can't be opened.
- 3de6110: Give the dashboard Board a new layout. A View switch replaces the Columns and Lanes menus and remembers your choice. Hide done is now a checkbox, and done work folds into a summary card. Each card shows only what it knows: what it waits on, what it unblocks, or when it was last updated. Long columns end with a "Show more" link. Selecting a card opens a floating bar with its command, ready to copy. On a phone you pick one status at a time from a row of tabs.
- 3de6110: Restyle dashboard filter chips, list rows, card headers and copy controls, with keyboard-accessible menus and compact metadata.
- 3de6110: Fit the dashboard Detail page to tablet and phone widths. Below 900px the top bar shows a back button to where you opened it from, the item's ID and Copy link, next to search and the live status. On phones the top bar shows only the back button, the ID and Copy link. Below 1200px the page is one column. On phones the trace becomes a list of rows, criteria drop their IDs, and the next step's command sits in a bar above the navigation with Copy command. The Inspector uses the same one-column layout and keeps Open full page. On the full page, click a trace step or a property chip to select it, press C to copy its command, and double-click or press Enter to open it. The Frontmatter toggle now shows the same focus ring as every other control.
- 3de6110: Give the dashboard Detail page a new desktop layout. It keeps the navigation rail and top bar of the other Plan views, and the top bar shows where you opened it from, its spec and its ID. The header shows the ID, a status such as "Blocked by T-109", the priority and the updated date, with Copy link beside the title. The trace runs from the spec and story through this item to what it unblocks, and a spec shows how many stories and tasks it holds. Acceptance criteria, Files and the Description sit on the left; Next step and Properties sit on the right. Next step names what to finish first and gives its command to copy. Properties list only values that exist, a missing reference shows as a warning, and the frontmatter stays collapsed. Placeholders such as "Unknown", "none" and "Not recorded" are gone, and so are the "More relationships" lists, the spec report command and the read status line.
- 3de6110: Give the dashboard Home a new layout. The header says how many items need you and how many specs changed today, with a status legend beside it. Attention cards sit on a 12-column grid, and each row shows one detail: how much waits on it, how long it has been quiet, or its priority and filed date. Changed today groups work by spec, Specs in flight shows a progress bar for each spec, and with no active sprint you get the `/planr:sprint` command to copy. Selecting a row opens a floating bar with its command, and C copies it. The "Since your last visit" line is gone from Home.
- 3de6110: Fit the dashboard List to tablet and phone widths. Below 1200px the List shows a search box, a Filters button with the number of active filters, and the presets: a menu on tablets, a row of pills on phones. Filters opens a sheet where Status, Type, Priority and Label filters apply as you tap them, with Group by and a button that shows how many items match. Rows drop the checkbox and the header: four columns on tablets, two lines on phones. Tap a group's row to collapse it. Grouped by spec, each spec is now its group's header row instead of appearing twice, and the table no longer sits inside a card.
- 3de6110: Give the dashboard List a new desktop layout. The title shows how many items match, with the presets beside it. Search, the Type, Status, Priority, Label and Group filters, density and the filter link now sit on one row, and every active filter shows as a chip you can clear, including filters that came from a link. The "List options" panel is gone. Select rows with their checkboxes, or all filtered rows from the header, and a floating bar shows each item's command, ready to copy with C. The bulk target-status picker and the sprint command button are gone, and so is the keyboard hints row. Shortcuts stay under `?`.
- 3de6110: Keep dashboard filters, pagination, selection, focus and scroll while disk changes refresh the validated snapshot. Add persistent disk-change feedback, reduced-motion change markers and explicit watcher/read recovery states without shifting the page.
  
  Keep navigation width stable across routes, persist an explicit compact navigation preference, and reserve topbar geometry while project and connection information loads.
  
  Float the inspector over the workspace without resizing the list, keep navigation controls separate from destinations, and prevent mobile capability controls from covering the palette trigger.
- 3de6110: Fit Operate Today to tablets and phones. Between 600 and 1199px wide the page is one column, with Executive seats and Evidence side by side under the decision and the list of what's waiting. On a phone the header drops the date, the decision keeps its brief with compact Confidence, Gaps and Dissent tiles, and Executive seats and Evidence become rows that open in place. When the page shows a decision, the phone hides the "Waiting on you" list. For a local review, `/planr:operate` moves from the Run a review button into a bar above the navigation with a Copy command button; a governed next step stays inside the decision card, and Run a review stays in the header. Focus rings sit outside Today's links and buttons, and inside its rows and the phone rows that open.
- 3de6110: Give Operate Today a new desktop layout for projects with completed local reviews. The page opens on the latest review: its date and cycle, how many decisions need you, and how many seats reported. The first decision shows its confidence, evidence gaps, kept dissent, first step, expected result, what happens if you wait, and any dissent, with `/planr:operate` ready to copy. "Waiting on you" lists the review's decisions, actions and open questions, filtered by kind; select a row and press C to copy its ID and title. Executive seats shows each of the seven seats as reported, dissenting or waiting, and Evidence lists what's verified and what isn't proven yet. Today, Inbox, Cycles and History tabs sit in the top bar. When an Operate session serves the dashboard, Today uses the same layout: the item that needs you first, what is waiting, the signals and evidence behind it, and the next step with the reason when it can't run yet. The cycle's stages now live on the cycle's own page. Before the first review, Today shows the command to start one and the seven seats it fills; when nothing is waiting, the headline says so; when a review or session can't be read, Today names what failed and shows none of its data.
- 3de6110: Refresh the layout of Home columns and status legends, grouped List rows and empty states, and Detail properties, files and next steps.
  
  Keep List filters and grouped headers stable, include authored tags in label filters, and show changed-today titles at full card width.
- 3de6110: Rebuild the dashboard command palette. It opens on the items you opened recently and the Plan views, instead of an empty result. Scopes with counts (All, Items, Views, Commands, and Operate when a cycle is bound) filter the results without changing what you typed. Each row shows the ID, the title with the matched text tinted, and the status. The preview lists the spec, story, dependencies and last update, with the next command at the bottom. Cmd or Ctrl+C copies the selected row's command when no text is selected, and the footer confirms the copy for two seconds. A search with no match says so and hides the preview. Hovering the selected row no longer stacks two highlights. The `@type` prefixes still filter, and Search stays reachable from the rail and the palette's views. Recent items are kept in this browser, five per project. On a tablet the palette keeps its desktop layout in one column without the preview. On a phone it opens as a sheet with Cancel and two-line rows, and tapping a command copies it with a confirmation at the bottom of the sheet.
- 3de6110: Align Board columns, sprint summaries and timelines, Activity states, Graph lenses, command palette and mobile attention rows with the dashboard layouts. Correct List focus, pagination alignment and singular counts.
- 3de6110: Restyle dashboard card headings and selected view switches, and confirm copy results in place without moving the page.
- 3de6110: Refresh the dashboard shell's navigation, typography and controls. Show the inspector only for a selection as an overlay, preserve content geometry and keyboard focus, default dense views to the compact rail, and give Detail the full content width while retaining saved navigation preferences.
- 3de6110: Fit the dashboard Sprints page to tablets and phones. Between 600 and 1199px wide the page keeps the desktop layout, with item columns that line up from row to row. On a phone the active sprint shows its ID, the current day and its title, then its done count, capacity and status bar. It lists four open items, blocked and carried ones first, and "All N items" opens the rest in place. Closed sprints sit behind a "Past sprints" row, and the timeline is hidden. Below 900px, tapping an item selects it and shows its command; Open in the selection bar opens the Inspector, and Escape returns you to the item.
- 3de6110: Give the dashboard Sprints page a new desktop layout. The active sprint gets one card: its ID, title, dates and current day, then its goal, done count and capacity when the sprint file sets them, and a status bar split into done, in progress, outstanding and blocked, ending at the release cut. Tabs filter the sprint's items to Open, Blocked, Done or All. Each row shows the item's status and priority, and its last column says what blocks it, that it was carried over from an earlier sprint, or how long ago it was updated. Select a row to see its command and press C to copy it. The timeline lists sprints in the order they started, with each bar filled by the share that is done, a diamond at the release cut and a line for today. Closed sprints show as cards with their done and carried-over counts. When no sprint is running, one panel names the last closed sprint and copies `/planr:sprint`. The carry-over, unresolved and per-sprint commitment lists and the operating review panel are gone: a sprint's items are on its Detail page, broken references are in Data Health, and the review is on Operate Today.
- 04436ca: The dashboard follows your operating system's light or dark setting until you choose a theme. A theme you chose earlier is kept.
- 3de6110: On touch screens, dashboard rows with several metadata hints show one details button that opens all of them together.
- 3de6110: Detail shows "N of M met" and a progress bar when every acceptance criterion is marked `[x]` or `[ ]`.
- 3de6110: Data health now lists a finding whose item id or source path contains a colon or a percent sign, with the path as written, instead of failing the whole read. A backslash in a file name is shown as a replacement character. A file without an id whose name would give an id with a backslash or a control character is listed as an unrecognized identity, and Board, List and Detail keep working.
- 3de6110: Apply shared confirmation, custody, and receipt styling to governed Operate actions. Keep pending controls and proofs readable in both themes, reduced motion, forced colors, and narrow layouts while preserving the existing confirmation lifecycle.
- 3de6110: Discover Markdown artifacts in canonical planning directories by valid frontmatter IDs as well as ID-prefixed filenames, including slug-named files. Keep documentation without artifact identities, hidden files, error reports, sprint notes, and noncanonical directories out of the graph.
  
  When two files claim the same id, the file named after the id wins, then the lexically smallest path, and `openplanr graph` prints each skipped duplicate with both paths on stderr.
- 3de6110: Home stays available when an item's `dependsOn` is a single id, empty or not a list. A single id counts as one dependency in Home, Detail and the inspector. In Home and Data health, a value that is not an id shows as an unresolved dependency.
- 3de6110: List shows its pager whenever there are more than 100 rows, so label grouping no longer hides rows past 100 in smaller projects.
- 3de6110: Apply shared dashboard typography, cards, navigation states, and responsive layouts across Operate. Add an honest first-run review command while preserving governed confirmations and receipts. Keep overflowing tables keyboard reachable with named regions and visible focus.
  
  Open the inspector only for a selected item, as an overlay on desktop and a sheet on narrow screens, preserving access to main-content controls.
  
  Fit focused graph components to the measured canvas and retain their nodes when the inspector reduces available space.
- 3de6110: Preview planning status, structural lineage, dependencies and copyable next commands in global search without leaving the current page. Rank exact scoped IDs first, preserve focus and scroll through live refreshes, retain normal Tab navigation and provide full Search recovery. Measure palette preview latency in the existing performance harness and extend responsive accessibility and hit-test coverage.
  
  Find scoped graph artifacts by canonical or display ID, including artifacts available only through the inspector.
- 3de6110: Read legacy ADR headings and metadata bullets while preserving frontmatter precedence, exclude documentation from graph discovery, and resolve unique scoped references. Add separate validated read diagnostics for unresolved references, dependency cycles, duplicate identities, and invalid authored sprint dates without rewriting source data.
- 3de6110: The dashboard selection bar copies the item's next command, `/planr:ship` for a task and `openplanr status` for other items, instead of a backlog status command that left the item unchanged.
- 3de6110: Share a verified artifact detail view between the inspector and full page, with linked structural lineage, acceptance criteria, declared files, dependencies, source status and authored dates. Add copy-only continuations, canonical item links and safe bound editor links with manual-copy recovery. Keep missing references explicit while retaining source-list context through promotion and live updates.
  
  Use shared status glyphs and readable labels throughout detail views. Cache verified detail projections, page large traces, defer closed and off-screen content, and preserve list scroll anchors without repeated synchronous layout reads.

## 3.7.3

### Patch Changes

- 253bbc9: `openplanr delegate probe` and `profile-preview` report each engine's sign-in state as `identity`, read from Claude Code's, Codex's and Cursor's own status commands without account details. The delegate skill now takes profiles, sign-in and local routing from the CLI and runs a saved profile through `openplanr delegate`. Company review, doctor and the plugin README describe sign-in as staying in each vendor's CLI and in `openplanr`.

## 3.7.2

### Patch Changes

- c66dc80: Database introspection and GitHub context use the host's connectors instead of local client sign-ins. Tracker sync runs only through the host's connection.

## 3.7.1

### Patch Changes

- 02f9abd: Delegate offers saved delegate profiles, including local-model profiles, when choosing the engine. Company review and browser QA guidance no longer mention environment-token overrides or inferring credentials.
- c99e3f8: Delegate no longer inspects credential environment variables; it reads the engine's sign-in status instead.

## 3.7.0

### Minor Changes

- d2bb920: Two new read-only commands. `openplanr release collect` lists the commits between two revisions, by default the last tag and `HEAD`, with bodies, `BREAKING CHANGE:` footers, reverts and the areas they touched, and exits with the Git error instead of an empty list when Git fails; `/release` uses it when the CLI is installed. `openplanr spec validate-plan <SPEC-ID>` checks a spec's stories and tasks: valid frontmatter, ids that match their filenames and repeat nowhere else, tasks that point at real stories, and every acceptance id mapped through `acceptanceRefs` and named under `## Test Requirements`; `/plan` runs it alongside its own checks. Both accept `--json`.
- 2314041: The Delegate skill now hands work to Claude Code, Codex or Cursor with written steps, so the OpenPlanr plugins for Claude Code, Codex and Cursor no longer ship its scripts and Delegate needs neither Node nor the CLI.
  
  - It creates a git worktree for the task, writes a brief with the scope and your repository's real checks, and runs `codex exec`, `claude -p` or Cursor's `agent` there with edit permission.
  - It reads the diff itself, runs the checks, and applies only in-scope changes to your checkout. The delegated agent never commits.
  - It stops and tells you when the CLI is missing or signed out, when an API key is set in your environment that you did not choose, when the agent edits outside the scope, or when a check fails.
  - A profile is a native config directory and a model, such as `CODEX_HOME` or `CLAUDE_CONFIG_DIR`. Delegate checks who is signed in with the CLI's own status command and never reads credentials.
  
  The new `openplanr delegate` command keeps the recorded flow (context capsule, worktree custody, recorded checks and exact-session resume). Delegate uses it when `openplanr` 3.7.0 or later is installed and you want that record. With `--json`, each command prints `ok`, `contract`, its result and a `next` step, or a `code`, `problem` and `recovery` on failure. Runs you started with an earlier version finish on the code that prepared them.
  
  In that command, the coding agent no longer inherits your whole environment. It gets the basics (paths, locale, terminal, proxy and certificates), its config directory and the routing variables delegation reads, and nothing else (no key, token or custom header) unless a saved profile lists it in `allowedEnv`. A check gets the variables named in its `env` list, such as `"env": ["DATABASE_URL"]`. Toolchain variables such as `JAVA_HOME`, `VIRTUAL_ENV`, `CARGO_HOME`, `NVM_DIR` and `npm_config_*` are no longer passed to checks or the agent either; when a check fails for one, the result says to add it to that check's `env` or the profile's `allowedEnv`.
- 5ae9ab4: Plan Review is shorter: it keeps one batched read with a stop condition, the three verdicts, the split between must-fix issues and improvements, and requires evidence for every must-fix. The generic review checklist is gone.
- 4c504bf: In a repository with no `.planr/` folder, Plan now returns the decomposition in chat or in one file where the repository keeps such documents, and Spec writes the specification where the repository already keeps specifications. Plan ends by offering `openplanr init` for tracked IDs and never creates `.planr/` on its own. With `.planr/`, both work as before.
  
  Plan no longer copies an existing specification into `.planr/specs/`; it references the specification's path. Gherkin files are written only when you ask.
- d5c88b2: New `openplanr sync tracker` command. It shows which GitHub repository `gh` resolves, previews a batch of issue changes, and with `--apply` creates, updates, closes or reopens each issue through `gh`.
  
  - Every change is checked before any runs, and unknown fields are refused.
  - `--json` returns each change as `planned`, `applied`, `failed` or `not-run`, plus a `next` step. A run that fails part way names the changes to run again.
  - `gh` gets only the variables it needs: its own sign-in, `PATH`, home, locale and proxy settings. Other variables, such as unrelated tokens, never reach it.
  
  The sync skill now calls this command instead of a bundled script, so the OpenPlanr plugins for Claude Code, Codex and Cursor no longer ship a script for sync. If `openplanr` is missing, the skill tells you and runs the command once through `npx` at this exact version, or gives the install command (install only on Codex). Syncing through your coding agent's own tracker connection needs no CLI, as before.
  
  Install commands in the design and plan skills and the plugin README now name an exact `openplanr` version, and the Prisma stack reference runs `prisma` through your project's package manager.

### Patch Changes

- e5cb862: `openplanr github` and `openplanr doctor` now start their child processes with a limited environment instead of the full one. `openplanr delegate prune` reports nothing to prune when no run has been recorded yet, and a missing run store gives a clear error elsewhere. Protocol v1 checks accept `executable`, and the environment hint after a failed apply appears only when a check failed for a missing toolchain.
- 2a11e7b: The OpenPlanr plugins for Claude Code, Codex and Cursor now carry instructions only: skills, agents, references, metadata and the icon, with no scripts or executables. Every release checks that no plugin ships a script, a `#!` file, package-manager files, an `npx` launcher without an exact version or pre-approved tools, that no skill text names a credential variable to read or pass on, and that the Claude Code plugin declares no hooks, MCP or LSP servers or settings. The Claude Code plugin README now says the same.

## 3.6.0

### Minor Changes

- cb976b0: `/ship` and `/investigate` now file findings as backlog items with the agent's own file tools, so the plugin no longer needs Node for this. They re-check the next free ID right before writing, never overwrite an existing item, and write the same file `openplanr backlog add` does. If `openplanr` is on your `PATH`, they can still use it. The one-time "install the CLI" hint is gone.
- b9bd7ff: Add scheduling decisions and file paths to backlog items. Filter backlog lists by open status, affected files, or missing scheduling decisions, including with custom templates.
- eed3925: Export readable company projects, artifact revisions, verified content and reviews into a local directory with an integrity manifest for hand-over and offboarding.
- 73aee8e: Operate and its CEO, CTO, CPO, CMO, COO, Challenger and Chair reviews now check their notes against a written checklist (`references/note-checklist.md`) instead of running a bundled Node script. Plugin installs no longer ship `scripts/validate-note.mjs` or `runtime/operate/`, so the check works without Node. If `openplanr` is on your PATH, `openplanr operate validate-note` still runs the same checks. The checklist reports a missing section once, treats a note without a contract line as valid, and ends with one sorted `CODES:` line.
- 1bfd903: `/operate` now runs one agent through all seven lenses and writes one report by default instead of fanning out to a subagent per lens. With no `.planr/` folder it answers in chat. It still fans out to independent advisors, the Challenger and the Chair when you name a roster or ask for independent reviewers, and `cycle.md`, `brief.md` and per-lens notes are written only then or when you ask to keep the cycle. The coverage table, decision-changing gaps and a source for every recommendation are unchanged, and notes are validated with `openplanr operate validate-note` when the CLI is installed.
- a13753c: Plan now picks story and task IDs by following written steps, so the OpenPlanr plugins for Claude Code, Codex and Cursor no longer ship a script for it and Plan needs no Node to number your work.
  
  Plan reads `.id-sequence.json` and your existing specs, takes the next free `US-` and `T-` number, never overwrites an existing file, and moves the sequence forward in the same format the CLI writes. Projects planned with either one keep counting from the same place.
  
  Plan waits for, and then stops on, the lock an `openplanr` command holds while it reserves IDs. It can't take that lock itself, so two Plan sessions, or a Plan session and an `openplanr` command, working in the same checkout at the same moment can still pick the same number. Plan in one session at a time, or create specs with the `openplanr` CLI when you need that guarantee.
- 1bfd903: `/release` now does only what you ask. Asking for release notes or a proposed version no longer writes `CHANGELOG.md`, bumps a version or runs tests; those happen when you ask to prepare or cut a release. Collecting changes now reads commit bodies and footers, so a footer-only breaking change is no longer missed, records the base and head revisions, and reports a failing git command instead of treating it as an empty release.
- 551887d: The Release skill now gathers what shipped by following written steps with `git`, instead of running a bundled shell script. The OpenPlanr plugins for Claude Code, Codex and Cursor no longer ship that script.
  
  - It finds the window the same way: your date, else since the last tag, else all history.
  - It lists the five most recent tags, the commits in the window without merges, and the files touched grouped by area.
  - It lists merged pull requests only when they help and `gh` is installed, and it tells you if the `gh` query fails.
  
  Nothing changes in how you ask for a release, with or without the CLI installed.
- eb40e9b: `/ship` now finds verification checks by reading the task's test requirements, repository instructions, package scripts and CI config itself, so the plugin no longer bundles a discovery script that needed Node. If `openplanr` is on your `PATH`, `openplanr ship checks` still adds its completeness report. It always lists the pre-commit and pre-push hooks when present, and lists every CI job a `changes` job gates as conditional, running it when a local equivalent exists.
- 1bfd903: Spec, Plan, Plan Review, Operate, Ship and Release now read the files your request names plus `AGENTS.md` and `CLAUDE.md` in one batch, and widen the search only when something is missing or contradictory. Their closing summaries share one set of rules, and Spec checks its work with `openplanr spec validate <SPEC-ID>` when the CLI is installed, while Plan can add `openplanr spec sync <SPEC-ID> --dry-run` to its own checks.

### Patch Changes

- b9bd7ff: Keep backlog listings available when individual items contain invalid metadata, with warnings identifying each affected file and field. Read block-list file paths, treat blank scheduling values as absent, and normalize empty metadata from custom templates.
  
  Linear label IDs now persist correctly between pushes.

## 3.5.0

### Minor Changes

- 83529dd: You can now work on a local design from the CLI with `openplanr design`:
  
  - `inspect`, `validate` and `render` check and render a design document.
  - `open` starts the local design studio, and `studio status` and `studio stop` report or stop it from another terminal, including a studio a design skill started.
  - `view-context`, `export`, `verify` and `handoff` report what the studio shows, export standalone HTML, record a browser check and read the review handoff.
  - `fonts fetch` downloads open-license fonts into the design.
  - `capabilities --json` reports which design command contract your install serves.
  
  These commands need the optional `planr-pipeline` package. Without it, `openplanr design capabilities` still succeeds and reports `E_DESIGN_RUNTIME_MISSING`, and the other commands stop with that code. Reinstall with `npm install -g openplanr`, without `--omit=optional`.
  
  `openplanr artifact open` on a design gives the same reinstall step when that package is missing.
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

## 3.4.0

### Minor Changes

- 6a629c8: `/diagram` now draws bar, line and scatter charts with labelled axes and a mark for every data value, instead of generic boxes.
- 4c87858: Delegated runs now hand their work back through a Git branch. Each new run works on its own branch from a base commit that holds your selected files, and `apply` uses `git apply` to leave the same uncommitted diff as before.
  
  - If you edit another part of a file the delegate changed, the two edits now merge. An edit to the same lines still blocks, and the blocked result names the file.
  - Checks run on your last commit plus the selected files and the delegate's changes. Your other uncommitted files are no longer part of the checks; the report lists them.
  - A change to a submodule pointer blocks review, because `git apply` cannot update it. This holds when `ignore` settings hide the submodule.
  - Branch switches, amends, resets, stashes, fetches and tags made during a run are listed in the report and do not block it. The run blocks if its own branch is moved off its base, if your checked-out branch is deleted or picks up the run's commits, or if the restore point of a run that is still being applied or recovered is deleted.
  - A dangling symlink or a submodule in your checkout no longer makes apply fail when you have other uncommitted edits.
  - If an apply is interrupted, `recover` can accept a fully applied patch or roll it back without overwriting your edits.
  
  Runs prepared before this release finish with the helper they started with.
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
- 807f3e5: `/diagram` now draws radar charts for comparing series across at least three categories and polar charts with value-scaled sectors, labelled radial grids and matching legends.
- c1da084: `/ship` now passes the task path and mode to delegated roles, re-runs the checks a delegate reports as passed, acts on warning diagnostics and on the new files a `package-contents` check expects, and maps each check to the acceptance criteria it covers. A new `awaiting-acceptance` outcome marks repository work that only the owner can accept. `/ship` and `/investigate` now report whether an acceptance or regression test actually failed before the change.
- 1b63c8b: `openplanr ship checks --tier push` now lists `npm pack --dry-run --json --ignore-scripts` for each published package that gains non-code files such as JSON data or templates, with the new files to account for: each is in the tarball or deliberately left out. The JSON result moves to schema `1.2.0`.

### Patch Changes

- e25cf67: The delegate skill no longer ships its previous integration path, which copied the checkout and wrote each changed file back itself. New runs already use the run branch handoff. Runs prepared before that change still finish with the helper they started with.
- 5ceb24f: `delegate` apply no longer refuses with `E_INTEGRATION_SOURCE_DRIFT` in repositories that track files also matched by `.gitignore` while the checkout has an unrelated uncommitted edit. When the final checkout or the selected candidate does differ, the refusal lists the first differing paths and whether each is missing, extra or changed. `prepare` rejects glob characters in `scopePaths` and names the literal prefix to use, `review` of an unfinished run names the step that unblocks it, and the operator guide explains how to set Cursor's command allowlist before dispatch.
  
  When Claude Code or Codex settings choose no permission mode, `delegate` now starts Claude Code with `--permission-mode acceptEdits` and Codex with `--sandbox workspace-write` on dispatch and resume, so a stock install can edit files in the run's worktree. Claude's edit mode also runs `mkdir`, `touch`, `rm`, `rmdir`, `mv`, `cp` and `sed` without asking inside the worktree. A mode you configured, such as Claude `defaultMode` or Codex `sandbox_mode`, is left in charge. Shell commands still follow each CLI's own allowlist, and no bypass flag is passed.
- 8a7403c: The design skills now ship a smaller review stage and contract set. Their copy of the review stage leaves out link sharing, the hosted viewer and live rooms, and their scripts no longer bundle the sharing and hosted workspace contracts or the paste and workspace schemas. The studio, prototype, walkthrough and feedback rail work as before, and sharing still runs through the `openplanr` CLI. A portable HTML export from the skills no longer shows a Share button, which could only report that sharing was unavailable.
  
  `@openplanr/protocol` adds a `large-object-limits` entry point, so you can read the resource limits without loading the sharing contracts.
- fd01286: `fonts fetch` no longer leaves empty folders behind when writing to disk fails, and it clears its own staging folders left by an interrupted run. Destinations named `.fonts-fetch-*` are now refused, because that prefix is reserved for staging.
- 6d86c9a: The npm package, README and plugin descriptions now say what OpenPlanr is: the open harness around your coding agent, with plans as files in your repo, checks before you merge, and a record of what shipped. The package keywords drop `sprint` and `user-story` and add `code-review` and `agent-harness`. Commands and behavior are unchanged.
- 8e3991b: The Claude plugin directory keywords now match what OpenPlanr is: `coding-agents`, `agent-harness`, `code-review`, `planning` and `verification`. Managed blocks the CLI writes into your files now say "managed by openplanr CLI"; existing blocks are still recognized and update on the next write.
- 1ba15eb: `/ship` and `/investigate` no longer ask a question when an acceptance or regression test already passes before the change; they narrow or strengthen the test themselves and report it. `/ship` now reports a check that `ship checks` could not run, such as tsconfig coverage when TypeScript cannot be loaded, and verifies that concern itself.

## 3.3.0

### Minor Changes

- 12664ad: The design skills can now save real typefaces with `node scripts/design.mjs fonts fetch --family "Inter:400,600" --dest <design>/source/assets/fonts`. It downloads Latin `woff2` and license files from Google Fonts for up to two OFL or Apache families, three weights each, and writes a local `fonts.css`. Other licenses are refused and a failed download leaves nothing behind. Hosts that allowlist domains need `raw.githubusercontent.com`, `fonts.googleapis.com` and `fonts.gstatic.com`.
- cc55ef1: `openplanr ship checks` now reports changed files a passing run may not have checked: untracked files that tracked-only checks such as lint-staged cannot see, and new TypeScript files that no tsconfig includes. The JSON result moves to schema `1.1.0` with a new `coverage` field.
- 34cc3ca: Adds `openplanr spec validate <specId>`, a read-only check of a spec against the specification contract: frontmatter schema, the 13 headings in order, and `AC-NNN` ids on acceptance criteria. It prints each violation and exits 1 if any are found. `--json` gives machine-readable output.
  
  `openplanr spec promote` takes `--dry-run` to validate and print the handoff command without writing. `spec create` and `spec shape` now number acceptance criteria `AC-001`, `AC-002` and so on, so new specs pass validation.

### Patch Changes

- ae8c1fe: Panning and zooming in the design studio is smoother: wheel and pinch input no longer forces a layout on every event, and the minimap no longer forces one when it redraws during a pinch zoom.
- e094d32: Plugin inspection no longer hangs on a slow `claude --version` or `codex --version`. After 5 seconds it reports the runtime as present with an unknown version.
- ae8c1fe: Plan and Ship keep small, coherent work in the main session and delegate only bounded work that benefits from isolation or parallel execution. Native role metadata now points at the generated Claude agents, and persistence work goes to the backend role.
- 1354de0: `openplanr setup` removes legacy Claude project agents it can verify are unchanged, with backup and restore. Edited, unknown and symlinked files are left alone, and `openplanr doctor` lists any legacy paths that remain.
- 7c7b840: Claude Code now loads the investigate skill when you ask it to investigate a failure without fixing it yet, and the ship skill when you ask it to plan and implement an accepted change. Codex and Cursor get the same updated skill descriptions.
- 7f46e96: In headless runs where no one can answer, the spec skill no longer asks. It picks the repository-backed or recommended default and records each choice as an `Assumption:` bullet under `## Notes for Decomposition`. Interactive runs are unchanged.
- 7e346a6: The dashboard List keeps its filters, sort, compact setting, page and selected row when planning files update live.
- ae8c1fe: Design skills can now author theme and state variants with typed props instead of copying source files. Existing designs without props render as before.

## 3.2.0

### Minor Changes

- 085c665: Support content-sized design frames with `height: "auto"`. Size studio boards from rendered content while keeping grid rows stable, preserve numeric feedback coordinates and exports, and audit vertical overflow, positioned content outside frames and root box sizing.
  
  The v1.20.0 design document schema retains `schemaVersion: "1.0.0"`, including auto-height frames. Use `height: "auto"` for pages that scroll. Treat vertical overflow, positioned content outside frames and root box sizing as errors throughout a document with any auto-height frame; all other documents receive warnings that do not block verification or handoff readiness. Layout and schema version never affect severity; migration and dragging preserve fixed-frame warnings.
  
  Ignore legacy personal canvas positions when detecting share updates. Accept existing position-based fingerprints while those positions still match; an older share whose personal positions have since changed can report one update until explicitly republished.
- 085c665: Use the shared canvas engine for design studio navigation, fitting and chrome safe areas while retaining saved board layouts and artifact preview state.
- 99b195c: The design skills now push for a deliberate look instead of generic defaults. A design names its direction and the one thing a viewer should remember. New products without a brand start from two to four quick direction sketches for you to pick from, unless you leave the choice to the skill. Type and color stay within a small system, common generic choices are named and avoided, and landing pages follow a clear order, with realistic sample prices and quotes marked as samples for you to replace.
  
  Designs can also carry real typefaces. Openly licensed font files saved in a design are embedded when it renders, so it still opens offline and fetches nothing; without them, the design uses a named system font stack and says which one.
- 085c665: Store canvas board positions, optional board titles and section headings in the authored design document. The local studio saves dragged positions to the document and supports undo and redo; portable studios retain moves for the session. Existing documents keep their computed grid unless legacy studio-state or browser positions can fill missing exact board keys. The studio migrates those positions in one layout revision that is not undoable in the session, then removes them from personal state after saving; without a server, they apply for the session only.
  
  The `DESIGN_DOCUMENT_SCHEMA` export now points to the v1.20.0 design document schema. Review bundles retain authored layout and omit legacy personal positions; layout-bearing bundles use the additive v1.20.0 review bundle schema.
  
  The v1.20.0 design contract retains authored `schemaVersion: "1.0.0"` for fixed and auto-height frames, and the frozen Protocol 1.9 schema remains unchanged. Vertical overflow, positioned content outside frames and root box sizing are errors throughout a document with any auto-height frame, and warnings otherwise. Layout and schema version never affect severity.
  
  Use a plain studio canvas ground from the theme's stage surface token, preserving board edges and shadows and the diagram editor's dot grid.
  
  Keep unsaved board moves in the browser draft across reloads and replay their absolute positions against the current layout revision when authored content is unchanged. Report and discard stale moves when authored content changes. Preserve layout save failures and their Retry action over view-context notices; after a studio restart, keep pending moves and offer Reload. Keep the header unsaved until layout recovery completes, and report preview readiness with the revision adopted after legacy layout migration.
- e49d598: `/planr:design` now designs on the host's own design canvas when the host can publish one. It says so in one line, notes that the canvas is published to the host's service and private until shared, builds one board per screen with the primary journey interactive, and keeps the board sources in the project. It still writes the ten-section `design-spec.md`, now with the canvas link, so `/planr:plan` works as before. Say "use the local studio instead" to keep the local studio, for example for an encrypted company review. Hosts without a design canvas keep the local studio unchanged.
- 085c665: Publish live local Studio selection, visible boards, view and unsaved state to a validated view context file. Add a design utility reader and skill guidance for resolving viewer-relative edit requests against the current revision.
- 9bdcd2e: New `openplanr ship checks` lists the checks a change needs, read from your GitHub Actions workflows, husky and pre-commit hooks, package scripts and the task's Test Requirements. It never runs them. Pick a tier with `--tier task|story|push|planning`; without it you get `task`, or `planning` when only `.planr/` files changed. `--json` returns a versioned result.
  
  CI `run` steps come back verbatim, multi-line ones included, with the working directory CI uses and a pointer to the workflow line. A step that only calls a package script is listed once. The build comes first when CI runs it. Static matrix values are expanded, and anything else with an expression is marked for review. Checks that only see tracked or staged files, such as lint-staged, are marked `tracked-only`. Prose Test Requirements and acceptance IDs are returned as entries, and existing tests that mention a name your change exports are listed. A workflow that fails to parse is reported as an error and the result says `complete: false`, so a broken workflow never looks like no checks.
  
  Ship now uses this command to find its checks, and falls back to its packaged helper when the CLI isn't installed.
- d391097: Ship and Investigate now keep what they notice outside your task. Each finding is listed with its evidence and severity, apart from anything that blocks the task, and offered as a backlog item: one question files all, some or none of them, and anything already in your backlog is shown as tracked instead of filed again. Runs nobody can answer report findings without filing them, unless `.planr/config.json` sets `"findings": { "unattended": "file" }`. Filing works without the CLI installed and writes the same file `openplanr backlog add` does.
  
  `openplanr backlog list` and the other list commands now show each item's title, `Created` prints the path relative to your project, acceptance criteria passed as a list are written one per line, and top-level settings you add to `.planr/config.json` are kept when OpenPlanr saves it.

### Patch Changes

- 05c76ed: `openplanr backlog add` and the backlog helper in Ship and Investigate now reject a priority other than critical, high, medium or low, from `--priority` or from `--data`, and name the value they rejected. Existing backlog items with other priorities still load and list. The CLI reports a rejected priority as `E_BACKLOG_INVALID` and a create command without a title as `E_PLANNING_INPUT_REQUIRED`, instead of as an unexpected failure.
- 1a4e6b1: Commands that save `.planr/config.json` now keep settings you add inside its sections, such as `outputPaths` or `findings`, instead of dropping them.
- a966062: The connectors page now describes only the Linear sync token: where it is stored and that it is sent only to Linear.
- 085c665: Handle board wheel and Safari pinch gestures through the artifact bridge while preserving direct interaction with every board in Interact mode. Keep board titles clear of chrome when fitting or centring boards.
  
  Apply the current canvas gesture state when board bridges become ready, reload, or mount within the frame budget so late previews also prevent browser page zoom.
- 085c665: Keep canvas section headings readable, fit boards around the measured toolbar, and show accurate review status and board dimensions. Inspect every board during full browser audits within the live frame budget.
- ef83613: When you leave the canvas with commenting on and open a screen in Prototype or Walkthrough, the studio reloads that screen once, which makes clicks into it less likely to stop reaching it. Other view switches keep the screen as it was, including what you typed and where you scrolled.
- 085c665: Audit every board within the live frame budget, keep section headings and board titles readable at Fit, and show frame dimensions once.
- 085c665: Wait for browser frame attachment before auditing mounted design boards and report frame loading and panel visibility restoration failures.
  
  Hold design frames during rendered audits so competing viewport demand cannot evict or cancel them. Queue demand while held frames fill the budget, resuming after release.

## 3.1.1

### Patch Changes

- 4a45357: `openplanr upgrade apply` now updates the copy of OpenPlanr you ran, even when `npm` on your PATH belongs to another Node install. Before, it could install the new version somewhere else, then undo it and say the registry didn't have the release yet. If it can't write to that install, it stops before changing anything and prints the command to run. When an upgrade still fails, the message names the folder it checked, the version it found and every `openplanr` on your PATH, and it only mentions the registry when the release really isn't published.
  
  `openplanr doctor` now warns when more than one `openplanr` is on your PATH, and lists each one with its version.

## 3.1.0

### Minor Changes

- c689d70: The status, sprint and sync skills say what they do with nothing connected and what a connected project tracker or source control adds. Before sprint or sync changes any tracker issue, they list every issue they will create, update, close or reopen, write only on your request or approval, and then report the items that were not updated.
- 0cfc91e: The Claude, Codex and Cursor plugins include `CONNECTORS.md`, which lists the chat, project tracker and source control products OpenPlanr works with and the step to connect each one in your host. The status, sprint and sync skills now refer to a project tracker or source control connection and point to that list when one is missing.
- 5514131: `openplanr init --repair` adds a missing `targets` or `createdAt` to an existing `.planr/config.json` and keeps every other setting. It shows each field and value before writing and asks to confirm. A config error now names `.planr/config.json` and points to the repair, and `openplanr init` on an existing project fails with `E_ALREADY_INITIALIZED`, suggesting `--repair` or `--force`.
- 9d60c2d: Two new skills, both run only when you invoke them. `/planr:share` turns the status report, the current sprint or the latest release notes into a team update, shows you the exact text and destination, and creates a chat draft for you to send once you approve; with no chat connected it prints the update ready to paste. `/planr:connect` reports which chat, project tracker and source control connections your host has and shows how to connect the missing ones through the host. Neither asks for or stores a credential.
- b9d672e: Skills can be marked as run only when you ask for them by name. Claude Code skills marked this way carry `disable-model-invocation: true`, Codex skills set `allow_implicit_invocation: false`, and Cursor rules apply only when you mention them. The generated `CLAUDE.md` and `AGENTS.md` list such skills as user-invoked, so the agent points you to them instead of running them.

### Patch Changes

- 2909ef6: `openplanr setup --runtime claude` no longer fails when the local Claude plugin marketplace was registered by another OpenPlanr install. Setup now shows both locations and points the marketplace at the install you are running. Your plugin data is kept. `openplanr doctor` reports when the marketplace points at a different install.
- 17a7b18: The npm package keywords describe OpenPlanr as agent skills for Claude Code, Codex and Cursor.
- 2c96482: - The dashboard's command palette button and Operate inbox tabs now have accessible names that match their visible text, so voice control and screen readers find them by what's on screen.
  - The diagram studio fits the drawing after its toolbar finishes laying out, so the first view no longer opens slightly zoomed out.
  - The dashboard and the diagram and design studios now bundle React 19.3 and radix-ui 1.8.
- c3329c0: The plan skill's ID helper now accepts only the planning folder your `.planr/config.json` configures, including an empty one in a new project. For any other folder it stops with an error naming the config it checked and the folder it expects, instead of offering `US-001` and `T-001`. It no longer creates the folder when reserving IDs.
- dddc3ca: After a user-scope `openplanr setup`, `openplanr doctor` in another project no longer warns that no managed runtime setup was found, and `openplanr init` no longer suggests installing a host plugin that is already set up.
- 575e84c: `/planr:share` formats a Slack draft in the standard Markdown that Slack's connector expects, and keeps Slack's own syntax for text you paste. It treats a chat app name such as `slack` as the app rather than a channel and still asks where to post. With no OpenPlanr project in the folder, it asks which project to use instead of guessing. `/planr:connect` accepts a product name such as `linear`, and reports a connector that is set up but not signed in, with a pointer to the host's connector settings.
- da7e6b3: `/planr:ship` runs each check on its own or with `set -o pipefail`, so shortening a check's output no longer hides a failure. Ship now names the verification helper's `--project` and `--task` arguments, and the helper prints its usage when it gets a plain path.
- 4fd58da: The CLI now ships the Protocol spec, story and task schemas, so it validates planning frontmatter without the optional `planr-pipeline` package, for example after `install.sh --minimal`. Invalid frontmatter is rejected before anything is written.
- 299a81c: The JSON Schema validator now enforces `exclusiveMinimum`, `maxProperties`, `dependentRequired` and `unevaluatedProperties`. Data that breaks these constraints in the packaged schemas is rejected. A schema keyword or `format` the validator doesn't support is now reported as an error instead of being ignored.
- 08c8b4c: The JSON Schema validator now reports a `$ref` it cannot resolve, or one that loops, even inside `not`, `if`, `anyOf` or `oneOf`, where it used to pass silently. A supported keyword with a malformed value, such as `minimum: "3"` or `required: "id"`, is now an error instead of being ignored.
  
  A schema that refers to itself now validates data that nests through it, such as a tree of nodes, instead of reporting a circular reference.

## 3.0.1

### Patch Changes

- 0b4992c: Expose the shared authored diagram review projection for browser callers without filesystem dependencies, preserving graph, geometry and validated source identity while excluding private source correspondence.
- 0b4992c: Add revision-aware company workspace contracts for project and artifact catalogs, fixed-revision guest access, publication recovery, and project archive and restore. Browser consumers can validate these records while existing contracts remain readable.
- 0b4992c: Studio and diagram toolbars switch to a compact layout when their controls stop fitting rather than at a fixed width, list actions before view tools so visual and keyboard order match, keep titles readable beside navigation controls, and return keyboard focus to the menu trigger when the layout reflows.
- 0b4992c: Retain independent diagram edits during concurrent saves, require explicit overlap choices, and preserve exact retries through recovery. Trusted hosts can present one comparison dialog without changing standalone editing.
- 46337d9: `openplanr upgrade status` recognizes the Claude plugin when it was added from the Claude plugin directory or another marketplace, and shows where it came from. It no longer suggests installing a second copy beside it: when that plugin is older than the CLI, status reports the coding agent as behind and explains that Claude updates the plugin.

## 3.0.0

### Major Changes

- 7dba887: `openplanr` versions return to plain SemVer from 3.0.0: patch releases for fixes, minor releases for features and major releases for breaking changes. Releases 2.2639.0 to 2.2641.x were numbered `<major>.<YYWW>.<n>` by release week. Version checks such as `openplanr upgrade` compare versions numerically, so 3.0.0 is newer than every 2.x release.
- 625c09f: Drop Node.js 20, which reached end of life in April 2026. This is a breaking CLI change: `openplanr` now requires Node.js `^22.13.0 || >=23.5.0`, and the pipeline and Protocol require Node.js 22.13.0 or later.
  
  Run `node -v` to check your version. If it reports v20, or a 22 release below 22.13, install Node.js 24 LTS or Node.js 22.13 or later, then rerun the installer or `npm install --global openplanr`.
  
  On Node.js 20 the install scripts stop before installing anything with `E_NODE_VERSION: OpenPlanr requires Node.js ^22.13.0 || >=23.5.0; found v20.x.y.` `npm install --global openplanr` only warns about the engines range, and `openplanr` then stops before loading anything with `E_NODE_VERSION: OpenPlanr requires Node.js ^22.13.0 || >=23.5.0; found 20.x.y.` `openplanr-pipeline doctor` fails its Node.js check with `Node 20.x.y does not satisfy engines.node >=22.13.0`, and the delegate skill's probe reports that Node 22 or later is required.
- a2f5967: Remove the `planr` and `planr-pipeline` commands. They were kept for one release after the rename to `openplanr`; this is a breaking change for anything that still runs them.
  
  Replace `planr <command>` with `openplanr <command>` or the short alias `opr <command>`, and `planr-pipeline <command>` with `openplanr-pipeline <command>`, in scripts, shell aliases and CI. Upgrading with `openplanr upgrade apply`, the installer or `npm install --global openplanr` removes the old `planr` and `planr-pipeline` links. Then run `openplanr doctor`: if it reports installed skills or rules that still run `planr`, rerun `openplanr setup` for the hosts it names, or update the plugin, and restart the agent. The `planr` npm package is a different product; don't install it to restore the old command.
  
  Skill names such as `/planr:plan`, the `planr` plugin, the `planr-pipeline` npm package and the `.planr/` folder are unchanged.

### Patch Changes

- 7038c01: Keep Studio view controls centered in their workspace and actions usable on narrow screens and with enlarged text. Shared dialogs, drawers and menus preserve keyboard focus, while changing views retains prototype state, camera position and annotation drafts.
- 50fb215: The plan skill now ends with the host's ship command, `/planr:ship T-NNN` in Claude Code, `$planr:ship T-NNN` in Codex or the `planr-ship` rule in Cursor, instead of `/planr-ship` and `$planr-ship`. The pipeline's plan procedures point to `/planr:plan` instead of the retired `planr spec decompose` command.
- 9c72b57: The Claude plugin's documentation link points to the OpenPlanr docs at https://openplanr.dev/docs instead of the getting-started guide on GitHub.
- 2ed98ac: After a CLI upgrade, `openplanr upgrade status` reports `agents-behind` instead of `incompatible` when only your coding agents need updating, and lists the commands to run. When a file in an installed runtime package was edited, `openplanr runtime update` and `openplanr setup` name the file and stop, and `openplanr doctor --fix` restores the package from the CLI after you confirm, backing up the changed files first; `upgrade status` points there instead of at a step that would fail. Error messages keep relative paths such as `skills/delegate/scripts/context.mjs` intact.

## 2.2641.2

### Minor Changes

- ac4c5c4: The sync, sprint and status skills reach GitHub and Linear through your coding agent's own connection, or the GitHub CLI when it is signed in, and name the connection to add when one is missing. They no longer use the Linear token that `openplanr linear` stores; `openplanr linear` keeps working in a terminal. After `openplanr sprint apply`, the sprint skill updates the issue linked to each changed item.
- ac4c5c4: **Breaking:** `openplanr report --push slack` is removed, together with the `distribution.slackWebhookUrl` and `distribution.slackChannel` settings, so the repository config holds no webhook secret. It ships in a minor release as a deliberate exception to the major-release rule, because the push kept a webhook secret in a committed file. `--push github` is unchanged, and a rejected target now stops the command before anything is written or pushed. If your config had a webhook URL, revoke the webhook in Slack, since the URL sat in a committed file, then delete it from `.planr/config.json`.

### Patch Changes

- f91ca0a: `openplanr rules generate` keeps apostrophes in the agent descriptions it lists in `CLAUDE.md`, so "the project's stack" no longer renders as "the projects stack".
- ac4c5c4: The database agent no longer reads `DB_PASSWORD` or passes any password or connection string. It connects only where the database client signs in on its own: a PostgreSQL service with `~/.pgpass`, a MySQL login path, MongoDB OIDC, X.509 or AWS authentication or a local server without authentication, or a trusted MSSQL connection. Without one, it asks you to set one up or run the scan yourself.
- 96f616b: `delegate` classifies credentials by syntax. Member references such as `config!.apiKey` in code, type annotations ending in `;` or `,`, and self-describing test values such as `test_secret_must_be_…` now reach the delegated agent unchanged, while recognizable credentials, private keys and credential files stay blocked. A blocked source lists masked findings with location, rule and confidence; for an optional source they appear only in the prepare preview, never in the delegated context. After you confirm that a specific finding is not a credential, `prepare` accepts it through `credentialResolutions` for those exact bytes only, and the preview lists every accepted resolution.
- ac4c5c4: `delegate` checks a local model server without sending a token: it no longer reads or sends `LM_STUDIO_API_KEY`, `LM_API_TOKEN` or the Claude `ANTHROPIC_AUTH_TOKEN`. A server that requires sign-in is reported as not checked, and the run can still start with the delegated agent's own sign-in.
- d2ef7a8: The Claude Code plugin pre-approves no tools: the seven Operate review skills drop their `allowed-tools` grant, so the package qualifies as instructions-only and every write follows your normal permission prompts. An Operate lens run on its own now creates the same `.planr/operate/<date>-<slug>/` cycle `planr-operate` creates, with a one-lens roster, so the dashboard lists it.
  
  Role agents are simpler and current: descriptions no longer route by task file names or pipeline step numbers, legacy role names are gone, and most roles inherit the session's tools. The QA agent denies the file-editing tools and the DevOps agent keeps no shell; both boundaries are documented as what the host enforces. Plan decomposes a story into coherent, independently verifiable tasks split by ownership instead of a fixed one-or-two-task count.
- ac4c5c4: Local Studio and review servers take their control token in a dedicated header. A Studio started by the previous version is still listed, reused, exported from and stopped. Older OpenPlanr versions cannot use a Studio started by this one, so stop running Studios with `openplanr server stop --all --yes` before switching to an older version, including an older `npx` run or a project-local install. If an older version reports "Local Studio owner state is unsafe or malformed", stop the Studio with this version. If no Studio is running, delete the `state-*.json` and `instance-*.json` files in `~/.planr/artifact-daemon/` (under `PLANR_HOME` when it is set).
- b347c06: `openplanr spec sync` recognizes a `specId` written without quotes, adds a missing one after an unquoted `id`, and reports a repair only when it makes one. It previously reported adding `specId` to every story and task the plan skill writes while leaving the files unchanged.
- 58430d8: Local Studio previews now give prototypes the bounded prototype-state API and each screen's logical id, so prototypes that keep state across screens work in local review. Stored artifacts are unchanged.
- ac4c5c4: `openplanr github sync` treats an open issue as matching every status except `done`, so pulling no longer resets in-progress or planning items to `pending`. A closed issue marks its item `done`, and an issue reopened after its item was done marks it `in-progress`. `openplanr github push` closes the issue of a closed backlog item instead of reopening it, and leaves the issue of a promoted one as it is. `openplanr linear push` errors list every pushable prefix, including `QT-` and `BL-`.

## 2.2641.1

### Minor Changes

- d4f1cc8: The command is now `openplanr`, with `opr` as its short alias. `planr` keeps working in this release and prints a one-line notice; it will be removed in the next release, so switch scripts, shell aliases and CI to `openplanr` or `opr`. `openplanr doctor` reports installed skills that still use the old command and how to refresh them. Skill names such as `/planr:plan`, the `planr` plugin and the `.planr/` folder are unchanged.

### Patch Changes

- 9557ccf: `@openplanr/protocol/names` exports `PLANNING_FOLDER` and `CLI_COMMAND`, the planning folder and command names. The CLI, the pipeline and the bundled sync skill read them from there instead of spelling them out. Output is unchanged.
- 28bee48: The pipeline command is now `openplanr-pipeline`. `planr-pipeline` keeps working in this release and prints a one-line notice; it will be removed in the next release, so switch scripts to `openplanr-pipeline`.
- d4f1cc8: OpenPlanr no longer writes into a `.planr/` folder it didn't create. When that folder has no OpenPlanr `config.json` but holds other planning files, `openplanr init`, project setup, provenance appends and design taste updates stop and list what they found. Move or rename that folder, or use OpenPlanr in another repository.
- 54dda4d: The estimation guide that `openplanr init` writes no longer documents the removed `estimate` command, and the pipeline's SHIP procedure and docs call `openplanr-pipeline` instead of the removed pipeline command.

## 2.2641.0

### Patch Changes

- 9b44c2d: Align Design Studio mode controls with header actions, including consistent phone touch targets and visible hover, selected and keyboard-focus states.

## 2.2640.9

### Patch Changes

- 5c51ad8: Improve offline Studio and review runtime packaging while preserving existing designs and installations. Verify packaged files before publication and restore the previous package if an update fails.
  
  Use profile-specific authentication for local model diagnostics.

## 2.2640.8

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

## 2.2640.7

### Patch Changes

- 390d731: New backlog items now end with the supported closing command `planr backlog update <id> --status closed` instead of nonexistent close/promote commands.
- bd60e33: Keep Codex setup and repairs in the selected native profile, report installed skill paths and separate package/skill versions, and distinguish cached upgrade evidence from a fresh registry check.
  
  Runtime updates refresh only the selected coding agent and preserve its saved scope and Codex discovery mode unless a scope change is explicitly requested. Other agents and native profiles keep their managed files and recovery records.
  
  Setup failure recovery checks captured and applied file identities before restoring anything, preserving unexpected concurrent edits for inspection.
- 390d731: Show concise company sign-in and sign-out confirmations, with a simple logout instruction when a sign-in already exists. Keep detailed results available through `--json` and retain recovery warnings.
- 390d731: Delegate an implementation scope through the signed-in Claude Code, Codex or Cursor CLI. New native runs inherit the selected CLI's trusted configuration, tools, permissions and sandbox controls. Show the engine, model selection, routing, configuration trust and working directory before dispatch. Profiles are optional, native summaries remain readable, and permission requests or denials require attention without weakening the CLI's safeguards. Ordinary Ship remains host-native, and no public delegate CLI command is added.
  
  Prepare dependencies once, keep complete readable task context, save focused independent check evidence and show phase timings. Continue only the recorded native session, integrate reviewed changes as an uncommitted diff while preserving concurrent edits, and remove the run's owned worktree after successful integration unless retention was requested. Retained legacy runs use their pinned helpers unchanged; generic adapters remain experimental under their existing protocol.
- c9c2cf6: Report a Codex session that permits only filesystem reads as needing native permission resolution, retaining its exact session for continuation.
- f27d487: Make Design Studio notifications dismissible, keep repeated dismissed sync warnings closed, and clear save warnings after a successful retry while preserving unsaved drafts.
- f27d487: Make local Design Studio previews load selected screens with bounded frames, phase diagnostics and retry. Share authored sources across responsive views, support protected Studio routes and exact service lifecycle, preserve durable feedback and explicit offline imports, and add screen search, actual-size inspection and navigation links. Keep legacy artifact contracts and hosted publication limits compatible.
- 390d731: Display rendered diagram shapes directly on the studio canvas, remove the white page and shadow, and strengthen neutral shape fills while preserving saved geometry and export bytes.
- 390d731: Preserve saved skill discovery and installation scopes during doctor repair, reconcile stale managed Codex plugin registrations through native commands, and show grouped repair previews with exact JSON evidence and host restart guidance.
  
  Retire the managed Codex plugin when switching both user and project scopes to project skills, while preserving global plugins during project-only setup.
- 390d731: Use native Claude Code, Codex and Cursor execution for delegation, with optional profiles, plain summaries, focused independent verification and safe owned-worktree cleanup.
  
  Allow source expressions and explicit dummy values in delegation context while retaining credential file and token detection.
  
  Honor explicit Claude configuration during dispatch and continuation, and safely integrate into linked worktrees on a different filesystem from Git metadata.
- bd60e33: Keep `planr context` stdout valid JSON for scripts, with its evidence summary on stderr. Limit scoped planning export evidence to stories and tasks under the selected epic while retaining complete unscoped exports.
- f27d487: Share large designs through resumable, authenticated resource uploads and load only the selected view's resources. Use one compact Studio header with accessible menus, colorful artifact labels, stable canvas mounts and dismissible notices. Preserve drafts and exact feedback retries across interruption, offline use and concurrent tabs. Add separate room read, write and management capabilities, owned server lifecycle commands, safe company publication recovery, a versioned diagram palette and measured text and connector quality diagnostics. Existing saved revisions remain readable; hosted services must adopt the new formats before new clients create them.
  
  CLI credentials and company sign-in metadata now honor `PLANR_HOME`. When the selected home has no prior record, private legacy files are copied without changing the originals; existing destination records stay authoritative. Migration receipts prevent deleted records from being imported again. Unsafe or incomplete records require recovery rather than being treated as absent.
  
  Trusted preview hosts can opt into review selection without remounting the authored prototype or interrupting its local form state, including canonical Diagram element targets. Native taps on passive Diagram SVG select elements while Review is enabled; returning to Interact restores authored behavior.
  
  Keep large canvases responsive across browsers while preserving layout, camera controls and preview state.
- 390d731: Simplify setup around OpenPlanr skills, show installation destinations and backed-up file replacements, and provide scope-aware recovery guidance without changing existing installation IDs or flags. Project-only Codex setup preserves the existing global plugin configuration.
- bd60e33: Correct supported Node.js versions to match the installed production dependencies. The CLI now checks support before loading prompt modules and gives an actionable error in startup, setup, doctor, and installers. Pipeline, Artifact, and Design declare their parser's Node.js 20.19 minimum. Standalone Protocol retains its Node.js 20 import contract.

## 2.2640.6
### Patch Changes

- 5c43f3a: Shared diagram reviews show the canvas status as a small caption instead of a line
  above the drawing, and space the selected element's actions as the local review does.
  The navigator names an unlabeled connection by its endpoints, such as "Owner shares the
  diagram → Reviewer opens the link". Elements without a description no longer show
  placeholder text.

## 2.2640.5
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

## 2.2640.4
### Patch Changes

- fcc1c89: Design Share stores each repeated screen, script and style once and compresses the review before encrypting it, so large designs fit the upload limit. A 13-screen design at three sizes shrank from 19 MiB to 0.24 MiB. Links shared earlier keep opening.

## 2.2640.3
### Patch Changes

- 496cd13: `planr upgrade apply`, `planr runtime update` and `planr setup` now print only what changed. After an upgrade you see the new version, up to five highlights per release with a link to the full release notes (`--notes full` prints every entry), and one command per installed coding agent, planned by the newly installed CLI instead of the version you upgraded from. `planr runtime update` prints one line per coding agent and which ones to restart; `--verbose` adds the changed files and `--json` prints the full result.

## 2.2640.2
### Patch Changes

- d18b1cc: Honor backlog priority supplied through `--data` when no `--priority` flag is given. New backlog files keep priority in frontmatter only, and updating an older file also updates its existing body priority so the two values cannot disagree.
- 0fe7327: The design studio, the design board and `planr artifact` reviews now render up to 100 MiB of HTML in total, up from 10 MiB, so a large clickable prototype renders at every frame size. Share links keep their current size limits.

## 2.2640.1
### Patch Changes

- 3e358fc: The Claude Code plugin no longer ships each skill's `openplanr.skill.json` build manifest; the Codex plugin keeps it.
- 3e358fc: The package README says 25+ skills instead of an exact count.
- 3e358fc: The local Claude Code and Codex marketplaces name OpenPlanr as their owner and list the plugin with its description.
- 3e358fc: The Claude Code and Codex plugin manifests now carry the README headline as their description.
- 3e358fc: The CEO, CTO, CPO, CMO, COO and challenger review skills no longer pre-approve `git log`, `git show` and `git diff`; running them follows your Claude Code permission settings.

## 2.2640.0
### Patch Changes

- 74fd3a5: The bundled design helper in the design, design-loop, design-review and plan skills now ships as `scripts/design.mjs` plus flat sibling `scripts/design-*.mjs` modules, each under 256 KiB and unminified, so the Claude Code plugin meets the plugin directory's per-file size limit. Commands, flags and output are unchanged. The skill registry and the pipeline's protocol projection carry the new resource digests.
- 382ce7c: The Claude Code plugin now ships an icon, credits OpenPlanr as its author, and declares its privacy policy, terms of service, support and documentation links for the plugin directory. The executive review skills (CEO, CTO, CPO, CMO, COO, challenger and chair review) now pre-approve file edits only under `.planr/operate/`, where they write their notes, instead of any file; writes elsewhere ask first.
- b6a77c6: The `planr-sync` skill's bundled helper no longer talks to Linear or reads `PLANR_LINEAR_TOKEN`. Linear synchronization runs through the host's Linear connector or the `planr linear` CLI, which stores its own token. To migrate, run `planr linear init` once, audit with `planr linear sync --dry-run`, and create or update issues with `planr linear push <artifact-id>`. `sync.mjs linear …` now exits with `E_SYNC_USAGE` and names these commands. GitHub and local reconciliation are unchanged and still need no CLI.

## 2.2639.5
### Patch Changes

- 7ea63db: Creating an artifact (`planr backlog add`, `planr epic create` and the other create commands) no longer reissues the id of a removed item, continues past 999 (`FEAT-1000`), gives concurrent runs different ids, and ignores `SPRINT-NNN/` notes folders; issued ids are recorded as empty files in each artifact folder's `.issued-ids/`, which belongs in version control with the rest of `.planr/`. `planr <type> list` now shows ids past 999, in numeric order.
- ec8b895: `planr github sync` now reads the upper-case issue states `gh` reports, so pull no longer resets artifacts linked to closed issues to `pending`, push closes or reopens only the issues whose state differs, and the default direction reports a conflict only where the two sides disagree. An issue number that names a merged pull request counts as closed, and `planr github status` marks an issue it could not fetch as out of sync.
- cea5634: Landing custody now clears a stored `recovery_required` receipt when the rollback or compensate intent is committed, so a landing host built on it can dispatch the recovery instead of failing with `LANDING_BINDING_MISMATCH`.
- 2e5d794: A `reportLinter.vaguePhrases[].pattern` in `.planr/config.json` that is not a valid regular expression, or that can match empty text such as `(soon)?`, now fails config loading with `E_CONFIG_INVALID` naming the field and the pattern. Before, `planr report`, `planr report-linter` and `planr voice` failed with a raw `SyntaxError` or looped until the process ran out of memory.

## 2.2639.4
### Patch Changes

- c373710: Positional artifact ids must now look like an artifact id such as `US-001` (an uppercase prefix, a hyphen and three or more digits). `planr <type> show|update`, `planr update`, `planr spec shape|show|status|destroy|attach-design|promote|sync`, `planr sprint refinement|diff|close|apply`, `planr template save`, `planr github push` and `planr linear push` reject anything else with `E_ARTIFACT_ID_INVALID` instead of printing another artifact for `.*`, resolving the bare prefix `SPEC` to the first spec, or crashing on `(`. Artifact, Gherkin, spec, managed-block and id-prefix lookups now match names literally.
- d07ea67: The one-time migration of `~/.planr/credentials.json` now moves only the CLI's own keys and leaves other entries, such as the design engine's `openai_api_key`, in the file, deleting it only when nothing else remains. If an earlier run moved the design engine's key, store it again with the design engine's `setup` command or set `OPENAI_API_KEY`.
- 445a0d2: `--verbose` now prints the stack of a failed command and every cause it wraps, while the default output stays one line and `--json` output stays one envelope. JSON mode and the `upgrade` exemption from the inline upgrade offer are read from the parsed command instead of scanning the raw arguments, so an option value spelled `--json` no longer switches the output to JSON and an argument that is merely the word `upgrade` no longer suppresses the offer. A thrown non-`Error` value is reported as its text instead of `undefined`, and `--verbose` explains why the compatibility manifest could not be fetched or read.
- 7ec9a86: JSON the CLI reads from `gh`, `claude` and `codex`, from the credential store and from the published compatibility manifest is now validated against a schema where it is parsed. A malformed or changed payload fails with `E_EXTERNAL_JSON_INVALID`, naming the command or file and each offending field, instead of a `TypeError` deep in a service; credential documents never echo their contents in the message. A legacy `~/.planr/credentials.json` that cannot be read is now kept for a later migration instead of being deleted as empty, and an off-schema compatibility manifest is ignored rather than cached.
- c373710: `planr template save --name` and `planr template delete` now accept only lowercase words joined by hyphens (such as `rest-endpoint`, at most 64 characters) and fail with `E_TEMPLATE_NAME_INVALID` for anything else, so a name like `../../package` or an absolute path can no longer write or delete a file outside `.planr/templates`. Both commands refuse a templates directory that links outside the planning directory (`E_TEMPLATE_DIR_OUTSIDE`), and `save` replaces an existing template file atomically instead of writing through a link.
- c8ef5f5: `planr operate dashboard` and `planr-pipeline dashboard` now load `startDashboard` from `planr-pipeline/dashboard` instead of the deprecated package-root alias. Behavior is unchanged; the command registry and its projection record the two changed command sources.
- 2d3aa3f: The remaining source modules over 800 lines open with a short comment that names what the module owns and its entry points, and three module comments that misdescribed their files now match the code. Only comments change: code, exports and behaviour are unchanged, and the bundled dashboard assets differ only in their source-derived build id.
- 504bce4: Source modules over 800 lines open with a short comment that names what the module owns and its entry points, and several stale comments now match the code. Only comments change: code, exports and behaviour are unchanged, and the bundled dashboard assets differ only in their source-derived build id.
- ee38c54: `PLANR_HOME` now also relocates the CLI's runtime state and backups, the pipeline runtime lookup and `doctor`, and design share custody, as it already did for the design engine and the review and dashboard daemons. `OPENPLANR_HOME` is deprecated: when `PLANR_HOME` is unset it still resolves to `$OPENPLANR_HOME/.planr`, and it prints a one-time warning on stderr; when both are set, `PLANR_HOME` wins. Design share custody kept under `OPENPLANR_HOME` moves from `$OPENPLANR_HOME/design-shares` to `$OPENPLANR_HOME/.planr/design-shares`, so move that directory if you set the variable. The doctor skill documents both variables.

## 2.2639.3
### Patch Changes

- 49834b5: The generated Claude Code plugin now ships a `README.md` beside `plugin.json`, rendered from a template with the current skill and agent counts and the plugin version, so the plugin folder meets the Anthropic plugin directory's README requirement. `plugin.json` also carries `displayName`, `homepage`, `repository`, and `keywords`.
- cce5e94: Company sign-in, credential refresh and binding operations no longer fail with `ENOENT` when another process releases its lock at the moment this one inspects it; the lock is retried instead.
- d7db287: The Operate client's Assignment submission, governed Action and experience read transactions run from their own service modules under `dist/services/operate/`. `planr operate` behaviour and the exports of `services/operate/client.js` are unchanged.
- 696cb31: Recording a `rejected` or `deferred` Action approval through `operate.action.approve` now commits the decision and moves the Action to `rejected` or `deferred`. Previously the command failed with `STATE_TRANSITION_INVALID` ("operating-event: $ matched 0/57 branches") because the follow-up Action Event carried no reason, and the Action stayed `proposed`.

## 2.2639.2
### Patch Changes

- 3bcf955: `planr init` now creates `.planr/specs/` when the new configuration turns on spec-driven mode, which the default configuration does. A first run no longer leaves the project in spec-driven mode without its specs folder.
- 3bcf955: The Operate review-note validator (`scripts/validate-note.mjs` in `planr-operate` and the seven review skills) now exits 0 when a note passes and 1 only when it reports diagnostics. It previously exited 1 on every note, including clean ones.
- 3bcf955: Correct the setup documentation: `planr setup` installs `planr@openplanr-local` from the marketplace bundled with the installed package and never reads `openplanr/marketplace`. `CROSS_RUNTIME_SETUP.md` now lists the four installation channels and their status, and advises using one Claude Code channel per machine.
- 3bcf955: `planr upgrade status` and `planr upgrade apply` now judge and prescribe the plugin `planr setup` installs, `planr@openplanr-local` from the bundled `openplanr-local` marketplace, instead of the retired `openplanr@openplanr` and `planr-pipeline@openplanr` plugins. After a CLI upgrade the prescribed commands refresh `openplanr-local`, update `planr@openplanr-local`, and remove leftover legacy plugins; when the marketplace was never registered the advice is `planr setup --runtime claude --scope user`. `planr setup` and `planr doctor` also warn when a marketplace-installed `planr@openplanr` sits beside `planr@openplanr-local` and give the exact `claude plugin uninstall` command to keep one, without removing anything themselves.

## 2.2639.1

## 2.2639.0

Releases are now numbered by release week. The middle number is the year and ISO week the release was prepared in (2026, week 39), and further releases in the same week raise the last number. The version still increases with every release, so existing `^2` ranges accept it.

### Minor Changes

- b2e302c: Add canonical diagram creation, local owner editing, exact-base typed transaction previews, and explicit company revision adoption. Complete authored bundles now travel through reviewed publication and proposal application while preserving remote revision identity and atomic local custody; generated host guidance and command catalog cover the new workflow.

## 2.6.3

## 2.6.2
### Patch Changes

- 4ae7379: Save complete authored diagram bundles with durable retries and recovery, render persisted geometry through a shared portable scene, and export immutable SVG, PNG and review HTML snapshots. Add explicit selected-layout previews and read-only legacy migration inspection without changing legacy sources.
- f3958c5: Add a portable diagram editor session with atomic gesture previews, conditional undo,
  indexed hit testing, bounded clipboard data and refresh recovery. A separate local
  owner transport saves complete authored bundles through the existing durable store
  without granting review sessions access to drafts. Editor controls and authoring CLI
  commands remain separate upcoming work.
- d314fa2: Add portable editable diagram contracts and a shared deterministic edit kernel.
  
  Protocol 1.13 pairs semantic content, authored presentation, original source and source correspondence in one validated bundle. The new `planr-pipeline/diagram-authoring` API compiles explicit commands, previews atomic transactions, separates semantic and presentation changes, reports affected dependencies, and constructs conditional undo/redo without overwriting unrelated edits. IDs are supplied by callers; copy, deletion, containment, geometry locks and connector attachments use the same rules in Node, browsers and Workers.
  
  This is an additive foundation for editor and adapter implementations. Existing diagram rendering and review APIs remain supported. It does not add a canvas editor, persistence, company authorization or live collaboration. The CLI update carries the matching pipeline dependency.

## 2.6.1
### Patch Changes

- f1493eb: Correct Codex inspection errors to identify the CLI's bundled host package and the setup repair command.
  
  Make professional-skill catalog reads work in an isolated pipeline installation by defaulting to its bundled compatibility snapshots. Current-source inspection and evaluation now require an explicit source root instead of reading retired package host trees.
  
  Build pipeline compatibility projections from canonical workspace sources during packaging, preserving the self-contained published package. Validate generated archive contents against the existing projection manifests.

## 2.6.0
### Minor Changes

- 9924a2d: Add the five-step Design Handoff Center, including server-projected readiness,
  review resolution, implementation package composition, exact owner approval,
  and an explicit zero-effect Continue to Plan handoff.

## 2.5.0
### Minor Changes

- 6508d23: Add Protocol 1.11 contracts for design handoff readiness, implementation packages, and planning lineage. Design now exposes a deterministic fail-closed readiness compiler, while pipeline and installed OpenPlanr skill packages carry the exact generated contracts for offline validation. The new records authorize only an explicit continuation to Plan; they do not invoke Plan, Ship, Git, release, publication, or deployment actions.

### Patch Changes

- 14e2294: Reconcile every design review comment into one deterministic, revision-bound owner-decision projection. Keep resolved comments visible, block stale accepted work and unresolved blockers, normalize unambiguous legacy metadata, and verify hosted feedback replay, ordering, and receipts before reporting synchronization success.
- 0ddbd82: Bind Design implementation approval to the exact reviewed package and preserve immutable version history. Add auditable supersession and revocation, deterministic comparison, idempotent retries, crash recovery, authorization checks, and owner-only daemon actions that grant only preparation for Plan.
- d47a458: Compose compact design implementation packages from exact repository-relative references and stable numbered requirements. Add byte-stable JSON and Markdown projections, offline import/export, source verification, crash recovery, and owner-only Design Studio daemon operations without copying canonical design bodies or invoking Plan or Ship.
- 8adfbbf: Connect approved Design implementation packages to explicit host-native Plan handoffs, atomic requirement-to-acceptance-to-task lineage, task-scoped Ship context, and read-only delivery status. Preserve ordinary no-design Plan and Ship behavior while reporting stale package context honestly across generated Claude Code, Codex, ChatGPT, and Cursor skills.

## 2.4.0
### Minor Changes

- 623be19: `planr diagram render`, `rerender`, `inspect` and `check` now report the rendered set's quality in their JSON envelope: a `quality` object with `status`, `failedChecks` and `warningChecks`, and one `warnings` entry per failed or warning check. A set whose quality is `invalid` returns no `nextAction`, so an agent does not hand over a diagram the engine could not lay out. An unreadable quality report is reported as a warning with no summary rather than failing the command. The `planr-diagram` skill reads the new field, treats anything other than `pass` as unfinished, and gains authoring guidance for lane grammars now that the engine draws them.

## 2.3.0
### Minor Changes

- 43825ac: The `planr-diagram` skill (1.1.0) gains layout heuristics (flow direction, fan-out and node budgets, relation kinds, when a back edge or a group is acceptable) and a mandatory look-before-handover step that treats a passing quality report as necessary but not sufficient.

## 2.2.2
### Patch Changes

- 81e1a1d: Rewrite the package README and shipped guides around the product as it ships today: install and quick start for Claude Code, Codex, and Cursor, the command groups, the skills each host installs, and current troubleshooting. Retired commands, plugin identities, and provider language are removed.

## 2.2.1
### Patch Changes

- bfb0d6a: Stamp the generated Claude, Codex and Cursor plugin manifests, the local marketplaces and the host adapter registry with the CLI package version instead of a fixed `0.1.0`, so `planr runtime update` and the host plugin panels see a real version change on every release.

## 2.2.0
### Minor Changes

- f93a973: Add the storage layer for the `planr:sprint` skill: `planr sprint refinement <id> --data` validates a refinement document, writes `.planr/sprints/<id>/refinement.{json,md}` and fills the sprint's `## Tasks` with one checkbox per selected item grouped by batch; `planr sprint diff` compares two runs; `planr sprint apply` writes the approved status changes (optionally as one `chore(planr): refine backlog for <id>` commit); `planr sprint close` records leftovers. Sprints gain `releaseCut`, `capacityDays`, `refinedAt` and `closedAt`; the sprint status vocabulary is `planned`, `active`, `closed`; `planr status` reports the active sprint with its cut and progress; graph readers skip `sprints/SPRINT-NNN/` note directories.

## 2.1.1
### Patch Changes

- bf40d0a: Keep plugins outside the expected marketplace ids out of the `planr upgrade status` verdict; they stay listed for `planr doctor`'s warning instead of turning a current installation `incompatible`.

## 2.1.0
### Minor Changes

- 7c0e86d: Generate an `## OpenPlanr capabilities` section into `CLAUDE.md` and `AGENTS.md` listing every skill with its triggers (and the delegated agents for Claude Code), and add the `planr-openplanr` router skill that picks the best OpenPlanr skill for a request.

### Patch Changes

- ef21a24: Reconcile `planr upgrade status` against the npm registry's published CLI and the pipeline it bundles instead of the retired marketplace manifest, and report a leftover legacy host plugin as the incompatibility.

## 2.0.1
### Patch Changes

- 17bcd1d: Present `planr company login` as the standard hosted sign-in command, with structured output and endpoint overrides documented only for automation and advanced environments.

## 2.0.0
### Major Changes

- 622ce31: Move semantic planning and implementation into the active coding agent. This is a
  breaking CLI change: `planr plan`, `planr spec decompose`, and the model-backed
  pipeline, estimate, refine, revise, and evidence command roots are retired. The
  CLI no longer accepts AI-provider configuration or calls model providers.
  
  Use the installed Plan, Spec, Ship, and review skills for semantic work, with the
  current repository context and the host's own models and tools. Existing manual
  artifact CRUD, document readers, integration commands, rendering, local studios,
  dashboard, setup, and diagnostics remain available. Existing `planr`,
  `openplanr`, and `opr` binary names still use the same parser.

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

- 6dbc8b8: Use the branded OpenPlanr company API by default so hosted customers can sign in and publish without copying an infrastructure URL. Keep `--api-url` as an optional development and self-hosted override.
- 528ff85: Make the local planning console easier to operate on real projects: stage dependency graphs by delivery order, contain board scrolling within each status column, present readable inspector metadata with route feedback, and turn sprint records into delivery workspaces that include scope, blockers, and current Operate context.
- 622ce31: Update the bundled dashboard to React Router 7.18.3, closing the current
  production security advisories while preserving the existing routing contract.
- 746e568: Turn completed local Operate reviews into a structured, read-only operating
  console with distinct decision, action, lens, evidence, outcome, history, and
  recovery views. Keep the board report available as the durable audit record.

## 1.25.3

### Patch Changes

- [`9742583`](https://github.com/openplanr/OpenPlanr/commit/97425830cab9bfff2cf62f58ecc66eb6ed434974) Ship with `planr-pipeline@0.42.0`, which requires an explicit `protocolVersion`
  when building a legacy advisor brief. The previous silent default allowed a
  frozen v1.2 contract to reach a Protocol v1.4 mandate.

## 1.25.2

### Patch Changes

- [`9d3407e`](https://github.com/openplanr/OpenPlanr/commit/9d3407e49d7bb7dc829839559b119ffb7a01aa0a) Close the operate defects a live board cycle surfaced.

The v1.4 mandate disclosed the frozen v1.2 response schema while enforcing v1.4,
so an advisor that followed the disclosed contract failed validation every time —
the self-describing contract was confidently wrong rather than merely absent. The
disclosure is now resolved from the mandate's own `responseSchema`, bundled
self-contained, and bounded to what a v1.4 action can express.

Recording an advisor result discarded the whole result on any secret detection,
including the soft categories meant to be redacted rather than blocked; a
legitimate analysis was rejected for quoting a public workflow permission line.
The record paths now block only on hard categories and report every offending
field at once.

`status`, `review`, and the cycle report claimed a quiet board and a reached
review gate while a cycle sat in `advising` with recorded actions on disk. A
blocked second binding was handed the command that had just failed as its
recovery. `inspect` advertised the frozen artifact-envelope version instead of
the protocol mandates are enforced at.

## 1.25.1

### Patch Changes

- [`7d3bf2c`](https://github.com/openplanr/OpenPlanr/commit/7d3bf2c4c04a91f94b97aca1f47d503bc6291589) Fix `planr setup` failing against the published plugin tuple.

The CLI pins its pipeline sibling exactly in `optionalDependencies`, and at
runtime resolves the installed copy's version to decide which Claude plugin
version to expect — compared by strict equality. The 1.25.0 release shipped that
pin at `0.40.0` while publishing alongside pipeline `0.41.0`, so every `planr
setup` on a correctly-installed machine failed `E_CLAUDE_PLUGIN_UPDATE_FAILED`
and rolled back, reporting the user's newer plugin as drift. The skills plugin
target was stale for the same reason (`1.26.0`, published `1.26.1`), silently
omitting it from prescriptions.

Both pins now track the released tuple, and a new parity guard compares the
declared pin against the pipeline revision the environment resolves — the same
guard the skills bundle already had, which is why the release canary caught its
stale pin and nothing caught this one. No existing test could: the suites set
`OPENPLANR_PIPELINE_ROOT` to a source checkout, which bypasses the node_modules
resolution the pin governs.

## 1.25.0

### Minor Changes

- [`7821ed9`](https://github.com/openplanr/OpenPlanr/commit/7821ed945111ba746e7b41dbe6e8f633eae034c0) Make the Operating Board's contracts visible to the agents they bind, and its state visible to the surfaces that render it.

A full board cycle run through real coding agents took fourteen schema rejections, three
lease expiries, and a Chair that could only be recorded with zero actions — every failure
traced to a contract that was enforced precisely and disclosed nowhere. This release fixes
the habit, not just the symptoms.

**The response contract ships inside every mandate.** `harness prepare` now discloses the
response `jsonSchema`, the per-role proposal cap, and the allowed proposal types — the
exact values the record path enforces. A new `planr operate harness validate` dry-run
checks a payload with the same validator as `record`, returns **every** violation in one
response, and consumes no lease and no idempotency key.

**The Chair can propose again.** Its proposal bounds are now derived from the operating
registry — the runtime and the registry can no longer disagree — so a consolidation with
real route proposals records instead of being rejected wholesale. Registry agreement is
asserted for every role by iterating the registry itself.

**Citations accept what mandates authorize.** The record-time anchor is aligned with the
v1.4 citation contract: dot-prefixed roots (`.github`, `.planr`, …) anchor with line
precision; backlog (`BL-`) and quick-task (`QT-`) artifacts are citable; citations into
sibling workspace components resolve against that component's checkout, and a component
that cannot be resolved is reported honestly as unresolved — never as fabricated. A second
stale copy of the old pattern in the git read layer was found and aligned too.

**The lease is a visible deadline.** Every harness handoff carries `session.expiresAt` and
`leaseTtlSeconds`; recording renews the lease; the default window now comfortably outlasts
a long single-agent dispatch and is tunable via `OPENPLANR_ADAPTER_LEASE_MS`.

**The dashboard can finally see cycles.** The CLI emits a public, read-only projection at
the paths the pipeline dashboard reads — a deliberate un-retirement of the v1.3 path as a
derived surface, including a fix for a storage-migration collision that would otherwise
have silently deleted the projection on the next write.

**The CLI stops succeeding silently.** The non-interactive `operate init` that printed
nothing and exited 0 now states what input is needed and exits with the input-required
code; unrecognized result shapes always render something; `inspect` points first-time
users at the research-first path; and `planr operate report --html` renders a cycle as a
self-contained page ready for `planr artifact open`.

**Commitment conflicts are representable and visible.** An advisor can record a conflict
between an action and a published commitment (one action key plus the commitment
reference), and the rendered conflict line carries the commitment's statement and source.

A cross-component conformance suite now asserts the seams that failed — mandate roots are
citable, registry equals runtime, the projection writer and the dashboard reader name the
same paths, disclosed contracts equal enforced contracts — so this class of skew fails CI
instead of a live cycle. The release workflow also gains a post-publish check that turns
manifest drift into a red run instead of a silent gap.

## 1.24.1

### Patch Changes

- [`c784039`](https://github.com/openplanr/OpenPlanr/commit/c7840399872442fdaaeb5e5dd09c31740f460b03) Report an invalid `.planr/config.json` as an actionable error instead of a raw stack trace.

`targets` and `createdAt` are the two config fields required with no default, while every
other field defaults. A config missing either — hand-edited, partially written, or
hand-authored — crashed **every** config-reading command with an unhandled `ZodError`
stack trace, because the CLI's top-level handler rethrows anything without an `E_` code.

The failure now names the file, every failing field with its path, and the command to
repair it, exiting cleanly through the handler's existing error contract. A genuinely
missing required field still fails — it just says so legibly rather than dumping a trace.

- [`0c2599a`](https://github.com/openplanr/OpenPlanr/commit/0c2599aaeb6d553bef656f2b300046a1b1a64034) Make `setup` and `doctor` describe the install they actually produced.

**`doctor` names the skill file that exists.** Its three `operate-skill` messages hardcoded
the namespaced `planr-operate`, so a `--no-prefix` install — where the file on disk is
`operate` — got a diagnostic with the right status about a filename the user does not have.
All three now interpolate the installed name.

**The setup preview states the naming scheme.** The choice is persisted per project, so a
plain re-run could install bare verbs with nothing in the summary saying so. The preview
now reports `Command names: namespaced` or `bare (--no-prefix)`, resolved from the same
value the installer uses.

**The Cursor no-op is now pinned by a test.** `applyCommandPrefix` is threaded through the
Cursor branch but computes identity there, since no Cursor rule filename starts with
`planr-`. That "intentional symmetry, not dead code" claim rested entirely on a source
comment; a later broadening of the prefix match would have silently begun renaming Cursor
rules with nothing to catch it.

- [`57f5d0a`](https://github.com/openplanr/OpenPlanr/commit/57f5d0a4ace09fb69859f2bae12035c12809db43) Stop `planr upgrade` from offering a downgrade, and make it actually print the plugin-half commands it promises.

**An installed version ahead of the registry is no longer an "upgrade".** Drift was computed
as plain inequality, so "different" and "older" were the same thing: anyone on a build ahead
of published — a linked dev build, a prerelease, a maintainer mid-release — was offered a
downgrade labelled as an upgrade, and accepting "always keep me current" would have rolled
the newer build back on every invocation. Only a version strictly _behind_ now counts.
Range violations are untouched, since those are direction-independent.

**The prescription is no longer promised and withheld.** When the CLI is already current but
the host plugins trail — the state every release creates for anyone who upgrades the npm half
first — `apply` returned early with a message ending "run the prescribed commands below" and
then printed nothing, on both the human and `--json` surfaces. The commands are now built on
that path too, from the same helpers the post-upgrade path uses, so the two can never print
different instructions for the same machine.

**The skills plugin is no longer silently omitted.** The version the CLI targets for the
skills bundle had drifted three releases behind, and because the prescription derives its
target from it, a genuinely stale skills plugin was left out of the commands entirely — a
user could run every prescribed command and still be behind, believing they were current.

## 1.24.0

### Minor Changes

- Make `planr setup` a front door that reports honestly, recovers cleanly, and remembers what you named things (SPEC-007 FR3, FR4, FR5).

**Every skip is reported.** The non-guided setup preview now prints a `Skipped:` block
naming each runtime the run dropped and why — one that requires project scope while the
run defaulted to user scope ("requires project scope"), and one that is not installed
("not detected on PATH"). Previously this existed only in the guided wizard, so a
flag-driven install could skip a runtime silently. Detecting nothing was already a clear
error; now a partial skip is reported too.

**A partial apply is never reported as success.** At setup's one remaining partial-apply
seam, a failing Claude plugin step now restores the owned files from the backup taken
before mutating, and the error states plainly what was restored, naming every path. If
the restore itself fails, both failures surface with the backup location — the failure
during a failure is never swallowed. Proven by a forced-failure test that lets
inspection succeed so owned files are genuinely written, then fails the first mutating
command, and asserts the file is returned to its pre-setup state and the project record
cleared.

**Command names are your choice, and they persist.** `planr setup --no-prefix` installs
the workflows under bare verbs (`plan`, `ship`, `operate`, …); `--prefix` keeps the
namespaced names (`planr-plan`, …). For Codex the choice controls both the installed
skill directory and the skill's frontmatter `name:`; for Cursor it flows through the
installed rule filenames. The choice is recorded on the per-project runtime-state record
and read back on every later run, so an upgrade or a plain re-run never silently changes
what you type. The default stays namespaced and the transform is identity in that mode,
so an install that never opts in is byte-identical to before and existing installs keep
their current names — nothing is force-renamed. `planr doctor` honours the same persisted
choice: it now diagnoses the installed operate skill under the name the installer actually
wrote, so a bare install is validated on its content instead of being falsely reported
missing — which previously also caused the skill's content contract to be silently skipped.

## 1.23.0

### Minor Changes

- [`4353b7d`](https://github.com/openplanr/OpenPlanr/commit/4353b7d727cf5312ee684eb4dc96252ccc9f5f43) Installed-tuple reconciliation and a safe, honest upgrade path (SPEC-006).

Until now the CLI could tell you your install had drifted and then leave you to
derive the fix yourself across two package managers. `doctor` already computed
component, digest, adapter, and CLI drift correctly — nothing acted on it, and
nothing read back the compatibility ranges the ecosystem manifest already
publishes.

**Reconcile the installed tuple, not "is something newer".** A new
`planr upgrade status [--json]` reads the published compatibility manifest,
compares it against the real installed tuple — this CLI plus both host-plugin
versions — and reports `aligned`, `upgrade-available`, `incompatible`, or
`unknown`. The warn-versus-fail distinction is not re-derived: `doctor`'s inline
lock-drift classification is extracted into a single exported
`classifyComponentDrift` that both surfaces call, so a CLI merely trailing an
upgrade stays a warning while a genuinely incompatible tuple fails. Every
pre-existing `doctor` assertion passes unchanged as proof the extraction
preserved its behaviour. An absent plugin is recorded as absent, never as a
violation, so a planning-only install does not read as broken.

**Offline capability is preserved by construction.** The manifest fetch trusts a
short-TTL cache without any network round-trip, carries a hard timeout that wins
even when a fetch hangs, falls back to a stale cache when the network fails, and
reports `unknown` when there is neither — so a captive portal, a VPN, or an
airplane can never make `planr` block. Proven by offline and hung-network tests
and by a packed-install end-to-end test that reads the real installed version
rather than a fixture.

**Execute the half it owns; prescribe the half it cannot.**
`planr upgrade apply [--yes] [--json]` performs `npm install -g openplanr@<target>`
and prints the plugin commands it structurally cannot run — plugin installation is
a host command, not something a CLI can own. The prescription is rendered from the
plugin integration's own operation list, so the printed commands can never drift
from what an apply would really run, and the marketplace-refresh command is always
placed first: without it the installer reinstalls the stale version and the user
believes they upgraded. A grep gate proves the upgrade service never imports the
plugin-apply path, and an end-to-end test proves no mutating plugin command is
ever spawned.

**A partially-upgraded install can never report success.** The previously
installed version is captured as a restorable backup before any mutation, and the
on-disk version is re-read afterwards. A clean exit that did not land the target
restores the previous version automatically and states exactly what was restored
and how to retry. On success, the changelog entries strictly between the old and
new version are summarised verbatim — never inventing a change the changelog does
not carry — and `CHANGELOG.md` now ships in the package so that summary works on a
real installation rather than only in-repo.

**The offer comes to you.** An available upgrade now surfaces on an ordinary
interactive command as a four-way choice — upgrade now · always keep me current ·
not now · never ask — so nobody has to run a diagnostic to discover they are
stale; accepting resumes the command you originally invoked. "Not now" snoozes
with escalating backoff (24 hours, then 48, then a week) so it never nags.
`auto_upgrade` and `update_check` are real settings, neither inferred from a bare
invocation, and "never ask again" is a permanent opt-out that always states the
exact command reversing it. A snooze, a never-ask, or a disabled check
short-circuits before any reconcile, so a command that already declined touches no
network and adds no delay; the state file is read fail-open, and the offer never
surfaces for machine-readable or non-interactive invocations.

**Upgrades can now carry state forward.** Idempotent migrations keyed to a version
run automatically when an upgrade crosses that version, for state a reinstall
cannot repair — stale config, orphaned files, a changed on-disk layout. A strict
lower bound means a migration at or below the installed version never re-runs, and
one migration failing neither aborts the others nor is swallowed into an overall
success. The legacy operating-profile migration is registered as the proving case
by delegating to the existing implementation, reusing its exact-backup, journalled
write with rollback, and idempotency guarantees rather than forking them; the
standalone `operate profiles migrate` command keeps working unchanged. A migration
failure reports failure while still reporting the npm step's real success, so a
half-migrated install can never claim to be clean.

## 1.22.0

### Minor Changes

- [`5b525e2`](https://github.com/openplanr/OpenPlanr/commit/5b525e29c4843535f68a013c4d658b91ad9ed0d6) Operate durable orchestration (SPEC-005): per-role durability, honest state, and a
  one-invocation review gate. Bundled pipeline dependency pinned to
  `planr-pipeline@0.39.0`. Every claim below is backed by a named passing test;
  coordinated sibling releases still in flight under this same version are described
  as landing with the release, never as a phase this repository has already verified.

**The field fix that matters most: the advisor fan-out no longer deadlocks on a
hung lens.** The pre-driver fan-out awaited every advisor together, so one lens
stalling left the whole `Promise.all` unresolved while completed analyses sat
unrecorded and the shared lease expired underneath them. Dispatch now runs through
a deterministic lifecycle driver with bounded per-role retry, a per-attempt
timeout, and an automatic lease heartbeat that renews independently of any role
recording. A stalled non-required lens is resolved `not_evaluated` with a governed
gap while its siblings record and the cycle reaches Chair. Proven by
`tests/integration/operate-lifecycle-chair-wiring.test.ts` ("terminates a stalled
lens not_evaluated while siblings record, renews the lease, and reaches Chair") and
`tests/unit/operate-lifecycle-driver.test.ts` ("resolves a role past its retry
budget to not_evaluated with a governed gap without blocking siblings" and "renews
the lease as the window approaches without any role completing").

**Immediate per-role commit and an engine-managed heartbeat lease.** Each advisor
result is validated, recorded, persisted, and reflected in cycle progress the
moment it returns, and survives a sibling stalling; recording never waits on the
batch. Proven by the lifecycle-driver state-machine and heartbeat suites in
`tests/unit/operate-lifecycle-driver.test.ts`.

**Partial validated progress and honest status/report.** Every recorded lens is
inspectable before Chair finalizes, and a mid-cycle report renders recorded lenses
with their real analysis plus the exact recovery action for pending roles — an
active advising cycle is never described as quiet. Proven by
`tests/integration/operate-partial-report.test.ts` ("renders recorded lenses with
their real analysis and the exact recovery action for pending roles").

**Chair works with partial valid boards.** Chair consolidates the recorded,
verified board and surfaces an absent lens as an explicit gap; it never invents a
missing lens's conclusions, and it stays closed while a structurally-required role
is only `not_evaluated`. Proven by `tests/unit/operate-lifecycle-driver.test.ts`
("holds the Chair closed while a structurally-required role is only
not_evaluated") and the chair-wiring happy-path test above ("records a five-lens
board and reaches Chair with no fabricated gap on the happy path").

**Owned scratch storage with a `doctor --fix` cleanup.** Operate scratch lives
under an OpenPlanr-owned, project-and-machine-keyed path recorded in an ownership
manifest, cleaned automatically after record/finalize, detected by `doctor` when
abandoned, and removed by the FR7-named `planr doctor --fix` — which acts only on
scratch a valid ownership manifest confirms is ours, never on an unrelated file
under the scratch tree. Proven by `tests/unit/operate-doctor-staleness.test.ts`
("warns on abandoned owned scratch and removes only it, leaving other
machine-local caches") and `tests/unit/operate-doctor-fix-wiring.test.ts`
("removes abandoned OpenPlanr-owned scratch and leaves an unrelated file
untouched").

**Completion discipline.** Completion requires on-disk verification of every
phase-F artifact and flips to incomplete when any is removed or abandoned owned
scratch remains. Proven by `tests/unit/operate-completion.test.ts` ("reports
complete only with every phase-F artifact, and flips when any is removed").

**Legacy operating-profile migration.** `planr operate profiles migrate
inspect|apply` detects a legacy profile, previews and converts the supported
subset, writes an exact pre-migration backup, and is idempotent — the CLI never
suggests a profile it will reject. Proven by
`tests/unit/operate-profile-migration.test.ts` ("writes an exact pre-migration
backup and rewrites the profile to the supported subset" and "is idempotent: a
second apply reports already-applied and makes no further change").

**Bundled pipeline pin.** The packed CLI carries
`optionalDependencies.planr-pipeline = 0.39.0`, asserted by
`tests/e2e/operate-packed-install.test.ts` and
`tests/e2e/operate-guided-packed-install.test.ts`.

Coordinated, not yet released with this changeset: `@openplanr/skills@1.24.0`
(thin workflow regeneration) and the marketplace ledger and real-runtime canary
land only after `planr-pipeline@0.39.0` and this `openplanr` version publish.

## 1.21.2

### Patch Changes

- [`2bc31c4`](https://github.com/openplanr/OpenPlanr/commit/2bc31c48c46912f542c1a52a143492d81e013e48) Align the bundled pipeline dependency with planr-pipeline 0.38.0.

## 1.21.1

### Patch Changes

- [`3c1101b`](https://github.com/openplanr/OpenPlanr/commit/3c1101b6699d1b7f0bdaedce3a41f37941228811) Align the bundled pipeline with planr-pipeline 0.37.2 so released Operate canaries execute correctly through the Windows command shim.

## 1.21.0

### Minor Changes

- [`fd81cd9`](https://github.com/openplanr/OpenPlanr/commit/fd81cd94ca4a13c3b590544b242cf7fe21078824) Rebuild `planr operate` around agent-native, runtime-bound research, six advisory roles, expressive cited reports, and approval-gated canonical proposal drafts across Claude Code, Codex, and Cursor.

## 1.20.0

### Minor Changes

- [`9a536c4`](https://github.com/openplanr/OpenPlanr/commit/9a536c47b36430bf0d8700d63fc11d3259b97bc7) The Operating Board harness pivot for `planr operate` (SPEC-004), the `openplanr` minor
  bump 1.19.0 → 1.20.0 — the agent is the engine; the CLI harnesses, verifies, and records.
  Every landed claim below is backed by a named proof; coordinated sibling work still
  completing under this same version is described as landing with the release, never as a
  phase this repository has already verified.

**The mandate replaces the collector as the unit of dispatch.** A per-role operating
mandate carries the lens question, declared read boundaries (workspace roots — including
the `.planr/` tree — a sensitivity ceiling, and forbidden paths), a required response
schema, and a citation requirement, and it carries no evidence bodies and no evidence
index — structurally forbidden rather than merely omitted. Proven by
`tests/unit/operate-adapter-mission-dispatch.test.ts` ("prepares a mandate (not a pack)
with declared boundaries and no evidence body ..."), whose fixture fails if any file body
ever leaks into the body-free, index-free mandate.

**Evidence is an output, not an input, and citation resolution is the universal gate.**
`adapter record` resolves every citation in a response fail-closed and mints the
evidence-of-record from what was actually cited. A fabricated path, a wrong line range, a
moved revision, or a citation above the role's sensitivity ceiling each becomes a governed
gap — on every dispatch path and every source — and a response resolving zero citations
records its role `not_evaluated` with a governed gap naming the empty grounding. Proven by
`tests/unit/operate-citation-resolution.test.ts` ("rejects a fabricated path, a wrong line
range, and a moved revision with distinct reasons and one gap each" and "commits a role
not_evaluated with a governed gap when its citations resolve zero evidence") and by the
above-ceiling refusal in `tests/unit/operate-mission-honeytoken-isolation.test.ts`
("refuses a read above the sensitivity ceiling inside a granted root").

**Hard-blocked secrets in cited content are rejected, not redacted-and-accepted.** A
citation whose snapshot contains a hard-blocked secret category is refused as an
unresolvable citation gap instead of being persisted in redacted form. Proven by
`tests/unit/operate-citation-resolution.test.ts` ("rejects a citation into
HARD-blocked-secret content as unresolvable, never redacted-and-accepted"), with a
soft-secret assignment still redacted-and-accepted so the distinction is exercised both
ways.

**A gitignored `.planr/` tree is fully citable — by architecture.** The dispatched agent
reads the filesystem directly rather than `git ls-files`, so a project that gitignores its
`.planr/` control surface can still ground the three lenses (CPO, CMO, COO) that the
fourth field audit found unsatisfiable when candidates came only from tracked files — the
defect that starved three of six lenses is gone by construction, not by repair. Proven by
`tests/unit/operate-mission-honeytoken-isolation.test.ts` ("reads a gitignored .planr/
tree — the mission tool walks the filesystem, not git ls-files (finding 2)").

**Guided init has no livelock, no dead-end advice, and a revise path.** An answer envelope
is accepted on its binding validity (session id, questionnaire digest, project head)
rather than on wall-clock ordering, a transiently stale session un-latches when the tree
is restored, a genuinely terminal rejection names the resumable session id and its exact
`--resume` command, a previously answered question can be re-answered before apply, and the
questionnaire advertises `--answers-file` as a stdin-parity transport alternate with
per-question renderability metadata. Proven by
`tests/unit/operate-question-session.test.ts` ("accepts an answer envelope whose
submittedAt predates the session (livelock regression)" and "un-latches a transiently
stale session when the tree is restored"),
`tests/integration/operate-question-resume.test.ts` (the resume command surfaced in the
next actions), and `tests/unit/operate-question-engine.test.ts` ("advertises
--answers-file as a stdin-parity transport alternate with its exact argv" and "carries
repeated-text renderability metadata sufficient to present without improvisation").

**Completing the pivot in the same coordinated release.** Sibling work landing under this
version retires the now-dead evidence collector — its walks and budgets, role packs,
mission packets, and the `pack|mission` dispatch-mode split — behind the mandate contract;
renders cycle integrity (citation rejections, boundary refusals, `not_evaluated` roles) as
a first-class section of the readable tree and a `doctor` check; makes the persisted
`cycles/<id>/report.md` a self-contained record with complete registers; corrects the
"commit-safe root" claim to an honest, redaction-based statement; and collapses runtime
classification to mandate-capable-or-unsupported with no silent structured fallback. On the
same schedule, the CLI's own structured-provider advisor path and its `--ai` planning
surfaces are deprecated (FR4) — functional this release, pointed at the harness flow, and
scheduled for removal, never broken and never silently removed. These items land with this
release rather than ahead of it; their per-task proofs live under
`.planr/specs/SPEC-004-operate-agent-harness-architecture/`.

**Pins the optional `planr-pipeline` runtime to the exact `0.36.1`** — the build that
publishes the additive operating-mandate schema (the same additive pattern as
`create-quick-task`/`create-epic`), the regenerated mandate-flow command/skill
instructions, the registry investigation mandates, and the reclassified adapter capability
rows this release dispatches against. Verified:
`optionalDependencies["planr-pipeline"] === "0.36.1"`, the three workflow `ref: v0.36.1`
pins, and both packed-install e2e assertions.

## Unreleased

### Deprecations

- CLI-managed Operating Board structured-provider dispatch and the legacy
  `--ai` planning surfaces remain functional in this release, but now emit one
  shared deprecation notice. Agentic investigation and advisory work belongs in
  the native runtime harness through Protocol v1.3 mandates. Both legacy surfaces
  are scheduled for removal in OpenPlanr 2.0.0; see
  https://openplanr.dev/docs/operate/agent-harness.

## 1.19.0

### Minor Changes

- [`acbdfed`](https://github.com/openplanr/OpenPlanr/commit/acbdfed8ab0fce13a65f7fd9c4ff58dc705c62ea) Operating Board outputs and epic-loop release for `planr operate` (SPEC-003), the
  `openplanr` minor bump 1.18.0 → 1.19.0. Every claim below is backed by a named proof;
  nothing describes a phase this repository has not actually reached.

Cycle reports and boards are now persisted as truthful on-disk artifacts: a single rich
assembly drives both `cycles/<id>/report.md` and every `board/<role>.md`, so `report.md`
is byte-identical to the review rendering and each evaluated board file carries its lens
recommendations with impact/confidence/ease (I/C/E) scores — proven by
`tests/unit/operate-projection-persistence.test.ts` ("renders cycles/<id>/report.md and
rich board files from the assembled lens artifacts"). The readable tree is consolidated:
the legacy `projections/` directory is retired (never written), the parked-findings
`backlog.md` is promoted to the top level, and `state.json` moves under `.state/` —
proven by `tests/integration/operate-preview-boundaries.test.ts` and the persistence
suite's asserted paths (`.planr/operate/backlog.md`, `.planr/operate/.state/state.json`,
no `projections/`).

Evidence loss is never silent. A capped repository walk names the last path it reached
and the top-level directories it never scanned, mission-index drops are counted and
surfaced as cycle warnings, sensitivity narrowing is scoped to the offending items, and a
starved role is gated not-ready with a governed data gap while every ready role still
dispatches — proven by `tests/integration/operate-evidence-recovery.test.ts` ("gates a
starved repository role with a governed gap while other roles still dispatch (FR2)").
Collection is prioritized and fair: per-top-level-directory round-robin plus git-recency
ordering, with split repository/planr file budgets replacing the shared `maxFiles`
counter — proven by `tests/integration/operate-evidence-monorepo-fairness.test.ts`
("samples every product top-level directory under a cap the tree exceeds combined" and its
deterministic re-selection check).

Mission budgets are sized for real repositories: the derived mission-budget clamp ceiling
rises from 9 to 32 KiB against real index-item costs, per-role `maxEvidenceItems` caps are
enforced, and an oversized index is truncated to fit with the drop reported as a cycle
warning — never a silent drop and never an unexplained fail-closed on a healthy repo —
proven by `tests/unit/operate-mission-packet.test.ts` ("truncates a monorepo-scale index
to the cap, fits the budget, and reports the drop (FR4)" and "leaves a healthy repository
under its cap untouched — no warning, no fail-closed (FR4)"), with the field-scale pack
path still failing closed with no provider invocation in
`tests/unit/operate-advisor-pack-scale.test.ts`.

Re-initialization preserves machine-local preferences: a no-flag re-init carries
`dispatchModeOverrides`, `adapterLeaseDurationMs`, and `lastRunAt` forward, and the init
preview names exactly which preference a re-init will change — proven by
`tests/unit/operate-initialization-replay.test.ts` ("carries dispatchModeOverrides,
adapterLeaseDurationMs, and lastRunAt forward on a re-init with no flags (field repro)")
and `tests/integration/operate-guided-init.test.ts` ("names exactly which machine-local
preferences a re-init will change in the preview").

The epic loop closes: the report groups related accepted findings into a ready-to-run
`planr epic create --title …` suggestion naming the member findings, and the `create-epic`
route applies a real `.planr/epics/EPIC-NNN-<slug>.md` artifact through the write-ahead
journal with byte-exact rollback while never invoking PLAN or SHIP (R1 intact) — proven by
`tests/integration/operate-decision-brief-render.test.ts` ("renders one planr epic create
suggestion naming both accepted findings") and `tests/integration/operate-route-lanes.test.ts`
("elects, applies, and byte-exact rolls back a grouped-finding epic without ever invoking
PLAN or SHIP").

Pins the optional `planr-pipeline` runtime to the exact `0.35.0` — the build that ships the
FR4 packet-enforcement half, the additive FR8 `create-epic` operating-route-plan schema,
the reviewed registry role budgets, and the regenerated operate assets this release proves
against (`optionalDependencies["planr-pipeline"] === "0.35.0"`, mirrored by the three
workflow `ref: v0.35.0` pins and both packed-install e2e assertions).

## 1.18.0

### Minor Changes

- [`0bd9c2a`](https://github.com/openplanr/OpenPlanr/commit/0bd9c2a8859631085c121bcd819e6cf45a4c33d1) Field-fix release for the `planr operate` Operating Board (SPEC-002), hardening the
  Protocol v1.3 agentic engine against issues found once real field incidents drove the
  board. Native mission dispatch is now wired end to end: a bound role prepares a mission
  packet (not a v1.2 pack) and hands back a v1.3 mission record action on a claude-code
  runtime, threading v1.3 citation-bearing responses through the recorded-proposal gate,
  while codex/cursor fail closed to the pack path — proven by
  `tests/unit/operate-adapter-mission-dispatch.test.ts` ("native mission dispatch reaches
  the record action"). Advisor pack budgets now fail closed at field-incident scale:
  `createOperatingAdvisorPack` throws before returning a field-scale pack, and both the
  dispatch and adapter-lifecycle prepare call sites refuse with no provider invocation and
  persist no session, with checkpoints holding at 10,000 events. The human review renderer
  presents the write-free `review` stage — question, evidence, options, and blockers —
  before any initialization is applied. Guided continuations return `ok: true` and hand the
  runner a directly executable `confirmArgv` on a digest-confirmable action. Adapter sessions
  bind to board identity so a re-inited board never collides with a prior generation, and
  `doctor` gains two staleness diagnostics (FR11): a stale adapter session bound to a
  superseded board generation and a stale incremental baseline whose `workspaceDigest`
  drifted, each with a scoped fix. Provider bootstrap failures surface as typed
  `E_OPERATE_ADVISOR_FAILED` errors with a remedy, the readiness preflight names a missing
  provider key before a cycle starts, and runtime detection resolves the real host from env
  markers instead of stamping `unknown`/`none`. The init questionnaire is on a diet with
  preselection (only unanswered canonical questions are returned; the decision owner is
  suggested from the git user) and accepts `--answers-file` as a bounded stdin-parity alias
  under the same 64 KiB cap. Adapter leases surface their expiry and remaining time in prepare
  output and the handoff (default 15 minutes), refresh on each successful record, and honor a
  machine-local configured lease duration. Pins the optional `planr-pipeline` runtime to
  `0.34.0`, the build that ships the regenerated v1.3 templates this release proves against.

## 1.17.0

### Minor Changes

- [`5e2fac8`](https://github.com/openplanr/OpenPlanr/commit/5e2fac89bd61d4095acb421fa26b987113573c65) Advance `planr operate` to the Protocol v1.3 agentic engine (OPERATE-SPEC-004):
  automatic, lossless `.state/` layout migration that is journal-driven
  (crash-safe) and byte-exactly reversible; a live evidence index with
  digest-bound mission packets; bounded, read-only native dispatch guarded by a
  mission honeytoken refusal suite and per-role `pack`/`mission` dispatch-mode
  overrides; citation resolution as the audit mechanism, fail-closed and reporting
  a distinct dirty-working-tree outcome; quick-task routing; self-contained
  offline decision briefs that fail closed on any non-local reference; cadence
  status that only reports and never requests an action; a skill-first operate
  cycle; and v1.3 doctor checks. Pins the optional `planr-pipeline` runtime to
  0.33.1, the build that ships the `schemas/v1.3.0` mission-packet surface.

## 1.16.2

### Patch Changes

- [`7d85669`](https://github.com/openplanr/OpenPlanr/commit/7d8566968e6e75aa7f5d2fce05157b0257498e08) Manage compatible Claude Code marketplace plugins during confirmed setup and
  runtime updates, and diagnose stale versions or invalid plugin identities.

## 1.16.1

### Patch Changes

- [`935e43b`](https://github.com/openplanr/OpenPlanr/commit/935e43b2ca4c07b2053a728ae2f90af24a151e6d) Complete bare Planr Operate invocations through the native runtime cycle, prevent Unicode evidence truncation from corrupting state, quarantine advisor-ineligible excerpts before readiness, make cancellation retry-safe, and diagnose stale questionnaire-first runtime skills.

## 1.16.0

### Minor Changes

- [`e1f5127`](https://github.com/openplanr/OpenPlanr/commit/e1f5127d7250ca785723c91cdf03c2ab08a2e614) Run Operating Board cycles through bounded native runtime advisors, quarantine unsafe evidence without blocking unrelated lenses, and add actionable Markdown/JSON executive reports.

## 1.15.1

### Patch Changes

- [`656b673`](https://github.com/openplanr/OpenPlanr/commit/656b673f5506c49e18b5ca3759027d6150cd7c9c) Make direct Operating Board initialization previews return a self-contained, digest-bound replay command that applies without restarting the questionnaire, and route focused integration gates through their executable Vitest configuration.

## 1.15.0

### Minor Changes

- [`1b829e8`](https://github.com/openplanr/OpenPlanr/commit/1b829e8ccd8b025a214811ecf02cc2ac9adb1b89) Add CLI-owned guided Operating Board questionnaires, resumable typed-answer
  sessions, digest-scoped actions, deterministic charter assistance, value-free
  evidence recovery, runtime-native presentation contracts, and setup/doctor
  diagnostics without weakening PLAN, SHIP, provider, or route authority gates.

## 1.14.4

### Patch Changes

- [`e4fdfb3`](https://github.com/openplanr/OpenPlanr/commit/e4fdfb3ba9c44ac7da13de9ae9fbab52836048d6) Prevent Operating Board evidence redaction from quarantining safe assignments or reprocessing its own redaction sentinels.

## 1.14.3

### Patch Changes

- [`e986fc0`](https://github.com/openplanr/OpenPlanr/commit/e986fc02e552f6c9741bd9117bc02a1503335953) Derive Operating Board producer provenance from the installed OpenPlanr package version instead of a copied release literal.

- [`08349b3`](https://github.com/openplanr/OpenPlanr/commit/08349b3be8aa8acdc1b5c636f279550b291a4703) Report a missing OpenPlanr configuration as the actionable advisor error instead
  of an unexpected internal failure. `planr operate init` writes
  `.planr/operate/config.json`, not the project-wide `.planr/config.json`, so a
  project that ran only the operate initializer reached the structured adapter
  with no config at all and surfaced "an unexpected internal Operating Board
  error" on the primary first-run path.

## 1.14.2

### Patch Changes

- [`0e792eb`](https://github.com/openplanr/OpenPlanr/commit/0e792ebed92f0d7e4a424388390236bb96b0e78e) Reject secrets in native Operating Board advisor results before any commit-safe event or projection is persisted, and pin Changesets' development-only YAML parsers to patched versions.

## 1.14.1

### Patch Changes

- [`c0136af`](https://github.com/openplanr/OpenPlanr/commit/c0136afcadef87fe9d3795e6223fea0cb5f559f0) Point `test:operate:packed` at the config that owns the packed-install suite.
  The suite moved out of the default vitest project so it could not saturate the
  shared worker pool, but the script still used the default config, where the file
  is now excluded — so it exited "No test files found" instead of running.

- [`5c7c05b`](https://github.com/openplanr/OpenPlanr/commit/5c7c05b5188312e461e3464e8c7c27bf5d100ff8) Stabilize the native Operating Board lifecycle under parallel CI load and close
  the operating lock file safely when its initial durable write fails.

## 1.14.0

### Minor Changes

- [`8e95efb`](https://github.com/openplanr/OpenPlanr/commit/8e95efbfedc0e23e341de1d130ab9df558d6a9d5) Add `planr operate`, an evidence-to-decision operating control plane with safe
  workspace initialization, event-sourced cycles, isolated advisory lenses,
  separate finding acceptance and route application, typed outcomes, recovery,
  strict JSON automation, and cross-runtime workflow support.

## 1.13.3

### Patch Changes

- [`a4c61dc`](https://github.com/openplanr/OpenPlanr/commit/a4c61dc2bb09527783f44ed51d3cfabce3027cc2) Bundle artifacts from their own directory by default, and report safely vendored remote assets in local review output.

## 1.13.2

### Patch Changes

- [`d3e9314`](https://github.com/openplanr/OpenPlanr/commit/d3e9314bd0d3655a65b645d7a63c6dae23f45972) Update the optional `planr-pipeline` runtime to 0.29.0 so `planr artifact`
  uses the released minimal document review chrome with the floating comments rail.

## 1.13.1

### Patch Changes

- [`ace659d`](https://github.com/openplanr/OpenPlanr/commit/ace659d7afcf55834e0a6f4610881863a4947b7c) Update the bundled pipeline to 0.28.5 so document artifacts use a single outer scrollbar instead of competing iframe scrolling.

## 1.13.0

### Minor Changes

- [`004ca3f`](https://github.com/openplanr/OpenPlanr/commit/004ca3f16451ceb7a47dd95ae897c473587a2ec4) Allow Linear setup to configure one, several, or all accessible teams, select a default, and target configured teams per push with `--team`.

## 1.12.4

### Patch Changes

- [`4f6c4c5`](https://github.com/openplanr/OpenPlanr/commit/4f6c4c51c62ad93447fc0caed64d20ad11fd30c5) Update the bundled pipeline to 0.28.4 for stable live-room sharing, clearer fragment limits, visible copy confirmation, reviewer identity feedback, and keyboard comment submission.

## 1.12.3

### Patch Changes

- [`ed010b3`](https://github.com/openplanr/OpenPlanr/commit/ed010b35fa57c855af89432fb622d1a31f34594d) Make `planr doctor --fix` preview and safely remove stale Planr-owned design and dashboard daemon state. Missing runtimes are now informational unless the current setup selected them.

## 1.12.2

### Patch Changes

- [`0784dbd`](https://github.com/openplanr/OpenPlanr/commit/0784dbd1d311a46f56451188199ab12c4f080407) Decode feedback from existing encrypted live artifact review rooms whose persisted events predate the room-event version field.

## 1.12.1

### Patch Changes

- [`a2b22ec`](https://github.com/openplanr/OpenPlanr/commit/a2b22ec0bbeb5131b6f2a2d5f6d0a99be3558dfa) Use planr-pipeline 0.28.1 so live collaborative rooms encrypt the compressed artifact payload correctly, including rooms created from legacy artifact shares.

## 1.12.0

### Minor Changes

- [`60fd19c`](https://github.com/openplanr/OpenPlanr/commit/60fd19cccd15fecf3cb00c189b8719dc92ee6fcf) Make encrypted live artifact review rooms the default sharing workflow, retain
  immutable snapshots behind `--snapshot`, support live-room feedback imports,
  and bundle `planr-pipeline` 0.28.0.

## 1.11.0

### Minor Changes

- [`0c14c9b`](https://github.com/openplanr/OpenPlanr/commit/0c14c9bbe05909da130d5e0bb03aa143444a7b56) Add headless document and zoomable canvas presentations to `planr artifact`,
  including `--presentation auto|document|canvas`, resolved JSON output, and the
  planr-pipeline 0.27.1 compatibility update.

## 1.10.0

### Minor Changes

- [`4438a9a`](https://github.com/openplanr/OpenPlanr/commit/4438a9a046beeaa1a0ac9201fc24fa635c36b470) Add `planr artifact` for secure local HTML review, private fragment or encrypted short-link sharing, returned-review import, and live-session export.

## 1.9.1

### Patch Changes

- [`392b50c`](https://github.com/openplanr/OpenPlanr/commit/392b50c26d31d4d3bc680471e7864ec1f1d8beca) Make installation quiet and configuration explicit, add guided runtime setup with safe user-scope defaults, prevent accidental project writes outside Git or initialized OpenPlanr projects, and diagnose legacy home-directory setup files.

## 1.9.0

### Minor Changes

- [`05a3088`](https://github.com/openplanr/OpenPlanr/commit/05a3088ef0af8628f0a38562062192c62fbbbf66) Add the unified cross-runtime distribution flow: `planr setup`, runtime adapter
  lifecycle management, pipeline routing, unified doctor diagnostics, exact
  runtime locks, and append-only planning provenance. The full
  `planr-pipeline` package is installed by default with `--minimal` as the
  planning-only escape hatch. Codex skills and Cursor rules now come from the
  shared portable registries, while migrations preserve hand-written content,
  back up exact bytes, retain shared user assets safely, and support conflict-safe
  rollback and removal.

## 1.8.1

### Patch Changes

- [`29e89e6`](https://github.com/openplanr/OpenPlanr/commit/29e89e684c915a98603a715030f71ae8c2c7dc2b) Update generated rule templates to reference **Sonnet 5** (was Sonnet 4.6) for the analysis/decomposition tier, matching planr-pipeline v0.24.10. The cursor (`planr-pipeline.mdc.hbs`, `agents/designer-agent.md`, `agents/qa-agent.md`, `agents/specification-agent.md`) and codex (`_pipeline-section.md.hbs`) rule-generator templates now render the current analysis-tier model. The DEV/codegen tier stays on Opus 4.8.

## 1.8.0

### Minor Changes

- Add `planr graph --json`, a read-only artifact graph export for dashboard and
  ecosystem conformance. The command emits the shared OpenPlanr Protocol graph
  shape `{ nodes, edges }`, namespaces spec-local story/task ids, and preserves
  `contains` and `depends_on` edges from frontmatter.

## 1.7.2

### Patch Changes

- [`e60983c`](https://github.com/openplanr/OpenPlanr/commit/e60983c02d49106d11c61c11719788ed1aace7eb) `planr status` is now the **whole-project delivery report**. With no argument it rolls up every Spec / Backlog item / Quick Task (or the agile epic→task tree) by status — **done** · **promoted/superseded** (addressed, never counted as done or outstanding) · **outstanding** — cross-referenced with the GitHub issue/PR and Linear identifiers recorded in frontmatter, ending with a Summary and an **Outstanding work** section. New: an optional `[scope]` argument (one spec/epic/feature id or slug), `--md` (paste-ready markdown report), `--json` (machine-readable for agents/CI), and `--github` / `--linear` to live-resolve PR + issue states (offline frontmatter by default). Powered by the new `delivery-status-service` (deterministic aggregation over the existing artifact/GitHub/Linear services); the previous truncated tree view is superseded by the delivery view (`--all` still controls terminal truncation).

## 1.7.1

### Patch Changes

- [`1c7b70a`](https://github.com/openplanr/OpenPlanr/commit/1c7b70a6d115f43389c3477d01aa8f895e505b25) Align generated rule templates and the spec-schema reference to **Opus 4.8** (was Opus 4.7). The cursor (`planr-pipeline.mdc.hbs`, `agents/specification-agent.md`) and codex (`_pipeline-section.md.hbs`) rule-generator templates, plus `docs/reference/spec-schema.md`, now render the current DEV-tier codegen model — matching the planr-pipeline plugin v0.10.0 bump to `claude-opus-4-8[1m]`.

## 1.7.0

### Minor Changes

- [`2a97c04`](https://github.com/openplanr/OpenPlanr/commit/2a97c04042591e4195bb4b84a4ae3486812877ed) feat: artifact integrity + rules generator managed-block markers

### Managed-block markers for `rules generate` (fixes AGENTS.md clobber bug)

`planr rules generate --scope pipeline` no longer overwrites the entire AGENTS.md / CLAUDE.md. Generated content is now wrapped in `<!-- ##planr-pipeline:begin## -->` / `<!-- ##planr-pipeline:end## -->` HTML comment markers. On regeneration, only the content between markers is replaced — project headers, agile content, and hand-written sections are preserved. Same treatment for `--scope agile` via `<!-- ##planr-agile:begin## -->` markers.

### Write-time artifact validation

`updateArtifact()` now validates structural invariants before writing: frontmatter fences present, YAML parses, `id:` field unchanged, and checkbox IDs preserved. On violation, throws `ArtifactInvariantError` with the specific violation. This stops AI-driven corruption from `planr refine` / `planr revise` at the door — the file on disk is never poisoned by malformed AI output.

### AI contract: structured deltas for `planr refine`

`planr refine` now asks the AI for structured deltas (`frontmatterChanges` + `bodyChanges`) instead of a whole-file `improvedMarkdown` blob. Our code applies deltas deterministically — the AI never holds a pen on raw bytes. Legacy `improvedMarkdown` responses are validated and rejected if they break structural invariants.

### Migration

- First run of `planr rules generate` on an existing project wraps content in markers automatically (non-destructive).
- `planr refine` change is transparent to users (AI contract is an implementation detail).
- Files previously corrupted by refine must be manually repaired or restored via `git checkout`.

## 1.6.0

### Minor Changes

- [`d56c9a7`](https://github.com/openplanr/OpenPlanr/commit/d56c9a73a68a302eb0bc10aaa6a00c72630fc3ef) feat(types): widen `TaskStatus` to include `'blocked'` for v0.8.0 plugin alignment

The planr-pipeline v0.8.0 task schema enum is `['pending', 'in-progress', 'done', 'blocked']`. Prior CLI versions silently coerced `blocked` → `pending` via `asTaskStatus()`, dropping the R6-failure signal that the pipeline writes alongside `T-NNN-error-report.md`.

Changes:

- `TaskStatus` union now includes `'blocked'` (`src/models/types.ts`)
- All four `asTaskStatus()` normalizers accept and preserve `'blocked'` (linear-pull, linear-push, scope-loaders)
- `DEFAULT_LINEAR_STATE_TO_OP` adds `['blocked', 'blocked']` so a Linear "Blocked" workflow state pulls back into a blocked task file
- `buildNameToStatusMap` accepts `'blocked'` from user `linear.statusMap` overrides
- `aggregateTaskStatus()` adds top-precedence rule: any blocked child → blocked parent (escalation, not averaging)

Migration: zero-friction. Tasks that don't carry `blocked` are unaffected. The CLI no longer demotes blocked back to pending on Linear pull.

## 1.5.2

### Patch Changes

- [`1eec762`](https://github.com/openplanr/OpenPlanr/commit/1eec7627c6d95167644d88f884716a1537a1fb0f) Fix a leftover `OpenPlanr-pipeline-aware` phrase in the cursor master rule template that the v1.5.1 rename sed missed (mixed-case compound adjective). After upgrade, regenerated `.cursor/rules/planr-pipeline.mdc` files use `planr-pipeline-aware` consistently with the renamed plugin.

No behavioural change. Run `planr rules generate --target cursor --scope pipeline` to refresh existing projects.

## 1.5.1

### Patch Changes

- [`03aa928`](https://github.com/openplanr/OpenPlanr/commit/03aa9289be7e784c3cd5b904af7459f7ee185dfa) Plugin rename: `openplanr-pipeline` → `planr-pipeline`. Brand convergence on the `planr` CLI binary. The CLI's TypeScript API is unchanged — only generated artifact names + slash command identifiers.

**What changes for users:**

- Generated cursor rule filenames: `openplanr-pipeline.mdc` → `planr-pipeline.mdc` (also `-plan.mdc` and `-ship.mdc` variants)
- Claude sibling reference card: `openplanr-pipeline.md` → `planr-pipeline.md`
- Slash commands: `/openplanr-pipeline:plan` → `/planr-pipeline:plan` (same for `:ship`)

**Migration:** re-run `planr rules generate` to pick up the new files. Legacy filenames trigger a one-line cleanup hint pointing at safe-to-delete paths — never auto-deleted.

**Pairs with:** `planr-pipeline` Claude Code plugin v0.7.0 (renamed from `openplanr-pipeline` v0.6.0); `openplanr` skill v1.4.0; marketplace pin updated to v0.7.0.

## 1.5.0

### Minor Changes

- [`b8e018c`](https://github.com/openplanr/OpenPlanr/commit/b8e018c895907bdb9bf69052d55552e3efec0229) Multi-runtime rules: extend `planr rules generate` with a `--scope` flag for cross-runtime pipeline support.

`planr rules generate` now accepts `--scope <agile|pipeline|all>` (default: `agile` — preserves existing behaviour byte-for-byte). The new `pipeline` scope generates rule files that drive the openplanr-pipeline two-phase spec-driven flow on the chosen runtime, giving Cursor and Codex first-class parity with the Claude Code plugin.

**Cursor (`--target cursor --scope pipeline`):**

- `.cursor/rules/openplanr-pipeline.mdc` — master rule (mode detection, R1 human gate, runtime parity notes)
- `.cursor/rules/openplanr-pipeline-plan.mdc` — PO Phase orchestration (Composer subagent dispatch)
- `.cursor/rules/openplanr-pipeline-ship.mdc` — DEV Phase orchestration (parallel subagents, qa gate, snapshot, marker)
- `.cursor/rules/agents/{db,designer,specification,frontend,backend,qa,devops,doc-gen}-agent.md` — 8 role bodies vendored verbatim from `openplanr-pipeline/agents/` (frontmatter stripped; Cursor uses different permission model)

**Codex (`--target codex --scope pipeline`):**

- `AGENTS.md` extended with a `## OpenPlanr Pipeline Orchestration` section. Roles modelled as personas (Codex doesn't have separate subagent processes); R1, R2, R5, R6, R8, R9 declared at prompt level with conformance-test enforcement.

**Claude (`--target claude --scope pipeline`):**

- `CLAUDE.md` gets a conditional `## OpenPlanr Pipeline (Path A)` block under `{{#if pipelineScope}}`
- Sibling `openplanr-pipeline.md` reference card with install commands, slash command list, and cross-runtime pointer

`--scope all` produces both agile and pipeline rules side-by-side.

**Compatibility matrix and OpenPlanr Protocol v1.0.0** documented in `openplanr-pipeline/docs/protocol/` and `openplanr-pipeline/docs/compatibility-matrix.md` (pipeline plugin v0.6.0+).

**`planr init` now auto-generates pipeline rules by default.** The init flow asks "Generate openplanr-pipeline rules?" with default `Yes` — meaning a single `planr init` produces a complete, ready-to-use cross-runtime project (Cursor + Codex pipeline rules pre-installed; Claude Code skill activates the same workflow via the plugin). Opt out with `planr init --no-pipeline-rules` to preserve the previous agile-only behaviour. This closes the cross-runtime DX gap so each tool (Cursor, Codex, Claude Code) is self-sufficient after a single command — no manual `planr rules generate --scope pipeline` step required for the common case.

**Migration:** none. Existing projects can either re-run `planr init` (it auto-detects existing config and asks to overwrite) or run `planr rules generate --scope all` to add pipeline rules without touching config. `--scope agile` (the previous default for `planr rules generate`) keeps producing the existing 6 Cursor `.mdc` files, single CLAUDE.md, single AGENTS.md outputs unchanged.

## 1.4.3

### Patch Changes

- [`e625a3b`](https://github.com/openplanr/OpenPlanr/commit/e625a3b69c331a45806fc3ff8197b0115f14b1f0) Four improvements that close real workflow gaps in `planr linear push`, `planr linear tasklist-sync`, and the per-type `update` commands.

**Granular push scope (BL-012).** `planr linear push` adds `--no-cascade` and redefines `--push-parents` to be upward-attachment only.

- `--no-cascade` on EPIC/FEAT pushes skips descendants (stories, tasklists, linked QT/BL). No-op for leaves.
- `--push-parents` no longer drags in the parent's other children. Pushing `TASK-004 --push-parents` now creates EPIC + parent FEAT + this tasklist only — not the feature's sibling stories.

**TASK status now propagates to Linear (BL-014).** `planr linear push` resolves a workflow stateId for the merged TaskList issue using an aggregation rule across all task files under the feature: all `done` → Linear Done, any `in-progress` → Linear In Progress, mix of done+pending → In Progress, all `pending` → Linear Todo. Closes the gap where `TASK-006 status: done` locally left Linear's TaskList in Backlog.

**Bulk subtask completion (BL-015).** `planr task update`, `planr quick update`, and `planr update` add `--all-done` and `--all-pending` flags that set the frontmatter status AND flip every `N.M` task checkbox in the body in one operation. Replaces the manual `sed`-or-edit-each-box workflow when shipping a feature.

**tasklist-sync no longer skips healthy issue UUIDs (BL-016).** `planr linear tasklist-sync` previously rejected every task file whose `linearIssueId` was a UUIDv4 — the entire population of healthy task files — because a shape-based pre-screen flagged them as "looks like a workflow state UUID." Linear issue ids and workflow-state ids are both UUIDv4 and indistinguishable by shape, so the pre-screen has been removed; the existing `isLikelyLinearIssueId` check still rejects truly malformed values like `ENG42`.

Backward-compat note: scripts that relied on `--push-parents` cascading downward will see fewer entities pushed.

## 1.4.2

### Patch Changes

- [`45f2714`](https://github.com/openplanr/OpenPlanr/commit/45f2714c45a8148f23de32ec10c6a07b04ae30cc) Spec-driven workflow polish: clearer errors, schema reference, readiness check.

- **Friendlier `planr spec decompose` error** when AI is unavailable — surfaces two actionable paths (configure AI, or hand-author from the schema reference) instead of one terse line.
- **`planr config show` now includes a "Spec-driven readiness" section** — at-a-glance view of whether `planr spec decompose` can run given the current AI config.
- **`planr init --no-ai` prints a warning** listing the AI-dependent commands (`spec decompose`, `refine`, `backlog prioritize`) that will be unavailable, with a one-liner to re-enable later.
- **Canonical schema reference at `docs/reference/spec-schema.md`** — single source of truth for spec / story / task frontmatter, body sections, lifecycle states, and the `.pipeline-shipped` marker. To be hosted at `openplanr.dev/docs/reference/spec-schema`.
- Spec template footnote updated with concrete pipeline / CLI handoff routes.

## 1.4.1

### Patch Changes

- [`2e36aee`](https://github.com/openplanr/OpenPlanr/commit/2e36aeec579dcac0e212eaabdce24a578f51f9c4) Fix `planr spec shape` UX — replace `$EDITOR`-opening prompts with single-line prompts.

Previously, `planr spec shape <SPEC-id>` opened `$EDITOR` (vim by default for many users) for the Context, Business Rules, and Decomposition Notes questions. This was hostile UX — users unfamiliar with vim couldn't navigate, and a single accidental Enter on an empty buffer aborted the entire interactive flow.

**v1.4.1 changes:**

- **Question 1 (Context)** is now three single-line prompts: primary user, problem solved, expected outcome. Each is optional; provide what you can. The shape skill composes the Context section from your answers using markdown subheadings.
- **Question 3 (Business Rules)** is now a single line. Hint guides the user to edit the spec markdown file directly for longer-form rules.
- **Optional Decomposition Notes** is now a single line. Same guidance — edit file directly for longer prose.
- Functional Requirements (Q2) and Acceptance Criteria (Q4) are unchanged — they were already comma-separated lists.

Net effect: the entire shape flow now runs in the terminal with single-line prompts only. No `$EDITOR` open. No accidentally-empty-buffer aborts.

For users who genuinely want long-form prose, the recommended path is: run `planr spec shape` for quick capture, then edit `.planr/specs/SPEC-NNN-{slug}/SPEC-NNN-{slug}.md` directly in your editor of choice afterward.

Origin: surfaced by real-world testing where a user pressed Enter past the vim buffer without writing anything and lost the entire shape flow.

## 1.4.0

### Minor Changes

- [`00e91df`](https://github.com/openplanr/OpenPlanr/commit/00e91dfc5020826bc9c180f057082daab4ebf14f) Add spec-driven planning mode — third planning posture alongside agile + QT, designed for humans planning _for_ AI coding agents.

A new `planr spec` command namespace authors specs that decompose into User Stories and Tasks with the **same artifact contract as the [openplanr-pipeline](https://github.com/openplanr/openplanr-pipeline) Claude Code plugin** — file Create/Modify/Preserve lists, Type=UI|Tech, agent assignment, DoD with build/test commands. The two products share one schema; no conversion adapter ever.

**Subcommands shipped:**

- `planr spec init` — Activate spec-driven mode in the current project
- `planr spec create [title]` — Create a self-contained `.planr/specs/SPEC-NNN-{slug}/` directory
- `planr spec shape <id>` — Interactive 4-question SPEC authoring (Context, Functional Requirements, Business Rules, Acceptance Criteria)
- `planr spec decompose <id>` — AI-driven generation of User Stories + Tasks; matches openplanr-pipeline schema; works with all 3 AI providers (Anthropic, OpenAI, Ollama). Flags: `--force`, `--no-code-context`, `--max-stories <n>`
- `planr spec sync [id]` — Validate spec integrity (orphaned tasks, stories without tasks, missing `specId`, schema drift); auto-fixes safe issues; `--dry-run` reports without writing
- `planr spec list` — List all specs with status + decomposition counts
- `planr spec show <id>` — Print a spec + its US/Task tree
- `planr spec status [id]` — Decomposition state across one or all specs
- `planr spec destroy <id>` — `rm -rf` of a single self-contained spec directory
- `planr spec attach-design <id> --files <png>...` — Attach UI mockups for the pipeline's designer-agent
- `planr spec promote <id>` — Validate completeness, mark `ready-for-pipeline`, print the `/openplanr-pipeline:plan {slug}` handoff command

**Directory layout (per spec, self-contained):**

```
.planr/specs/SPEC-NNN-{slug}/
├── SPEC-NNN-{slug}.md         # the spec document
├── design/                    # PNG mockups + design-spec.md (written by pipeline's designer-agent)
├── stories/US-NNN-{slug}.md   # US-NNN scoped to this spec
└── tasks/T-NNN-{slug}.md      # T-NNN scoped to this spec
```

**ID scoping:** US-NNN and T-NNN are scoped to their parent SPEC (not project-globally unique). Two specs can each have their own US-001. Disambiguate via path or via `specId` frontmatter.

**Coexistence:** purely additive — agile (epic/feature/story/task) and QT modes work unchanged. Activate spec mode per project via `planr spec init`. Modes are independent; pick the posture that fits the work.

**Decompose AI behavior:**

- Always scans the project codebase via the existing `buildCodebaseContext()` so generated tasks reference real file paths matching the user's stack
- Reads `input/tech/stack.md` (best-effort) for stack-specific hints
- Detects `ui_files` in SPEC frontmatter to drive 1-vs-2 tasks per US (per openplanr-pipeline rule R2)
- Refuses to overwrite an existing decomposition unless `--force` is passed
- Status: pending|shaping → decomposing → decomposed

**Pipeline integration:** When this CLI marks a spec `ready-for-pipeline`, the openplanr-pipeline Claude Code plugin (v0.3.0+) reads `.planr/specs/SPEC-NNN-{slug}/` directly — no conversion. See `docs/proposals/spec-driven-mode.md` for the full design proposal and BL-011 for the original strategic feedback.

## 1.3.0

### Minor Changes

- [`61dc183`](https://github.com/openplanr/OpenPlanr/commit/61dc183e2a1ef7397682b6d7ba871c37c82c2c7a) **`planr linear`** — full Linear.app integration for OpenPlanr (EPIC-004).

### Subcommands

- `planr linear init` — validate a Linear PAT, pick a team, save settings.
- `planr linear push <artifactId>` — create/update Linear entities at any scope:
  - `EPIC-XXX` → project + features + stories + tasklists
  - `FEAT-XXX` → feature + its stories + its tasklist
  - `US-XXX` → one story sub-issue
  - `TASK-XXX` → one tasklist sub-issue
  - `QT-XXX` → quick task in the standalone project
  - `BL-XXX` → backlog item (auto-labeled) in the standalone project
- `planr linear sync` — pull workflow status + bidirectional task checkboxes.
- `planr linear tasklist-sync` — sync TASK checkbox lines with Linear issue bodies.
- `planr linear status` — local mapping table (no API calls).

### Flags on `push`

`--dry-run`, `--update-only`, `--push-parents`, `--as <strategy>`.

### Epic mapping strategies (chosen once, stored in `linearMappingStrategy`)

- `project` (default) — Epic = Linear Project, one-to-one.
- `milestone-of:<projectId>` — Epic becomes a `ProjectMilestone` in an existing project; descendants carry `projectMilestoneId`.
- `label-on:<projectId>` — Epic becomes a team-scoped label; descendants carry `labelIds` (merged with user-added labels, never stomped).

First-time push prompts interactively. CI consumers use `--as` or `linear.defaultEpicStrategy`.

### Parent-chain pre-flight

Granular pushes (`FEAT-/US-/TASK-`) refuse to run when the parent chain is not yet in Linear — unless `--push-parents` is set, which cascades up. Unsupported prefixes (`ADR-/SPRINT-/checklist-`) error with a pointer to the parent epic.

### Standalone project for `QT-` / `BL-`

Quick tasks and backlog items push as top-level issues in a user-chosen Linear project (`linear.standaloneProjectId`, set once via an interactive first-push prompt). Backlog items auto-apply a team-scoped `backlog` label for filtering.

### Security & reliability

- Linear IDs validated before every API call — accepts UUID or `ENG-42` identifier; corrupted frontmatter falls through to create instead of 404-ing.
- Frontmatter writer preserves regex-special sequences (`$1`, `$&`, `$$`) literally — Linear values can contain them.
- SDK error fallback sanitizes raw GraphQL bodies; known error types keep their user-friendly guidance.
- Rate-limit retries honor Linear's `Retry-After` (never retry sooner than the server asked, never faster than our exponential backoff).
- Non-interactive conflict decisions audited to `.planr/reports/`.
- Three-way checkbox merge warns when a baseline looks corrupted.
- PATs stored via keychain-first credentials service, never in `config.json`.

### Bidirectional status sync with three-way merge (fixes silent data loss)

`planr linear sync` now reconciles workflow status in **both directions** via a three-way merge:

- **Local changed, Linear unchanged** → pushes local to Linear (fixes the data-loss bug where `planr quick update --status done` followed by `planr linear sync` silently reverted local back to Linear's stale state).
- **Linear changed, local unchanged** → pulls Linear to local (existing behavior, preserved).
- **Both changed** → conflict resolved per `--on-conflict prompt|local|linear`. Interactive runs prompt per artifact; CI/non-interactive runs auto-resolve to `linear` and log the decision to `.planr/reports/linear-sync-conflicts-<date>.md`.

Baseline is stored per-artifact in new frontmatter fields `linearStatusReconciled` and `linearStatusSyncedAt`, written on every successful sync. `planr quick update --status` and `planr backlog update --status` automatically clear `linearStatusReconciled` so the next sync recognizes the local change and pushes it up.

`--on-conflict` now applies to both status and checkbox conflicts (previously checkbox-only). Applies to FEAT / US / QT / BL. TASK stays deferred (aggregate issue, needs its own aggregation rules).

### Status sync now covers QT + BL (zero-config)

`planr linear push QT-XXX` and `planr linear push BL-XXX` now write local status to Linear's workflow state. `planr linear sync` pulls state changes back into QT and BL frontmatter alongside features and stories.

- **Zero-config:** push auto-derives the status→stateId map from Linear's canonical state types (`backlog` / `unstarted` / `started` / `completed` / `canceled`) on every run. `linear.pushStateIds` is now an optional override, not a requirement.
- Quick tasks use the task vocabulary (`pending` / `in-progress` / `done`), plus transparent aliases for Linear-native wording (`completed` / `cancelled` / `canceled` / `todo`).
- Backlog items use their own vocabulary (`open` / `closed` / `promoted`). Pull is asymmetric by design: any Linear "in flight" state maps to `open`, `Done`/`Cancelled` maps to `closed`, and local `promoted` is never overwritten (it implies a target pointer Linear can't know about).
- TASK status sync stays on the TODO list. One Linear TaskList issue aggregates many task files, so a 1:1 status mapping doesn't apply; use `planr linear tasklist-sync` for per-checkbox state.

**Fix:** Linear's API rejects `stateId: null` on update (`InvalidInput`). All push paths — feature, story, QT, BL — now omit the `stateId` field entirely when unmapped instead of sending an explicit null, so pushes without any state configuration continue to succeed.

### `planr revise` — unchanged-content short-circuit

Revise now detects when the agent returns content that is effectively identical to the original (byte-exact, or differs only in trailing whitespace that LLM markdown serializers routinely strip). Behavior in that case:

- No file write, no backup sidecar produced, no confirm prompt.
- New audit outcome `unchanged-by-agent` (distinct from `skipped-by-agent` / `flagged`).
- UI renders "(no changes — agent's revised output matches the current file; nothing to apply)" in place of an empty diff block.

Prevents the confusing `Outcome: applied` report when the only on-disk delta was a trailing newline strip.

### `planr linear status` — full URLs, no truncation

Reordered the table so the URL column is last and never truncated. Clickable URLs are the primary value of the table; the previous 28-char ellipsis made them useless for copy-paste.

### Estimate sync for FEAT / US / QT / BL

`planr linear push` now writes local `estimatedPoints` (from `planr estimate --save`, or hand-edited `storyPoints`) to Linear's native Issue estimation field, snapped to the team's configured scale:

- **Fibonacci** — snap to `{0, 1, 2, 3, 5, 8, 13, 21}` (e.g. `4 → 5`, `7 → 8`).
- **Linear** — snap to `{0, 1, 2, 3, 4, 5}`.
- **Exponential** — snap to `{0, 1, 2, 4, 8, 16}`.
- **tShirt** — skipped with one-per-run warning (no reliable numeric → XS/S/M/L/XL mapping).
- **notUsed** — skipped silently.

Zero-config: the team's `issueEstimationType` is auto-detected per push run (one extra API round-trip, cached). TASK is deferred — one Linear TaskList issue aggregates multiple task files, so 1:1 estimate mapping doesn't apply.

### Story body fixes

- **Empty role/goal/benefit no longer renders `As a \*\***, I want \***\* so that \*\***.`\*\* Suppresses the "As a" sentence entirely when any of the three fields is blank (or whitespace-only).
- **Gherkin scenarios now push to Linear.** Stories following the OpenPlanr convention store acceptance criteria as Gherkin in a sibling `<storyId>-gherkin.feature` file. Before this fix the push path never loaded the `.feature` content and Linear stories rendered empty for convention-following teams.
- **Epic project description trims whitespace-only fields** — no more empty `**Risks**` headers.

### Linear label case + workspace-scope fix

`ensureIssueLabel` lookup is now **case-insensitive and workspace-wide** (matching Linear's own uniqueness rule). Previously a workspace with a `Feature` label blocked creation of `feature` with an `InvalidInput: Label already exists` error. Push now adopts the existing cross-team label instead of failing.

### Revise — next-step guidance + rejected-proposal preservation

- Flagged outcomes now print actionable next steps (read the audit log, hand-edit, re-run with `--scope-to prose`, re-run with `--no-code-context`) instead of leaving users in a dead end.
- Demoted `revise → flag` decisions preserve the agent's rejected rewrite in the audit log as a `REJECTED by verifier` diff so users can inspect and hand-apply the parts that make sense. The file is still not written (action remains `flag`); the markdown is kept for audit purposes only.

### BL → QT promote is now AI-driven

`planr backlog promote BL-XXX --quick` feeds the full BL markdown body (description, acceptance criteria, notes, threat models) through the same AI pipeline used by `planr quick create`, producing a realistic task breakdown instead of a single checkbox that restates the title. The new QT carries `sourceBacklog: "BL-XXX"` as provenance and inherits `epicId` from the BL (or an explicit `--epic` override) so `planr linear push EPIC-XXX` cascades to it. Use `--manual` to opt out of AI and keep the legacy single-task behavior.

### Config additions

```jsonc
{
  "linear": {
    "teamId": "UUID",
    "teamKey": "ENG",
    "defaultProjectLead": "UUID",
    "pushStateIds": {
      "pending": "UUID",
      "in-progress": "UUID",
      "done": "UUID"
    },
    "statusMap": { "In Review": "in-progress" },
    "standaloneProjectId": "UUID",
    "standaloneProjectName": "Planr",
    "defaultEpicStrategy": "project"
  }
}
```

## 1.2.8

### Patch Changes

- [`2d9c113`](https://github.com/openplanr/OpenPlanr/commit/2d9c113627c0eae69611af7ee2adbde366c2799f) Add `planr revise` — agent-driven alignment of planning artifacts with codebase reality

New command complementing `planr refine` (prose polish) with a focus on _factual_ alignment:

- `planr revise <ID>` — revise a single artifact (epic / feature / story / task)
- `planr revise <ID> --cascade` — top-down revision of an artifact and its descendants (epic → features → stories → tasks); children see the _revised_ parent in their context
- `planr revise --all` — revise every epic in the project, with a content-hash cache that skips unchanged artifacts
- `--dry-run`, `--yes`, `--allow-dirty`, `--scope-to prose|references|paths|all`, `--no-code-context`, `--no-sibling-context`, `--audit-format md|json`, `--max-writes-per-run`

Four-layer safety pipeline (every run):

1. **Clean-tree gate** — refuses to run on a dirty git working tree (override with `--allow-dirty`)
2. **Evidence verification** — every AI citation uses a typed kind (`file_exists`, `file_absent`, `grep_match`, `sibling_artifact`, `source_quote`, `pattern_rule`); unverifiable citations are dropped. When a majority of evidence fails to verify, the decision is demoted from `revise` to `flag` so a human reviews instead of silently applying
3. **Diff preview + confirmation** — per-artifact menu: `[a]pply / [s]kip / [e]dit rationale / [d]iff again / [q]uit`; `--yes` still requires typed "YES" at start in an interactive TTY, skipped in non-TTY (CI) environments
4. **Post-flight graph-integrity check + git rollback** — after writes, `syncParentChildLinks` runs; if any cross-reference broke, affected artifact paths are restored via `git checkout`. This is the only v1 mechanism allowed to use the word "rollback"; atomic writes are called atomicity

Template-conformance guardrail:

- Revise is taught the canonical `## Section` set for each artifact type (from the Handlebars templates) and instructed to flag rather than add sections outside it. Prevents task-level conventions like `## Relevant Files` from leaking into epics
- Existing user-maintained custom sections are preserved byte-for-byte

Other safety properties:

- **Atomic writes** with sidecar backups (`.planr/reports/revise-<scope>-<date>/backup/`) — no partial files ever on disk
- **Facts win from code, plan wins on intent** — concrete paths and symbols are rewritten to match the repo; what the feature is _supposed to do_ is never rewritten (intent conflicts surface as `flag` with ambiguous entries)
- **Graceful mid-cascade interrupt** — Ctrl+C and `[q]uit` let any in-flight atomic write complete, stop cleanly, and flush the audit log immediately; already-applied artifacts stay applied
- **SIGINT closes the audit log cleanly** with an `interrupted: sigint` footer, so Ctrl+C at the confirmation prompt doesn't leave a half-written log

Every run emits a Markdown or JSON audit log under `.planr/reports/` capturing applied / skipped / flagged / failed artifacts with rationale, evidence, ambiguities, and unified diffs — dry-run included.

After a successful apply, revise prints:

```
git commit -am "chore(plan): revise <SCOPE> against codebase"
```

See the [README section on `planr revise`](https://github.com/openplanr/OpenPlanr/blob/main/README.md#planr-revise--align-planning-with-reality) for workflow examples.

## 1.2.7

### Patch Changes

- [`57d07b3`](https://github.com/openplanr/OpenPlanr/commit/57d07b324cd34bc8461d09ae3fc2225dc5da610f) Add stakeholder reporting & PM intelligence layer

New commands:

- `planr report <type>` — generate `sprint`, `weekly`, `executive`, `standup`, `retro`, or `release` reports from `.planr/` artifacts and (optionally) recent GitHub commits/PRs, written as Markdown + HTML under `.planr/reports/`
- `planr report-linter [file]` — validate stakeholder markdown against configurable rules (vague language, evidence density, required sections per report type) with coaching hints
- `planr context` — emit the report context pack (artifacts + sprint state + GitHub signals + flat evidence index) as JSON for piping
- `planr voice standup` — convert a transcript file or stdin into a structured Yesterday / Today / Blockers standup, with optional `--lint`, `--edit`, `--reload-file`, and `--append-story`
- `planr story standup --story <ID>` — append linted standup notes onto an existing user story

Reporting features:

- `--lint` and `--strict-evidence` quality gates so vague or unsupported claims do not ship
- `--push slack` via [Incoming Webhooks](https://api.slack.com/messaging/webhooks) (`distribution.slackWebhookUrl` in `.planr/config.json`); `--dry-run` works without a webhook configured
- `--push github` archives the report as a `planr:report` GitHub issue via the local `gh` CLI
- Optional org branding and extra sections via the `reports` block in config; optional rule overrides via the `reportLinter` block

Out of scope for this release (deferred):

- Bundled PDF rendering (`--format pdf` exits with a clear "not in this build" message)
- SMTP email delivery (the email path is a documented stub)
- Live microphone capture and bundled speech-to-text — pair `planr voice standup` with any STT or OS dictation tool
- Per-segment audio replay, Slack OAuth / multi-channel routing, native git-tree report commits, persistent cross-session coaching history

See [docs/EPIC-PM-REPORTING-LAYER.md](https://github.com/openplanr/OpenPlanr/blob/main/docs/EPIC-PM-REPORTING-LAYER.md) for the design and shipped-vs-deferred matrix.

## 1.2.6

### Patch Changes

- [`4cf5bcc`](https://github.com/openplanr/OpenPlanr/commit/4cf5bcc5e6e4f56bb0d59cda9cb9ba7f57115277) Replace gray-matter with yaml package to eliminate eval() vulnerability

- Remove gray-matter dependency (+ 6 transitive deps including js-yaml with eval)
- Add yaml package (zero deps, YAML 1.2 spec, no eval, maintained by YAML spec editors)
- Custom frontmatter parse/stringify in ~15 lines with robust regex handling

## 1.2.5

### Patch Changes

- [`97e34be`](https://github.com/openplanr/OpenPlanr/commit/97e34bee794585c50d6ba774d1ba0b586a130030) Add artifact update commands and GitHub issue type auto-assignment

- Add `planr update <ids...>` top-level command with batch support, status validation, and `--force` override
- Add `update` subcommand to all artifact types: epic, feature, story, task, quick, backlog
- Supported fields: `--status` (all types), `--owner` (epic/feature), `--priority` (backlog)
- Auto-set GitHub issue types (Task, Feature) via GraphQL when pushing with `planr github push`
- Extract shared `updateArtifactFields()` using regex-based replacement to preserve file formatting
- Harden environment variable access with explicit allowlist in credentials-service

## 1.2.4

### Patch Changes

- [`64a0f80`](https://github.com/openplanr/OpenPlanr/commit/64a0f80fda6d6d44faff957d7064a55d6833682c) Code quality and performance improvements

- Faster sprint and sync commands via parallelized artifact loading
- Consistent error messages across all AI-powered commands
- Shared formatting utilities to reduce internal code duplication
- JSDoc documentation added to all core service functions

## 1.2.3

### Patch Changes

- [`5551aea`](https://github.com/openplanr/OpenPlanr/commit/5551aea8113ae17af67306219c9eb22bd5405667) Add prompt injection protection with input boundary delimiters and file size validation for --file arguments

## 1.2.2

- [`45836f9`](https://github.com/openplanr/OpenPlanr/commit/45836f99ad88605ba4aac5fab4f318b20badf5b0) Reduce AI over-engineering in plan generation with scope discipline rules, count guidance per artifact level, and anti-enumeration batching ([#62](https://github.com/openplanr/OpenPlanr/pull/62))

## 1.2.1

- [`696da73`](https://github.com/openplanr/OpenPlanr/commit/696da735d7cdb88c3d11022233d2b17bb274ca02) Fix project root resolution for monorepos — planr now walks up the directory tree to find `.planr/config.json`, so commands work from any subdirectory ([#55](https://github.com/openplanr/OpenPlanr/pull/55))

## 1.2.0

- [`3f47e3c`](https://github.com/openplanr/OpenPlanr/commit/3f47e3c7524cd54827cc4e63830de4bacb9f2df6) Add agent-friendly non-interactive mode and API key UX improvements
  - Add `--yes`/`-y` flag for fully unattended planning workflows (Claude Code, Cursor, Codex)
  - Auto-detect non-interactive terminals via TTY detection
  - All prompts return sensible defaults when non-interactive
  - Add `planr config remove-key` command to delete stored API keys
  - Show clear multi-line guidance when API key is not configured
  - Detect existing API keys (env var, OS keychain, encrypted file) during init
  - Replace magic numbers with named CHECKLIST constants
  - Fix TOCTOU race condition in checklist reads

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-04-06

### Added

- **`.planr/` directory** — all config and planning artifacts now live under `.planr/` instead of polluting the project root with `planr.config.json` and `docs/agile/`. IDE-required files (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/`) remain at their mandated locations
- **Auto-generate AI agent rules on `planr init`** — creates `CLAUDE.md`, `AGENTS.md`, and `.cursor/rules/` immediately so users get working agent rules without a separate `planr rules generate` step
- **`planr checklist toggle 1 3 5`** — direct argument support alongside interactive mode, with validation of item indices
- **Auto-check checklist items** — `checkItem()` automatically marks checklist items as done when relevant commands complete (epic→1, feature→2, story→3, task→10)

### Changed

- **Config path** — `planr.config.json` → `.planr/config.json`
- **Artifact root** — `docs/agile/` → `.planr/`
- **Cursor rule templates** — renamed from numeric prefixes (`2000-agile-checklist.mdc`) to clean descriptive names (`agile-checklist.mdc`) to avoid colliding with user's existing rule files

### Fixed

- **Broken checklist paths** — `{{agilePath}}` template variable was missing from `createChecklist()` template data, producing broken file references
- **Checklist toggle reporting** — direct-args mode now validates indices against actual checklist items and reports accurate update counts

### Breaking Changes

- Existing v1.0.x projects need to re-run `planr init`

## [1.0.0] - 2026-04-05

### Added

- **`planr backlog`** — capture, prioritize, and promote work items from a lightweight backlog
  - `planr backlog add` — capture ideas with priority and tags without breaking your flow
  - `planr backlog list` — filter by tag, priority, or status; sorted by priority
  - `planr backlog prioritize` — AI scores items by impact/effort and reorders them
  - `planr backlog promote` — promote to quick task (`--quick`) or story (`--story --feature`)
  - `planr backlog close` — archive completed or irrelevant items
- **`planr sprint`** — time-boxed iterations with velocity tracking
  - `planr sprint create` — create a sprint with name and duration (1–4 weeks); enforces one-active-at-a-time
  - `planr sprint add` — assign tasks manually or with `--auto` AI selection based on priority and velocity
  - `planr sprint status` — progress dashboard with per-task completion, progress bars, and days remaining
  - `planr sprint close` — archive sprint, list incomplete tasks, optional retrospective
  - `planr sprint list` — all sprints with status badges and task counts
  - `planr sprint history` — velocity chart with bar visualization across closed sprints
- **`planr template`** — reusable task templates for common development workflows
  - `planr template list` — list built-in and custom templates with task counts
  - `planr template show` — preview template contents and variables
  - `planr template use` — generate task list from a template with variable substitution
  - `planr template save` — save an existing task list as a reusable custom template
  - `planr template delete` — remove a custom template
- **5 built-in task templates** — `rest-endpoint`, `react-component`, `database-migration`, `api-integration`, `auth-flow`
- **User-defined AI rules** — `.planr/rules.md` injected into AI prompts as mandatory project rules
- **Auto-extracted pattern rules** — 5 heuristic detectors (generic CRUD, command registration, central types, ID generation, template rendering) produce explicit rules from architecture files
- **Post-generation validation** — warns about modify-on-missing, create-on-existing, dependency gaps, and unknown directories before user accepts AI output
- **Dependency chain detection** — import-based file dependency hints injected into AI context
- **`display` utility** — 13 methods for formatted user-facing output (tables, progress bars, key-value pairs, status badges)
- **`ArtifactFrontmatter` type** — shared typed interface for artifact frontmatter across all parsers
- **Shared task-creation helpers** — extracted `buildTaskItems`, `displayTaskPreview`, `displayValidationWarnings`, and related helpers into reusable module
- **ESM `exports` field** — `package.json` now declares explicit ESM entry point
- **Dynamic CLI version** — `planr --version` reads version from `package.json` at runtime instead of hardcoding

### Changed

- **Version** — bumped to 1.0.0
- **Package description** — updated to reflect full planning platform: backlog, sprints, task templates, estimation, GitHub sync, and AI agent rules
- **README** — complete rewrite with expanded feature list, backlog/sprint/template quick start, and organized command tables
- **CLI.md** — added backlog, sprint, template, and quick task command sections; updated ID convention table, config example, workflow diagram
- **`planr status`** — now shows backlog items with priority badges and active sprint with days remaining
- **`planr search`** — now searches backlog and sprint artifacts
- **Codebase context builder** — dynamic `src/` subdirectory discovery instead of hardcoded directory list; pattern rules and dependency hints injected into AI prompts
- **Rules templates rewritten** — Cursor, Claude Code, and Codex templates replaced with 4-step context-gathering protocol (read task → walk parent chain → read ADRs → scan codebase)
- **Sprint task entries** — now include task title and relative file link (`- [ ] **TASK-001** title — [view](...)`)
- **Sprint auto-select** — sends subtask counts and parent feature context to AI for smarter velocity-aware selection
- **Bare catch blocks eliminated** — 39 bare `catch {}` blocks converted to `catch (err) { logger.debug(..., err) }` for `--verbose` debuggability
- **Strict Biome rules** — enabled `noExplicitAny`, `noNonNullAssertion`, `noConsole` as errors
- **`@anthropic-ai/sdk`** — bumped from 0.80.0 to 0.81.0

### Removed

- **`planr task implement` and `planr quick implement`** — coding agents (Claude Code, Cursor, Codex) handle implementation directly via generated rules
- **`planr task fix` and `planr quick fix`** — replaced by iterative agent workflows
- **8 agent adapter files** (~1,150 lines) — `agent-factory`, `claude-agent`, `codex-agent`, `cursor-agent`, `implementation-bridge`, `progress`, `prompt-composer`, `types`
- **Orphaned retry utilities** — dead `MAX_RETRIES`, `isRetryableError`, `sleep` removed after agent deletion
- **Duplicate `CodingAgentName` type** — consolidated to single definition in `models/types.ts`

### Fixed

- **Hardcoded source inventory directories** — replaced 7-directory list with dynamic `readdir` discovery that expands into leaf directories
- **Source inventory listing directories as files** — uses `readdir` with `withFileTypes` and `.isFile()` filter
- **`countInventoryMatches` counting lines** — now parses comma-separated file names per inventory line
- **Dependency chain warning wording** — "modified but" changed to "referenced but" for accuracy
- **`displayValidationWarnings` loose typing** — `action?: string` replaced with `action: 'modify' | 'create'`
- **`--file` flag error handling** — stack trace on bad file path replaced with user-friendly error message in quick.ts and epic.ts
- **Rules reader empty vs missing** — `!content` replaced with explicit `content === null` check
- **Slugify `ENAMETOOLONG` crash** — filenames truncated at 80 chars with word-boundary trimming
- **Backlog title triplication** — title no longer repeated three times in generated backlog items
- **Task parser bold ID regex** — fixed regex that caused empty template saves when IDs were bold-formatted
- **Sprint "untitled" filename** — sprint creation now uses sprint name for slug instead of falling back to "untitled"
- **Plan summary overcounting** — reports only artifacts created in current run; task generation failures no longer miscounted
- **`truncateTitle` empty input** — guards against empty description producing empty artifact titles
- **`progressBar` percent clamping** — clamps to [0,100] to prevent `String.repeat()` with negative count
- **`logger.debug` Error formatting** — formats Error instances with stack traces instead of `[object Object]`
- **Safer Map access patterns** — guarded `Map.get()` returns in sync and dependency-chains to prevent silent no-ops

### Developer Experience

- **47 new tests** — display utility (22), task-creation helpers (21), E2E smoke (4), edge cases
- **Coverage thresholds raised** — from 3% to 14% (lines, functions, branches, statements)
- **`display.*` / `logger.*` separation** — formatted user-facing output vs operational messages

## [0.9.0] - 2026-04-01

### Added

- **`planr github push`** — push planning artifacts to GitHub Issues. Supports single artifact (`planr github push EPIC-001`), all artifacts under an epic (`--epic EPIC-001`), or everything (`--all`). Creates labeled issues with type-aware formatting, metadata tables, and collapsible artifact sources. Stores the GitHub issue number in artifact frontmatter for bi-directional linking
- **`planr github sync`** — bi-directional status sync between local artifacts and GitHub Issues. Supports `--direction pull` (GitHub→local), `push` (local→GitHub), or `both` (interactive conflict resolution). Detects open/closed state changes and maps them to artifact status fields
- **`planr github status`** — show sync status of all linked artifacts (local status vs GitHub issue state)
- **`planr export`** — generate consolidated planning reports in markdown (`--format markdown`), JSON (`--format json`), or HTML (`--format html`). Supports epic scoping (`--scope EPIC-001`) and custom output path (`--output ./reports`). HTML reports are self-contained with collapsible sections, status badges, and inline CSS
- **`planr epic create --file <path>`** — read epic description from a file (e.g., a PRD or requirements document) instead of single-line input. Supports multi-line documents of any size
- **Type-aware GitHub issue formatting** — different body builders for task, epic, feature, and story artifacts with metadata tables, section reordering, and collapsible details
- **Temp file body delivery** — uses `--body-file` for GitHub issue creation/update to avoid OS argument length limits on large artifacts
- **Graceful deleted issue handling** — when a linked GitHub issue has been deleted, falls back to creating a new one instead of failing
- **HTML export template** — self-contained Handlebars template with collapsible `<details>` sections, color-coded status badges, and full hierarchy rendering

### Changed

- **Epic prompt framing** — `buildEpicPrompt()` detects detailed input (>5 lines) and uses document extraction framing instead of "brief description" framing, so AI faithfully processes large PRDs
- **Epic system prompt** — updated to explicitly handle detailed PRD input: "extract and incorporate ALL sections — do not summarize or ignore content"
- **Epic token budget** — increased from 4096 to 8192 to support richer output from detailed PRD input

## [0.8.0] - 2026-03-31

### Added

- **`planr estimate <id>`** — AI-powered effort estimation for any artifact (task, story, feature, epic, quick). Returns story points (Fibonacci 1-21), estimated hours, complexity, risk factors, and reasoning
- **`planr estimate --epic <id>`** — Estimates all tasks under an epic and produces a rollup table with total points and hours
- **`planr estimate --calibrate`** — Accuracy report from past estimates on completed artifacts
- **`planr estimate --save`** — Persists estimate to artifact frontmatter (`estimatedPoints`, `estimatedHours`, `complexity`) and appends a full `## Estimate` section to the artifact body
- **Interactive estimate prompt** — After displaying results, prompts to save, re-estimate, or discard (single artifact) or save all / discard all (epic rollup)
- **`planr search <query>`** — Full-text search across all artifact types with highlighted snippets and 1 line of context
- **`planr search --type <type>`** — Filter search by artifact type (epic, feature, story, task, quick, adr)
- **`planr search --status <status>`** — Filter search results by artifact status
- **`docs/agile/ESTIMATION.md`** — Estimation rubric generated by `planr init` with the full Fibonacci scale, complexity levels, risk categories, and team calibration guidance

### Fixed

- **Estimate save preserves frontmatter formatting** — Injects estimate fields directly into raw YAML without re-serializing through gray-matter, so original quoting and structure is preserved
- **Legacy `estimatedEffort` field cleanup** — Free-text `estimatedEffort` fields added by AI during task generation are removed when saving a structured estimate

### Changed

- **Estimation AI prompt** — Embeds the full story point rubric (Fibonacci scale definitions, complexity levels, risk categories) for consistent and calibrated scoring across all artifacts

## [0.7.0] - 2026-03-31

### Added

- **`planr quick`** — standalone task lists without the full agile hierarchy (Epic → Feature → Story → Task). Ideal for prototyping, bug fixes, hackathons, or any work that doesn't need agile ceremony
- **`planr quick create`** — AI generates a structured task list from a one-line description, with codebase-aware context and relevant file detection
- **`planr quick --manual`** — interactive task entry without AI
- **`planr quick list`** — list all quick task lists
- **`planr quick promote`** — graduate a quick task into the agile hierarchy by attaching to a story or feature
- **Auto-mark subtasks as done** — after a coding agent completes successfully, implemented subtask checkboxes are automatically checked off in the task markdown
- **Quick tasks in `planr status`** — standalone quick tasks shown in their own section with completion metrics

### Fixed

- **Claude retry for stdout API errors** — "API Error: 400 due to tool use concurrency" was emitted via stdout (stream-json) rather than stderr, so the retry logic never caught it. Now checks both streams for retryable errors

### Type System

- Added `'quick'` to `ArtifactType` union
- Made `TaskList.storyId` optional (quick tasks have no parent story)
- Added `QT` prefix to ID system and `quick/` directory to artifact mapping

## [0.6.0] - 2026-03-29

### Added

- **Error context helper** — truncates large build logs for clearer failure output

### Fixed

- **Agent hangs on large prompts** — implementation prompt is delivered via temp file + stdin pipe instead of a giant CLI argument (avoids OS argv limits and interactive “wait forever” behavior)
- **Stream backpressure** — prompt delivery uses `createReadStream` → `stdin` pipe instead of buffered `stdin.write`
- **Codex sandbox** — `--full-auto` and `--json` so Codex can write files and emit structured events (matches Claude-style progress output)
- **Claude stderr** — retryable 400/429/5xx errors detected while still showing output in real time

### Changed

- **Agent stdout/stderr** — `stdio: inherit` for live agent output where applicable
- **Safety** — system prompt guidance to reduce destructive cross-project commands

### Developer Experience

- **Linting and formatting** — ESLint and Prettier replaced with [Biome](https://biomejs.dev/) (`biome check` / `biome format`)

## [0.5.0] - 2026-03-28

### Added

- **Secure credential storage** — API keys are now stored in the OS keychain (macOS Keychain, Windows Credential Manager, Linux Secret Service) via `@napi-rs/keyring`, with AES-256-GCM encrypted file fallback for environments without a keychain (CI, Docker, SSH)
- **Automatic credential migration** — existing plaintext `~/.planr/credentials.json` keys are migrated to the secure backend on first access, then the plaintext file is deleted
- **Credential source display** — `planr config show` now shows where the API key is stored: `(OS keychain)`, `(encrypted file)`, or `(env: ANTHROPIC_API_KEY)`
- **Per-command token budgets** — each command uses a tuned `maxTokens` limit (epic: 4K, feature/story/refine: 8K, task: 16K, task --feature: 32K) instead of a one-size-fits-all default
- **Definitive truncation detection** — uses `stop_reason` (Anthropic) / `finish_reason` (OpenAI) to detect truncated responses instead of heuristic token thresholds
- **8 new truncation unit tests** covering skip-retry, per-attempt token reporting, and streaming truncation

### Changed

- **`planr config set-key`** now shows the storage backend: `"saved to OS keychain"` or `"saved to encrypted file"`
- **AI service refactored** — `generateJSON` and `generateStreamingJSON` now share a common `generateCore()` function, eliminating duplicated validation/retry/truncation logic
- **GitHub Actions** updated to v6 (checkout, setup-node) and v7 (upload-artifact) with Node.js 24

### Fixed

- **Task generation from features failing** — `planr task create --feature` was truncating AI responses at 4,096 tokens, producing invalid JSON. Now uses 32K budget
- **Spinner not stopping on API errors** — spinner animation no longer mixes with error messages when the AI provider throws
- **Spinner showing ✓ before validation** — `succeed()` now only fires after successful parse/validation, not before
- **Truncation error over-reporting tokens** — error messages now show per-attempt output tokens instead of cumulative totals
- **Keychain write failures crashing** — `saveCredential` now catches keychain errors and falls back to encrypted file
- **Migration flag set before completion** — `migrateCredentials` now resets the flag on failure so it retries next invocation
- **`resolveApiKeySource` skipping migration** — `config show` now properly triggers legacy credential migration

### Security

- API keys no longer stored in plaintext on disk
- Encrypted file uses AES-256-GCM with machine-derived key (hostname + username + per-installation salt via scrypt)
- File permissions set to `0o600` on all credential files

### Developer Experience

- Test coverage: 261 → 269 tests across 23 test files
- Added `tests/unit/ai-service-truncation.test.ts` (8 tests)
- Added `tests/unit/credential-backends.test.ts` (8 tests)
- Expanded `tests/unit/credentials-service.test.ts` with mocked backends (13 tests)

## [0.4.0] - 2026-03-28

### Added

- **Token usage display** — shows input/output token counts after every AI call (`✓ Done (1,240 in → 860 out tokens)`)
- **`planr refine --cascade`** — refines an artifact then cascades to all children down the full hierarchy (epic → features → stories → tasks)
- **Parent-aligned refinements** — child refinements receive updated parent content as context so AI aligns changes with the parent
- **Post-refine next steps** — after applying without `--cascade`, suggests which children may need re-alignment
- **Cumulative token usage** for cascade operations (`Cascade complete: 7 artifacts refined (12,400 in → 8,200 out tokens total)`)
- **Spinner `succeed()` method** — shows green checkmark with completion message instead of silently clearing

### Changed

- **Updated all dependencies** to latest major versions: `@anthropic-ai/sdk` 0.80, `openai` 6.x, `zod` 4.x, `commander` 14.x, `@inquirer/prompts` 8.x, `typescript` 6.x, `vitest` 4.x
- **Removed `fs-extra`** dependency — replaced with Node.js built-in `fs/promises`
- **Removed `ora`** dependency — replaced with lightweight built-in spinner
- **Dropped Node 18 support** — minimum Node version is now 20
- **Refine prompt** now preserves existing cross-reference links instead of adding phantom references
- **"Suggestions" renamed to "Improvements"** in refine output for clearer UX

### Fixed

- **Refine command** no longer adds feature/story references that don't exist on disk
- **CI publish workflow** — fixed npm trusted publishing with bypass 2FA token

## [0.3.0] - 2026-03-28

### Added

- **`planr story create --epic <ID>`** — batch-generate stories for all features under an epic
- **`planr checklist toggle`** — interactively toggle checklist items with multi-select prompt
- **`planr config set-provider/set-key/set-model/set-agent`** — full AI configuration commands
- **`--verbose` global flag** — debug logging across all commands
- **`--all` flag on `planr status`** — show all items without truncation
- **`--manual` flag** on epic, feature, story, and task create commands
- **`--feature` filter** on `planr story list`
- **Integration test suite** with real file system tests for artifact lifecycle and sync
- **Test helpers** (`createTestProject`, `writeSampleEpic/Feature/Story`) for integration testing
- **Pre-commit hooks** with husky + lint-staged (runs related tests on commit)
- **Coverage reporting** with `@vitest/coverage-v8` and CI artifact upload
- **CODEOWNERS** file for automatic review assignment
- **Architecture guide** (`docs/ARCHITECTURE.md`)
- **Troubleshooting guide** (`docs/TROUBLESHOOTING.md`)
- **Security policy**, issue templates, and PR template

### Changed

- **`planr status`** — enhanced with tree view (epic → features → stories), task completion metrics with color-coded progress, and overall completion summary
- **`planr refine`** — apply action now works: writes improved markdown to disk with view/apply/skip options
- **`planr checklist show`** — now displays color-coded completion progress
- **Documentation** — CLI.md now covers all 25 command variants with complete option tables
- **README commands table** — expanded from 19 to 25 entries

### Fixed

- **Refine command** returning JSON instead of markdown in `improvedMarkdown` field — added explicit prompt instructions and JSON-detection fallback
- **ID gap-filling** — `getNextId()` now reuses gaps (e.g., TASK-001 if only TASK-002 exists)
- **npm bin paths** — added `./` prefix to suppress publish warnings

### Security

- Bumped `handlebars` from 4.7.8 to 4.7.9 (fixes critical vulnerability)
- Dropped Node 18 support (EOL) — minimum Node 20

### Developer Experience

- Test coverage: 3 → 15 test files, 167 tests passing
- Unit tests for: task-parser, markdown, fs, id-service, artifact-service, config-service, template-service, prompt-builder, logger, checklist-service
- Integration tests for: artifact lifecycle, sync command
- CI runs coverage on Node 22 with summary artifact upload
- Upgraded to vitest 4.x

## [0.2.0] - 2026-03-27

### Added

- **`planr plan`** — full automated flow (Epic → Features → Stories → Tasks)
- **`planr refine <ID>`** — AI-powered review and improvement suggestions
- **`planr sync`** — validate and fix cross-references across artifacts
- **`planr config show`** — display current configuration
- **`planr task create --feature <ID>`** — AI task list from every story under the feature, with parent feature and epic, all Gherkin files for those stories, all ADRs, and codebase-derived context (higher output token budget than per-story task create)
- Feature-level task generation shares the same rich context model as `--story`, aggregated across the feature

## [0.1.0] - 2026-03-26

### Added

- **CLI tool** with `planr` command (alias: `opr`)
- **`planr init`** — initialize project with config and agile directory structure
- **`planr epic create/list`** — create and list epics
- **`planr feature create/list`** — create features from epics
- **`planr story create/list`** — create user stories with Gherkin acceptance criteria
- **`planr task create/list`** — task lists from a story or from all stories in a feature (AI mode includes epic, feature, Gherkin, ADRs, codebase context)
- **`planr checklist show/reset`** — agile development checklist
- **`planr rules generate`** — generate AI agent rule files
  - Cursor (`.cursor/rules/*.mdc`)
  - Claude Code (`CLAUDE.md`)
  - Codex (`AGENTS.md`)
- **`planr status`** — project planning progress overview
- Handlebars template system for all artifact generation
- Zod schema validation for configuration
- Auto-incrementing ID system (EPIC-001, FEAT-001, US-001, TASK-001)
- Full agile hierarchy enforcement (epic > feature > story > task)
