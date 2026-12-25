#!/usr/bin/env python3
"""Check every evidence quote in the item bank against the plain text of its documentation page.

Needs network access, unlike validate_content.py. Downloads each cited page once per run,
converts the HTML to plain text and requires each quote to appear in it word for word, with
only whitespace normalized (docs/solutions/workflow-issues/
verify-question-evidence-against-raw-aws-page-text.md). Checks the item's own quote, its
extra sources, and the quote on each card or option that carries one. Read-only: it reports
misses and never edits content.

Usage: python3 tools/verify_evidence.py [--track ID | --content DIR] [--stage N ...] [--item ID ...]
"""
import argparse
import html
import json
import re
import sys
import urllib.request
from pathlib import Path

from tracks import find_track

ROOT = Path(__file__).resolve().parent.parent
USER_AGENT = "aws-genai-exam-game verify_evidence"


def fetch_page(url):
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read().decode("utf-8", errors="replace")


def page_title(raw):
    match = re.search(r"(?is)<title[^>]*>(.*?)</title>", raw)
    return normalize(html.unescape(match.group(1))) if match else ""


def page_text(raw):
    text = re.sub(r"(?is)<(script|style|title)\b.*?</\1>", " ", raw)
    text = re.sub(r"(?i)<br\s*/?>|</(p|li|h\d|div|tr|td|th|pre|dt|dd)>", "\n", text)
    # Inline tags vanish without a space, so "key</a>." reads "key." as it does on the page.
    return html.unescape(re.sub(r"<[^>]+>", "", text))


def normalize(text):
    return re.sub(r"\s+", " ", text).strip()


def quote_pairs(item):
    """Yields (location, url, quote) for every quote an item carries."""
    yield "item", item.get("source_url"), item.get("evidence")
    for i, extra in enumerate(item.get("extra_sources") or []):
        yield f"extra #{i}", extra.get("url"), extra.get("evidence")
    for i, card in enumerate(item.get("cards") or []):
        if card.get("evidence") or card.get("source_url"):
            yield f"card #{i}", card.get("source_url"), card.get("evidence")
    for option in item.get("options") or []:
        if option.get("evidence") or option.get("source_url"):
            yield f"option {option.get('id')}", option.get("source_url"), option.get("evidence")


def track_content_dir(track_id):
    """The content folder content/tracks.json names for a track."""
    return str(ROOT / "content" / find_track(track_id, ROOT)["content"])


def load_items(content_dir, stages, item_ids):
    items = []
    for path in sorted((Path(content_dir) / "items").glob("stage-*.json")):
        if stages and int(path.stem.split("-")[1]) not in stages:
            continue
        for item in json.loads(path.read_text(encoding="utf-8")).get("items", []):
            if not item_ids or item["id"] in item_ids:
                items.append(item)
    return items


def main(argv=None, fetch=fetch_page):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--track", default="aws", help="track id from content/tracks.json (default: aws)")
    parser.add_argument("--content", help="a track's content folder, instead of --track")
    parser.add_argument("--stage", type=int, action="append", default=[])
    parser.add_argument("--item", action="append", default=[])
    args = parser.parse_args(argv)

    pages = {}  # url -> normalized text, or None when the download failed
    titles = {}
    misses = 0
    quotes = 0
    content = args.content or track_content_dir(args.track)
    for item in load_items(content, set(args.stage), set(args.item)):
        for location, url, quote in quote_pairs(item):
            quotes += 1
            url = url.split("#")[0] if url else url  # one download per page, whatever the anchor
            if url not in pages:
                try:
                    raw = fetch(url)
                    pages[url] = normalize(page_text(raw))
                    titles[url] = page_title(raw)
                except Exception as error:  # report any download failure and keep going
                    pages[url] = None
                    print(f"FAILED {url}: {error}")
            if pages[url] is None or not quote or normalize(quote) not in pages[url]:
                misses += 1
                if pages[url] is not None:
                    print(f"MISS {item['id']} {location}  {url}")
    for url, title in titles.items():
        print(f"PAGE {url}  {title}")
    failed = sum(1 for text in pages.values() if text is None)
    print(f"{quotes} quotes, {misses} misses, {failed} failed downloads")
    return 1 if misses else 0


if __name__ == "__main__":
    sys.exit(main())
