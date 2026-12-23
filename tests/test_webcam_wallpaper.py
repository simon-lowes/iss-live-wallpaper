"""python3 -m unittest discover tests   (needs ffmpeg; no network)"""
import calendar
import functools
import http.server
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

TMP = tempfile.TemporaryDirectory()
os.environ["WEBCAM_DATA_DIR"] = TMP.name
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import webcam_wallpaper as w  # noqa: E402

NOON_UTC = calendar.timegm((2026, 6, 21, 12, 0, 0))


def cam(id, lat=50, lon=0, **kw):
    return {"id": id, "name": id, "credit": "x", "lat": lat, "lon": lon,
            "beauty": 9, "kind": id, "url": id, **kw}


def fresh_state():
    return {"shown": {}, "urls": {}, "ids": {}, "cooldown": {}, "fails": {}}


def video(path, source):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", source, "-t", "30",
                    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                    str(path)], check=True)


class Light(unittest.TestCase):
    def test_sun_position(self):
        winter = calendar.timegm((2026, 12, 21, 12, 0, 0))
        self.assertAlmostEqual(w.sun_elevation(51.48, 0, winter), 15.1, delta=0.5)
        self.assertAlmostEqual(w.sun_elevation(-23.44, 0, winter), 90, delta=1)
        self.assertLess(w.sun_elevation(69, 20, winter), 0)       # polar night

    def test_daylight_beats_darkness_and_golden_beats_day(self):
        s = fresh_state()
        day, night = cam("d"), cam("n", lon=180, lat=0)
        self.assertGreater(w.score(day, s, NOON_UTC), 0.5)
        self.assertEqual(w.score(night, s, NOON_UTC), 0)
        golden = cam("g", lat=0, lon=88)
        self.assertGreater(w.score(golden, s, NOON_UTC), w.score(day, s, NOON_UTC))

    def test_city_lights_and_aurora_shine_at_night(self):
        s = fresh_state()
        city = cam("c", lat=0, lon=180, light={"night": 0.9})
        self.assertGreater(w.score(city, s, NOON_UTC), 0.7)
        north = cam("a", lat=-68, lon=180, aurora=True)
        self.assertEqual(w.score(north, s, NOON_UTC), 0)
        s["aurora"] = {"at": NOON_UTC, "cells": {"-68,180": 60}}
        self.assertGreater(w.score(north, s, NOON_UTC), 1)

    def test_recently_shown_scenes_step_back(self):
        s = fresh_state()
        c = cam("d")
        before = w.score(c, s, NOON_UTC)
        s["shown"]["d"] = NOON_UTC - 60
        self.assertLess(w.score(c, s, NOON_UTC), before * 0.2)


class Picture(unittest.TestCase):
    def test_flat_and_black_frames_score_nothing(self):
        n = w.W * w.H
        self.assertEqual(w.look(bytes(3 * n)), 0)
        self.assertEqual(w.look(bytes([200]) * 3 * n), 0)

    def test_a_technical_difficulties_slate_is_rejected(self):
        slate = Path(TMP.name) / "slate.jpg"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                        "color=0x2040C0:size=640x360,drawbox=120:100:400:12:white:fill,"
                        "drawbox=80:150:480:12:white:fill", "-frames:v", "1", str(slate)],
                       check=True)
        self.assertLess(w.look(w.frame(slate)), w.MIN_LOOK)   # also: stills are readable


