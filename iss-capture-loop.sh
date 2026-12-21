#!/bin/bash
# Captures a 30-second video loop from the NASA ISS live stream.
# Writes alternating loop_a.mp4 / loop_b.mp4 for the video wallpaper app
# to crossfade between. Includes brightness pre-check to skip night passes.

set -euo pipefail

# --- Config ---
YOUTUBE_ID="${ISS_YOUTUBE_ID:-ROboUHfPUrU}"
YOUTUBE_URL="${ISS_YOUTUBE_URL:-https://www.youtube.com/watch?v=${YOUTUBE_ID}}"
CACHE_DIR="${HOME}/.local/share/iss-wallpaper"
LOOP_DIR="${CACHE_DIR}/loops"
STREAM_URL_CACHE="${CACHE_DIR}/stream_url"
TOGGLE_FILE="${CACHE_DIR}/.loop_toggle"
LOG_FILE="${CACHE_DIR}/iss-wallpaper.log"
LOOP_DURATION=30
BRIGHTNESS_THRESHOLD=20
MAX_URL_AGE=18000          # 5 hours
YTDLP_SOCKET_TIMEOUT=15    # seconds per socket operation
YTDLP_TIMEOUT=60           # wall-clock guard for yt-dlp
FFMPEG_RW_TIMEOUT=15000000 # 15 seconds (microseconds) for ffmpeg network I/O
BRIGHTNESS_TIMEOUT=30      # wall-clock guard for single-frame brightness check
CAPTURE_TIMEOUT=90         # wall-clock guard for 30s capture

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
mkdir -p "$LOOP_DIR"

log() {
    echo "$(date '+%Y-%m-%d %H:%M:%S') [capture] $1" >> "$LOG_FILE"
    # Trim log if it gets long
    local lines
    lines=$(wc -l < "$LOG_FILE" 2>/dev/null || echo 0)
    if [ "$lines" -gt 1000 ]; then
        tail -500 "$LOG_FILE" > "${LOG_FILE}.tmp.$$" && mv "${LOG_FILE}.tmp.$$" "$LOG_FILE"
    fi
}

file_mtime() {
    if stat --version >/dev/null 2>&1; then
        stat -c %Y "$1" 2>/dev/null || echo 0
    else
        stat -f %m "$1" 2>/dev/null || echo 0
    fi
}

file_size() {
    if stat --version >/dev/null 2>&1; then
        stat -c %s "$1" 2>/dev/null || echo "?"
    else
        stat -f %z "$1" 2>/dev/null || echo "?"
    fi
}

# Portable wall-clock timeout guard (macOS ships no coreutils `timeout`).
# Prevents a stalled yt-dlp or ffmpeg call from wedging launchd indefinitely.
# Returns the command's exit code, or 124 on timeout.
run_timeout() {
    local secs="$1"; shift
    if command -v timeout >/dev/null 2>&1; then
        timeout -k 3 "$secs" "$@"
        return $?
    fi
    "$@" &
    local cmd_pid=$!
    local flag="${CACHE_DIR}/.timeout.$$.${RANDOM}"
    rm -f "$flag"
    (
        sleep "$secs" &
        local sleep_pid=$!
        trap 'kill -TERM "$sleep_pid" 2>/dev/null || true; exit 0' TERM INT
        wait "$sleep_pid" 2>/dev/null || exit 0
        : > "$flag"
        kill -TERM "$cmd_pid" 2>/dev/null || true
        sleep 3 &
        sleep_pid=$!
        wait "$sleep_pid" 2>/dev/null || true
        kill -KILL "$cmd_pid" 2>/dev/null || true
    ) </dev/null >/dev/null 2>&1 &
    local watch_pid=$!
    local rc=0
    wait "$cmd_pid" 2>/dev/null || rc=$?
    kill -TERM "$watch_pid" 2>/dev/null || true
    wait "$watch_pid" 2>/dev/null || true
    if [ -f "$flag" ]; then
        rm -f "$flag"
        return 124
    fi
    return "$rc"
}

