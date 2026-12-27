#!/bin/bash
# app.sh commit label on|off : the real app at that commit, installed by its own installer. Only for the test: YouTube's answer
# is replaced by our own clip, the frame reports what it shows, and a view lasts 12 s instead of 20 min.
set -e; here=$PWD; log=~/.local/share/iss-wallpaper/webcam.log; d=$(mktemp -d); git worktree add -q -f "$d/app" "$1"; cd "$d/app"
cp "$here/tmp-mac/answer_mac.js" /tmp/answer_mac.js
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
open('WebcamWallpaper.swift', 'w').write(s)
s = open('wallpaper.js').read()
a = 'const DWELL = 20 * 60e3'; assert a in s; s = s.replace(a, 'const DWELL = 12e3')
a = '    player.open(cam.youtube)'; assert a in s; s = s.replace(a, "    log('-- camera ' + cam.id)\n" + a)
open('wallpaper.js', 'w').write(s)
P
rm -f "$log"; "$here/tmp-mac/lpm.sh" "$3"
./install.sh > /tmp/install.log 2>&1 || { cat /tmp/install.log; exit 1; }
if [ "$3" = on ] && ! /tmp/islow; then sleep 2; "$here/tmp-mac/lldb.sh" $(pgrep -f com.apple.WebKit.WebContent); fi
sleep 14; ~/.local/bin/webcam-wallpaper next; sleep 11; ~/.local/bin/webcam-wallpaper next; sleep 22
screencapture -x "/tmp/$2-1.png"; sleep 2; screencapture -x "/tmp/$2-2.png"
echo "===== $2: $(grep -a started "$log" | cut -d' ' -f3-)"
python3 - "$log" <<'P'
import sys, datetime
L = [l.rstrip('\n') for l in open(sys.argv[1], errors='replace')]; t0 = None; out = []
for l in L:
    t = datetime.datetime.strptime(l[:19], '%Y-%m-%d %H:%M:%S'); t0 = t0 or t; m = l[20:].strip().replace('screen: ', '')
    out.append(f"{int((t - t0).total_seconds()):>3}s {m[:80]}")
print('\n'.join('   ' + o for o in out))
P
cmp -s "/tmp/$2-1.png" "/tmp/$2-2.png" && echo "   the two screenshots, 2 s apart: IDENTICAL" || echo "   the two screenshots, 2 s apart: different"
