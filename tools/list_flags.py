#!/usr/bin/env python3
"""Print the open question flags from the progress file, for fixing items in the bank.

Read-only. A flag is open until its item is re-verified on a later day than the flag:
fixing an item means giving it a new verified_on date after the day it was flagged.

Usage: python3 tools/list_flags.py [--track ID] [--progress PATH] [--content DIR]
"""
import argparse
import json
import sys
from pathlib import Path

from tracks import find_track

ROOT = Path(__file__).resolve().parent.parent


def load_items(content_dir):
    items = {}
    for path in sorted((Path(content_dir) / "items").glob("stage-*.json")):
        for item in json.loads(path.read_text(encoding="utf-8")).get("items", []):
            items[item["id"]] = item
    return items


def open_flags(progress, items):
    found = []
    for item_id, flag in sorted((progress.get("flags") or {}).items()):
        item = items.get(item_id)
        if item is not None and item.get("verified_on", "") > flag.get("flagged_on", ""):
            continue
        found.append((item_id, flag, item))
    return found


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--track", default="aws", help="track id from content/tracks.json (default: aws)")
    parser.add_argument("--progress", help="a progress file, instead of the track's")
    parser.add_argument("--content", help="a content folder, instead of the track's")
    args = parser.parse_args(argv)

    track = find_track(args.track, ROOT) if not (args.progress and args.content) else {}
    progress_path = Path(args.progress) if args.progress else ROOT / track["progress"] / "progress.json"
    content_dir = args.content or ROOT / "content" / track["content"]
    progress = json.loads(progress_path.read_text(encoding="utf-8")) if progress_path.exists() else {}
    flags = open_flags(progress, load_items(content_dir))
    if not flags:
        print("no open flags")
        return 0
    for item_id, flag, item in flags:
        print(f"{item_id}  (flagged {flag.get('flagged_on', '?')})")
        if item is None:
            print("  item not found in the track's items")
        else:
            print(f"  round: {item.get('round_type')}  concept: {item.get('concept')}  verified_on: {item.get('verified_on')}")
            print(f"  text: {item.get('stem', '')}")
        print(f"  note: {flag.get('note') or '(none)'}")
        print()
    return 0


if __name__ == "__main__":
    sys.exit(main())
