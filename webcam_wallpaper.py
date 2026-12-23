#!/usr/bin/env python3
"""Live webcam wallpaper: picks the most beautiful live view on Earth right now
and records it as a short loop for the wallpaper player.

Run every ~45 s by launchd (or a systemd timer). Each run records one loop from
the current scene, moving to a better one when the scene has had its time, its
light has gone, or its feed breaks. If anything fails, the last good loop stays
on screen.

  webcam_wallpaper.py          one capture cycle (what the scheduler runs)
  webcam_wallpaper.py now      where the current view is
  webcam_wallpaper.py next     move on at the next cycle
  webcam_wallpaper.py list     every camera ranked for this moment

Standard library only; needs ffmpeg and yt-dlp. Works with Python 3.9+.
"""
import fcntl
import json
import math
import os
import random
import re
import signal
import subprocess
import sys
import time
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("WEBCAM_DATA_DIR", Path.home() / ".local/share/iss-wallpaper"))
LOOPS = DATA / "loops"
STATE_FILE = DATA / "webcam_state.json"
LOG_FILE = DATA / "iss-wallpaper.log"

LOOP_SECS = 30
DWELL_SECS = int(os.environ.get("WEBCAM_DWELL_SECS", 20 * 60))
REPEAT_SECS = 6 * 3600        # a scene regains full appeal this long after showing
URL_MAX_AGE = 5 * 3600        # YouTube stream URLs last about 6 hours
COOLDOWN_SECS = 15 * 60       # sit out a broken or ugly feed; doubles on repeats
COOLDOWN_MAX = 24 * 3600
BOT_BACKOFF_SECS = 30 * 60    # YouTube refusing us is not the camera's fault
SHORTLIST = 6                 # how many top cameras get their picture checked
MAX_TRIES = 2                 # cameras attempted per run
MIN_SCORE = 0.15              # worse than this right now: not worth switching to
MIN_LOOK = 0.25               # picture quality needed to go on (or stay on) screen
AURORA_URL = "https://services.swpc.noaa.gov/json/ovation_aurora_latest.json"
AURORA_MAX_AGE = 30 * 60

os.environ["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", "")


class FeedError(Exception):
    """This camera could not be captured."""


class BotCheck(Exception):
    """YouTube is refusing this machine for now, whichever camera is asked for."""


def log(msg):
    DATA.mkdir(parents=True, exist_ok=True)
    with LOG_FILE.open("a") as f:
        f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} [webcam] {msg}\n")
    lines = LOG_FILE.read_text(errors="replace").splitlines()
    if len(lines) > 2000:
        LOG_FILE.write_text("\n".join(lines[-1000:]) + "\n")


# ------------------------------------------------------------------- light ---

def sun_elevation(lat, lon, ts):
    """Degrees of the sun above the horizon (accurate to well under 1 degree)."""
    d = ts / 86400 - 10957.5                      # days since J2000
    g = math.radians((357.529 + 0.98560028 * d) % 360)
    ecl = math.radians((280.459 + 0.98564736 * d
                        + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g)) % 360)
    tilt = math.radians(23.439 - 0.00000036 * d)
    ra = math.atan2(math.cos(tilt) * math.sin(ecl), math.cos(ecl))
    dec = math.asin(math.sin(tilt) * math.sin(ecl))
    sidereal = math.radians((280.46062 + 360.98564737 * d + lon) % 360)
    la = math.radians(lat)
    return math.degrees(math.asin(
        math.sin(la) * math.sin(dec)
        + math.cos(la) * math.cos(dec) * math.cos(sidereal - ra)))


def light_phase(elevation):
    if elevation > 8:
        return "day"
    if elevation > -4:
        return "golden"                           # sunrise and sunset glow
    if elevation > -9:
        return "dusk"                             # blue hour
    return "night"


# How good each kind of light is, unless the camera says otherwise.
DEFAULT_LIGHT = {"day": 0.75, "golden": 1.0, "dusk": 0.35, "night": 0.0}


