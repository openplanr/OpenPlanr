"""Exercise the Goal verifier against the unchanged, fixed, and invalid CSV candidates."""
from pathlib import Path
import argparse
import json
import tempfile
import unittest

import pilot


class CsvVerifierTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='goal-csv-test-')
        self.addCleanup(self.temp.cleanup)
        self.work = Path(self.temp.name).resolve()
        self.repo, self.plan_path, self.plan = pilot.setup(self.work, self.fixture, self.cli)
        self.source = self.repo / 'export.mjs'
        self.reference = pilot.read(self.fixture / 'mutations.json')['reference']

    def verify(self, phase):
        return pilot.verify(phase, self.plan_path)

    def bind_close(self):
        self.source.write_text(self.reference)
        result = self.verify('stop')
        self.assertEqual(result['status'], 'pass', result)
        self.plan['lastPass'] = result['candidate']['digest']
        pilot.save(self.plan_path, self.plan)
        return result

    def test_fail_first_and_fresh_close(self):
        proof = pilot.read(self.work / 'proof.json')
        self.assertEqual([row['status'] for row in proof['checks']], ['assertion-failed', 'pass'])
        first = self.bind_close()
        close = self.verify('close')
        self.assertEqual(close['status'], 'pass')
        self.assertEqual(close['candidate'], first['candidate'])

    def test_check_file_edit_invalidates_candidate(self):
        (self.repo / 'acceptance.test.mjs').write_text('throw new Error("changed")')
        result = self.verify('stop')
        self.assertEqual(result['status'], 'blocked')
        self.assertIn('Protected', result['problem'])

    def test_module_load_failure_is_not_an_assertion_failure(self):
        self.source.write_text('throw new Error("cannot load CSV")')
        result = self.verify('stop')
        self.assertEqual(result['status'], 'blocked')
        self.assertEqual(result['checks'][0]['status'], 'error')

    def test_checked_source_cannot_write_or_spawn(self):
        injections = [
            ('import { writeFileSync } from "node:fs";\n', 'writeFileSync("forbidden.txt", "changed");\n'),
            ('import { spawnSync } from "node:child_process";\n', 'spawnSync("/usr/bin/true");\n'),
            ('import { createServer } from "node:net";\n', 'await new Promise((ok, fail) => '
             'createServer().on("error", fail).listen(0, "127.0.0.1", ok));\n'),
        ]
        for statement, call in injections:
            with self.subTest(call=call):
                self.source.write_text(statement + call + self.reference)
                result = self.verify('stop')
                self.assertEqual(result['status'], 'blocked', result)
                self.assertEqual(result['checks'][0]['status'], 'error')

    def test_stale_source_cannot_reuse_stop_receipt(self):
        self.bind_close()
        self.source.write_text(self.reference + '\n')
        result = self.verify('close')
        self.assertEqual(result['status'], 'blocked')
        self.assertIn('differs from Stop receipt', result['problem'])

    def test_ignored_extra_file_invalidates_scope(self):
        (self.repo / '.local/extra.txt').write_text('unexpected')
        result = self.verify('stop')
        self.assertEqual(result['status'], 'blocked')
        self.assertIn('out-of-scope', result['problem'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixture', type=Path, required=True)
    parser.add_argument('--cli', required=True)
    arguments = parser.parse_args()
    CsvVerifierTest.fixture = arguments.fixture.resolve()
    CsvVerifierTest.cli = arguments.cli
    unittest.main(argv=['pilot_test.py', '-v'])
