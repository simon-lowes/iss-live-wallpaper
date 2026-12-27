#!/bin/bash
# Install the live webcam wallpaper (formerly ISS Live Wallpaper)
# Compiles the Mac app and starts it at login.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BIN_DIR="$HOME/.local/bin"
DATA_DIR="$HOME/.local/share/iss-wallpaper"
APP="$DATA_DIR/WebcamWallpaper.app"
AGENT_DIR="$HOME/Library/LaunchAgents"
LABEL="com.simonlowes.webcam-wallpaper"
UID_NUM=$(id -u)
VERSION="$(git -C "$SCRIPT_DIR" log -1 --format='%h of %cs' 2>/dev/null || echo unknown)"

echo "Live Webcam Wallpaper — Install"
echo "==============================="
echo ""

if ! command -v swiftc &>/dev/null; then
    echo "ERROR: swiftc not found. Install Xcode Command Line Tools:"
    echo "  xcode-select --install"
    exit 1
fi

# --- Build the app ---
echo "Compiling the wallpaper app..."
mkdir -p "$BIN_DIR" "$AGENT_DIR" "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O -o "$APP/Contents/MacOS/WebcamWallpaper" "$SCRIPT_DIR/WebcamWallpaper.swift" \
    -framework AppKit -framework WebKit
cp "$SCRIPT_DIR/wallpaper.html" "$SCRIPT_DIR/wallpaper.js" "$SCRIPT_DIR/webcams.json" "$APP/Contents/Resources/"
cat > "$APP/Contents/Info.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleIdentifier</key>
    <string>${LABEL}</string>
    <key>CFBundleName</key>
    <string>Webcam Wallpaper</string>
    <key>CFBundleExecutable</key>
    <string>WebcamWallpaper</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>WallpaperVersion</key>
    <string>${VERSION}</string>
    <key>LSUIElement</key>
    <true/>
</dict>
</plist>
EOF
codesign --force --sign - "$APP"
install -m 755 "$SCRIPT_DIR/webcam-wallpaper" "$BIN_DIR/webcam-wallpaper"
echo "  Installed: $APP"
echo "  Version: $VERSION"

cat > "$AGENT_DIR/$LABEL.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${LABEL}</string>
    <key>ProgramArguments</key>
    <array>
        <string>${APP}/Contents/MacOS/WebcamWallpaper</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
</dict>
</plist>
EOF

# --- Unload if already running, then load ---
echo "Starting..."

# Wait (with timeout) for a booted-out service to actually deregister before
# bootstrapping its replacement. bootout is asynchronous, so a fixed sleep is
# racy: if the old service is still registered, bootstrap fails with an error.
wait_for_unload() {
    local label="$1" i
    for ((i = 0; i < 50; i++)); do
        if ! launchctl print "gui/$UID_NUM/$label" &>/dev/null; then
            return 0
        fi
        sleep 0.1
    done
    return 1
}

# Bootstrap a plist, reporting a clear error instead of aborting opaquely.
load_agent() {
    local plist="$1"
    if ! launchctl bootstrap "gui/$UID_NUM" "$plist"; then
        echo "ERROR: failed to load LaunchAgent: $plist"
        echo "  Try unloading any stale service first, then re-run this script:"
        echo "    launchctl bootout gui/$UID_NUM \"$plist\""
        exit 1
    fi
}

# The space/ version draws its own desktop window, so the two would fight.
for label in com.simonlowes.space-watchdog com.simonlowes.space-capture-loop com.simonlowes.space-video-wallpaper; do
    if launchctl print "gui/$UID_NUM/$label" &>/dev/null; then
        launchctl bootout "gui/$UID_NUM/$label" 2>/dev/null || true
        launchctl disable "gui/$UID_NUM/$label"
        echo "  Turned off $label (undo: launchctl enable gui/$UID_NUM/$label)"
    fi
done

# Remove the older version, which played recorded loops.
for label in com.simonlowes.iss-video-wallpaper com.simonlowes.iss-capture-loop; do
    launchctl bootout "gui/$UID_NUM/$label" 2>/dev/null || true
    rm -f "${AGENT_DIR:?}/${label:?}.plist"
done
rm -f "${BIN_DIR:?}/iss-video-wallpaper" "${BIN_DIR:?}/iss-capture-loop.sh"
rm -f "${DATA_DIR:?}/loops/loop_a.mp4" "${DATA_DIR:?}/loops/loop_b.mp4"

launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
wait_for_unload "$LABEL" || echo "  Warning: $LABEL still appears registered; attempting to load anyway."
load_agent "$AGENT_DIR/$LABEL.plist"

echo ""
echo "Done! The first view should appear within a few seconds."
echo ""
echo "  ~/.local/bin/webcam-wallpaper now    # where is this"
echo "  ~/.local/bin/webcam-wallpaper next   # show me somewhere else"
echo "  ~/.local/bin/webcam-wallpaper hide   # never show this one again"
echo "  ~/.local/bin/webcam-wallpaper open   # watch it on YouTube"
echo "  tail -20 ~/.local/share/iss-wallpaper/webcam.log"
echo ""
# An outdated copy installs without complaint, and brings back what was fixed since.
GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND='ssh -o BatchMode=yes' git -C "$SCRIPT_DIR" fetch -q origin main 2>/dev/null || true
if [ -n "$(git -C "$SCRIPT_DIR" log -1 --format=%h HEAD..origin/main 2>/dev/null || true)" ]; then
    echo "NOTE: this is not the newest version. To get it:"
    echo "  git checkout main && git pull && ./install.sh"
    echo ""
fi
