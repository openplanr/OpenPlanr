"""Export rows to CSV text and read them back."""

import csv
import io


def export_rows(rows):
    return "".join(",".join(_field(value) for value in row) + "\n" for row in rows)


def _field(value):
    if "," in value or "\n" in value:
        return '"' + value + '"'
    return value


def import_rows(text):
    return list(csv.reader(io.StringIO(text)))
