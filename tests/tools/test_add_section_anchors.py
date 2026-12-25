"""Tests for tools/add_section_anchors.py, run offline with a fake page fetcher."""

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

import add_section_anchors  # noqa: E402

PAGE = "https://docs.snowflake.com/en/user-guide/intro-key-concepts"
HTML = """<html><body><nav id="menu"><a id="x">Docs</a></nav>
<h1 id="key-concepts">Key concepts</h1><p>Snowflake is a self-managed service.</p>
<h2 id="architecture">Architecture</h2><p>It has three layers.</p>
<h3 id="cloud-services">Cloud services</h3><p>The cloud services layer is a collection of services.</p>
<h3 id="compute">Compute</h3><p>Query processing happens in warehouses.</p><h4>No id here</h4><p>Warehouses are clusters.</p>
</body></html>"""


def item(item_id, evidence, url=PAGE, **extra):
    return {"id": item_id, "round_type": "pressure", "source_url": url, "evidence": evidence, **extra}


class AddSectionAnchorsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.content = Path(self.tmp.name) / "content"
        (self.content / "items").mkdir(parents=True)
        self.fetched = []

    def tearDown(self):
        self.tmp.cleanup()

    def write_stage(self, items):
        (self.content / "items" / "stage-1.json").write_text(json.dumps({"items": items}, indent=2, ensure_ascii=False))

    def read_stage(self):
        return json.loads((self.content / "items" / "stage-1.json").read_text())["items"]

    def fetch(self, url):
        self.fetched.append(url)
        return HTML

    def run_tool(self):
        out = io.StringIO()
        with redirect_stdout(out):
            code = add_section_anchors.main(["--content", str(self.content)], fetch=self.fetch)
        return code, out.getvalue()

    def test_a_link_points_at_the_nearest_heading_with_an_id_above_its_quote(self):
        self.write_stage([item("a", "cloud services layer is a collection"), item("b", "Warehouses are clusters.")])
        code, out = self.run_tool()
        self.assertEqual(code, 0, out)
        self.assertEqual([i["source_url"] for i in self.read_stage()], [f"{PAGE}#cloud-services", f"{PAGE}#compute"])

    def test_a_quote_above_the_first_section_heading_keeps_its_plain_url(self):
        self.write_stage([item("a", "Snowflake is a self-managed service.")])
        _, out = self.run_tool()
        self.assertEqual(self.read_stage()[0]["source_url"], PAGE)
        self.assertIn("NO HEADING a item", out)

    def test_a_quote_running_past_a_heading_takes_the_section_it_starts_in(self):
        self.write_stage([item("a", "It has three layers. Cloud services The cloud services layer")])
        self.run_tool()
        self.assertEqual(self.read_stage()[0]["source_url"], f"{PAGE}#architecture")

    def test_an_existing_anchor_is_replaced_and_the_page_is_downloaded_once(self):
        self.write_stage([
            item("a", "Query processing happens in warehouses.", url=f"{PAGE}#old-anchor",
                 options=[{"id": "b", "source_url": PAGE, "evidence": "three layers"}],
                 cards=[{"text": "c", "source_url": f"{PAGE}#compute", "evidence": "Warehouses are clusters."}],
                 extra_sources=[{"url": PAGE, "evidence": "cloud services layer"}]),
        ])
        self.run_tool()
        stored = self.read_stage()[0]
        self.assertEqual(stored["source_url"], f"{PAGE}#compute")
        self.assertEqual(stored["options"][0]["source_url"], f"{PAGE}#architecture")
        self.assertEqual(stored["cards"][0]["source_url"], f"{PAGE}#compute")
        self.assertEqual(stored["extra_sources"][0]["url"], f"{PAGE}#cloud-services")
        self.assertEqual(self.fetched, [PAGE])

    def test_a_quote_not_on_the_page_is_reported_and_loses_any_anchor(self):
        self.write_stage([item("a", "not on the page", url=f"{PAGE}#compute")])
        _, out = self.run_tool()
        self.assertIn("NOT FOUND a item", out)
        self.assertEqual(self.read_stage()[0]["source_url"], PAGE)

    def test_the_file_keeps_its_formatting_when_nothing_changes(self):
        self.write_stage([item("a", "Snowflake is a self-managed service.")])
        before = (self.content / "items" / "stage-1.json").read_text()
        self.run_tool()
        self.assertEqual((self.content / "items" / "stage-1.json").read_text(), before)


if __name__ == "__main__":
    unittest.main()
