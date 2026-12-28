// away.swift : plays the user. Commands on standard input: cover | uncover | full | front | quit. Writes what it does to /tmp/trace.txt.
import AppKit
func trace(_ s: String) { if let f = fopen("/tmp/trace.txt", "a") { fputs("\(Int(Date().timeIntervalSince1970 * 1000)) USER \(s)\n", f); fclose(f) } }
let app = NSApplication.shared; app.setActivationPolicy(.regular)
let screen = NSScreen.screens[0].frame
let cover = NSWindow(contentRect: screen, styleMask: .borderless, backing: .buffered, defer: false)       // like a maximised app
cover.backgroundColor = .darkGray; cover.isOpaque = true; cover.isReleasedWhenClosed = false
let full = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 700, height: 500), styleMask: [.titled, .resizable, .closable], backing: .buffered, defer: false)
full.backgroundColor = .brown; full.collectionBehavior = .fullScreenPrimary; full.isReleasedWhenClosed = false; full.title = "Full screen app"
NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: .main) { _ in trace("(macOS: the space has changed; full screen app in sight: \(full.isOnActiveSpace))") }
Thread.detachNewThread {
    while let c = readLine() { DispatchQueue.main.async {
        trace(c)
        switch c {
        case "cover": cover.setFrame(screen, display: true); cover.makeKeyAndOrderFront(nil); app.activate(ignoringOtherApps: true)
        case "uncover": cover.orderOut(nil)
        case "full": full.makeKeyAndOrderFront(nil); app.activate(ignoringOtherApps: true); full.toggleFullScreen(nil)
        case "front": app.activate(ignoringOtherApps: true); full.makeKeyAndOrderFront(nil)
        case "quit": exit(0)
        default: break } } }
    exit(0)
}
app.run()
