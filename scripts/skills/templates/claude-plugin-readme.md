# OpenPlanr for Claude Code

OpenPlanr closes the loop from intent to delivery. This plugin adds skills and specialist
agents that plan, design, build, review, and operate from durable context in
your repository. Specifications, user stories, tasks, and provenance live under `.planr/` in your
repository, reviewed and versioned like code.

Start with a specification:

```text
/planr:spec "Add passwordless sign-in for existing accounts"
```

Follow with `/planr:plan` to decompose the specification into stories and tasks, and
`/planr:ship` to implement one task. Plan and ship stay separate steps that you invoke.

## Install the CLI

Several skills call the deterministic `openplanr` CLI from the `openplanr` npm package, which ships
this plugin at the same version ({{PLUGIN_VERSION}}):

```bash
npm install -g openplanr@{{PLUGIN_VERSION}}
cd your-project
openplanr init
```

`openplanr setup --runtime claude --scope user` installs the same plugin from the marketplace bundled
with the CLI. Use one Claude Code channel per machine: this listing or `openplanr setup`, not both.
The same skills ship for Codex and Cursor through the `openplanr` package.

## What the plugin runs, sends, and fetches

- Skills run inside Claude Code. The plugin makes no model calls of its own and sends no
  telemetry. It has no hooks and no MCP servers.
- The plugin ships instructions only: skills, agents, references, metadata and its icon. It has
  no scripts or executables.
- Skills call the `openplanr` CLI and `git`. They read and write files in
  your repository. The design skills run every local design operation through `openplanr design`;
  the plugin ships no design runtime.
- The planning dashboard and local artifact reviews bind to loopback only.
- The plugin reads no credentials. Sign-in stays in each vendor's own CLI and in
  `openplanr`.
- Sharing a design or diagram review runs in the `openplanr` CLI, not in the plugin. The CLI
  creates the review's owner access keys, stores them readable only by you under `~/.planr` (or
  `PLANR_HOME`), and sends them only to the review address stored with them. The plugin
  reads no owner keys and contacts no OpenPlanr host.
- Without the CLI, the design skills still write the design document, sources and
  specification, marked unverified, and tell you the command to install it. On Claude Code,
  the design skill can build on Claude's hosted design canvas instead.
- While a local design studio page for a shared design is visible, it asks the CLI to sync the
  review every 15 seconds. This pulls published team feedback and finishes delivering
  previously queued review metadata; it never publishes local design changes.
- `delegate` starts no agent before you say yes, and it starts no second Claude Code.
  - For Claude, it starts one helper agent inside your session, in a Git worktree of your
    project. The helper has Read, Glob, Grep, Edit and Write and no shell. Your own permission
    settings apply: depending on them, it may edit without asking and may also write outside the
    project.
  - For Codex or Cursor, Claude runs `codex exec` with `--sandbox workspace-write`, or
    `agent -p --trust --sandbox enabled`, in a separate worktree. This needs their command line
    on your computer and uses your normal sign-in there. They edit files and run commands
    without asking each time.
  - Extra write folders in your or the project's settings for Codex or Cursor count. Your own and
    the project's hooks, plugins and MCP servers there load and can act outside the sandbox.
    Commands that your or the project's Codex rules allow run outside the sandbox. Commands and
    file writes allowed in Cursor's or in Claude Code's settings, yours or the project's, are not
    held by Cursor's sandbox. Before it starts Cursor, `delegate` asks you to confirm that Run
    Everything is off and that no rule allows every command or every file.
  - Saved profiles, recorded runs and local models are not part of this plugin. Run
    `openplanr --help` in a terminal to find them.
- Only when you ask:
  - `sync`, `sprint` and `status` reach GitHub and Linear through your coding agent's own
    GitHub or Linear connection.
  - `artifact` and the design skills share an encrypted review through the `openplanr` CLI,
    which sends it to `share.openplanr.dev`.
  - Company workspaces, a pre-release hosted service, are used only when you configure one.

## Links

Source, issues, and discussions: [openplanr/OpenPlanr](https://github.com/openplanr/OpenPlanr).
Support: [SUPPORT.md](https://github.com/openplanr/OpenPlanr/blob/main/SUPPORT.md). Security:
[SECURITY.md](https://github.com/openplanr/OpenPlanr/blob/main/SECURITY.md). Privacy:
[openplanr.dev/privacy](https://openplanr.dev/privacy). MIT licensed.
