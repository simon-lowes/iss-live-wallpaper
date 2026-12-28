#!/bin/bash
# remedies.sh label on|off seconds_away seconds_back "how how ..." : the app of the current commit, with its own remedies switched off; on each return the test does one of them instead.
set -e; here=$PWD; d=$(mktemp -d); git worktree add -q -f "$d/app" "$BASE"; cd "$d/app"
python3 "$here/tmp-mac/instrument.py" 8e3 no
python3 - "$5" <<'P'
import sys
def put(s, a, b): assert s.count(a) == 1, (s.count(a), a); return s.replace(a, b)
j = open('wallpaper.js').read(); j = put(j, 'const RESUME_LIMIT = 10e3', 'const RESUME_LIMIT = 1e12'); j = put(j, 'const DWELL = 20 * 60e3', 'const DWELL = 1e12'); open('wallpaper.js', 'w').write(j)
h = open('wallpaper.html').read(); a = "function next (hidden) {"; assert h.count(a) == 1
h = h.replace(a, """const HOW = '%s'.split(' '), plain = setVisible; let nth = -1, was = true
setVisible = v => {
  if (v === was || !v) { was = v; return plain(v) }
  was = v; const how = HOW[++nth] || 'play', id = yt?.getVideoData?.().video_id; send({ trace: 'REMEDY ' + how }); plain(v)
  const stop = () => { yt.stopVideo(); player.play() }
  if (how === 'seek') yt.seekTo(1e9, true); else if (how === 'stop') stop(); else if (how === 'late') setTimeout(stop, 2000); else if (how === 'load') { yt.loadVideoById(id); player.play() } else if (how === 'new') player.open(id)
}
""" % sys.argv[1] + a); open('wallpaper.html', 'w').write(h)
P
rm -f ~/.local/share/iss-wallpaper/webcam.log; : > /tmp/trace.txt; mkdir -p /tmp/shots; "$here/tmp-mac/lpm.sh" "$2"
say() { perl -MTime::HiRes=time -e 'printf "%d USER %s\n", time * 1000, $ARGV[0]' "$1" >> /tmp/trace.txt; }
fifo=$d/cmd; mkfifo "$fifo"; /tmp/away < "$fifo" & exec 3> "$fifo"; mkdir -p /tmp/a-folder; open /tmp/a-folder; sleep 3
./install.sh > /tmp/install.log 2>&1 || { cat /tmp/install.log; exit 1; }
for i in $(seq 80); do grep -q "SCREEN MOVING" /tmp/trace.txt && break; sleep 0.5; done; sleep 12
n=0; for v in $5; do n=$((n + 1)); say "== visit $n leaves $v"; echo cover >&3; sleep "$3"; say "== visit $n returns"; echo uncover >&3
  (for p in a b c d e f; do screencapture -x -t jpg "/tmp/shots/$1-$n-$v-$p.jpg"; sleep 0.35; done) & sleep "$4"; done
say "== end"; sleep 1; echo quit >&3; exec 3>&-
echo "===== $1 (Low Power Mode: $(/tmp/islow && echo on || echo off))"; cp /tmp/trace.txt "/tmp/shots/trace-$1.txt"
python3 - <<'P'
import re
T = []
for l in open('/tmp/trace.txt', errors='replace'):
    m = re.match(r'(\d{13}) (\w+) (.*)', l.rstrip('\n'))
    if m: T.append((int(m[1]), m[2], m[3]))
T.sort(key=lambda x: x[0]); marks = [(x, m) for x, w, m in T if w == 'USER' and m.startswith('== ')]
print('  start: ' + '; '.join(m.replace('SCREEN ', '') for x, w, m in T if x < marks[0][0] and w == 'FRAME')[:900])
for i, (t, m) in enumerate(marks):
    if 'returns' not in m: continue
    stop = marks[i + 1][0]; how = next((m[7:] for x, w, m in T if t - 900 <= x < stop and m.startswith('REMEDY')), '?')
    before = [m for x, w, m in T if x < t and w == 'FRAME' and m.startswith('SCREEN')][-1][7:]
    ev = [(x - t, m) for x, w, m in T if t - 300 <= x < stop and w in ('FRAME', 'PAGE', 'LOG') and not m.startswith('REMEDY')]
    still, last, moving, first = 0, 0, False, None
    for x, m in ev:
        if not m.startswith('SCREEN') and m != 'NEW PLAYER': continue
        x = max(x, 0)
        if not moving: still += x - last
        last = x; moving = m.startswith('SCREEN MOVING'); first = x if moving and first is None else first
    if not moving: still += stop - t - last
    print(f'  RESULT {how:5} first movement {"NEVER" if first is None else f"{first / 1000:.2f} s"}, standing still {still / 1000:.2f} of {(stop - t) / 1000:.1f} s, at the end {"moving" if moving else "STILL"} (before: {before})')
    print('     ' + '; '.join(f'{x / 1000:.2f} ' + m.replace('SCREEN ', '') for x, m in ev)[:1500])
P
echo "  == the app's own log:"; grep -E "STILL|NOW|WARN|SKIP|FAIL" ~/.local/share/iss-wallpaper/webcam.log | sed 's/^/  == /' || true
launchctl bootout "gui/$(id -u)/com.simonlowes.webcam-wallpaper" 2>/dev/null || true; "$here/tmp-mac/lpm.sh" off
