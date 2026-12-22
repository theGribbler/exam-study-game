#!/usr/bin/env python3
"""Local helper: serves app/ and content/ read-only and stores progress on disk.

Each exam track in content/tracks.json has its own save folder and its own route,
/api/progress/<track>, so saving one track never touches another's file or revision.

Binds to 127.0.0.1 only. Standard library only.
"""
import json
import mimetypes
import os
import shutil
import sys
import threading
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

SCHEMA_VERSION = 1
HOST = "127.0.0.1"
DEFAULT_PORT = 8765
PROGRESS_PREFIX = "/api/progress/"
MAX_BODY_BYTES = 10 * 1024 * 1024
SNAPSHOTS_KEPT = 14

ROOT = Path(__file__).resolve().parent.parent

# Fixed types so a Windows registry entry can't override them; browsers refuse modules
# and stylesheets served as text/plain.
for _type, _ext in [("text/javascript", ".js"), ("text/javascript", ".mjs"), ("text/css", ".css"),
                    ("application/json", ".json"), ("text/html", ".html"), ("image/svg+xml", ".svg")]:
    mimetypes.add_type(_type, _ext)


class ProgressError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


class ProgressStore:
    """The progress file, its rolling backup, daily snapshots, and the revision check."""

    def __init__(self, directory, today=lambda: date.today().isoformat()):
        self.directory = Path(directory)
        self.live = self.directory / "progress.json"
        self.backup = self.directory / "progress.json.bak"
        self.snapshots = self.directory / "snapshots"
        self.today = today
        self.lock = threading.Lock()

    def _snapshot_once_per_day(self):
        """Keep the day's first pre-save copy, so a bad document saved repeatedly
        cannot overwrite every copy of older history. Oldest snapshots are pruned."""
        target = self.snapshots / f"{self.today()}.json"
        if target.exists():
            return
        self.snapshots.mkdir(parents=True, exist_ok=True)
        tmp = self.snapshots / "snapshot.tmp"
        shutil.copyfile(self.live, tmp)
        os.replace(tmp, target)
        for old in sorted(self.snapshots.glob("*.json"))[:-SNAPSHOTS_KEPT]:
            old.unlink()

    def _read_live(self):
        """Return the stored document, or None on a true first run."""
        if not self.live.exists():
            if self.backup.exists():
                raise ProgressError(
                    500,
                    f"{self.live} is missing but a backup exists at {self.backup}. "
                    "Restore the backup by copying it to progress.json.",
                )
            return None
        try:
            doc = json.loads(self.live.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise ProgressError(500, f"{self.live} could not be read: {exc}")
        if not isinstance(doc, dict) or not isinstance(doc.get("revision"), int):
            raise ProgressError(500, f"{self.live} is not a valid progress file.")
        return doc

    def get(self):
        with self.lock:
            doc = self._read_live()
        return doc if doc is not None else {"schema_version": SCHEMA_VERSION, "revision": 0}

    def put(self, doc):
        if not isinstance(doc, dict) or "schema_version" not in doc:
            raise ProgressError(400, "Body must be a JSON object with a schema_version.")
        base = doc.get("revision")
        if not isinstance(base, int) or isinstance(base, bool):
            raise ProgressError(400, "Body must carry the integer revision it was loaded at.")
        with self.lock:
            current = self._read_live()
            live_revision = current["revision"] if current is not None else 0
            if base != live_revision:
                raise ProgressError(
                    409,
                    f"Revision conflict: sent {base}, stored {live_revision}. "
                    "Progress was changed elsewhere.",
                )
            saved = dict(doc, revision=live_revision + 1)
            self.directory.mkdir(parents=True, exist_ok=True)
            if current is not None:
                self._snapshot_once_per_day()
                backup_tmp = self.directory / "progress.json.bak.tmp"
                shutil.copyfile(self.live, backup_tmp)
                os.replace(backup_tmp, self.backup)
            tmp = self.directory / "progress.json.tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(saved, fh, indent=2)
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, self.live)
        return saved


