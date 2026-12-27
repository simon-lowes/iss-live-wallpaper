#!/bin/bash
# lldb.sh pid... : make NSProcessInfo.isLowPowerModeEnabled answer YES inside these processes, and tell them that it changed
for pid in "$@"; do
  sudo lldb --batch -p "$pid" \
    -o 'expression -l objc -- (void *)method_setImplementation((void *)class_getInstanceMethod((id)objc_getClass("NSProcessInfo"), (SEL)sel_registerName("isLowPowerModeEnabled")), (void *)method_getImplementation((void *)class_getClassMethod((id)objc_getClass("NSString"), (SEL)sel_registerName("supportsSecureCoding"))))' \
    -o 'expression -l objc -- (void)[(id)[(id)objc_getClass("NSNotificationCenter") defaultCenter] postNotificationName:@"NSProcessInfoPowerStateDidChangeNotification" object:nil]' \
    -o 'expression -l objc -- (BOOL)[(id)[(id)objc_getClass("NSProcessInfo") processInfo] isLowPowerModeEnabled]' \
    -o detach -o quit 2>&1 | grep -E '\$[0-9]+ =|error|Process .* (stopped|detached)' | sed "s/^/      [$pid] /"
done
