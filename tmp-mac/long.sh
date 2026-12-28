#!/bin/bash
# The app of this commit: Low Power Mode comes on while it plays, then many camera changes, then the desktop is covered and uncovered.
set -e; here=$PWD; log=~/.local/share/iss-wallpaper/webcam.log; marks=/tmp/marks; d=$(mktemp -d); git worktree add -q -f "$d/app" HEAD; cd "$d/app"
cp "$here/tmp-mac/answer_mac.js" /tmp/answer_mac.js; : > $marks
mark() { echo "$(date '+%Y-%m-%d %H:%M:%S') ## $*" >> $marks; }
python3 - <<'P'
s = open('WebcamWallpaper.swift').read()
a = '        web = WKWebView(frame:'; assert s.count(a) == 1
s = s.replace(a, '''        config.userContentController.addUserScript(WKUserScript(source: read(URL(fileURLWithPath: "/tmp/answer_mac.js"))!, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        config.userContentController.add(probe, name: "probe")
''' + a)
a = 'class Wallpaper: NSObject'; assert s.count(a) == 1
s = s.replace(a, '''final class Probe: NSObject, WKScriptMessageHandler {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { log("   screen: \\(m.body)") }
}
let probe = Probe()

''' + a)
a = 'if body["play"] != nil { run("play()") }'; assert s.count(a) == 1
s = s.replace(a, 'if body["play"] != nil { log("   app starts it"); run("play()") }')
open('WebcamWallpaper.swift', 'w').write(s)
s = open('wallpaper.js').read()
a = 'const DWELL = 20 * 60e3'; assert a in s; s = s.replace(a, 'const DWELL = 5e3')
a = '    player.open(cam.youtube)'; assert a in s; s = s.replace(a, "    log('-- camera ' + cam.id)\n" + a)
open('wallpaper.js', 'w').write(s)
P
rm -f "$log"; "$here/tmp-mac/lpm.sh" off
./install.sh > /tmp/install.log 2>&1 || { cat /tmp/install.log; exit 1; }
sleep 9; "$here/tmp-mac/lpm.sh" on; mark "Low Power Mode comes on: $(/tmp/islow && echo yes || echo NO)"
sleep 55; for i in 1 2; do mark covered; /tmp/cover 6; mark uncovered; sleep 9; done
mark "Low Power Mode still on: $(/tmp/islow && echo yes || echo NO)"; "$here/tmp-mac/lpm.sh" off
python3 - "$log" $marks <<'P'
import sys, datetime
L = []
for n, f in enumerate(sys.argv[1:]):
    for i, l in enumerate(open(f, errors='replace')): L.append((l[:19], n, i, l[20:].strip().replace('screen: ', '')))
L.sort(key=lambda x: (x[0], x[1] == 0, x[2])); P = lambda s: datetime.datetime.strptime(s, '%Y-%m-%d %H:%M:%S'); t0 = P(L[0][0]); out = []; opened = None; good = bad = 0; low = False; wait = []
for t, n, i, m in L:
    s = int((P(t) - t0).total_seconds()); out.append(f'{s}s {m[:70]}')
    if 'comes on' in m: low = True
    if m.startswith('-- camera'):
        if opened is not None and low: bad += 1
        opened = s
    if m == 'moving' and opened is not None:
        if low: good += 1; wait.append(s - opened)
        opened = None
print(' | '.join(out)); print(f'== cameras opened in Low Power Mode: {good + bad}, of these playing: {good}; seconds until playing: {wait}')
P
