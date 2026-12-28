# instrument.py reload_ms poll : makes the app in the current folder tell /tmp/trace.txt what it notices and does. Only for the test.
import sys, re
reload_ms, poll = sys.argv[1], sys.argv[2] == 'poll'
def put(s, a, b, n=1): assert s.count(a) == n, (s.count(a), a); return s.replace(a, b)
s = open('WebcamWallpaper.swift').read()
s = put(s, 'class Wallpaper: NSObject', '''func trace(_ s: String) { if let f = fopen("/tmp/trace.txt", "a") { fputs("\\(Int(Date().timeIntervalSince1970 * 1000)) \\(s)\\n", f); fclose(f) } }
final class Probe: NSObject, WKScriptMessageHandler {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { trace("FRAME \\(m.body)") }
}
let probe = Probe()

class Wallpaper: NSObject''')
s = put(s, '        web = WKWebView(frame:', '''        if config.preferences.responds(to: Selector(("_setLogsPageMessagesToSystemConsoleEnabled:"))) { config.preferences.setValue(true, forKey: "logsPageMessagesToSystemConsoleEnabled") }
        config.userContentController.addUserScript(WKUserScript(source: read(URL(fileURLWithPath: "/tmp/answer_mac.js"))!, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        config.userContentController.add(probe, name: "probe")
        web = WKWebView(frame:''')
s = put(s, '        if let text = body["log"] { log(text) }', '        if let text = body["log"] { log(text); trace("LOG \\(text)") }\n        if let text = body["trace"] { trace("PAGE \\(text)") }')
s = put(s, '    @objc func updateVisible() {', '    @objc func updateVisible() {\n        trace("APP macOS reports: visible=\\(window.occlusionState.contains(.visible)) asleep=\\(asleep)")')
s = put(s, '    func updateOnline() { ', '    func updateOnline() { trace("APP macOS reports: online=\\(online)"); ')
s = put(s, '                self.online = path.status', '''                if path.status != .unsatisfied, FileManager.default.fileExists(atPath: "/tmp/deaf") { trace("APP misses that the connection is back"); return }
                self.online = path.status''')
if poll: s = put(s, '        nextSignal.resume()', '''        nextSignal.resume()
        var before = true, told = false
        Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [unowned self] _ in
            let v = self.window.occlusionState.contains(.visible)
            if v != before { before = v; trace("APP looks itself: visible=\\(v)") }
            let t = FileManager.default.fileExists(atPath: "/tmp/asleep")
            if t != told { told = t; trace("APP is told: \\(t ? "asleep" : "awake")"); if t { self.didSleep() } else { self.didWake() } }
            if let js = try? String(contentsOfFile: "/tmp/do", encoding: .utf8) { try? FileManager.default.removeItem(atPath: "/tmp/do"); trace("APP remedy: \\(js)"); self.run(js) }
        }''')
open('WebcamWallpaper.swift', 'w').write(s)
h = open('wallpaper.html').read(); t = lambda e: "send({ trace: " + e + " })"
h = put(h, "function play () {", "function play () { " + t("'play() visible=' + pendingVisible + ' state=' + yt?.getPlayerState?.()") + ";")
h = put(h, "  live () { ", "  live () { " + t("'JUMP to the live moment'") + "; ")
h = put(h, "loadApi()\n</script>", "addEventListener('offline', () => " + t("'the page is OFFLINE'") + "); addEventListener('online', () => " + t("'the page is ONLINE'") + ")\nloadApi()\n</script>")
h = put(h, "function setVisible (v) {", "function setVisible (v) { " + t("'setVisible ' + v + ' state=' + yt?.getPlayerState?.()") + ";")
h = put(h, "    player.close()\n    const view", "    " + t("'NEW PLAYER'") + "\n    player.close()\n    const view")
h = put(h, "onReady () {\n          if (mine !== yt) return\n", "onReady () {\n          if (mine !== yt) return\n          " + t("'ready, visible=' + pendingVisible") + "\n")
h = put(h, "onStateChange (e) {\n", "onStateChange (e) {\n          " + t("'state ' + e.data") + "\n")
h = re.sub(r"onAutoplayBlocked: \(\) =>", "onAutoplayBlocked: () => (" + t("'START REFUSED (onAutoplayBlocked)'") + ", 1) &&", h)
open('wallpaper.html', 'w').write(h)
j = open('wallpaper.js').read()
import os
for name in ('RELOAD_AFTER', 'LONG_AWAY'): j = j.replace(f'const {name} = 5 * 60e3', f'const {name} = {reload_ms}')
if os.environ.get('DWELL'): j = put(j, 'const DWELL = 20 * 60e3', 'const DWELL = ' + os.environ['DWELL'])
if os.environ.get('LAG'): j = put(j, 'const LAG_LIMIT = 3 * 3600e3', 'const LAG_LIMIT = ' + os.environ['LAG'])
open('wallpaper.js', 'w').write(j)
