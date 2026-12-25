"""Tests for tools/verify_evidence.py, run offline with a fake page fetcher."""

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

import verify_evidence  # noqa: E402

PAGE_A = "https://docs.aws.amazon.com/a.html"
PAGE_B = "https://docs.aws.amazon.com/b.html"
PAGES = {
    PAGE_A: """<html><head><title>Page A - Amazon Bedrock</title><style>p {}</style></head>
<body><p>Bedrock encrypts custom
   models with AWS owned keys.</p><p>You don’t have to take any action.</p></body></html>""",
    PAGE_B: "<html><head><title>Page B</title></head><body><p>AWS WAF blocks requests by country.</p></body></html>",
}


def duel(item_id, evidence, cards, url=PAGE_A):
    return {"id": item_id, "round_type": "service_duel", "source_url": url, "evidence": evidence, "cards": cards}


class VerifyEvidenceTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.content = Path(self.tmp.name) / "content"
        (self.content / "items").mkdir(parents=True)
        self.fetched = []

    def tearDown(self):
        self.tmp.cleanup()

    def write_stage(self, stage, items):
        (self.content / "items" / f"stage-{stage}.json").write_text(json.dumps({"items": items}))

    def fetch(self, url):
        self.fetched.append(url)
        if url not in PAGES:
            raise OSError("HTTP Error 404: Not Found")
        return PAGES[url]

    def run_tool(self, *flags):
        out = io.StringIO()
        with redirect_stdout(out):
            code = verify_evidence.main(["--content", str(self.content), *flags], fetch=self.fetch)
        return code, out.getvalue()

    def test_a_quote_on_its_page_passes(self):
        self.write_stage(1, [duel("s1-a-duel-01", "AWS owned keys.", [])])
        code, out = self.run_tool()
        self.assertEqual(code, 0)
        self.assertIn("0 misses", out)

    def test_a_quote_missing_from_its_page_is_reported_with_item_and_location(self):
        self.write_stage(1, [duel("s1-a-duel-01", "Bedrock encrypts everything.", [])])
        code, out = self.run_tool()
        self.assertEqual(code, 1)
        self.assertIn("MISS s1-a-duel-01 item", out)
        self.assertIn(PAGE_A, out)

    def test_whitespace_and_line_breaks_do_not_matter(self):
        self.write_stage(1, [duel("s1-a-duel-01", "Bedrock encrypts custom models with AWS owned keys.", [])])
        code, _ = self.run_tool()
        self.assertEqual(code, 0)

    def test_punctuation_right_after_an_inline_tag_still_matches(self):
        PAGES["https://docs.aws.amazon.com/c.html"] = "<p>Change the <a href='#'>key policy</a>. See <code>CreateGrant</code>.</p>"
        self.write_stage(1, [duel("s1-a-duel-01", "Change the key policy. See CreateGrant.", [], url="https://docs.aws.amazon.com/c.html")])
        code, out = self.run_tool()
        self.assertEqual(code, 0, out)

    def test_a_straight_apostrophe_does_not_match_a_curly_one(self):
        self.write_stage(1, [duel("s1-a-duel-01", "You don't have to take any action.", [])])
        code, out = self.run_tool()
        self.assertEqual(code, 1)
        self.assertIn("MISS", out)

    def test_card_and_option_quotes_are_checked_with_their_position(self):
        self.write_stage(1, [
            duel("s1-a-duel-01", "AWS owned keys.", [
                {"text": "x", "source_url": PAGE_B, "evidence": "blocks requests by country."},
                {"text": "y", "source_url": PAGE_B, "evidence": "blocks requests by IP."},
            ]),
            {"id": "s1-b-pressure-01", "round_type": "pressure", "source_url": PAGE_A, "evidence": "AWS owned keys.",
             "options": [{"id": "c", "source_url": PAGE_A, "evidence": "not on the page"}]},
        ])
        code, out = self.run_tool()
        self.assertEqual(code, 1)
        self.assertIn("MISS s1-a-duel-01 card #1", out)
        self.assertNotIn("card #0", out)
        self.assertIn("MISS s1-b-pressure-01 option c", out)

    def test_extra_sources_are_checked(self):
        item = duel("s1-a-duel-01", "AWS owned keys.", [])
        item["extra_sources"] = [{"url": PAGE_B, "evidence": "WAF allows everything."}]
        self.write_stage(1, [item])
        code, out = self.run_tool()
        self.assertEqual(code, 1)
        self.assertIn("MISS s1-a-duel-01 extra #0", out)

    def test_a_page_that_fails_to_download_is_reported_once_and_does_not_pass(self):
        missing = "https://docs.aws.amazon.com/gone.html"
        self.write_stage(1, [duel("s1-a-duel-01", "anything", [{"text": "x", "source_url": missing, "evidence": "more"}], url=missing)])
        code, out = self.run_tool()
        self.assertEqual(code, 1)
        self.assertEqual(out.count("FAILED " + missing), 1)
        self.assertEqual(self.fetched.count(missing), 1)

    def test_each_page_is_downloaded_once_and_its_title_is_listed(self):
        self.write_stage(1, [duel("s1-a-duel-01", "AWS owned keys.", [{"text": "x", "source_url": PAGE_A, "evidence": "take any action."}])])
        _, out = self.run_tool()
        self.assertEqual(self.fetched, [PAGE_A])
        self.assertIn("Page A - Amazon Bedrock", out)

    def test_links_to_different_sections_of_a_page_share_one_download(self):
        self.write_stage(1, [duel("s1-a-duel-01", "AWS owned keys.", [{"text": "x", "source_url": f"{PAGE_A}#actions", "evidence": "take any action."}], url=f"{PAGE_A}#keys")])
        code, out = self.run_tool()
        self.assertEqual(code, 0, out)
        self.assertEqual(self.fetched, [PAGE_A])

    def test_stage_and_item_filters_limit_the_run(self):
        self.write_stage(1, [duel("s1-a-duel-01", "not on the page", [])])
        self.write_stage(2, [duel("s2-a-duel-01", "AWS owned keys.", []), duel("s2-b-duel-01", "not on the page", [])])
        code, _ = self.run_tool("--stage", "2", "--item", "s2-a-duel-01")
        self.assertEqual(code, 0)
        code, out = self.run_tool("--stage", "2")
        self.assertEqual(code, 1)
        self.assertIn("s2-b-duel-01", out)
        self.assertNotIn("s1-a-duel-01", out)

    def test_track_option_reads_the_tracks_content_folder_from_the_registry(self):
        root = Path(self.tmp.name)
        (root / "content" / "tracks.json").write_text(json.dumps({"tracks": [
            {"id": "other", "label": "Other", "content": "content-other", "progress": "progress/other"},
            {"id": "fixture", "label": "Fixture", "content": "", "progress": "progress"},
        ]}))
        self.write_stage(1, [duel("s1-a-duel-01", "not on the page", [])])
        original = verify_evidence.ROOT
        verify_evidence.ROOT = root
        try:
            out = io.StringIO()
            with redirect_stdout(out):
                code = verify_evidence.main(["--track", "fixture"], fetch=self.fetch)
            self.assertEqual(code, 1)
            self.assertIn("MISS s1-a-duel-01", out.getvalue())
            with self.assertRaises(SystemExit):
                verify_evidence.main(["--track", "no-such-track"], fetch=self.fetch)
        finally:
            verify_evidence.ROOT = original


if __name__ == "__main__":
    unittest.main()
