// The page around YouTube's player, run with a stand-in for that player.
// Run: node --test tests/*.test.js
const test = require('node:test')
const assert = require('node:assert')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const file = name => readFileSync(`${__dirname}/../${name}`, 'utf8')

function setup ({ ready = true } = {}) {
  const t = { players: [], logs: [], on: {}, scripts: 0, timers: [], now: Date.now(), state: 1 }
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
        getPlayerState: () => t.state,
        getVideoData: () => ({ video_id: this.asked.at(-1), author: 'x', isLive: true }),
        getIframe: () => ({ style: {} }),
        mute () {},
        // As in Low Power Mode: macOS refuses a start that is not a user action.
        playVideo: () => { if (t.userAction) this.told = 'play' },
        pauseVideo: () => { this.told = 'pause' },
        seekTo: (...to) => { this.jumped = to }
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
    Date: class extends Date { static now () { return t.now } },
    document: { createElement: element, getElementById: () => view, head: { append: () => t.scripts++ } },
    location: { origin: 'https://example.app' },
    webkit: { messageHandlers: { app: { postMessage: m => {
      if (m.log) t.logs.push(m.log)
      if (!m.play) return
      t.userAction = true                          // what the Mac app runs counts as one
      page.play()
      t.userAction = false
    } } } },
    fetch: () => Promise.reject(new Error('offline')),
    addEventListener: (name, f) => { t.on[name] = f },
    setInterval: f => t.repeat = f,
    setTimeout: (f, ms) => { f.at = t.now + ms; t.timers.push(f) }
  }
  page.window = page
  vm.createContext(page)
  const html = file('wallpaper.html')
    .replace('/*WALLPAPER_JS*/', () => file('wallpaper.js'))
    .replace('/*DATA*/null', () => JSON.stringify({ cams: [0, 1, 2, 3].map(cam), state: {}, hidden: [] }))
  for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) vm.runInContext(script, page)
  t.arrive = () => { page.YT = { Player }; page.onYouTubeIframeAPIReady() }
  if (ready) t.arrive()
  t.page = page
  t.wait = ms => {                                 // only what the page has planned, not the regular check
    const end = t.now + ms
    for (let f; (f = t.timers.filter(f => f.at <= end).sort((a, b) => a.at - b.at)[0]);) {
      t.timers.splice(t.timers.indexOf(f), 1)
      t.now = Math.max(t.now, f.at)
      f()
    }
    t.now = end
  }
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

  const late = setup({ ready: false })             // even before YouTube's script has arrived
  late.page.setVisible(false)
  late.arrive()
  assert.equal(late.players.length, 0)
  late.page.setVisible(true)
  assert.equal(late.players.length, 1)
})

test('a loaded player is told to play, unless the desktop is covered', () => {
  const t = setup()
  assert.equal(t.players[0].ready().told, 'play')
  t.page.next()
  t.page.setVisible(false)
  assert.equal(t.players[1].ready().told, 'pause')     // it would start by itself
  t.userAction = true
  t.page.play()                                    // the Mac app's answer comes too late
  assert.equal(t.players[1].told, 'pause')
})

test('a player that stands still is started again, but not while it loads', () => {
  const t = setup()
  const [player] = t.players
  player.ready()
  for (const [state, told] of [[-1, 'play'], [5, 'play'], [3, ''], [1, ''], [2, 'play']]) {
    player.told = ''
    t.state = state
    t.repeat()
    assert.equal(player.told, told, `state ${state}`)
  }
  t.page.setVisible(false)
  t.repeat()
  assert.equal(player.told, 'pause')
})

test('a start that macOS refused is made again, unless the player plays by then or is gone', () => {
  const t = setup()
  const [player] = t.players
  player.ready()
  const refused = state => {
    player.told = ''
    t.state = state
    player.fire('onAutoplayBlocked')
    t.timers.pop()()
    return player.told
  }
  assert.equal(refused(3), 'play')                 // it says "buffering", but stands still
  assert.equal(refused(1), '')
  player.fire('onAutoplayBlocked')
  t.page.next()
  const next = t.players[1].ready()
  next.told = ''
  t.state = 3
  t.timers.pop()()
  assert.equal(next.told, '')
})

test('hours later the same player goes on from the live moment', () => {
  const t = setup()
  const [player] = t.players
  const back = ms => { t.page.setVisible(false); t.now += ms; t.page.setVisible(true); return player.told }
  player.play()
  assert.equal(back(2 * 3600e3), 'play')
  assert.equal(player.jumped, undefined)
  assert.equal(back(2 * 3600e3), 'play')
  assert.ok(player.jumped[0] > 1e8 && player.jumped[1])   // further than any stream goes
  assert.equal(t.players.length, 1)
})

test('YouTube’s script is fetched until all of it has arrived', () => {
  const t = setup({ ready: false })
  t.page.YT = { loading: 1, loaded: 0 }            // it loads a second script, and that failed
  t.timers.shift()()
  assert.equal(t.scripts, 2)
  assert.equal(t.page.YT, undefined)               // or it would not try again
  t.arrive()
  t.arrive()                                       // the first try was only slow
  t.timers.shift()()
  assert.equal(t.scripts, 2)
  assert.equal(t.players.length, 1)
})

