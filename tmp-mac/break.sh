#!/bin/bash
# break.sh commit label on|off : the app of that commit. After 5 s of playing, the stream breaks, once, and YouTube's player goes on with
# a new video element. Only for the test: YouTube's answer is replaced by our own clip and the frame reports what it shows.
set -e; here=$PWD; log=~/.local/share/iss-wallpaper/webcam.log; d=$(mktemp -d); git worktree add -q -f "$d/app" "$1"; cd "$d/app"
cp "$here/tmp-mac/answer_break.js" /tmp/answer_mac.js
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
a = 'if body["play"] != nil { run("play()") }'
s = s.replace(a, 'if body["play"] != nil { log("   app starts it"); run("play()") }')          # the version before 8 has no such line
open('WebcamWallpaper.swift', 'w').write(s)
s = open('wallpaper.html').read(); say = "send({ log: '   event: onAutoplayBlocked' })"
if 'onAutoplayBlocked: () =>' in s: s = s.replace('onAutoplayBlocked: () =>', f'onAutoplayBlocked: () => ({say}, 1) &&')
else:
    a = '        onError: e =>'; assert s.count(a) == 1; s = s.replace(a, f'        onAutoplayBlocked: () => {say},\n' + a)
open('wallpaper.html', 'w').write(s)
P
rm -f "$log"; "$here/tmp-mac/lpm.sh" "$3"
./install.sh > /tmp/install.log 2>&1 || { cat /tmp/install.log; exit 1; }
sleep 30; screencapture -x /tmp/a.png; mkdir -p /tmp/shots; cp /tmp/a.png "/tmp/shots/$4.png"; sleep 2; screencapture -x /tmp/b.png
echo "===== $2 (Low Power Mode: $(/tmp/islow && echo on || echo off))"
python3 - "$log" <<'P'
import sys, datetime
L = [l.rstrip('\n') for l in open(sys.argv[1], errors='replace')]; t0 = None; out = []; now = '?'; broke = None; back = None
for l in L:
    t = datetime.datetime.strptime(l[:19], '%Y-%m-%d %H:%M:%S'); t0 = t0 or t; s = int((t - t0).total_seconds()); m = l[20:].strip().replace('screen: ', '').strip()
    out.append(f'{s}s {m[:90]}')
    if 'breaks' in m: broke = s
    if m.endswith((' moving', ' STILL', ' stalled')): now = m
    if broke is not None and back is None and m.endswith(' moving'): back = s - broke
print('   ' + ' | '.join(out)); print(f'   == at the end: {now}; moving again after the break: ' + (f'{back} s' if back is not None else 'NO'))
P
cmp -s /tmp/a.png /tmp/b.png && echo "   == two screenshots, 2 s apart: IDENTICAL" || echo "   == two screenshots, 2 s apart: different"
"$here/tmp-mac/lpm.sh" off