def refresh_aurora(state, ts):
    """Fetch NOAA's aurora forecast. Optional: without it, aurora scores zero."""
    if ts - state.get("aurora", {}).get("at", 0) < AURORA_MAX_AGE:
        return
    cells = {}
    try:
        with urllib.request.urlopen(AURORA_URL, timeout=20) as r:
            for lon, lat, p in json.load(r)["coordinates"]:
                if p >= 5:
                    cells[f"{int(lat)},{int(lon)}"] = p
    except Exception as e:
        log(f"WARN: no aurora forecast ({e.__class__.__name__})")
    state["aurora"] = {"at": ts, "cells": cells}


def aurora_chance(cam, state):
    """Current aurora probability (0-1) around a camera."""
    cells = state.get("aurora", {}).get("cells", {})
    lat, lon = round(cam["lat"]), round(cam["lon"])
    # Aurora is visible from some way south (or north) of where it is overhead.
    return max(cells.get(f"{lat + dy},{(lon + dx) % 360}", 0)
               for dy in range(-3, 4) for dx in range(-3, 4)) / 100


def score(cam, state, ts):
    """How much we want this camera on screen right now, 0 to about 1.2."""
    phase = light_phase(sun_elevation(cam["lat"], cam["lon"], ts))
    light = {**DEFAULT_LIGHT, **cam.get("light", {})}[phase]
    if cam.get("aurora") and phase == "night":
        light = max(light, min(1.2, 2.5 * aurora_chance(cam, state)))
    s = cam["beauty"] / 10 * light
    months = cam.get("months")
    if months and datetime.fromtimestamp(ts, timezone.utc).month not in months:
        s *= 0.5
    shown = state["shown"].get(cam["id"])
    if shown is not None:
        s *= 0.15 + 0.85 * min(1, max(0, ts - shown) / REPEAT_SECS)
    # Variety: avoid showing the same kind of scene twice running.
    if cam.get("kind") == state.get("last_kind"):
        s *= 0.8
    return s


# ----------------------------------------------------------------- picture ---

def run(cmd, secs):
    """Run with a hard time limit: a hung capture must never wedge the scheduler."""
    try:
        return subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, timeout=secs)
    except subprocess.TimeoutExpired:
        return subprocess.CompletedProcess(cmd, 124, b"", b"timed out")
    except FileNotFoundError:
        raise FeedError(f"{cmd[0]} is not installed")


W, H = 96, 54


def frame(source, at=0, crop=None):
    """One small RGB frame of a video or image, as bytes, or None."""
    vf = (f"crop={crop}," if crop else "") + f"scale={W}:{H}"
    seek = ["-ss", str(at)] if at else []         # even "-ss 0" breaks still images
    r = run(["ffmpeg", "-v", "error", *seek, "-i", str(source), "-frames:v", "1",
             "-vf", vf, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], 30)
    return r.stdout if len(r.stdout) == W * H * 3 else None


def look(rgb):
    """Rate a frame 0-1: exposed, contrasty, detailed and colourful is good.

    Catches what ruins a wallpaper: black night, fog, white-out, flat slates.
    """
    n = W * H
    r, g, b = rgb[0::3], rgb[1::3], rgb[2::3]
    lum = [0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i] for i in range(n)]
    mean = sum(lum) / n
    contrast = math.sqrt(sum((x - mean) ** 2 for x in lum) / n)
    detail = sum(abs(lum[i] - lum[i - 1]) for i in range(n) if i % W) / n
    colour = sum(max(r[i], g[i], b[i]) - min(r[i], g[i], b[i]) for i in range(n)) / n
    if mean < 12 or mean > 243 or contrast < 6:
        return 0.0
    exposure = min(1, mean / 60, (255 - mean) / 40)
    # "Please stand by" slates are nearly all one or two flat colours. Real
    # landscapes measured 0.11-0.38 here, dim ones up to 0.6, a slate 0.78.
    tones = Counter(zip((x >> 4 for x in r), (x >> 4 for x in g), (x >> 4 for x in b)))
    flat = sum(count for _, count in tones.most_common(3)) / n
    exposure *= min(1, max(0, (0.78 - flat) / 0.15))
    return exposure * (0.45 * min(1, contrast / 45)
                       + 0.30 * min(1, detail / 6)
                       + 0.25 * min(1, colour / 45))


