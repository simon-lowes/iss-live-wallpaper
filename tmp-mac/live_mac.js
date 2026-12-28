// Runs inside YouTube's frame before its own code. YouTube refuses its own streams on GitHub's Macs, so this answers its question instead: "a live stream" (HLS), rewind ISDVR.
// Its video element then plays a public live test stream that keeps only its last two minutes. Tells the app what the video really does. For tests only.
(() => {
  if (!/(^|\.)youtube\.com$/.test(location.hostname)) return
  const DVR = ISDVR, STREAM = 'STREAMURL'
  const answer = id => ({ responseContext: { serviceTrackingParams: [] },
    playabilityStatus: { status: 'OK', playableInEmbed: true, liveStreamability: { liveStreamabilityRenderer: { videoId: id, broadcastId: '1', pollDelayMs: '15000' } } },
    streamingData: { expiresInSeconds: '21540', hlsManifestUrl: `https://manifest.googlevideo.com/api/manifest/hls_variant/expire/${Math.floor(Date.now() / 1e3) + 21540}/id/${id}.1/source/yt_live_broadcast/requiressl/yes/file/index.m3u8` },
    videoDetails: { videoId: id, title: 'Test live', lengthSeconds: '0', isLive: true, isLiveDvrEnabled: DVR, isLowLatencyLiveStream: false, latencyClass: 'MDE_STREAM_OPTIMIZATIONS_RENDERER_LATENCY_NORMAL', liveChunkReadahead: 3, channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa', isOwnerViewing: false, shortDescription: '', isCrawlable: true, thumbnail: { thumbnails: [] }, allowRatings: true, viewCount: '1', author: 'x', isPrivate: false, isUnpluggedCorpus: false, isLiveContent: true } })
  const is = u => /\/youtubei\/v1\/player(\?|$)/.test(String(u && u.url || u)), id = () => (location.pathname.match(/embed\/([\w-]{11})/) || [])[1]
  const say = m => { try { webkit.messageHandlers.probe.postMessage(m) } catch (e) {} }
  const list = '#EXTM3U\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-STREAM-INF:BANDWIDTH=3096000,CODECS="avc1.64001f,mp4a.40.2",RESOLUTION=1280x720,FRAME-RATE=30,VIDEO-RANGE=SDR,CLOSED-CAPTIONS=NONE\nhttps://manifest.googlevideo.com/api/manifest/hls_playlist/itag/95/file/index.m3u8\n'
  const real = window.fetch
  window.fetch = function (u, o) { if (!navigator.onLine) { say('asks without a connection: ' + String(u && u.url || u).slice(0, 60)); return real.apply(this, arguments) }
    if (is(u) && id()) return Promise.resolve(new Response(JSON.stringify(answer(id())), { status: 200, headers: { 'content-type': 'application/json' } }))
    if (/manifest\.googlevideo/.test(String(u && u.url || u))) return Promise.resolve(new Response(list, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } })); return real.apply(this, arguments) }
  const open = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function (m, u) { if (!navigator.onLine) { say('asks without a connection: ' + String(u).slice(0, 60)); return open.apply(this, arguments) } if (is(u) && id()) arguments[1] = 'data:application/json,' + encodeURIComponent(JSON.stringify(answer(id()))); else if (/manifest\.googlevideo/.test(String(u))) arguments[1] = 'data:application/vnd.apple.mpegurl,' + encodeURIComponent(list); return open.apply(this, arguments) }
  if (!/^\/embed\//.test(location.pathname)) return
  const M = HTMLMediaElement.prototype, get = k => Object.getOwnPropertyDescriptor(M, k), src = get('src'), ct = get('currentTime'), f = x => Number(x).toFixed(1)
  const range = v => { try { return v.seekable.length ? `${f(v.seekable.start(0))} to ${f(v.seekable.end(v.seekable.length - 1))}` : 'nothing' } catch (e) { return '?' } }
  Object.defineProperty(M, 'src', { ...src, set (u) { const live = /manifest\.googlevideo|\.m3u8/i.test(u); say('video gets ' + (live ? 'the live stream' : 'src ' + String(u).slice(0, 40))); src.set.call(this, live ? STREAM : u) } })
  Object.defineProperty(M, 'currentTime', { ...ct, set (x) { say(`JUMPS from ${f(ct.get.call(this))} to ${f(x)} (available: ${range(this)})`); ct.set.call(this, x) } })
  for (const k of ['error', 'stalled', 'emptied', 'ended']) document.addEventListener(k, e => { const v = e.target; if (v && v.tagName === 'VIDEO') say(`VIDEO says ${k}` + (v.error ? ` (code ${v.error.code} ${v.error.message})` : '')) }, true)
  document.addEventListener('visibilitychange', () => { const v = document.querySelector('video'); say(`page is ${document.visibilityState}` + (v ? `, video at ${f(ct.get.call(v))} (available: ${range(v)})` : '')) })
  say('loads, page is ' + document.visibilityState); let last = ''
  setInterval(() => { const v = document.querySelector('video'), p = document.querySelector('.html5-video-player'); let s = 'no video', at = ''
    if (v) { const now = ct.get.call(v), mv = v.__at !== undefined && now > v.__at; v.__at = now; s = v.paused ? 'STILL' : mv ? 'MOVING' : 'waiting'; at = ` at ${f(now)}` }
    if (p) s += ' [' + p.className.split(' ').filter(c => /^(paused|playing|buffering|unstarted|cued|ended)-mode$/.test(c)).map(c => c.replace('-mode', '')).join(' ') + ']'
    const er = document.querySelector('.ytp-error'); if (er && er.getClientRects().length) s += ' ERROR ON SCREEN: ' + er.innerText.replace(/\s+/g, ' ').slice(0, 70)
    if (s !== last) { last = s; say('SCREEN ' + s + at) } }, 100)
})()
