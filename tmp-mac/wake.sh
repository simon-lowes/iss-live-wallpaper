#!/bin/bash
# wake.sh commit label on|off "w30,10 n3-40,15 ..." : the screen sleeps for so many seconds, then is awake for so many; n3- : meanwhile there is no network, and it comes back 3 s after waking
set -e; here=$PWD; d=$(mktemp -d); git worktree add -q -f "$d/app" "$1"; cd "$d/app"
python3 "$here/tmp-mac/instrument.py" "${RELOAD:-300e3}" poll
pkill -x away || true; rm -f ~/.local/share/iss-wallpaper/webcam.log /tmp/asleep; : > /tmp/trace.txt; mkdir -p /tmp/shots
"$here/tmp-mac/lpm.sh" "$3"
say() { perl -MTime::HiRes=time -e 'printf "%d USER %s\n", time * 1000, $ARGV[0]' "$1" >> /tmp/trace.txt; }
IF=$(route -n get default | awk '/interface/ {print $2}'); trap 'sudo ifconfig $IF up' EXIT; echo "network interface $IF"
mkdir -p /tmp/a-folder; open /tmp/a-folder; sleep 3
for x in com.apple.coremedia com.apple.CFNetwork; do sudo log config --subsystem $x --mode "level:info,persist:info" || true; done
# What did macOS itself say about the first error since line $1 of the trace?
why() { local t; t=$(tail -n +"$1" /tmp/trace.txt | grep -m1 "VIDEO says error" | cut -c1-10); [ -n "$t" ] || return 0
  sudo /usr/bin/log show --style compact --info --debug --start "$(date -r $((t - 2)) '+%Y-%m-%d %H:%M:%S')" --end "$(date -r $((t + 2)) '+%Y-%m-%d %H:%M:%S')" --predicate 'process CONTAINS[c] "WebKit" OR process CONTAINS[c] "media" OR process CONTAINS[c] "WebcamWallpaper"' > "/tmp/shots/log-$2.txt" 2>&1 || true
  echo "$2: error at $(date -r "$t" '+%H:%M:%S'), $(wc -l < "/tmp/shots/log-$2.txt") lines from macOS"; }
