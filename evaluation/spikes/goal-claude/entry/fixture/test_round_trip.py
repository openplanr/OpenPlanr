import unittest

from csv_export import export_rows, import_rows


class RoundTrip(unittest.TestCase):
    def test_quoted_field_round_trips(self):
        rows = [["id", "note"], ["1", 'He said "hi", then left']]
        self.assertEqual(import_rows(export_rows(rows)), rows)


unittest.main(verbosity=2)