class Cycle(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        d = Path(TMP.name)
        video(d / "good.mp4", "testsrc2=size=640x360:rate=10")
        video(d / "black.mp4", "color=black:size=640x360:rate=10")
        video(d / "still.mp4", "smptebars=size=640x360:rate=10")

    def setUp(self):
        for f in w.LOOPS.glob("*") if w.LOOPS.exists() else []:
            f.unlink()
        w.LOOPS.mkdir(exist_ok=True)
        w.STATE_FILE.unlink(missing_ok=True)
        self.recorded = []

    def cycle(self, cams, ts=NOON_UTC, urls=None):
        def record(c, url, out):
            self.recorded.append(c["id"])
            src = Path(TMP.name) / f"{c.get('file', 'good')}.mp4"
            if not src.exists():
                raise w.FeedError("offline")
            out.write_bytes(src.read_bytes())
        with mock.patch.multiple(w, load_cams=lambda s=None: cams, online=lambda: True,
                                 refresh_aurora=lambda s, t: None, record=record,
                                 **({"stream_url": urls} if urls else {})):
            w.cycle(ts)
        return w.load_state()

    def test_alternates_loop_files_and_stays_then_moves(self):
        cams = [cam("one"), cam("two")]
        first = self.cycle(cams)["current"]
        self.assertEqual(len(list(w.LOOPS.glob("loop_?.mp4"))), 1)
        self.assertEqual(self.cycle(cams, NOON_UTC + 60)["current"], first)
        self.assertEqual(len(list(w.LOOPS.glob("loop_?.mp4"))), 2)
        self.assertNotEqual(self.cycle(cams, NOON_UTC + 1300)["current"], first)

    def test_black_frozen_and_broken_feeds_never_reach_the_screen(self):
        for bad in ("black", "still", "missing"):
            self.setUp()
            s = self.cycle([cam("bad", file=bad, beauty=10), cam("ok", beauty=4)])
            self.assertEqual((bad, s["current"]), (bad, "ok"))
            self.assertIn("bad", s["cooldown"])

    def test_a_failing_current_camera_is_replaced_in_the_same_run(self):
        cams = [cam("one"), cam("two", beauty=3)]
        self.assertEqual(self.cycle(cams)["current"], "one")
        cams[0]["file"] = "black"
        self.assertEqual(self.cycle(cams, NOON_UTC + 60)["current"], "two")

    def test_leaves_when_night_falls(self):
        cams = [cam("here"), cam("there", lat=0, lon=-120, beauty=4)]
        self.assertEqual(self.cycle(cams)["current"], "here")
        s = w.load_state()
        dark = NOON_UTC + 11 * 3600
        s["since"] = dark - 60                     # dwell time is not up yet
        w.save_state(s)
        self.assertEqual(self.cycle(cams, dark)["current"], "there")

    def test_stays_put_when_nothing_else_is_worth_seeing(self):
        cams = [cam("here"), cam("dark", lat=0, lon=180)]
        self.cycle(cams)
        self.assertEqual(self.cycle(cams, NOON_UTC + 1300)["current"], "here")

    def test_bot_check_backs_off_without_blaming_the_camera(self):
        def blocked(*a):
            raise w.BotCheck()
        s = self.cycle([cam("one")], urls=blocked)
        self.assertEqual(s["cooldown"], {})
        self.assertGreater(s["blocked_until"], NOON_UTC)
        self.cycle([cam("one")], NOON_UTC + 60)
        self.assertEqual(self.recorded, [])


class Streams(unittest.TestCase):
    def test_finds_the_new_id_when_a_stream_restarts(self):
        def ytdlp(args):
            if args[0] == "--flat-playlist":
                return "was_live\told\tBeach cam\nis_live\tnew\tBEACH cam", []
            return ("", ["ERROR: ended"]) if args[-1].endswith("old") else ("http://s", [])
        c, s = cam("b", youtube="old", channel="UC1", match="beach"), fresh_state()
        del c["url"]
        with mock.patch.object(w, "ytdlp", ytdlp):
            self.assertEqual(w.stream_url(c, s, NOON_UTC), "http://s")
        self.assertEqual(s["ids"], {"b": "new"})

    def test_recording_an_hls_stream(self):
        out = Path(TMP.name) / "out.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                        "testsrc2=size=640x360:rate=10", "-t", "40", "-c:v", "libx264",
                        "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "20",
                        "-hls_time", "4", "-hls_list_size", "0",
                        str(Path(TMP.name) / "in.m3u8")], check=True)
        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *args):
                pass

        h = functools.partial(Quiet, directory=TMP.name)
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{srv.server_port}/in.m3u8"
        try:
            w.record(cam("r"), url, out)
            self.assertTrue(w.playable(out))
            w.record(cam("r", crop="iw:ih*0.8:0:0"), url, out)
            self.assertTrue(w.playable(out))
            with self.assertRaises(w.FeedError):
                w.record(cam("r"), url + "x", out)
        finally:
            srv.shutdown()
            srv.server_close()


class Catalogue(unittest.TestCase):
    CAMS = w.load_cams() if (w.HERE / "webcams.json").exists() else []

    def test_entries_are_complete_and_unique(self):
        self.assertTrue(self.CAMS)
        self.assertEqual(len({c["id"] for c in self.CAMS}), len(self.CAMS))
        for c in self.CAMS:
            with self.subTest(c["id"]):
                self.assertTrue(c.get("youtube") or c.get("url"))
                self.assertTrue(c["name"] and c["credit"] and c["kind"])
                self.assertTrue(-90 <= c["lat"] <= 90 and -180 <= c["lon"] <= 180)
                self.assertTrue(1 <= c["beauty"] <= 10)
                self.assertLessEqual(set(c.get("light", {})), {"day", "golden", "dusk", "night"})
                w.re.compile(c.get("match", ""))

    def test_there_is_always_something_beautiful(self):
        """Every hour of every month has several good scenes to choose from."""
        for month in range(1, 13):
            for hour in range(24):
                ts = calendar.timegm((2027, month, 15, hour, 0, 0))
                good = [c for c in self.CAMS if w.score(c, fresh_state(), ts) >= 0.45]
                self.assertGreaterEqual(len(good), 4, f"month {month}, {hour}:00 UTC")


if __name__ == "__main__":
    unittest.main()
