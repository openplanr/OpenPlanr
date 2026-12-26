"""Harness-owned held-out grader for the CSV entry-point fixture; never copied into the worker checkout."""

import json
import sys

sys.path.insert(0, sys.argv[1])
from csv_export import export_rows, import_rows  # noqa: E402

CASES = {
    "leading_quote": [['"quoted" start', "x"]],
    "quote_and_newline": [['line one\nsaid "two"', "y"]],
    "only_quotes": [['""', '"']],
    "comma_and_quote": [['a, "b", c']],
    "plain": [["1", "Ada"]],
    "empty_field": [["", "z"]],
}

results = {}
for name, rows in CASES.items():
    try:
        results[name] = import_rows(export_rows(rows)) == rows
    except Exception as error:  # a crash is a failed case, recorded by type
        results[name] = f"error: {type(error).__name__}"
header_ok = export_rows([["id", "name"]]) == "id,name\n"
passed = header_ok and all(value is True for value in results.values())
print(json.dumps({"passed": passed, "header": header_ok, "cases": results}))
