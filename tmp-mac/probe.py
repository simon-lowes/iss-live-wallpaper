# probe.py source slow_ms : the page script that answers YouTube's question with our own clip (from an earlier test), after a delay, and tells what the video really does
import sys, os
s = open(sys.argv[1]).read()
def put(s, a, b): assert s.count(a) == 1, (s.count(a), a); return s.replace(a, b)
s = put(s, "window.name === 'x' ? 0 : 0", sys.argv[2])
if len(sys.argv) > 3:   # YouTube's player is in charge, but its video element plays a real live stream instead of the clip
    import re
    s, n = re.subn(r"const clip = URL\.createObjectURL\(.*\n", lambda m: "const clip = '" + sys.argv[3] + "'\n", s); assert n == 1, n
    s = put(s, "approxDurationMs: '240000'", "approxDurationMs: '864000000'"); s = put(s, "lengthSeconds: '240'", "lengthSeconds: '864000'")
i = s.index("  let last = '', at = -1"); s = s[:i] + r"""
  if (!/^\/embed\//.test(location.pathname)) return
  const say = m => { try { webkit.messageHandlers.probe.postMessage(m) } catch (e) {} }
  let n = 0, last = '', hides = 0   // STUCK: from this many times out of sight on, this player's video cannot go on
  for (const k of ['play', 'pause']) { const f = HTMLMediaElement.prototype[k]; HTMLMediaElement.prototype[k] = function () { this.__n = this.__n || ++n; if (k === 'play' && hides >= STUCKAFTER) { say(`video ${this.__n} play() has NO EFFECT (simulated)`); return new Promise(() => {}) } const p = f.apply(this, arguments); say(`video ${this.__n} ${k}()`); p && p.catch && p.catch(e => say(`video ${this.__n} play() FAILED: ${e.name}`)); return p } }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hides++; say('page is ' + document.visibilityState) })
  say('loads, page is ' + document.visibilityState)
  setInterval(() => { const v = document.querySelector('video'), p = document.querySelector('.html5-video-player'); let s = 'no video'
    if (v) { const mv = v.__at !== undefined && v.currentTime > v.__at; v.__at = v.currentTime; s = v.paused ? 'STILL' : mv ? 'MOVING' : 'waiting' }
    if (p) s += ' [' + p.className.split(' ').filter(c => /^(paused|playing|buffering|unstarted|cued|ended)-mode$/.test(c)).map(c => c.replace('-mode', '')).join(' ') + ']'
    if (s !== last) { last = s; say('SCREEN ' + s) } }, 100)
})()
"""
open('/tmp/answer_mac.js', 'w').write(s.replace('STUCKAFTER', os.environ.get('STUCK') or '1e9'))
