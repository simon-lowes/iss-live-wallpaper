// The page around YouTube's player, run with a stand-in for that player.
// Run: node --test tests/*.test.js
const test = require('node:test')
const assert = require('node:assert')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const file = name => readFileSync(`${__dirname}/../${name}`, 'utf8')

function setup () {
  const t = { players: [], logs: [], on: {} }
  class Player {
    constructor (el, options) {
      Object.assign(this, { options, asked: [options.videoId], gone: false })
      t.players.push(this)
    }

    destroy () { this.gone = true }
    fire (event, data) { this.options.events[event]?.({ data, target: this }) }

    // Like YouTube's, it can do nothing else until it has loaded.
    ready () {
      Object.assign(this, {
        loadVideoById: id => this.asked.push(id),
        getPlayerState: () => 1,
        getVideoData: () => ({ video_id: this.asked.at(-1), author: 'x', isLive: true }),
        getIframe: () => ({ style: {} }),
        mute () {},
        playVideo () {},
        pauseVideo () {}
      })
      this.fire('onReady')
      return this
    }

    play () { this.ready().fire('onStateChange', 1) }
  }
  const element = () => ({ style: {}, children: [], append () {}, remove () {}, replaceChildren (...c) { this.children = c } })
  const view = element()
  const cam = n => ({ id: `c${n}`, name: `Cam ${n}`, credit: '', youtube: `vid${n}`, lat: 0, lon: 0, kind: `k${n}`, beauty: 10 - n, light: { day: 1, golden: 1, dusk: 1, night: 1 } })
  const page = {
    YT: { Player },
    document: { createElement: element, getElementById: () => view, head: element() },
    location: { origin: 'https://example.app' },
    webkit: { messageHandlers: { app: { postMessage: m => m.log && t.logs.push(m.log) } } },
    fetch: () => Promise.reject(new Error('offline')),
    addEventListener: (name, f) => { t.on[name] = f },
    setInterval () {},
    setTimeout () {}
  }
  page.window = page
  vm.createContext(page)
  const html = file('wallpaper.html')
    .replace('/*WALLPAPER_JS*/', () => file('wallpaper.js'))
    .replace('/*DATA*/null', () => JSON.stringify({ cams: [0, 1, 2, 3].map(cam), state: {}, hidden: [] }))
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) vm.runInContext(script, page)
  page.onYouTubeIframeAPIReady()
  t.page = page
  t.open = () => t.players.filter(p => !p.gone)
  return t
}

test('every camera gets its own new player, one at a time', () => {
  const t = setup()
  for (let i = 0; i < 4; i++) {
    assert.equal(t.open().length, 1)
    t.open()[0].play()
    t.page.next()
  }
  assert.ok(t.players.length >= 5)
  for (const p of t.players) assert.equal(p.asked.length, 1, `one player was used for ${p.asked}`)
})

test('a refused player is removed, and anything it says later is ignored', () => {
  const t = setup()
  const [old] = t.players
  old.ready().fire('onError', 152)
  assert.ok(old.gone)
  assert.equal(t.open().length, 1)
  t.open()[0].play()
  const n = t.logs.length
  old.fire('onError', 152)
  old.fire('onStateChange', 0)
  assert.equal(t.players.length, 2)
  assert.equal(t.logs.length, n)
})

test('covering the desktop before the player has loaded is safe', () => {
  const t = setup()
  t.page.setVisible(false)
  t.page.setVisible(true)
  assert.equal(t.players.length, 1)
})

test('when the connection returns, it tries again at once', () => {
  const t = setup()                                // e.g. just woken, no Wi-Fi yet
  t.on.online()
  assert.equal(t.players.length, 2)
  assert.equal(t.open().length, 1)
  t.open()[0].play()
  t.on.online()                                    // already playing: leave it alone
  assert.equal(t.players.length, 2)
})
