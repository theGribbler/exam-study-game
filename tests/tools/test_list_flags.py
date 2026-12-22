"""Tests for tools/list_flags.py, run against temporary progress and content files."""

import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(REPO_ROOT, "tools"))

import list_flags  # noqa: E402


def item(item_id, stem, verified_on="2027-01-01"):
    return {"id": item_id, "concept": "c", "round_type": "service_duel", "stem": stem, "verified_on": verified_on}


class ListFlagsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.progress = root / "progress.json"
        self.content = root / "content"
        (self.content / "items").mkdir(parents=True)
        (self.content / "items" / "stage-1.json").write_text(json.dumps({"items": [
            item("s1-a-duel-01", "Sort each requirement."),
            item("s1-b-gap-01", "Which component fills the gap?"),
            item("s1-c-gap-01", "Fixed since the flag.", verified_on="2027-01-12"),
        ]}))

    def tearDown(self):
        self.tmp.cleanup()

    def run_tool(self, flags):
        self.progress.write_text(json.dumps({"schema_version": 1, "revision": 4, "flags": flags}))
        out = io.StringIO()
        with redirect_stdout(out):
            code = list_flags.main(["--progress", str(self.progress), "--content", str(self.content)])
        return code, out.getvalue()

    def test_prints_both_open_flags_with_ids_text_and_notes(self):
        code, out = self.run_tool({
            "s1-a-duel-01": {"flagged_on": "2027-01-10", "note": "card 2 answer looks wrong"},
            "s1-b-gap-01": {"flagged_on": "2027-01-11", "note": ""},
        })
        self.assertEqual(code, 0)
        self.assertIn("s1-a-duel-01", out)
        self.assertIn("card 2 answer looks wrong", out)
        self.assertIn("Sort each requirement.", out)
        self.assertIn("s1-b-gap-01", out)
        self.assertIn("Which component fills the gap?", out)
        self.assertIn("2027-01-11", out)
        self.assertNotIn("no open flags", out)

    def test_track_option_reads_that_tracks_save_and_content(self):
        root = Path(self.tmp.name)
        (root / "content" / "tracks.json").write_text(json.dumps({"tracks": [
            {"id": "aws", "label": "AWS", "content": "aws", "progress": "progress"},
            {"id": "fixture", "label": "Fixture", "content": "", "progress": "saves/fixture"},
        ]}))
        (root / "saves" / "fixture").mkdir(parents=True)
        (root / "saves" / "fixture" / "progress.json").write_text(json.dumps(
            {"schema_version": 1, "revision": 1, "flags": {"s1-a-duel-01": {"flagged_on": "2027-01-10", "note": "n"}}}
        ))
        original = list_flags.ROOT
        list_flags.ROOT = root
        try:
            out = io.StringIO()
            with redirect_stdout(out):
                list_flags.main(["--track", "fixture"])
            self.assertIn("s1-a-duel-01", out.getvalue())
            self.assertIn("Sort each requirement.", out.getvalue())
            with self.assertRaises(SystemExit):
                list_flags.main(["--track", "no-such-track"])
        finally:
            list_flags.ROOT = original

    def test_prints_no_open_flags_when_there_are_none(self):
        code, out = self.run_tool({})
        self.assertEqual(code, 0)
        self.assertEqual(out.strip(), "no open flags")

    def test_a_flag_on_an_item_re_verified_on_a_later_day_is_not_open(self):
        _, out = self.run_tool({"s1-c-gap-01": {"flagged_on": "2027-01-10", "note": "x"}})
        self.assertEqual(out.strip(), "no open flags")

    def test_a_missing_progress_file_has_no_open_flags(self):
        out = io.StringIO()
        with redirect_stdout(out):
            code = list_flags.main(["--progress", str(self.progress), "--content", str(self.content)])
        self.assertEqual(code, 0)
        self.assertEqual(out.getvalue().strip(), "no open flags")


if __name__ == "__main__":
    unittest.main()
