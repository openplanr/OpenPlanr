# OpenPlanr CLI path

Use this path when `openplanr` is already on `PATH` and the run uses a saved profile, or
the user wants what it adds over the native loop: a recorded context capsule, worktree
custody, recorded checks and exact-session resume. Never install it, run it through `npx`, or search
`node_modules` for it. A saved profile requires this path.

## Probe

Run `openplanr --version`. Use this path only at version {{SKILL_CLI_MINIMUM}} or later.
An older version, `unknown command 'delegate'` or `E_DELEGATE_RUNTIME_MISSING` means the
recorded route is unavailable. For a selected profile or required recorded run,
stop and tell the user that `npm install -g openplanr@{{SKILL_CLI_MINIMUM}}` (without
`--omit=optional`) enables this path.

## Commands

Each action is `openplanr delegate <action> --input - --json` with one JSON object on
stdin; `--run <runId>` alone is enough for `dispatch`, `wait`, `status` and `abandon`.

1. For an explicit engine, probe it once with `repositoryRoot` and `engine` (or the
   named `profile`). Inspect sign-in and destination. Use the skill's selection and
   stop rules when a choice, permission or routing decision is still open.
2. Prepare with `repositoryRoot`, the chosen engine/profile, `request` (or
   `taskSelector`), `selectedFiles` and `scopePaths`. Include required ignored
   sources in `selectedFiles`; use `selectedPaths` for the dirty files the candidate
   must carry. Private storage and worktree paths default automatically. Show the
   context inventory once before `dispatch`, along with scope, routing and trusted
   configuration.
3. With the preview confirmed, run the following command with the returned run ID.
   It waits for native completion or attention. Give the host a long foreground wait
   or a completion notification; if it yields a process handle, await that handle.
   Reserve `status` and bounded `wait` for interruption or requested progress.

   ```sh
   echo '{"reviewOnCompletion":true}' | openplanr delegate dispatch --run "$run_id" --input - --json
   ```
4. Handle any returned diagnostic first. On fresh completion, inspect `result.review`.
   If an older runtime returned a completed worker result without a review, call
   `openplanr delegate integrate review --run "$run_id" --json` once. Resolve any
   violations before accepting. When ready, read the complete diff using the
   returned `diff.cwd`, `diff.base` and `diff.tip`:
   `git -C "$cwd" diff --no-ext-diff --no-textconv --no-renames "$base" "$tip" --`.
   For an older review without these fields, take the worktree from the execution
   result's `record.worktreePath`. Read `base` from `record.custodyPath` and
   `reviewedPatch.digest` (the reviewed tip) from its sibling `record.json`
   after the standalone review succeeds. Use the same Git command. Older runtimes
   ignore `reviewedTip`; apply only when one coordinator owns the run from review
   through acceptance.
   A question, denial or blocked run needs the returned recovery action.
5. When the task requests regression tests, review the submitted tests against
   each independent requirement and preserved public behavior. For rules that
   apply to every item or occurrence, check that the suite distinguishes handling
   one from handling all. If an assertion could pass for the wrong reason, try a
   plausible faulty implementation in a disposable copy and run the submitted
   suite there. Turn uncovered contract cases from your independent checks into
   a correction for the same worker before acceptance.
6. For a review finding, `resume` with the same run ID, the correction and
   `"reviewOnCompletion":true`. Inspect the revised patch. On acceptance, run
   `openplanr delegate integrate apply --run "$run_id" --input checks.json --json`
   with the exact reviewed tip and parent-selected independent checks, for example
   `{"reviewedTip":"<tip you inspected>","checks":[{"executable":"npm","args":["test"],"cwd":"."}]}`.
   Check the returned verification and report. Apply leaves an uncommitted diff.

`E_CAPSULE_SECRET`: show the masked findings. Never edit, redact or drop a required
source to pass. Resolve a finding only after the user confirms that exact value is not
a credential, by preparing again with `credentialResolutions` (`id`, `contentDigest`).

## Results

Read `ok` first; every result has `contract`, `1` for this skill. `ok: true` carries `result` and `next`, the step to take. `ok: false`
(exit code 1) carries `code`, `problem` and `recovery`, plus `runId` and `details` when
they apply.

The CLI starts each child with an explicit environment. Advanced environment options are
described in the `openplanr delegate` section of `docs/CLI.md` in the `openplanr` package.

Details: [operator guide](operator-guide.md), [capsule](capsule-contract.md),
[lifecycle](run-handoff.md), [integration](integration-review.md),
[custody](worktree-custody.md), [adapters](adapter-protocol.md).
