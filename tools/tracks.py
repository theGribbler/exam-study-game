"""The exam track registry, content/tracks.json, shared by the command-line tools."""
import json
from pathlib import Path


def find_track(track_id, root):
    """The registry entry for a track; exits with the known ids when there is none."""
    tracks = json.loads((Path(root) / "content" / "tracks.json").read_text(encoding="utf-8"))["tracks"]
    for track in tracks:
        if track["id"] == track_id:
            return track
    raise SystemExit(f"unknown track {track_id!r}; content/tracks.json lists {', '.join(t['id'] for t in tracks)}")