# --- Stream URL (cached ~5 hours) ---
get_stream_url() {
    if [ -f "$STREAM_URL_CACHE" ]; then
        local age=$(( $(date +%s) - $(file_mtime "$STREAM_URL_CACHE") ))
        if [ "$age" -lt "$MAX_URL_AGE" ]; then
            cat "$STREAM_URL_CACHE"
            return 0
        fi
    fi

    # YouTube serves live streams as separate video-only and audio-only HLS
    # formats, so "best[height<=1080]" can fail to match. Prefer best video-only
    # up to 1080p (audio is stripped with -an), falling back to combined formats.
    local url
    url=$(run_timeout "$YTDLP_TIMEOUT" yt-dlp --no-warnings \
        --socket-timeout "$YTDLP_SOCKET_TIMEOUT" \
        -f "bv*[height<=1080]/b[height<=1080]/best" -g \
        "$YOUTUBE_URL" 2>/dev/null | head -1) || url=""
    if [ -n "$url" ]; then
        echo "$url" > "$STREAM_URL_CACHE"
        log "INFO: Refreshed stream URL"
        echo "$url"
        return 0
    fi
    return 1
}

# --- Brightness pre-check (single frame, ~2s) ---
is_bright() {
    local stream_url="$1"
    local brightness
    brightness=$(run_timeout "$BRIGHTNESS_TIMEOUT" ffmpeg -rw_timeout "$FFMPEG_RW_TIMEOUT" \
        -i "$stream_url" -vframes 1 -vf "scale=1:1" -pix_fmt gray \
        -f rawvideo -v quiet - 2>/dev/null | od -An -tu1 | tr -dc '0-9') || brightness=""

    if [ -z "$brightness" ] || ! [[ "$brightness" =~ ^[0-9]+$ ]]; then
        return 0  # Can't measure — try anyway
    fi

    log "INFO: Brightness pre-check: ${brightness}/255"
    [ "$brightness" -gt "$BRIGHTNESS_THRESHOLD" ]
}

# --- Capture 30s loop ---
capture() {
    local stream_url="$1"
    local output="$2"
    local temp="${output}.tmp.mp4"

    # Try hardware encoding first (VideoToolbox), fall back to software
    if run_timeout "$CAPTURE_TIMEOUT" ffmpeg -rw_timeout "$FFMPEG_RW_TIMEOUT" \
        -i "$stream_url" \
        -t "$LOOP_DURATION" \
        -c:v h264_videotoolbox -b:v 2M \
        -an -movflags +faststart \
        "$temp" -y 2>/dev/null; then
        mv "$temp" "$output"
        return 0
    fi

    log "WARN: VideoToolbox failed, falling back to software encoding"

    if run_timeout "$CAPTURE_TIMEOUT" ffmpeg -rw_timeout "$FFMPEG_RW_TIMEOUT" \
        -i "$stream_url" \
        -t "$LOOP_DURATION" \
        -c:v libx264 -crf 28 -preset fast \
        -an -movflags +faststart \
        "$temp" -y 2>/dev/null; then
        mv "$temp" "$output"
        return 0
    fi

    rm -f "$temp"
    return 1
}

# --- Main ---
main() {
    local stream_url
    stream_url=$(get_stream_url) || {
        rm -f "$STREAM_URL_CACHE"
        log "ERROR: Failed to get stream URL"
        exit 1
    }

    # Skip capture during night passes
    if ! is_bright "$stream_url"; then
        log "SKIP: Dark frame (night pass), keeping current loop"
        exit 0
    fi

    # A/B alternation
    local target
    if [ -f "$TOGGLE_FILE" ]; then
        target="${LOOP_DIR}/loop_a.mp4"
        rm -f "$TOGGLE_FILE"
    else
        target="${LOOP_DIR}/loop_b.mp4"
        touch "$TOGGLE_FILE"
    fi

    if capture "$stream_url" "$target"; then
        local size
        size=$(file_size "$target")
        local mb
        mb=$(echo "scale=1; $size / 1048576" | bc 2>/dev/null || echo "?")
        log "OK: Captured ${LOOP_DURATION}s → $(basename "$target") (${mb}MB)"
    else
        log "ERROR: Capture failed, invalidating URL cache"
        rm -f "$STREAM_URL_CACHE"
        exit 1
    fi
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    main
fi
