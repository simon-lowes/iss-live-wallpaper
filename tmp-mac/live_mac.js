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
  // The answer needs a connection, as YouTube's own would.
  const real = window.fetch, open = XMLHttpRequest.prototype.open, ping = () => '/generate_204?' + Math.random(), url = u => String(u && u.url || u)
  const kind = u => is(u) && id() ? 'player' : /manifest\.googlevideo/.test(url(u)) ? 'list' : '', lost = u => say('asks without a connection: ' + url(u).slice(0, 60))
  const works = () => { const x = new XMLHttpRequest(); try { open.call(x, 'GET', ping(), false); x.send(); return true } catch (e) { return false } }
  const text = k => k === 'player' ? JSON.stringify(answer(id())) : list, type = k => k === 'player' ? 'application/json' : 'application/vnd.apple.mpegurl'
  window.fetch = function (u, o) { const k = kind(u); if (!k) return real.apply(this, arguments)
    return real.call(window, ping(), { cache: 'no-store' }).then(() => new Response(text(k), { status: 200, headers: { 'content-type': type(k) } }), e => { lost(u); throw e }) }
  XMLHttpRequest.prototype.open = function (m, u) { const k = kind(u); if (k && works()) arguments[1] = `data:${type(k)},` + encodeURIComponent(text(k)); else if (k) { lost(u); arguments[1] = 'https://localhost:1/' } return open.apply(this, arguments) }
  if (!/^\/embed\//.test(location.pathname)) return
  const M = HTMLMediaElement.prototype, get = k => Object.getOwnPropertyDescriptor(M, k), src = get('src'), ct = get('currentTime'), f = x => Number(x).toFixed(1)
  const range = v => { try { return v.seekable.length ? `${f(v.seekable.start(0))} to ${f(v.seekable.end(v.seekable.length - 1))}` : 'nothing' } catch (e) { return '?' } }
  Object.defineProperty(M, 'src', { ...src, set (u) { const live = /manifest\.googlevideo|\.m3u8/i.test(u); say('video gets ' + (live ? `the live stream, mode ${this.getAttribute('crossorigin')}` : 'src ' + String(u).slice(0, 40))); src.set.call(this, live ? STREAM : u) } })
  // Who puts the video element into which mode of asking other servers (crossorigin)?
  const who = () => String(new Error().stack).split('\n').slice(2, 7).map(l => l.replace(/https?:\/\/[^/]+\/s\/player\//, '')).join(' < ').slice(0, 420)
  const co = get('crossOrigin'), sa = Element.prototype.setAttribute, ra = Element.prototype.removeAttribute
  Object.defineProperty(M, 'crossOrigin', { ...co, set (x) { say(`MODE ${x} set by ${who()}`); co.set.call(this, x) } })
  Element.prototype.setAttribute = function (k, v) { if (/^crossorigin$/i.test(k) && this.tagName === 'VIDEO') say(`MODE ${v} set (attribute) by ${who()}`); return sa.apply(this, arguments) }
  Element.prototype.removeAttribute = function (k) { if (/^crossorigin$/i.test(k) && this.tagName === 'VIDEO') say(`MODE removed by ${who()}`); return ra.apply(this, arguments) }
  Object.defineProperty(M, 'currentTime', { ...ct, set (x) { say(`JUMPS from ${f(ct.get.call(this))} to ${f(x)} (available: ${range(this)})`); ct.set.call(this, x) } })
  // What does the server of the test stream answer at this moment: the list of qualities, and the first of them?
  const asks = () => { const t = Date.now(), ms = () => ` after ${Date.now() - t} ms`; let u
    real.call(window, STREAM, { cache: 'no-store' }).then(async r => { const x = await r.text(); say(`the stream's server answers ${r.status}, ${x.length} characters` + ms()); u = new URL(x.split(/\r?\n/).find(l => l && l[0] !== '#'), STREAM); return real.call(window, u, { cache: 'no-store' }) })
      .then(async r => say(`and for one quality ${r.status}, ${(await r.text()).length} characters` + ms())).catch(e => say(`the stream's server does not answer${u ? ' for one quality' : ''}: ${e.message}` + ms())) }
  for (const k of ['error', 'stalled', 'emptied', 'ended']) document.addEventListener(k, e => { const v = e.target; if (v && v.tagName === 'VIDEO') say(`VIDEO says ${k}` + (v.error ? ` (code ${v.error.code} ${v.error.message})` : '')); if (k === 'error') asks() }, true)
  document.addEventListener('visibilitychange', () => { const v = document.querySelector('video'); say(`page is ${document.visibilityState}` + (v ? `, video at ${f(ct.get.call(v))} (available: ${range(v)})` : '')) })
  say('loads, page is ' + document.visibilityState); let last = ''
  setInterval(() => { const v = document.querySelector('video'), p = document.querySelector('.html5-video-player'); let s = 'no video', at = ''
    if (v) { const now = ct.get.call(v), mv = v.__at !== undefined && now > v.__at; v.__at = now; s = v.paused ? 'STILL' : mv ? 'MOVING' : 'waiting'; at = ` at ${f(now)}` }
    if (p) s += ' [' + p.className.split(' ').filter(c => /^(paused|playing|buffering|unstarted|cued|ended)-mode$/.test(c)).map(c => c.replace('-mode', '')).join(' ') + ']'
    const er = document.querySelector('.ytp-error'); if (er && er.getClientRects().length) s += ' ERROR ON SCREEN: ' + er.innerText.replace(/\s+/g, ' ').slice(0, 70)
    if (s !== last) { last = s; say('SCREEN ' + s + at) } }, 100)
})()
