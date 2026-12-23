# Live Webcam Wallpaper

The most beautiful live view on Earth right now, as your moving desktop wallpaper.

Fifty public webcams, from Everest and Mount Fuji to Sydney Harbour, Pacific
beaches, coral reefs and the northern lights. The wallpaper works out where the
light is good at this moment, checks the picture, and crossfades between places
about every 20 minutes.

(This began as an International Space Station wallpaper. That NASA stream has
ended; the old script is still here, see [the ISS version](#the-iss-version).)

> **YouTube's terms.** Most of these cameras stream on YouTube, whose
> [terms](https://www.youtube.com/static?template=terms) do not allow downloading
> or automated access without permission, with no exception for personal use.
> This app records short loops with yt-dlp, so running it is your decision. Keep
> it personal, and do not redistribute the footage.

## How it chooses

1. **Light.** The sun's position is calculated at every camera. Sunrise and
   sunset rank highest, then daylight. Cities may also shine at dusk and night,
   and aurora cameras appear when NOAA forecasts aurora above them.
2. **Beauty and variety.** Each camera has a beauty rating and best months. A
   place that has just been shown steps back for six hours, and two similar
   scenes rarely follow each other.
3. **The picture itself.** Black, foggy, washed-out, frozen and "please stand
   by" pictures are rejected before they reach the screen.
4. **Staying alive.** A broken camera is rested and the next one takes over. If a
   stream gets a new YouTube id, it is found again by channel and title. If
   everything fails, the last good view stays up.

```bash
webcam-wallpaper now     # where is this?
webcam-wallpaper next    # show me somewhere else
webcam-wallpaper list    # every camera, ranked for right now
```

(On macOS the command is installed in `~/.local/bin`.) Cameras live in
`webcams.json`, one per line, with every field explained at the top. The
installed copy is `~/.local/share/iss-wallpaper/app/webcams.json`; re-running
`install.sh` replaces it. `WEBCAM_DWELL_SECS` changes how long each view stays.
How the cameras were chosen: [docs/webcam-research.md](docs/webcam-research.md).

## Platform Support

| | macOS | Linux | Windows |
|---|---|---|---|
| **Wallpaper player** | Custom Swift app (AVPlayerLayer) | mpvpaper (Wayland) / xwinwrap + mpv (X11) | Lively Wallpaper |
| **Webcam engine** | Python (built in) | Python 3.9+ | Not yet: ISS version only |
| **Auto-start** | launchd | systemd user services | Task Scheduler + Lively auto-start |
| **HW encoding** | VideoToolbox | VAAPI / NVENC | NVENC / AMF / QSV |
| **Crossfade** | 2s smooth crossfade | Hard cut (mpv limitation) | Hard cut (Lively limitation) |
| **Multi-monitor** | Automatic | `'*'` (mpvpaper) / geometry flags (xwinwrap) | Per-screen, span, or duplicate |

## How It Works

Every 45 seconds the engine records a 30-second loop from the current camera and
writes it over the older of `loop_a.mp4` / `loop_b.mp4`. The player notices the
new file and crossfades to it, so only two loops ever exist on disk. Streams are
saved at their original quality without re-encoding, unless a logo or clock has
to be cropped off.

---

## macOS

### Prerequisites

- macOS 14+ (Sonoma, Sequoia, or Tahoe)
- Apple Silicon or Intel Mac
- Xcode Command Line Tools (`xcode-select --install`)
- [Homebrew](https://brew.sh)

### Install

```bash
git clone <this-repo>
cd iss-live-wallpaper
chmod +x install.sh uninstall.sh
./install.sh
```

The installer:
1. Installs dependencies via Homebrew (ffmpeg, yt-dlp, desktoppr)
2. Compiles the Swift video wallpaper app
3. Installs scripts to `~/.local/bin/`
4. Creates and loads LaunchAgents (auto-start on login)

The first view takes about a minute. Your desktop will be black until then. If the
`space/` wallpaper is running, the installer turns it off, because the two would
draw over each other.

### Uninstall

```bash
./uninstall.sh
```

Stops services, removes binaries, LaunchAgents, and cached data. Dependencies are left installed.

### Management

```bash
# View log
tail -20 ~/.local/share/iss-wallpaper/iss-wallpaper.log

# Check loop files
ls -lh ~/.local/share/iss-wallpaper/loops/

# Stop
launchctl bootout gui/$(id -u)/com.simonlowes.iss-video-wallpaper
launchctl bootout gui/$(id -u)/com.simonlowes.iss-capture-loop

# Restart
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.simonlowes.iss-video-wallpaper.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.simonlowes.iss-capture-loop.plist

# Force immediate capture
~/.local/bin/webcam-wallpaper
```

---

## Linux

The webcam engine runs unchanged on Linux: keep `webcam_wallpaper.py` and `webcams.json` in the same folder. It writes the same loop files as the ISS script, so the player and watcher below work with either. The player depends on whether you're running Wayland or X11.

### Prerequisites

- A Linux distribution with systemd (Ubuntu 20.04+, Fedora 36+, Arch, etc.)
- Wayland (wlroots-based: Sway, Hyprland, River) **or** X11
- ffmpeg, yt-dlp, mpv, socat, inotify-tools, jq

```bash
# Ubuntu / Debian
sudo apt install ffmpeg yt-dlp mpv socat inotify-tools jq

# Fedora
sudo dnf install ffmpeg yt-dlp mpv socat inotify-tools jq

# Arch
sudo pacman -S ffmpeg yt-dlp mpv socat inotify-tools jq
```

### Wallpaper Player

#### Wayland (wlroots compositors: Sway, Hyprland, River)

Install [mpvpaper](https://github.com/GhostNaN/mpvpaper):

```bash
# Arch (AUR)
yay -S mpvpaper

# Ubuntu / Debian / Fedora (build from source)
sudo apt install build-essential meson ninja-build pkg-config libmpv-dev libwayland-dev wayland-protocols
git clone https://github.com/GhostNaN/mpvpaper /tmp/mpvpaper
cd /tmp/mpvpaper && meson setup build --prefix=/usr/local && ninja -C build && sudo ninja -C build install
```

Run (keeping the `mpv` IPC socket in a user-private `0700` directory, never `/tmp`):

```bash
SOCKET_DIR="${XDG_RUNTIME_DIR:-$HOME/.cache/iss-wallpaper}"
mkdir -p "$SOCKET_DIR" && chmod 700 "$SOCKET_DIR"

mpvpaper -f -p \
  -o "--loop --no-audio --panscan=1 --hwdec=auto --input-ipc-server=${SOCKET_DIR}/mpv.sock" \
  '*' ~/.local/share/iss-wallpaper/loops/loop_a.mp4
```

- `'*'` targets all monitors. Use output names like `DP-1` or `HDMI-A-1` for specific monitors.
- `-p` pauses playback when the wallpaper is hidden (saves CPU).

> **Note:** mpvpaper only works with wlroots-based compositors. It does **not** work on GNOME (Mutter) or KDE (KWin). GNOME users should look at [Hidamari](https://flathub.org/apps/io.github.jeffshee.Hidamari). KDE Plasma 6 users can try [Smart Video Wallpaper Reborn](https://github.com/luisbocanegra/plasma-smart-video-wallpaper-reborn).

#### X11 (any desktop environment)

Install [xwinwrap](https://github.com/mmhobi7/xwinwrap):

```bash
# Arch (AUR)
yay -S xwinwrap-git

# Ubuntu / Debian (build from source)
sudo apt install xorg-dev build-essential libx11-dev libxrender-dev libxext-dev
git clone https://github.com/mmhobi7/xwinwrap /tmp/xwinwrap
cd /tmp/xwinwrap && make && sudo make install
```

Run:

```bash
SOCKET_DIR="${XDG_RUNTIME_DIR:-$HOME/.cache/iss-wallpaper}"
mkdir -p "$SOCKET_DIR" && chmod 700 "$SOCKET_DIR"

xwinwrap -ni -nf -b -fs -un -- mpv --wid=%WID \
  --loop-file=inf --no-audio --panscan=1.0 --hwdec=auto \
  --input-ipc-server="${SOCKET_DIR}/mpv.sock" \
  ~/.local/share/iss-wallpaper/loops/loop_a.mp4
```

For multi-monitor, run one instance per monitor with geometry flags:

```bash
# Get monitor layout
xrandr --query | grep ' connected'

# Example: two 1920x1080 monitors side by side
xwinwrap -ni -nf -b -g 1920x1080+0+0 -un -- mpv --wid=%WID --loop-file=inf --no-audio /path/to/loop.mp4 &
xwinwrap -ni -nf -b -g 1920x1080+1920+0 -un -- mpv --wid=%WID --loop-file=inf --no-audio /path/to/loop.mp4 &
```

### Swapping Videos (A/B Pattern)

Both mpvpaper and xwinwrap use mpv, which supports IPC control via a JSON socket. Because mpv's IPC server accepts privileged commands (including shell execution), always place the socket in a user-private `0700` directory (`${XDG_RUNTIME_DIR:-$HOME/.cache/iss-wallpaper}/mpv.sock`), never in world-writable `/tmp`. When the capture script writes a new loop file, swap it in with:

```bash
SOCKET="${XDG_RUNTIME_DIR:-$HOME/.cache/iss-wallpaper}/mpv.sock"
jq -cn --arg f "$HOME/.local/share/iss-wallpaper/loops/loop_b.mp4" \
  '{"command":["loadfile",$f,"replace"]}' | socat - "$SOCKET"
```

A file watcher script automates this using `inotifywait`:

```bash
#!/usr/bin/env bash
# iss-watcher.sh — watches for new captures and swaps the wallpaper video
set -euo pipefail

LOOP_DIR="${HOME}/.local/share/iss-wallpaper/loops"
SOCKET_DIR="${XDG_RUNTIME_DIR:-${HOME}/.cache/iss-wallpaper}"
mkdir -p "$SOCKET_DIR"
chmod 700 "$SOCKET_DIR"
SOCKET="${SOCKET_DIR}/mpv.sock"

# Watch moved_to (not close_write) because iss-capture-loop.sh encodes to
# *.tmp.mp4 and atomically renames into loop_a.mp4 / loop_b.mp4.
inotifywait -m -e moved_to --format '%w%f' "$LOOP_DIR" | while IFS= read -r filepath; do
    base="$(basename "$filepath")"
    [[ "$base" == *.tmp.mp4 ]] && continue
    [[ "$base" == loop_[ab].mp4 ]] || continue
    jq -cn --arg f "$filepath" '{"command":["loadfile",$f,"replace"]}' \
        | socat - "$SOCKET" 2>/dev/null || true
done
```

### ISS Capture Script Changes (not needed for webcams)

The macOS capture script needs two small changes for Linux:

| What | macOS | Linux |
|---|---|---|
| File modification time | `stat -f %m file` | `stat -c %Y file` |
| File size | `stat -f %z file` | `stat -c %s file` |
| Hardware encoding | `h264_videotoolbox` | Auto-detected (see below) |
| PATH | `/opt/homebrew/bin` | Not needed |

The script already falls back to `libx264` (software encoding) if hardware encoding fails, so it will work out of the box on any Linux system. For optimal performance, your hardware encoder is auto-detected:

- **Intel / AMD:** `h264_vaapi` (requires `/dev/dri/renderD128`)
- **NVIDIA:** `h264_nvenc` (requires proprietary drivers)
- **Fallback:** `libx264` (always works, slightly higher CPU)

### Auto-Start (systemd)

Create these files in `~/.config/systemd/user/`:

**`iss-capture.service`** — captures a loop when triggered by the timer:

```ini
[Unit]
Description=ISS Live Wallpaper - Capture Loop
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
# Adjust to wherever you cloned this repository
ExecStart=/usr/bin/python3 %h/iss-live-wallpaper/webcam_wallpaper.py
```

**`iss-capture.timer`** — runs the capture every 45 seconds:

```ini
[Unit]
Description=ISS Live Wallpaper - Capture Timer

[Timer]
OnBootSec=30
OnUnitActiveSec=45
Persistent=true

[Install]
WantedBy=timers.target
```

**`iss-wallpaper.service`** — the video wallpaper player:

```ini
[Unit]
Description=ISS Live Wallpaper - Video Player
After=graphical-session.target

[Service]
Type=simple
# Wayland (mpvpaper) — adjust for X11 if needed (%t expands to user-private $XDG_RUNTIME_DIR)
ExecStart=/usr/local/bin/mpvpaper -p -o "--loop --no-audio --panscan=1 --hwdec=auto --input-ipc-server=%t/mpv.sock" '*' %h/.local/share/iss-wallpaper/loops/loop_a.mp4
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

**`iss-watcher.service`** — watches for new captures and swaps the video:

```ini
[Unit]
Description=ISS Live Wallpaper - File Change Watcher
After=iss-wallpaper.service

[Service]
Type=simple
ExecStart=%h/.local/bin/iss-watcher.sh
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

Enable and start everything:

```bash
systemctl --user enable --now iss-capture.timer
systemctl --user enable --now iss-wallpaper.service
systemctl --user enable --now iss-watcher.service

# Optional: allow services to run before login
loginctl enable-linger $USER
```

### Management

```bash
# View log
tail -20 ~/.local/share/iss-wallpaper/iss-wallpaper.log

# View systemd logs
journalctl --user -u iss-capture.service -f

# Check timer status
systemctl --user status iss-capture.timer

# Stop everything
systemctl --user stop iss-capture.timer iss-wallpaper.service iss-watcher.service

# Restart
systemctl --user restart iss-capture.timer iss-wallpaper.service iss-watcher.service

# Disable auto-start
systemctl --user disable iss-capture.timer iss-wallpaper.service iss-watcher.service
```

---

## Windows

The Windows setup uses [Lively Wallpaper](https://github.com/rocksdanister/lively) (free, open-source) for video playback and either a PowerShell capture script (native) or the bash script via WSL2.

### Prerequisites

- Windows 10 (1903+) or Windows 11
- [Lively Wallpaper](https://github.com/rocksdanister/lively) — wallpaper player
- ffmpeg and yt-dlp

```powershell
# Install everything via winget
winget install rocksdanister.LivelyWallpaper
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg
```

Or via [Chocolatey](https://chocolatey.org/):

```powershell
choco install yt-dlp ffmpeg-full lively
```

### Capture Script

#### Option A: PowerShell (Native, Recommended)

Save the following as `%USERPROFILE%\.local\bin\iss-capture-loop.ps1`:

```powershell
$ErrorActionPreference = "Stop"

$YOUTUBE_ID = if ($env:ISS_YOUTUBE_ID) { $env:ISS_YOUTUBE_ID } else { "ROboUHfPUrU" }
$YOUTUBE_URL = if ($env:ISS_YOUTUBE_URL) { $env:ISS_YOUTUBE_URL } else { "https://www.youtube.com/watch?v=$YOUTUBE_ID" }
$CACHE_DIR = "$env:USERPROFILE\.local\share\iss-wallpaper"
$LOOP_DIR = "$CACHE_DIR\loops"
$STREAM_URL_CACHE = "$CACHE_DIR\stream_url"
$TOGGLE_FILE = "$CACHE_DIR\.loop_toggle"
$LOG_FILE = "$CACHE_DIR\iss-wallpaper.log"
$LOOP_DURATION = 30
$BRIGHTNESS_THRESHOLD = 20
$MAX_URL_AGE = 18000

New-Item -ItemType Directory -Force -Path $LOOP_DIR | Out-Null

function Write-Log($msg) {
    $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    Add-Content -Path $LOG_FILE -Value "$ts [capture] $msg"
    if (Test-Path $LOG_FILE) {
        $lines = (Get-Content $LOG_FILE).Count
        if ($lines -gt 1000) {
            Get-Content $LOG_FILE -Tail 500 | Set-Content $LOG_FILE
        }
    }
}

function Get-StreamUrl {
    if (Test-Path $STREAM_URL_CACHE) {
        $age = ((Get-Date) - (Get-Item $STREAM_URL_CACHE).LastWriteTime).TotalSeconds
        if ($age -lt $MAX_URL_AGE) {
            return (Get-Content $STREAM_URL_CACHE -Raw).Trim()
        }
    }
    $url = & yt-dlp --no-warnings --socket-timeout 15 -f "bv*[height<=1080]/b[height<=1080]/best" -g "$YOUTUBE_URL" 2>$null |
        Select-Object -First 1
    if ($url) {
        Set-Content -Path $STREAM_URL_CACHE -Value $url -NoNewline
        Write-Log "INFO: Refreshed stream URL"
        return $url
    }
    throw "Failed to get stream URL"
}

function Test-Brightness($streamUrl) {
    $tempFrame = "$CACHE_DIR\brightness_check.raw"
    & ffmpeg -i $streamUrl -vframes 1 -vf "scale=1:1" -pix_fmt gray `
        -f rawvideo -v quiet $tempFrame -y 2>$null
    if (-not (Test-Path $tempFrame)) { return $true }
    $bytes = [System.IO.File]::ReadAllBytes($tempFrame)
    Remove-Item $tempFrame -ErrorAction SilentlyContinue
    if ($bytes.Length -eq 0) { return $true }
    $brightness = [int]$bytes[0]
    Write-Log "INFO: Brightness pre-check: $brightness/255"
    return ($brightness -gt $BRIGHTNESS_THRESHOLD)
}

function Invoke-Capture($streamUrl, $output) {
    $temp = "$output.tmp.mp4"

    # Detect hardware encoder
    $encoders = & ffmpeg -encoders 2>$null
    $hwEnc = if ($encoders -match "h264_nvenc") { "h264_nvenc" }
             elseif ($encoders -match "h264_amf") { "h264_amf" }
             elseif ($encoders -match "h264_qsv") { "h264_qsv" }
             else { $null }

    if ($hwEnc) {
        & ffmpeg -i $streamUrl -t $LOOP_DURATION -c:v $hwEnc -b:v 2M `
            -an -movflags +faststart $temp -y 2>$null
        if ($LASTEXITCODE -eq 0) { Move-Item -Force $temp $output; return $true }
        Write-Log "WARN: $hwEnc failed, falling back to software"
    }

    & ffmpeg -i $streamUrl -t $LOOP_DURATION -c:v libx264 -crf 28 -preset fast `
        -an -movflags +faststart $temp -y 2>$null
    if ($LASTEXITCODE -eq 0) { Move-Item -Force $temp $output; return $true }
    Remove-Item $temp -ErrorAction SilentlyContinue
    return $false
}

# --- Main ---
try { $streamUrl = Get-StreamUrl }
catch {
    Remove-Item $STREAM_URL_CACHE -ErrorAction SilentlyContinue
    Write-Log "ERROR: Failed to get stream URL"
    exit 1
}

if (-not (Test-Brightness $streamUrl)) {
    Write-Log "SKIP: Dark frame (night pass), keeping current loop"
    exit 0
}

if (Test-Path $TOGGLE_FILE) {
    $target = "$LOOP_DIR\loop_a.mp4"
    Remove-Item $TOGGLE_FILE
} else {
    $target = "$LOOP_DIR\loop_b.mp4"
    New-Item -ItemType File -Force -Path $TOGGLE_FILE | Out-Null
}

if (Invoke-Capture $streamUrl $target) {
    $size = (Get-Item $target).Length
    $mb = [math]::Round($size / 1048576, 1)
    $name = Split-Path $target -Leaf
    Write-Log "OK: Captured ${LOOP_DURATION}s -> $name (${mb}MB)"
    & livelycu setwp --file $target
} else {
    Write-Log "ERROR: Capture failed, invalidating URL cache"
    Remove-Item $STREAM_URL_CACHE -ErrorAction SilentlyContinue
    exit 1
}
```

#### Option B: WSL2 (Bash)

If you prefer using the bash script, install WSL and run it there. The script needs the same `stat` changes as Linux:

```powershell
# Install WSL (PowerShell as Admin)
wsl --install

# Inside WSL (Ubuntu):
sudo apt update && sudo apt install -y ffmpeg
pip3 install yt-dlp
```

Output loop files to the Windows filesystem so Lively can read them:

```bash
CACHE_DIR="/mnt/c/Users/YourName/.local/share/iss-wallpaper"
```

Change `stat -f %m` to `stat -c %Y` and `stat -f %z` to `stat -c %s` (same as Linux).

### Wallpaper Player

Open Lively Wallpaper and enable **Start with Windows** in Settings.

Set the initial wallpaper via CLI:

```powershell
livelycu setwp --file "$env:USERPROFILE\.local\share\iss-wallpaper\loops\loop_a.mp4"
```

The PowerShell capture script calls `livelycu setwp` automatically after each capture, so Lively switches to the new loop file without needing a file watcher.

**Multi-monitor:** In Lively's Control Panel, choose a display layout:
- **Per** — same wallpaper on each screen independently
- **Span** — stretch across all monitors
- **Duplicate** — mirror primary to all screens

Or via CLI: `livelycu setwp --file "video.mp4" --monitor 0`

### Auto-Start (Task Scheduler)

Create a scheduled task to run the capture script every 45 seconds:

```powershell
$action = New-ScheduledTaskAction `
    -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$env:USERPROFILE\.local\bin\iss-capture-loop.ps1`""

$trigger = New-ScheduledTaskTrigger `
    -Once -At (Get-Date) `
    -RepetitionInterval (New-TimeSpan -Seconds 45) `
    -RepetitionDuration ([TimeSpan]::MaxValue)

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew

Register-ScheduledTask `
    -TaskName "ISS Capture Loop" `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description "Captures 30-second video loops from the ISS live stream"
```

For WSL, replace the action with:

```powershell
$action = New-ScheduledTaskAction `
    -Execute "wsl.exe" `
    -Argument "-e bash -c '~/.local/bin/iss-capture-loop.sh'"
```

### Management

```powershell
# View log
Get-Content "$env:USERPROFILE\.local\share\iss-wallpaper\iss-wallpaper.log" -Tail 20

# Check loop files
Get-ChildItem "$env:USERPROFILE\.local\share\iss-wallpaper\loops"

# Run capture manually
& "$env:USERPROFILE\.local\bin\iss-capture-loop.ps1"

# Task Scheduler controls
Get-ScheduledTask -TaskName "ISS Capture Loop"        # Status
Start-ScheduledTask -TaskName "ISS Capture Loop"       # Run now
Stop-ScheduledTask -TaskName "ISS Capture Loop"        # Stop
Disable-ScheduledTask -TaskName "ISS Capture Loop"     # Pause
Enable-ScheduledTask -TaskName "ISS Capture Loop"      # Resume
Unregister-ScheduledTask -TaskName "ISS Capture Loop"  # Remove
```

### Uninstall

```powershell
# Stop and remove scheduled task
Unregister-ScheduledTask -TaskName "ISS Capture Loop" -Confirm:$false

# Remove data
Remove-Item -Recurse -Force "$env:USERPROFILE\.local\share\iss-wallpaper"
Remove-Item -Force "$env:USERPROFILE\.local\bin\iss-capture-loop.ps1"

# Uninstall Lively (optional)
winget uninstall rocksdanister.LivelyWallpaper
```

---

## Optional: Jev frame gate (space/ version)

`space/space-jev.sh` adds an optional content check to the space wallpaper's
YouTube capture. It is **off** unless a TypeSafe AI key is set, either as
`TYPESAFE_API_KEY` in the environment or in
`~/.local/share/space-wallpaper/typesafe_api_key` (launchd jobs don't see your
shell environment). Restrict key file permissions so other local accounts cannot
read it (`space-jev.sh` also checks and tightens permissions automatically, and
passes the Bearer header via `curl -K -` stdin rather than command-line args):

```bash
chmod 600 ~/.local/share/space-wallpaper/typesafe_api_key
```

`JEV_MODEL` overrides the model (default `jev-latest`).

When on, each encoded 30 s loop has 3 frames (1 s, 15 s, 29 s, 640x360) sent to
Jev, which answers: what the capture shows (live Earth view, slate, interior,
studio/trailer, overlay, other), whether all frames are one continuous view,
whether Earth's surface is visible, and a 0-4 scenic score. Code decides: the
loop is swapped in only for a live view at >= 0.7 with both checks >= 0.6;
otherwise it is discarded and the current loop keeps playing. From the 3rd
non-live loop in a row each reject counts as a capture failure, so the usual
`FAIL_THRESHOLD` failover moves to another source. Night skips never count.

Loops scoring >= 3 are kept in `~/.local/share/space-wallpaper/highlights/`
(top 6, last 24 hours). When a night pass starts while a loop scoring <= 1 is
playing, the best highlight is shown instead. If Jev can't be reached or answers
oddly, the brightness-only behaviour applies. Image input on Jev is experimental,
so watch the log (`jev:` lines) for a day before trusting the failover path.
Thresholds live at the top of `space/space-jev.sh`.

## The ISS version

`iss-capture-loop.sh` and the Windows script still record the ISS. NASA's old
stream (`ROboUHfPUrU`) has ended, so set `ISS_YOUTUBE_ID=fO9e9jnhYK8` (Sen's 4K
camera, live on 2026-12-23).

Edit the capture script (or set `ISS_YOUTUBE_ID` / `ISS_YOUTUBE_URL` in the environment) to change:

| Variable | Default | Description |
|---|---|---|
| `YOUTUBE_ID` (`ISS_YOUTUBE_ID`) | `ROboUHfPUrU` | NASA ISS HD stream video ID |
| `YOUTUBE_URL` (`ISS_YOUTUBE_URL`) | `https://www.youtube.com/watch?v=${YOUTUBE_ID}` | Full stream URL override |
| `LOOP_DURATION` | `30` | Seconds per loop |
| `BRIGHTNESS_THRESHOLD` | `20` | 0–255; below = too dark (night pass) |
| `MAX_URL_AGE` | `18000` | Seconds before refreshing YouTube URL |

### Compiling the macOS Wallpaper Renderer from Source

No precompiled macOS binaries are committed to this repository (including `space/space-video-wallpaper`). Always compile locally on macOS for your architecture (Apple Silicon or Intel) using Xcode Command Line Tools (`xcode-select --install`).

Edit `ISSVideoWallpaper.swift` if you want to change the crossfade duration (`fadeSecs`, default `2.0` seconds) or the loop directory (`loopDir`), then compile cleanly with `swiftc -O`:

```bash
# Standard ISS wallpaper renderer (reads ~/.local/share/iss-wallpaper/loops)
swiftc -O -o ~/.local/bin/iss-video-wallpaper ISSVideoWallpaper.swift \
    -framework AppKit -framework AVFoundation -framework QuartzCore
```

If you are building the `space/` renderer, compile from your Swift source targeting `~/.local/share/space-wallpaper/loops` into `~/.local/bin/space-video-wallpaper` with the same `swiftc -O` flags.

## Architecture

| File | Purpose |
|---|---|
| `ISSVideoWallpaper.swift` | macOS app — borderless desktop-level window with dual AVPlayerLayer crossfade |
| `webcam_wallpaper.py` | Chooses a webcam and records it (macOS/Linux) |
| `webcams.json` | The cameras |
| `tests/` | `python3 -m unittest discover tests` |
| `iss-capture-loop.sh` | ISS version: captures 30s loops from NASA ISS YouTube stream via ffmpeg (macOS/Linux) |
| `install.sh` | macOS installer — compiles, installs, and loads LaunchAgents |
| `uninstall.sh` | macOS uninstaller — stops, removes, and cleans up everything |

| Runtime File | Purpose |
|---|---|
| `~/.local/share/iss-wallpaper/loops/` | Video loops (max 2 files, ~15MB) |
| `~/.local/share/iss-wallpaper/stream_url` | Cached YouTube HLS URL |
| `~/.local/share/iss-wallpaper/iss-wallpaper.log` | Combined log (auto-trimmed) |

On Windows, `~/.local/` is `%USERPROFILE%\.local\`.

## Resource Usage

| Component | CPU | RAM | Disk |
|---|---|---|---|
| Wallpaper player | ~2% | ~40MB | — |
| Capture (during recording) | ~18% | ~30MB | ~15MB peak |
| Capture (idle) | 0% | 0 | — |

## How the ISS Stream Works

The ISS orbits Earth every ~90 minutes. Each orbit has ~45 minutes of daylight and ~45 minutes of darkness. During night passes, the external camera shows a black screen. The brightness pre-check skips captures during these periods, keeping your wallpaper on the last good daylight view.

If NASA's YouTube stream goes down or the video ID changes, update `YOUTUBE_ID` in the capture script (or set `ISS_YOUTUBE_URL`). Current known IDs:
- `ROboUHfPUrU` — NASA ISS HD (official)
- `fO9e9jnhYK8` — Sen SpaceTV-1 4K
- `tj4knR4r1UU` — afarTV ISS (NASA relay)

## License

MIT
