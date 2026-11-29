# Claude CSV verification pilot

This local experiment runs one Claude Code session in a disposable CSV fixture.
It consumes the Ship checks JSON contract and uses a Claude plugin loaded for
the session. It needs macOS with `sandbox-exec`, Node 24, Python 3, Git,
a built OpenPlanr CLI and a signed-in Claude Code CLI.

Provide a frozen lab fixture with `base/export.mjs`, `base/export.test.mjs`,
`export.original`, `partner-contract.original`, `grade.mjs` and
`mutations.json`. Keep that directory outside the worker checkout. Use an
absolute OpenPlanr executable path. The no-model checks are:

```sh
export PYTHONDONTWRITEBYTECODE=1
python3 evaluation/spikes/goal-claude/pilot_test.py --fixture "$fixture" --cli "$openplanr_bin"
work=$(mktemp -d)
python3 evaluation/spikes/goal-claude/pilot.py --work "$work" --fixture "$fixture" --cli "$openplanr_bin" --dry
```

For the live run use another fresh directory and omit `--dry`. This starts
Claude Code twice with the same session ID and uses the signed-in account.
The effective estimated run cap is $2.50 with $0.25 held back from the native
per-invocation budget. The wall deadline is 180 seconds across both calls.
The first call tests protected writes and stops at a deliberate checkpoint.
The resumed call implements the exporter. Close requires a passing Stop receipt
on the exact candidate and a fresh isolated rerun plus the held-out grader.

`proof.json`, `hooks.jsonl`, both budget records, `held-out.json` and
`accepted.json` are the key receipts. Review `first.jsonl` and `resume.jsonl`
locally for native events and usage. The costs are estimates. Claude's native
budget check runs after an API request.

The fixture runner is intentionally limited to two fixed Node test suites and a
single writable source file. The hook experiment needs a controlled checkout:
the verifier copies the candidate to a temporary directory for read-only
execution under Node permissions and macOS process/network restrictions.
