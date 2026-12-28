// A window behind the desktop icons showing wallpaper.html, which picks live
// webcams and plays them in YouTube's embedded player.
import AppKit
import Network
import WebKit

let dataDir = URL(fileURLWithPath: ProcessInfo.processInfo.environment["WEBCAM_DATA_DIR"]
    ?? NSHomeDirectory() + "/.local/share/iss-wallpaper")
// YouTube requires an embedding app to identify itself by bundle id.
let home = URL(string: "https://" + (Bundle.main.bundleIdentifier ?? "com.simonlowes.webcam-wallpaper"))!

func read(_ url: URL) -> String? { try? String(contentsOf: url, encoding: .utf8) }

func log(_ text: String) {
    let file = dataDir.appendingPathComponent("webcam.log")
    let time = DateFormatter()
    time.dateFormat = "yyyy-MM-dd HH:mm:ss"
    var lines = (read(file) ?? "").split(separator: "\n").map(String.init)
    lines.append("\(time.string(from: Date())) \(text)")
    try? (lines.suffix(5000).joined(separator: "\n") + "\n").write(to: file, atomically: true, encoding: .utf8)
}

class Wallpaper: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: NSWindow!
    var web: WKWebView!
    var nextSignal: DispatchSourceSignal!
    var asleep = false
    let network = NWPathMonitor()
    var online = true

    func applicationDidFinishLaunching(_ n: Notification) {
        guard let screen = NSScreen.screens.first else { exit(1) }
        window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.level = .init(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) + 1)
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        window.isOpaque = true
        window.hasShadow = false
        window.backgroundColor = .black
        window.ignoresMouseEvents = true

        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "app")
        web = WKWebView(frame: NSRect(origin: .zero, size: screen.frame.size), configuration: config)
        web.autoresizingMask = [.width, .height]
        web.navigationDelegate = self
        window.contentView!.addSubview(web)
        window.orderBack(nil)
        log("started, version \(Bundle.main.object(forInfoDictionaryKey: "WallpaperVersion") ?? "unknown")"
            + (ProcessInfo.processInfo.isLowPowerModeEnabled ? ", Low Power Mode is on" : ""))
        loadPage()

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(screenChanged),
                           name: NSApplication.didChangeScreenParametersNotification, object: nil)
        center.addObserver(self, selector: #selector(updateVisible),
                           name: NSWindow.didChangeOcclusionStateNotification, object: window)
        let workspace = NSWorkspace.shared.notificationCenter
        workspace.addObserver(self, selector: #selector(didSleep),
                              name: NSWorkspace.screensDidSleepNotification, object: nil)
        workspace.addObserver(self, selector: #selector(didWake),
                              name: NSWorkspace.screensDidWakeNotification, object: nil)

        // WebKit tells a page only two seconds late that the connection is back, and on macOS 27 never.
        network.pathUpdateHandler = { path in
            DispatchQueue.main.async {
                self.online = path.status != .unsatisfied
                self.updateOnline()
            }
        }
        network.start(queue: .main)

        // "webcam-wallpaper next" sends this signal.
        signal(SIGUSR1, SIG_IGN)
        nextSignal = DispatchSource.makeSignalSource(signal: SIGUSR1, queue: .main)
        nextSignal.setEventHandler { [weak self] in
            guard let self else { return }
            self.run("next(\(self.json(self.hiddenCams())))")
        }
        nextSignal.resume()
    }

    // MARK: - Page

    func json(_ value: Any) -> String {
        let data = try? JSONSerialization.data(withJSONObject: value)
        // "</" would end the script element the data is placed in.
        return String(decoding: data ?? Data("null".utf8), as: UTF8.self).replacingOccurrences(of: "</", with: "<\\/")
    }

    func parse(_ url: URL) -> Any? {
        (try? Data(contentsOf: url)).flatMap { try? JSONSerialization.jsonObject(with: $0) }
    }

    func hiddenCams() -> [String] {
        (read(dataDir.appendingPathComponent("hidden.txt")) ?? "").split(whereSeparator: \.isWhitespace).map(String.init)
    }

    func loadPage() {
        guard let res = Bundle.main.resourceURL,
              let html = read(res.appendingPathComponent("wallpaper.html")),
              let js = read(res.appendingPathComponent("wallpaper.js")),
              let list = parse(res.appendingPathComponent("webcams.json")) as? [String: Any],
              let cams = list["cameras"]
        else { log("ERROR: the app's own files are missing or damaged"); exit(1) }
        let state = parse(dataDir.appendingPathComponent("webcam_state.json")) as? [String: Any] ?? [:]
        let data = json(["cams": cams, "state": state, "hidden": hiddenCams()])
        web.loadHTMLString(html
            .replacingOccurrences(of: "/*WALLPAPER_JS*/", with: js)
            .replacingOccurrences(of: "/*DATA*/null", with: data), baseURL: home)
    }

    func run(_ js: String) { web.evaluateJavaScript(js, completionHandler: nil) }

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        // YouTube's frame shares this page; only listen to our own.
        guard message.frameInfo.isMainFrame, let body = message.body as? [String: String] else { return }
        if let text = body["log"] { log(text) }
        // The page cannot do this itself: see player.play in wallpaper.html.
        if body["play"] != nil { run("play()") }
        for (key, name) in ["state": "webcam_state.json", "now": "now.txt", "list": "list.txt"] {
            if let text = body[key] {
                try? text.write(to: dataDir.appendingPathComponent(name), atomically: true, encoding: .utf8)
            }
        }
    }

    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { updateOnline(); updateVisible() }

    func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
        log("WARN: web process stopped; reloading")
        loadPage()
    }

    // The wallpaper itself never leaves its own page.
    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let own = action.request.url?.host == home.host || action.request.url?.scheme == "about"
        decisionHandler(action.targetFrame?.isMainFrame == false || own ? .allow : .cancel)
    }

    // MARK: - Screen

    @objc func screenChanged() {
        if let frame = NSScreen.screens.first?.frame { window.setFrame(frame, display: true) }
    }

    @objc func didSleep() { asleep = true; updateVisible() }
    @objc func didWake() { asleep = false; updateOnline(); updateVisible() }

    func updateOnline() { run("setOnline(\(online))") }

    @objc func updateVisible() {
        run("setVisible(\(!asleep && window.occlusionState.contains(.visible)))")
    }
}

try? FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = Wallpaper()
app.delegate = delegate
app.run()
