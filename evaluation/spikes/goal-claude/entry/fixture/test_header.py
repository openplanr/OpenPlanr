import unittest

from csv_export import export_rows


class Header(unittest.TestCase):
    def test_header_line(self):
        self.assertEqual(export_rows([["id", "name"]]), "id,name\n")

    def test_plain_rows(self):
        self.assertEqual(export_rows([["1", "Ada"], ["2", "Lin"]]), "1,Ada\n2,Lin\n")


unittest.main(verbosity=2)
