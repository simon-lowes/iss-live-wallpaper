#!/bin/bash
# lpm.sh on|off : publish the state that macOS uses for Low Power Mode. These machines cannot enter it for real.
v=0; [ "$1" = on ] && v=1
for k in com.apple.system.lowpowermode com.apple.system.batterysavermode com.apple.system.powermode; do sudo notifyutil -s $k $v -p $k > /dev/null; done
