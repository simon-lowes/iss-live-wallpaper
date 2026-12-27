// Which published state makes macOS report Low Power Mode?
import Foundation
setvbuf(stdout, nil, _IOLBF, 0)
let info = ProcessInfo.processInfo
NotificationCenter.default.addObserver(forName: .NSProcessInfoPowerStateDidChange, object: nil, queue: nil) { _ in print("   macOS announces a change; now \(info.isLowPowerModeEnabled)") }
func sh(_ c: String) { let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = ["-c", c]; try! p.run(); p.waitUntilExit() }
print("at first:", info.isLowPowerModeEnabled)
for k in ["com.apple.system.lowpowermode", "com.apple.system.batterysavermode", "com.apple.system.powermode"] {
    sh("sudo notifyutil -s \(k) 1 -p \(k) > /dev/null"); RunLoop.main.run(until: Date() + 1.5)
    print("\(k) = 1:", info.isLowPowerModeEnabled)
    sh("sudo notifyutil -s \(k) 0 -p \(k) > /dev/null"); RunLoop.main.run(until: Date() + 1)
}
