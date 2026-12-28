#!/bin/bash
# visits.sh commit label on|off "c3,4 s10,5 ..." : c = an app covers the desktop, s = a full screen app in its own space; seconds away, seconds back.
# The app of that commit, told apart only by its trace. RELOAD: the time after which it opens a new player on return.
set -e; here=$PWD; d=$(mktemp -d); git worktree add -q -f "$d/app" "$1"; cd "$d/app"
python3 "$here/tmp-mac/instrument.py" "${RELOAD:-8e3}" "${POLL:-poll}"
pkill -x away || true; rm -f ~/.local/share/iss-wallpaper/webcam.log; : > /tmp/trace.txt; mkdir -p /tmp/shots
"$here/tmp-mac/lpm.sh" "$3"
say() { perl -MTime::HiRes=time -e 'printf "%d USER %s\n", time * 1000, $ARGV[0]' "$1" >> /tmp/trace.txt; }
fifo=$d/cmd; mkfifo "$fifo"; /tmp/away < "$fifo" & exec 3> "$fifo"
mkdir -p /tmp/a-folder; open /tmp/a-folder; sleep 3                       # a Finder window, so that there is something to return to on the desktop
case "$4" in *s*) echo full >&3; sleep 4; open -a Finder; sleep 3;; esac
./install.sh > /tmp/install.log 2>&1 || { cat /tmp/install.log; exit 1; }
for i in $(seq 80); do grep -q "SCREEN MOVING" /tmp/trace.txt && break; sleep 0.5; done; sleep 3
mc() { "/System/Applications/Mission Control.app/Contents/MacOS/Mission Control" 1 || echo "Mission Control failed"; }   # what the Show Desktop key and gesture do
n=0; for v in $4; do n=$((n + 1)); k=${v:0:1}; a=${v:1}; away=${a%,*}; back=${a#*,}
  say "== visit $n leaves $v"; case $k in c) echo cover >&3;; d) if [ $n = 1 ]; then echo cover >&3; else mc; fi;; *) echo front >&3;; esac
  sleep "$away"
  say "== visit $n returns"; case $k in c) echo uncover >&3;; d) mc;; *) open -a Finder;; esac
  case "$back" in 0*|1*|2) ;; *) (sleep 0.6; for p in a b c; do screencapture -x -t jpg "/tmp/shots/$2-$n$p.jpg"; sleep 0.9; done) & ;; esac
  sleep "$back"
done
say "== end"; sleep 1; echo quit >&3; exec 3>&-
echo "===== $2 (Low Power Mode: $(/tmp/islow && echo on || echo off))"; cp /tmp/trace.txt "/tmp/shots/trace-$2.txt"
python3 "$here/tmp-mac/report.py"; launchctl bootout "gui/$(id -u)/com.simonlowes.webcam-wallpaper" 2>/dev/null || true; "$here/tmp-mac/lpm.sh" off