def make_handler(app_dir, content_dir, stores):
    app_dir = Path(app_dir).resolve()
    content_dir = Path(content_dir).resolve()

    class Handler(BaseHTTPRequestHandler):
        server_version = "ExamGameHelper"

        def log_message(self, fmt, *args):
            pass

        def _send(self, status, body, content_type="application/json"):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, status, doc):
            self._send(status, json.dumps(doc).encode("utf-8"))

        def _send_error_json(self, status, message):
            self._send_json(status, {"error": message})

        def _from_this_app(self):
            """Only requests addressed to this helper itself are served. A page on another
            site that rebinds its own hostname to 127.0.0.1 still sends that hostname in
            Host, and a cross-site request carries its own Origin."""
            port = self.server.server_address[1]
            hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
            if self.headers.get("Host") not in hosts:
                return False
            origin = self.headers.get("Origin")
            return origin is None or origin in {f"http://{h}" for h in hosts}

        def _static_path(self, url_path):
            """Map a URL path to a file under app/ or content/, or None."""
            path = unquote(url_path)
            if "\0" in path:
                return None
            if path.startswith("/content/"):
                base, rel = content_dir, path[len("/content/"):]
            else:
                base, rel = app_dir, path.lstrip("/") or "index.html"
            target = (base / rel).resolve()
            if target != base and base not in target.parents:
                return None
            return target if target.is_file() else None

        def _store(self, path):
            """The progress store a /api/progress/<track> path names, or None."""
            if not path.startswith(PROGRESS_PREFIX):
                return None
            return stores.get(path[len(PROGRESS_PREFIX):])

        def do_GET(self):
            if not self._from_this_app():
                self._send_error_json(403, "Forbidden")
                return
            path = urlsplit(self.path).path
            if path.startswith(PROGRESS_PREFIX):
                store = self._store(path)
                if store is None:
                    self._send_error_json(404, "Unknown exam track")
                    return
                try:
                    self._send_json(200, store.get())
                except ProgressError as exc:
                    self._send_error_json(exc.status, exc.message)
                return
            target = self._static_path(path)
            if target is None:
                self._send_error_json(404, "Not found")
                return
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            self._send(200, target.read_bytes(), ctype)

        def do_PUT(self):
            if not self._from_this_app():
                self._send_error_json(403, "Forbidden")
                return
            path = urlsplit(self.path).path
            if not path.startswith(PROGRESS_PREFIX):
                self._send_error_json(405, "Method not allowed")
                return
            store = self._store(path)
            if store is None:
                self._send_error_json(404, "Unknown exam track")
                return
            try:
                length = int(self.headers.get("Content-Length", ""))
            except ValueError:
                self._send_error_json(400, "Content-Length required")
                return
            if length < 0 or length > MAX_BODY_BYTES:
                self._send_error_json(413, "Body too large")
                return
            raw = self.rfile.read(length)
            try:
                doc = json.loads(raw.decode("utf-8"))
            except ValueError:
                self._send_error_json(400, "Body is not valid JSON")
                return
            try:
                self._send_json(200, store.put(doc))
            except ProgressError as exc:
                self._send_error_json(exc.status, exc.message)

    return Handler


def make_server(app_dir, content_dir, progress_dirs, port=DEFAULT_PORT):
    """progress_dirs maps each track id to its save folder."""
    stores = {track: ProgressStore(directory) for track, directory in progress_dirs.items()}
    return ThreadingHTTPServer((HOST, port), make_handler(app_dir, content_dir, stores))


def track_progress_dirs(root=ROOT):
    """Each track's save folder, as content/tracks.json names it relative to the repo root."""
    tracks = json.loads((root / "content" / "tracks.json").read_text(encoding="utf-8"))["tracks"]
    return {track["id"]: root / track["progress"] for track in tracks}


def main():
    port = int(os.environ.get("EXAM_GAME_PORT", DEFAULT_PORT))
    server = make_server(ROOT / "app", ROOT / "content", track_progress_dirs(), port)
    print(f"Serving on http://{HOST}:{port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
