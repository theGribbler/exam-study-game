import http.client
import json
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import serve  # noqa: E402


class HelperTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.app = root / "app"
        self.content = root / "content"
        self.progress = root / "progress"
        self.app.mkdir()
        self.content.mkdir()
        (self.app / "index.html").write_text("<h1>hi</h1>")
        (self.content / "concepts.json").write_text('{"ok": true}')
        (root / "secret.txt").write_text("secret")
        self.progress.mkdir()
        (self.progress / "progress.json").write_text("{}")  # replaced per test
        (self.progress / "progress.json").unlink()
        self.server = serve.make_server(
            self.app, self.content, {"aws": self.progress, "snowpro": self.progress / "snowpro"}, port=0
        )
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=lambda: self.server.serve_forever(poll_interval=0.01), daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.tmp.cleanup()

    def request(self, method, path, body=None, raw=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        conn.request(method, path, body=data, headers=headers or {})
        resp = conn.getresponse()
        payload = resp.read()
        conn.close()
        return resp.status, payload

    def get_progress(self):
        status, payload = self.request("GET", "/api/progress/aws")
        return status, json.loads(payload)

    def put_progress(self, doc):
        status, payload = self.request("PUT", "/api/progress/aws", body=doc)
        return status, json.loads(payload)

    @property
    def live(self):
        return self.progress / "progress.json"

    @property
    def backup(self):
        return self.progress / "progress.json.bak"


class ProgressTests(HelperTestCase):
    def test_first_run_returns_empty_initial_document(self):
        status, doc = self.get_progress()
        self.assertEqual(status, 200)
        self.assertEqual(doc, {"schema_version": serve.SCHEMA_VERSION, "revision": 0})

    def test_missing_live_file_with_backup_is_an_error(self):
        self.backup.write_text(json.dumps({"schema_version": 1, "revision": 4}))
        status, doc = self.get_progress()
        self.assertGreaterEqual(status, 500)
        self.assertIn("error", doc)
        self.assertNotIn("revision", doc)

    def test_corrupt_live_file_is_an_error(self):
        self.live.write_text("{not json")
        status, doc = self.get_progress()
        self.assertGreaterEqual(status, 500)
        self.assertIn("error", doc)

    def test_put_then_get_round_trips_and_backup_holds_previous(self):
        status, first = self.put_progress({"schema_version": 1, "revision": 0, "answers": [1]})
        self.assertEqual(status, 200)
        self.assertEqual(first["revision"], 1)
        status, second = self.put_progress({"schema_version": 1, "revision": 1, "answers": [1, 2]})
        self.assertEqual(status, 200)
        status, got = self.get_progress()
        self.assertEqual(got, second)
        self.assertEqual(got["answers"], [1, 2])
        self.assertEqual(json.loads(self.backup.read_text()), first)

    def test_second_put_from_same_base_revision_conflicts(self):
        status, first = self.put_progress({"schema_version": 1, "revision": 0, "who": "a"})
        self.assertEqual(status, 200)
        status, body = self.put_progress({"schema_version": 1, "revision": 0, "who": "b"})
        self.assertEqual(status, 409)
        self.assertEqual(json.loads(self.live.read_text()), first)

    def test_malformed_json_is_rejected_and_live_file_unchanged(self):
        _, first = self.put_progress({"schema_version": 1, "revision": 0})
        before = self.live.read_bytes()
        status, _ = self.request("PUT", "/api/progress/aws", raw=b"{oops")
        self.assertEqual(status, 400)
        self.assertEqual(self.live.read_bytes(), before)

    def test_missing_schema_version_is_rejected_and_live_file_unchanged(self):
        _, first = self.put_progress({"schema_version": 1, "revision": 0})
        before = self.live.read_bytes()
        status, _ = self.put_progress({"revision": 1, "answers": []})
        self.assertEqual(status, 400)
        self.assertEqual(self.live.read_bytes(), before)

    def test_put_over_corrupt_live_file_is_refused(self):
        self.live.write_text("garbage")
        status, _ = self.put_progress({"schema_version": 1, "revision": 0})
        self.assertGreaterEqual(status, 500)
        self.assertEqual(self.live.read_text(), "garbage")

    def test_no_temp_files_left_behind(self):
        self.put_progress({"schema_version": 1, "revision": 0})
        self.assertEqual(sorted(p.name for p in self.progress.iterdir()), ["progress.json"])


class StaticTests(HelperTestCase):
    def test_serves_app_and_content(self):
        status, body = self.request("GET", "/")
        self.assertEqual((status, body), (200, b"<h1>hi</h1>"))
        status, body = self.request("GET", "/content/concepts.json")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"ok": True})

    def test_paths_outside_app_and_content_are_refused(self):
        for path in (
            "/../progress/progress.json",
            "/%2e%2e/secret.txt",
            "/content/../secret.txt",
            "/content/%2e%2e/progress/progress.json",
            "/..%2fsecret.txt",
        ):
            status, body = self.request("GET", path)
            self.assertIn(status, (400, 403, 404), path)
            self.assertNotIn(b"secret", body, path)

    def test_static_routes_are_read_only(self):
        status, _ = self.request("PUT", "/content/concepts.json", body={"x": 1})
        self.assertGreaterEqual(status, 400)
        self.assertEqual(json.loads((self.content / "concepts.json").read_text()), {"ok": True})

    def test_binds_loopback_only(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")


class DailySnapshotTests(unittest.TestCase):
    """One dated copy per day survives even if a bad document is saved many times."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.day = "2027-01-10"
        self.store = serve.ProgressStore(self.dir, today=lambda: self.day)

    def tearDown(self):
        self.tmp.cleanup()

    def snapshot(self, day):
        return json.loads((self.dir / "snapshots" / f"{day}.json").read_text())

    def test_first_save_of_a_day_keeps_the_previous_document(self):
        first = self.store.put({"schema_version": 1, "revision": 0, "n": 1})
        self.store.put({"schema_version": 1, "revision": 1, "n": 2})
        self.store.put({"schema_version": 1, "revision": 2, "n": 3})
        self.assertEqual(self.snapshot(self.day), first)

    def test_a_new_day_gets_its_own_snapshot(self):
        self.store.put({"schema_version": 1, "revision": 0, "n": 1})
        second = self.store.put({"schema_version": 1, "revision": 1, "n": 2})
        self.day = "2027-01-11"
        self.store.put({"schema_version": 1, "revision": 2, "n": 3})
        self.assertEqual(self.snapshot("2027-01-11"), second)

    def test_only_the_newest_fourteen_snapshots_are_kept(self):
        self.store.put({"schema_version": 1, "revision": 0})
        for i in range(1, 17):
            self.day = "2027-02-%02d" % i
            self.store.put({"schema_version": 1, "revision": i})
        kept = sorted(p.stem for p in (self.dir / "snapshots").glob("*.json"))
        self.assertEqual(len(kept), 14)
        self.assertEqual(kept[0], "2027-02-03")
        self.assertEqual(kept[-1], "2027-02-16")


class ForeignPageTests(HelperTestCase):
    """Another web page in the same browser must not reach progress, even via DNS rebinding."""

    def test_put_with_foreign_host_is_refused_and_file_unchanged(self):
        self.put_progress({"schema_version": 1, "revision": 0, "mine": True})
        before = self.live.read_text()
        status, _ = self.request(
            "PUT", "/api/progress/aws", body={"schema_version": 1, "revision": 1},
            headers={"Host": "evil.example:%d" % self.port},
        )
        self.assertEqual(status, 403)
        self.assertEqual(self.live.read_text(), before)

    def test_get_with_foreign_host_is_refused(self):
        status, _ = self.request("GET", "/api/progress/aws", headers={"Host": "evil.example:%d" % self.port})
        self.assertEqual(status, 403)

    def test_put_with_foreign_origin_is_refused(self):
        status, _ = self.request(
            "PUT", "/api/progress/aws", body={"schema_version": 1, "revision": 0},
            headers={"Origin": "http://evil.example"},
        )
        self.assertEqual(status, 403)
        self.assertFalse(self.live.exists())

    def test_localhost_host_and_origin_are_accepted(self):
        status, _ = self.request(
            "PUT", "/api/progress/aws", body={"schema_version": 1, "revision": 0},
            headers={"Host": "localhost:%d" % self.port, "Origin": "http://localhost:%d" % self.port},
        )
        self.assertEqual(status, 200)


class TrackTests(HelperTestCase):
    def test_existing_aws_save_is_served_as_is_and_not_rewritten_by_a_read(self):
        saved = {"schema_version": 1, "revision": 357, "concepts": {"a": {"box": 4}}, "sessions": [], "flags": {}}
        self.live.write_text(json.dumps(saved, indent=2))
        before = self.live.read_bytes()
        status, doc = self.get_progress()
        self.assertEqual(status, 200)
        self.assertEqual(doc, saved)
        self.assertEqual(self.live.read_bytes(), before)

    def test_snowpro_starts_fresh_and_its_first_save_creates_its_own_folder(self):
        status, payload = self.request("GET", "/api/progress/snowpro")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(payload), {"schema_version": serve.SCHEMA_VERSION, "revision": 0})
        status, _ = self.request("PUT", "/api/progress/snowpro", body={"schema_version": 1, "revision": 0})
        self.assertEqual(status, 200)
        self.assertTrue((self.progress / "snowpro" / "progress.json").exists())

    def test_a_snowpro_save_leaves_the_aws_save_and_revision_untouched(self):
        self.put_progress({"schema_version": 1, "revision": 0, "who": "aws"})
        before = self.live.read_bytes()
        status, _ = self.request("PUT", "/api/progress/snowpro", body={"schema_version": 1, "revision": 0})
        self.assertEqual(status, 200)
        self.assertEqual(self.live.read_bytes(), before)
        status, doc = self.get_progress()
        self.assertEqual(doc["revision"], 1)

    def test_a_stale_save_to_one_track_conflicts_without_touching_the_other(self):
        self.request("PUT", "/api/progress/snowpro", body={"schema_version": 1, "revision": 0})
        self.put_progress({"schema_version": 1, "revision": 0})
        status, _ = self.request("PUT", "/api/progress/snowpro", body={"schema_version": 1, "revision": 0})
        self.assertEqual(status, 409)
        status, doc = self.get_progress()
        self.assertEqual(doc["revision"], 1)

    def test_an_unknown_track_is_not_found(self):
        status, _ = self.request("GET", "/api/progress/other")
        self.assertEqual(status, 404)
        status, _ = self.request("PUT", "/api/progress/other", body={"schema_version": 1, "revision": 0})
        self.assertEqual(status, 404)

    def test_the_real_registry_keeps_the_aws_save_where_it_always_was(self):
        dirs = serve.track_progress_dirs()
        self.assertEqual(dirs["aws"], serve.ROOT / "progress")
        self.assertEqual(dirs["snowpro"], serve.ROOT / "progress" / "snowpro")

    def test_save_folders_come_from_the_track_registry(self):
        root = Path(self.tmp.name)
        (self.content / "tracks.json").write_text(json.dumps({"tracks": [
            {"id": "aws", "label": "AWS", "content": "aws", "progress": "progress"},
            {"id": "snowpro", "label": "SnowPro", "content": "snowpro", "progress": "progress/snowpro"},
        ]}))
        self.assertEqual(
            serve.track_progress_dirs(root), {"aws": root / "progress", "snowpro": root / "progress" / "snowpro"}
        )


if __name__ == "__main__":
    unittest.main()