def preview_look(cam):
    """Judge a camera by YouTube's public live preview; None if there isn't one.

    Some channels upload cover art, which YouTube serves in place of the live
    frame; its etag is a 10-digit upload time. A dead stream can also keep
    serving an old frame. So this only ranks candidates: the recorded loop is
    what decides.
    """
    vid = cam.get("youtube")
    if not vid:
        return None
    tmp = DATA / "preview.jpg"
    try:
        with urllib.request.urlopen(
                f"https://i.ytimg.com/vi/{vid}/maxresdefault_live.jpg", timeout=10) as r:
            if re.fullmatch(r'"?\d{10}"?', r.headers.get("etag", "")):
                return None
            tmp.write_bytes(r.read())
        rgb = frame(tmp, crop=cam.get("crop"))
        return look(rgb) if rgb else None
    except OSError:
        return None
    finally:
        tmp.unlink(missing_ok=True)


# ------------------------------------------------------------------- feeds ---

def ytdlp(args):
    r = run(["yt-dlp", "--no-warnings", "--socket-timeout", "15", *args], 60)
    err = r.stderr.decode(errors="replace")
    if "not a bot" in err or "HTTP Error 429" in err:
        raise BotCheck()
    return r.stdout.decode(errors="replace").strip(), err.strip().splitlines()


def find_replacement(cam):
    """Streams get a new id whenever they restart: look for it on the channel."""
    if not cam.get("channel") or not cam.get("match"):
        return None
    out, _ = ytdlp(["--flat-playlist", "--playlist-end", "40",
                    "--print", "%(live_status)s\t%(id)s\t%(title)s",
                    f"https://www.youtube.com/{cam['channel']}/streams"])
    for line in out.splitlines():
        parts = line.split("\t", 2)
        if len(parts) == 3 and parts[0] == "is_live" and re.search(cam["match"], parts[2], re.I):
            return parts[1]
    return None


def stream_url(cam, state, ts):
    if cam.get("url"):
        return cam["url"]
    cached = state["urls"].get(cam["id"])
    if cached and ts - cached["at"] < URL_MAX_AGE:
        return cached["url"]

    # H.264 first: it can be saved untouched, at full quality, for almost no CPU.
    fmt = "bv*[vcodec^=avc1][height<=1080]/b[vcodec^=avc1][height<=1080]/bv*[height<=1080]/b"

    def resolve(vid):
        return ytdlp(["--match-filter", "is_live", "-f", fmt, "-g",
                      f"https://www.youtube.com/watch?v={vid}"])

    out, err = resolve(cam["youtube"])
    if not out:
        new = find_replacement(cam)
        if new and new != cam["youtube"]:
            log(f"INFO: {cam['id']}: stream moved to {new}")
            state["ids"][cam["id"]] = cam["youtube"] = new
            out, err = resolve(new)
    if not out:
        raise FeedError(err[-1][:160] if err else "not live")
    url = out.splitlines()[0]
    state["urls"][cam["id"]] = {"url": url, "at": ts}
    return url