test('it plays silently, only in sight, and is watched all the time', () => {
  const t = setup()
  const [player] = t.players
  const { autoplay, mute, origin } = player.options.playerVars
  assert.deepEqual([autoplay, mute, origin], [1, 1, 'https://example.app'])
  player.play()
  t.page.setVisible(false)
  assert.equal(player.told, 'pause')
  t.page.setVisible(true)
  assert.equal(player.told, 'play')
  t.state = 2                                      // stopped, without saying so
  t.now += 30e3
  t.repeat()
  assert.ok(player.gone)
  assert.equal(t.open().length, 1)
})

test('when the connection returns, it tries again at once', () => {
  const t = setup()                                // e.g. just woken, no Wi-Fi yet
  t.page.setOnline(false)
  t.page.setOnline(true)
  assert.equal(t.players.length, 2)
  assert.equal(t.open().length, 1)
  t.open()[0].play()
  t.page.setOnline(true)                           // already playing: leave it alone
  assert.equal(t.players.length, 2)

  const late = setup({ ready: false })             // gone before YouTube's script has arrived
  late.page.setOnline(false)
  late.arrive()
  assert.equal(late.players.length, 0)
  late.page.setVisible(true)
  assert.equal(late.players.length, 0)
  late.page.setOnline(true)
  assert.equal(late.players.length, 1)
})

test('if macOS misses that the connection is back, the page finds out by itself', async () => {
  const t = setup()
  const asked = []
  let works = false
  t.page.fetch = url => { asked.push(url); return works ? Promise.resolve() : Promise.reject(new Error('offline')) }
  const check = async () => { t.repeat(); await new Promise(setImmediate) }
  t.players[0].play()
  await check()
  assert.equal(asked.length, 0)                    // no need to ask
  t.page.setOnline(false)
  t.state = 3
  t.players[0].fire('onStateChange', 3)
  await check()
  assert.equal(asked.length, 1)
  assert.equal(t.players.length, 1)                // it is really gone
  works = true
  t.page.setVisible(false)
  await check()
  assert.equal(asked.length, 1)                    // nobody is looking
  t.page.setVisible(true)
  await check()
  assert.equal(t.players.length, 2)
  assert.equal(t.open().length, 1)
  await check()
  assert.equal(asked.length, 2)
})

test('a picture that does not move again is noticed soon, not at the next check', () => {
  for (const loading of [1000, 3500, 5500]) {      // as long as new players take, but at least three seconds
    const t = setup()
    for (const first of [true, false]) {
      if (!first) t.page.next()
      t.state = -1
      t.players.at(-1).ready()
      t.wait(loading)
      t.state = 1
      t.players.at(-1).fire('onStateChange', 1)
    }
    t.page.setVisible(false)
    t.wait(60e3)
    t.page.setVisible(true)
    t.state = 3
    const limit = Math.max(3000, loading)
    t.wait(limit)
    assert.equal(t.players.length, 2)
    t.wait(1000)
    assert.equal(t.players.length, 3)
    t.wait(Math.max(5000, loading) - 1000)         // and that the new one does not load, after five
    assert.equal(t.players.length, 3)
    t.wait(1200)
    assert.equal(t.players.length, 4)
  }
})

test('after a lost connection it is noticed after a second and a half', () => {
  const t = setup()
  t.players[0].play()
  t.page.setVisible(false)
  t.page.setOnline(false)
  t.page.setOnline(true)
  t.wait(60e3)
  t.page.setVisible(true)
  t.state = 3
  t.wait(1500)
  assert.equal(t.players.length, 1)
  t.wait(200)
  assert.equal(t.players.length, 2)

  t.state = 1
  t.players[1].play()
  t.page.setOnline(false)                          // while it is in view, but it goes on for a while
  t.page.setOnline(true)
  t.wait(20e3)
  t.repeat()
  t.state = 3
  t.players[1].fire('onStateChange', 3)
  t.wait(1500)
  assert.equal(t.players.length, 2)
  t.wait(200)
  assert.equal(t.players.length, 3)
})

test('a player opened too early, before the connection works, is opened once more', () => {
  const t = setup()
  t.page.setOnline(false)
  t.page.setOnline(true)                           // this one never loads
  assert.equal(t.players.length, 2)
  t.wait(5000)
  assert.equal(t.players.length, 2)
  t.wait(200)
  assert.equal(t.players.length, 3)
})

test('a picture that stands still gets a new player soon after a change of connection', () => {
  const t = setup()
  t.players[0].play()
  t.state = 3
  t.players[0].fire('onStateChange', 3)
  t.wait(8000)                                     // slow, as far as anyone knows
  assert.equal(t.players.length, 1)
  t.page.setOnline(true)                           // from one network to another, never offline
  t.wait(1700)
  assert.equal(t.players.length, 2)
})

test('the next camera comes after 20 minutes', () => {
  const t = setup()
  const start = t.now
  t.players[0].play()
  while (t.players.length === 1 && t.now - start < 30 * 60e3) { t.wait(5000); t.repeat() }
  assert.equal((t.now - start) / 60e3, 20)
})
