---
name: planr-goal
description: Reach a stated outcome in this Claude Code session, with checks frozen before the first edit and verified on the exact final patch.
license: MIT
---

Goal: $ARGUMENTS

If the goal is `cancel`, run `openplanr goal cancel --session ${CLAUDE_SESSION_ID}`
and report its result. If it is `status`, run
`openplanr goal status --session ${CLAUDE_SESSION_ID}` and report it.

Otherwise prepare before any edit to the files you will change:

1. **Preflight.** State the permission mode. Edits to the write scope and the
   `openplanr goal` commands must run without approval prompts; if they would
   prompt, show the user the allow rule `Bash(openplanr goal *)` or suggest
   accept-edits mode. Change no settings yourself.
2. **Start.** From the repository root, run
   `openplanr goal start --session ${CLAUDE_SESSION_ID}`. It prints the
   sealed directory for the held-out checks and the manifest path. From now
   until the goal ends, file tools work only inside this checkout and shell
   commands other than the `openplanr goal` commands below are denied.
3. **Resolve.** Read the relevant code. Name the acceptance criteria as
   `AC-001`, `AC-002`..., the write scope (the files you will change), and the
   checks. Checks are self-contained Python `unittest` files, run as
   `python3 <file>` from the repository root. Every check file, an existing one
   included, skips no test, class or module, raises no error in the setup or
   teardown of a class or module, and ends with its own call to
   `unittest.main(verbosity=2)`, without `exit=False` and without another
   runner, not even inside a test. A check file you write does not use `subTest`. An existing regression file that uses it still
   works, so never edit or avoid one for that reason; an acceptance test must
   fail now on an assertion outside `subTest`.
   Reuse the repository's own test for this behavior when one exists;
   otherwise write a small visible test outside the write scope. Every
   criterion needs a visible test that fails now on an assertion. Add existing
   passing tests as regression checks. Use at most two visible check files.
   If a criterion depends on a product decision you cannot infer, ask the user
   one question before continuing.
4. **Held-out cases.** Dispatch the `goal-checks` agent with
   `run_in_background: false`, giving it the goal, the criteria, the files
   under test and the sealed directory. It returns a file name and one test
   name per criterion: the method name alone, starting with `test_`, without
   the class. Never read the sealed directory yourself.
5. **Prepare.** Write the goal JSON with the Write tool to the `manifest` path
   that start printed, then run
   `openplanr goal prepare --session ${CLAUDE_SESSION_ID}`:

   ```json
   {"goal": "<outcome>",
    "criteria": [{"id": "AC-001", "text": "<behavior>"}],
    "scope": ["<file to change>"],
    "checks": [
      {"argv": ["python3", "<visible test file>"], "cases": {"AC-001": "test_<name>"}},
      {"argv": ["python3", "<held-out file>"], "cases": {"AC-001": "test_<name>"}, "sealed": true},
      {"argv": ["python3", "<regression test file>"], "cases": {}}]}
   ```

   Each case names the test method name alone, such as
   `test_quoted_field_round_trips`, never `Class.test_quoted_field_round_trips`.

   Prepare allows two corrections, each once. If it asks for a corrected
   manifest, write the whole file again with the listed problems fixed, then
   prepare again. If it asks for a corrected held-out check, it has removed the
   rejected file: dispatch `goal-checks` once more with that reason to write a
   new one, then prepare again. Any other prepare failure, or a second one of
   the same kind, ends the goal: report it. If prepare prints a `notice`, tell
   the user.
6. **Implement.** Follow the handoff prepare prints. Edit only the files in
   scope and run no tests or shell commands. End your turn with `APP_READY` and
   a short summary, or `APP_BLOCKED` and the concrete reason. The Stop hook runs
   the checks; when it returns failures, fix the patch and finish again. A check
   gets at most 30 seconds, and all checks of one Stop share 200. The
   goal closes on its own when every check passes twice on the exact final
   patch.