moves() { tail -n +"$1" /tmp/trace.txt | grep -q "SCREEN MOVING \[playing\]"; }
mkfifo "$d/cmd"; /tmp/away < "$d/cmd" & exec 3> "$d/cmd"
case "$4" in *s*) echo full >&3; sleep 4; open -a Finder; sleep 3;; esac
./install.sh > /tmp/install.log 2>&1 || { cat /tmp/install.log; exit 1; }
for i in $(seq 80); do grep -q "SCREEN MOVING" /tmp/trace.txt && break; sleep 0.5; done; sleep 6
n=0; for v in $4; do n=$((n + 1)); late=""; remedy=""; w=${v#[wbcsfdzyqo]}; case $v in r*) remedy=${v%%-*}; remedy=${remedy#r}; late=2; w=${v#*-};; z*) late=2;; n*) late=${v%%-*}; late=${late#n}; w=${v#*-};; esac; away=${w%,*}; back=${w#*,}
  if [ "${v:0:1}" = q ]; then
    [ $n -gt 1 ] && say "== visit ends"
    at=$(($(wc -l < /tmp/trace.txt) + 1)); echo 'wallpaper.next()' > /tmp/do.new; mv /tmp/do.new /tmp/do
    for i in $(seq 60); do tail -n +$at /tmp/trace.txt | grep -q "SCREEN MOVING \[playing\]" && break; sleep 0.25; done; sleep 3
  fi
  if [ "${v:0:1}" = o ]; then
    for k in $(seq "$away"); do
      at=$(($(wc -l < /tmp/trace.txt) + 1)); say "== opening $k"; echo 'player.open(yt.getVideoData().video_id)' > /tmp/do.new; mv /tmp/do.new /tmp/do
      for i in $(seq 160); do moves $at && break; sleep 0.25; done; why $at "$2-opening-$k"; sleep 1.2
    done; continue
  fi
  say "== visit $n leaves $v"; at=$(($(wc -l < /tmp/trace.txt))); kind=${v:0:1}
  if [ "$kind" = c ] || [ "$kind" = q ] || [ "$kind" = s ]; then
    [ "$kind" = s ] && echo front >&3 || echo cover >&3; sleep "$away"; say "== visit $n returns"; [ "$kind" = s ] && open -a Finder || echo uncover >&3
    (sleep 1; screencapture -x -t jpg "/tmp/shots/$2-$n.jpg" || true) & sleep "$back"; continue
  fi
  pmset displaysleepnow || true; sleep 2
  tail -n +"$at" /tmp/trace.txt | grep -q "asleep=true" && real="really" || { touch /tmp/asleep; real="only told so"; }
  echo "visit $n: the screen is asleep ($real)"
  case $v in [zy]*) sleep 2; sudo ifconfig "$IF" down; say "network down"; ice=$(pgrep -f "WebcamWallpaper.app/Contents|com.apple.WebKit" | tr '\n' ' '); { sudo kill -STOP $ice || true; }; say "frozen: $(echo $ice | wc -w) processes"; ps -o stat=,comm= -p "$(echo $ice | tr ' ' ',')" | sed 's/^/    /' || true
    sleep "$away"; [ "$kind" = y ] && { sudo ifconfig "$IF" up; say "network switched on"; sleep 5; }; { sudo kill -CONT $ice || true; }; say "no longer frozen";;
  f*) sleep $((away - 35)); sudo ifconfig "$IF" down; say "network down"; sleep 20; sudo ifconfig "$IF" up; say "network switched on"; sleep 15;;
  [bd]*) [ "$kind" = d ] && touch /tmp/deaf; sudo ifconfig "$IF" down; say "network down"; sleep $((away - 15)); sudo ifconfig "$IF" up; say "network switched on"; sleep 15;;
  *) if [ -n "$late" ]; then sudo ifconfig "$IF" down; say "network down"; fi; sleep "$away";; esac
  (for q in $(seq 18); do say "connections: $(netstat -anv | grep -E '[.]443 ' | awk '{print $1, "in" $2, "out" $3, $5, $6, $9, $10, $11}' | sort | tr '\n' '|' | cut -c1-1800)"; sleep 2; done) &
  say "== visit $n returns"; caffeinate -u -t 3 & rm -f /tmp/asleep
  if [ -n "$late" ]; then (sleep "$late"; sudo ifconfig "$IF" up; say "network switched on"; for i in $(seq 150); do nc -z -G 1 -w 1 "$HOST" 443 2> /dev/null && break; sleep 0.1; done; say "network works"
    (for q in $(seq 6); do say "curl gets $(curl -s -o /dev/null -w '%{http_code} after %{time_total} s' --max-time 3 "$URL" || true)"; sleep 1; done) &
    case "$remedy" in seek) echo 'player.live()';; pp) echo 'yt.pauseVideo(); yt.playVideo()';; esac > /tmp/do.new; [ -s /tmp/do.new ] && mv /tmp/do.new /tmp/do) & fi
  back1=$(($(wc -l < /tmp/trace.txt) + 1)); sleep "$back"
  if tail -n +$back1 /tmp/trace.txt | grep -q "VIDEO says error"; then why $back1 "$2-visit-$n"; for i in $(seq 240); do moves $back1 && break; sleep 0.25; done; fi
done
say "== end"; sleep 1; echo quit >&3; exec 3>&-
echo "===== $2 (Low Power Mode: $(/tmp/islow && echo on || echo off))"; cp /tmp/trace.txt "/tmp/shots/trace-$2.txt"
python3 "$here/tmp-mac/loop.py" || true; python3 "$here/tmp-mac/report.py" || true; sed 's/^/  == /' ~/.local/share/iss-wallpaper/webcam.log
launchctl bootout "gui/$(id -u)/com.simonlowes.webcam-wallpaper" 2> /dev/null || true; "$here/tmp-mac/lpm.sh" off
