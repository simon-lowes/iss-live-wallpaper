// Does Low Power Mode stop videos in a WKWebView set up like the wallpaper's, and does a
// user action (JavaScript run by the app) start them? The player is a frame from another
// origin that takes messages, as YouTube's does. The video is our own test clip.
import AppKit
import WebKit

setvbuf(stdout, nil, _IOLBF, 0)
let clip = try! Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])).base64EncodedString()
let frame = """
<!doctype html><video id=v muted playsinline loop style='width:100%'></video><script>
const v = document.getElementById('v'), say = t => parent.postMessage(t, '*')
v.src = 'data:video/mp4;base64,\(clip)'
const play = () => v.play().then(() => say('playing'), e => say('REFUSED: ' + e.name))
addEventListener('message', e => {
  if (e.data === 'play') play()
  if (e.data === 'again') { v.pause(); v.src = v.src; play() }
  if (e.data === 'state') { const t = v.currentTime; setTimeout(() => say((v.paused ? 'paused' : 'not paused') + ', moving: ' + (v.currentTime !== t)), 700) }
})
say('ready')
</script>
"""
let page = """
<!doctype html><style>html,body,div,iframe{margin:0;border:0;width:100%;height:100%}</style><div id=view></div><script>
const app = webkit.messageHandlers.app, frames = {}
addEventListener('message', e => { for (const k in frames) if (frames[k].contentWindow === e.source) app.postMessage(k + ' ' + e.data) })
function open (k) { const f = frames[k] = document.createElement('iframe'); f.allow = 'autoplay'; f.sandbox = 'allow-scripts'; f.srcdoc = FRAME; document.getElementById('view').append(f) }
const tell = (k, m) => frames[k].contentWindow.postMessage(m, '*')
const later = fn => { setTimeout(fn, 1500) }        // a user action does not reach this far
app.postMessage('page ready')
</script>
"""
func sh(_ c: String) { let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = ["-c", c]; try! p.run(); p.waitUntilExit() }

final class T: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
    var web: WKWebView!, window: NSWindow!, steps: [(String, () -> Void)] = []
    func applicationDidFinishLaunching(_ n: Notification) {
        window = NSWindow(contentRect: NSScreen.main!.frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.level = .init(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) + 1)
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "app")
        web = WKWebView(frame: window.frame, configuration: config)
        window.contentView!.addSubview(web)
        window.orderBack(nil)
        let text = String(decoding: try! JSONSerialization.data(withJSONObject: [frame]), as: UTF8.self).replacingOccurrences(of: "</", with: "<\\/")
        web.loadHTMLString(page.replacingOccurrences(of: "FRAME", with: text + "[0]"), baseURL: URL(string: "https://com.example.desktop-video"))
        let js = { (s: String) in { self.web.evaluateJavaScript(s, completionHandler: nil) } }
        let state = { print("   Low Power Mode according to macOS: \(ProcessInfo.processInfo.isLowPowerModeEnabled)") }
        steps = [
            ("1 normal: open player A", js("open('A')")), ("  A: play, no user action", js("later(() => tell('A','play'))")), ("  A?", js("tell('A','state')")),
            ("2 switch Low Power Mode ON", { sh("tmp-mac/lpm.sh on"); RunLoop.main.run(until: Date() + 1); state(); if !ProcessInfo.processInfo.isLowPowerModeEnabled { let pid = self.web.value(forKey: "_webProcessIdentifier") as! Int; print("   no effect; changing the answer inside WebKit's process \(pid)"); sh("tmp-mac/lldb.sh \(pid)") } }), ("", state), ("  A?", js("tell('A','state')")),
            ("  A (old element): new video, no user action", js("later(() => tell('A','again'))")), ("  A?", js("tell('A','state')")),
            ("3 open player B (new element)", js("open('B')")), ("  B: play, no user action", js("later(() => tell('B','play'))")), ("  B?", js("tell('B','state')")),
            ("4 B: play as a user action (evaluateJavaScript)", js("tell('B','play')")), ("  B?", js("tell('B','state')")),
            ("  B: new video, no user action", js("later(() => tell('B','again'))")), ("  B?", js("tell('B','state')")),
            ("5 open player C, still in Low Power Mode, then switch it OFF", js("open('C')")), ("", { sh("tmp-mac/lpm.sh off"); state() }), ("", state),
            ("  C: play, no user action", js("later(() => tell('C','play'))")), ("  C?", js("tell('C','state')")),
        ]
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        print("      \(m.body)")
        if "\(m.body)" == "page ready" { next() }
    }
    func next() {
        if steps.isEmpty { exit(0) }
        let (name, run) = steps.removeFirst()
        if !name.isEmpty { print(name) }
        run()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.6) { self.next() }
    }
}
let app = NSApplication.shared; app.setActivationPolicy(.accessory); let t = T(); app.delegate = t; app.run()