def record(cam, url, out):
    """Record one loop. Saves the stream untouched unless it has to be cropped."""
    src = ["ffmpeg", "-v", "error", "-y", "-rw_timeout", "15000000", "-i", url,
           "-t", str(LOOP_SECS), "-map", "0:v:0", "-an"]
    end = ["-movflags", "+faststart", str(out)]
    vf = ["-vf", f"crop={cam['crop']}"] if cam.get("crop") else []
    attempts = [
        ["-c:v", "h264_videotoolbox", "-b:v", "8M", "-pix_fmt", "yuv420p"],
        ["-c:v", "libx264", "-crf", "21", "-preset", "veryfast", "-pix_fmt", "yuv420p"],
    ]
    attempts = [vf + a for a in attempts]
    if not vf:
        attempts.insert(0, ["-c", "copy"])
    err = b""
    for codec in attempts:
        r = run(src + codec + end, 90)
        if r.returncode == 0 and playable(out):
            return
        err = r.stderr or err
        if r.returncode == 124:                   # slow feed, not a codec problem
            break
    out.unlink(missing_ok=True)
    raise FeedError("recording failed: " + err.decode(errors="replace").strip()[-120:])


def playable(path):
    """The Mac player needs H.264, and a stream can stop early."""
    r = run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=codec_name:format=duration", "-of", "default=nw=1:nk=1", str(path)], 20)
    got = r.stdout.decode().split()
    try:
        return got[0] == "h264" and float(got[1]) >= LOOP_SECS / 2
    except (IndexError, ValueError):
        return False


def show(cam, state, ts):
    """Record this camera and put it on screen, if it is actually worth seeing."""
    tmp = LOOPS / "webcam.tmp.mp4"
    try:
        record(cam, stream_url(cam, state, ts), tmp)
        first, last = frame(tmp, 1), frame(tmp, LOOP_SECS // 2 - 2)
        if not first or not last:
            raise FeedError("unreadable recording")
        if first == last:
            raise FeedError("frozen picture")
        rating = min(look(first), look(last))
        if rating < cam.get("min_look", MIN_LOOK):
            raise FeedError(f"dull picture ({rating:.2f})")
        # Always overwrite the older file: the player may be showing the newer.
        a, b = LOOPS / "loop_a.mp4", LOOPS / "loop_b.mp4"
        mtime = {p: p.stat().st_mtime if p.exists() else 0 for p in (a, b)}
        os.replace(tmp, min((a, b), key=mtime.get))
        return rating
    except FeedError:
        state["urls"].pop(cam["id"], None)
        raise
    finally:
        tmp.unlink(missing_ok=True)


# ------------------------------------------------------------------ choice ---

def load_cams(state=None):
    cams = json.loads((HERE / "webcams.json").read_text())["cameras"]
    for c in cams:
        c["youtube"] = (state or {}).get("ids", {}).get(c["id"], c.get("youtube"))
    return cams


def load_state():
    try:
        state = json.loads(STATE_FILE.read_text())
    except (OSError, ValueError):
        state = {}
    for key in ("shown", "urls", "ids", "cooldown", "fails"):
        state.setdefault(key, {})
    return state


def save_state(state):
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state))
    os.replace(tmp, STATE_FILE)


def ranked(cams, state, ts):
    ok = [c for c in cams if state["cooldown"].get(c["id"], 0) <= ts]
    return sorted(((score(c, state, ts), c) for c in ok), key=lambda x: -x[0])


def candidates(cams, state, ts):
    """Best cameras now, by light first and then by how they actually look."""
    top = [(s, c) for s, c in ranked(cams, state, ts)
           if c["id"] != state.get("current") and s >= MIN_SCORE][:SHORTLIST]
    judged = []
    for s, c in top:
        quality = preview_look(c)
        # No preview is neutral. A little chance keeps the days from repeating.
        judged.append((s * (0.5 if quality is None else quality) * random.uniform(0.85, 1.15), c))
    return [c for _, c in sorted(judged, key=lambda x: -x[0])]


def punish(cam, state, ts, why):
    n = state["fails"].get(cam["id"], 0) + 1
    state["fails"][cam["id"]] = n
    wait = min(COOLDOWN_MAX, COOLDOWN_SECS * 2 ** (n - 1))
    state["cooldown"][cam["id"]] = ts + wait
    log(f"SKIP: {cam['id']}: {why}; resting it for {wait // 60} min")


