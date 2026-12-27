// cover.swift seconds : covers the whole screen with an ordinary app window, then goes away
import AppKit
let app = NSApplication.shared; app.setActivationPolicy(.regular)
let w = NSWindow(contentRect: NSScreen.main!.frame, styleMask: .borderless, backing: .buffered, defer: false)
w.backgroundColor = .darkGray; w.isOpaque = true; w.level = .screenSaver; w.makeKeyAndOrderFront(nil); app.activate(ignoringOtherApps: true)
DispatchQueue.main.asyncAfter(deadline: .now() + Double(CommandLine.arguments[1])!) { exit(0) }
app.run()
