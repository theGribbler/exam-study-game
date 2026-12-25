#!/usr/bin/env python3
"""Point each source link at the section heading above its evidence quote.

Some documentation sites, docs.snowflake.com among them, reset the page to the top after
it loads unless the URL names an element id, and then scroll to that element. A text
fragment alone highlights the quote but leaves it off screen, so the link needs the id of
the heading the quote sits under: `page#cloud-services:~:text=...`. This tool downloads
each cited page, finds the nearest h2-h6 heading with an id above each quote, and rewrites
the URL to `page#that-id`, replacing any anchor already there. A quote above the first such
heading, or one it cannot find, keeps its URL without an anchor and is reported.

Needs network access. Edits the stage files in place; run verify_evidence.py afterwards.

Usage: python3 tools/add_section_anchors.py [--track ID | --content DIR] [--stage N ...] [--item ID ...]
"""
import argparse
import json
import re
import sys
from pathlib import Path

from verify_evidence import fetch_page, normalize, page_text, track_content_dir

HEADING_ID = re.compile(r'(?is)<h[2-6]\b[^>]*\bid="([^"]+)"')


def sections(raw):
    """Yields (heading id or None, normalized text) for each part of a page between headings."""
    starts = [(m.start(), m.group(1)) for m in HEADING_ID.finditer(raw)]
    bounds = [(0, None)] + starts + [(len(raw), None)]
    for (start, anchor), (end, _) in zip(bounds, bounds[1:]):
        yield anchor, normalize(page_text(raw[start:end]))


def anchor_for(raw, quote):
    """The id of the heading above where the quote starts, None above the first heading, or
    False if not found. A quote may run on past a heading, so the sections are searched joined."""
    joined, starts = "", []
    for anchor, text in sections(raw):
        starts.append((len(joined), anchor))
        joined += text + " "
    at = joined.find(normalize(quote)) if quote.strip() else -1
    if at < 0:
        return False
    return [anchor for start, anchor in starts if start <= at][-1]


def linked_quotes(item):
    """Yields (location, entry, url key) for every entry that carries its own URL and quote."""
    yield "item", item, "source_url"
    for i, extra in enumerate(item.get("extra_sources") or []):
        yield f"extra #{i}", extra, "url"
    for i, card in enumerate(item.get("cards") or []):
        if card.get("source_url"):
            yield f"card #{i}", card, "source_url"
    for option in item.get("options") or []:
        if option.get("source_url"):
            yield f"option {option.get('id')}", option, "source_url"


def main(argv=None, fetch=fetch_page):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--track", default="snowpro", help="track id from content/tracks.json (default: snowpro)")
    parser.add_argument("--content", help="a track's content folder, instead of --track")
    parser.add_argument("--stage", type=int, action="append", default=[])
    parser.add_argument("--item", action="append", default=[])
    args = parser.parse_args(argv)

    pages = {}  # page URL without anchor -> raw HTML, or None when the download failed
    changed = unanchored = 0
    for path in sorted((Path(args.content or track_content_dir(args.track)) / "items").glob("stage-*.json")):
        if args.stage and int(path.stem.split("-")[1]) not in args.stage:
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        before = json.dumps(data, indent=2, ensure_ascii=False)
        for item in data.get("items", []):
            if args.item and item["id"] not in args.item:
                continue
            for location, entry, key in linked_quotes(item):
                page = entry[key].split("#")[0]
                if page not in pages:
                    try:
                        pages[page] = fetch(page)
                    except Exception as error:  # report any download failure and keep going
                        pages[page] = None
                        print(f"FAILED {page}: {error}")
                if pages[page] is None:
                    continue
                anchor = anchor_for(pages[page], entry.get("evidence") or "")
                if not anchor:
                    unanchored += 1
                    print(f"{'NOT FOUND' if anchor is False else 'NO HEADING'} {item['id']} {location}  {page}")
                url = f"{page}#{anchor}" if anchor else page
                if entry[key] != url:
                    entry[key] = url
                    changed += 1
        after = json.dumps(data, indent=2, ensure_ascii=False)
        if after != before:
            path.write_text(after, encoding="utf-8")
    failed = sum(1 for raw in pages.values() if raw is None)
    print(f"{changed} links changed, {unanchored} without an anchor, {failed} failed downloads")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