def online():
    """Without this check, waking up offline would sideline every camera."""
    try:
        urllib.request.urlopen("https://i.ytimg.com/generate_204", timeout=10).close()
        return True
    except OSError:
        return False


def cycle(ts=None):
    ts = ts or time.time()
    state = load_state()
    cams = load_cams(state)
    if state.get("blocked_until", 0) > ts or not online():
        return
    refresh_aurora(state, ts)
    current = next((c for c in cams if c["id"] == state.get("current")), None)
    try:
        queue = []
        if current:
            phase = light_phase(sun_elevation(current["lat"], current["lon"], ts))
            fresh = ts - state.get("since", 0) < DWELL_SECS
            # Leave early if the light has changed for the worse since we arrived.
            usable = score(current, {**state, "shown": {}, "last_kind": None}, ts) >= MIN_SCORE
            if fresh and usable:
                queue = [current]
            elif phase == state.get("phase") == "golden" and usable \
                    and ts - state.get("since", 0) < 2 * DWELL_SECS:
                queue = [current]                 # stay for the whole sunset
        if not queue:
            queue = candidates(cams, state, ts)
            if current:
                queue.append(current)             # nothing better: stay put
        tries = 0
        while queue and tries < MAX_TRIES:
            cam = queue.pop(0)
            tries += 1
            try:
                rating = show(cam, state, ts)
            except FeedError as e:
                punish(cam, state, ts, str(e))
                if cam is current:
                    current = None
                    state["current"] = None
                    queue = queue or candidates(cams, state, ts)
                continue
            state["fails"].pop(cam["id"], None)
            state["shown"][cam["id"]] = ts
            if state.get("current") != cam["id"] or ts - state.get("since", 0) >= DWELL_SECS:
                if state.get("current") != cam["id"]:
                    log(f"NOW: {cam['name']} (picture {rating:.2f})")
                    state["since"] = ts
                state["phase"] = light_phase(sun_elevation(cam["lat"], cam["lon"], ts))
                state["last_kind"] = cam.get("kind")
            state["current"] = cam["id"]
            return
        log("WARN: nothing captured this time; keeping the last good view")
    except BotCheck:
        state["blocked_until"] = ts + BOT_BACKOFF_SECS
        log("WARN: YouTube is asking this machine to prove it is not a bot; "
            f"keeping the last good view and retrying in {BOT_BACKOFF_SECS // 60} min")
    finally:
        save_state(state)


def main(argv):
    LOOPS.mkdir(parents=True, exist_ok=True)
    command = argv[1] if len(argv) > 1 else "cycle"
    state = load_state()
    if command == "now":
        cam = next((c for c in load_cams(state) if c["id"] == state.get("current")), None)
        print(f"{cam['name']}\n{cam['credit']}" if cam else "Nothing captured yet.")
        return 0
    if command == "list":
        signal.signal(signal.SIGPIPE, signal.SIG_DFL)   # allow "list | head"
        ts = time.time()
        refresh_aurora(state, ts)
        for s, c in ranked(load_cams(state), state, ts):
            phase = light_phase(sun_elevation(c["lat"], c["lon"], ts))
            print(f"{s:4.2f}  {phase:6}  {c['name']}")
        return 0
    if command not in ("cycle", "next"):
        print(__doc__)
        return 2
    lock = (DATA / "webcam.lock").open("w")
    # "next" waits for a capture in progress; a scheduled run just gives way.
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | (fcntl.LOCK_NB if command == "cycle" else 0))
    except BlockingIOError:
        return 0
    if command == "next":
        state = load_state()
        state["since"] = 0
        state["phase"] = None
        save_state(state)
        print("Moving on: the next view appears within about a minute.")
        return 0
    cycle()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
