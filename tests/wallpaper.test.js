// Run: node --test tests/*.test.js
const test = require('node:test')
const assert = require('node:assert')
const { readFileSync } = require('node:fs')
const { sunElevation, lightPhase, auroraCells, score, createWallpaper, MIN_SCORE } = require('../wallpaper.js')
const cams = JSON.parse(readFileSync(`${__dirname}/../webcams.json`)).cameras

const MIN = 60e3
const NOON = Date.UTC(2026, 5, 21, 12)

// Sunny equatorial cameras, best first.
const cam = (n, beauty = 9) => ({ id: `c${n}`, name: `Cam ${n}`, credit: '', youtube: `vid${n}`, lat: 0, lon: 0, kind: `k${n}`, beauty })

function setup (opts = {}) {
  const t = { now: NOON, calls: [], logs: [], saved: null, onScreen: null }
  t.w = createWallpaper({
    cams: [cam(1, 10), cam(2, 8), cam(3, 6), cam(4, 5)],
    player: {
      open: id => { t.calls.push(`open ${id}`); Object.assign(t, { onScreen: id, code: undefined, video: { video_id: id } }) },
      close: () => { t.onScreen = null },
      play: () => t.calls.push('play'),
      live: () => t.calls.push('live'),
      pause: () => t.calls.push('pause'),
      state: () => t.code,
      video: () => t.video
    },
    now: () => t.now,
    random: () => 0.5,
    log: m => t.logs.push(m),
    save: (state, now) => { t.saved = { state: structuredClone(state), now: now?.id } },
    ...opts
  })
  t.play = (n, extra) => { t.code = 1; t.w.onState(1, { video_id: `vid${n}`, author: 'x', isLive: true, ...extra }) }
  t.wait = ms => { t.now += ms; t.w.tick() }
  t.look = ms => { for (; ms > 0; ms -= 5e3) t.wait(5e3) }
  t.last = () => t.calls.at(-1)
  return t
}

test('sun position matches known values', () => {
  assert.ok(Math.abs(sunElevation(51.48, 0, NOON) - 61.9) < 0.5) // Greenwich, solstice noon
  assert.ok(Math.abs(sunElevation(0, 0, Date.UTC(2026, 2, 20, 12)) - 88) < 2) // equator, equinox noon
  assert.ok(Math.abs(sunElevation(-33.86, 151.21, Date.UTC(2026, 11, 21, 2)) - 78.6) < 1.5) // Sydney, midsummer
  assert.deepEqual([20, 0, -6, -20].map(lightPhase), ['day', 'golden', 'dusk', 'night'])
})

test('aurora cameras need a forecast at night', () => {
  const c = { ...cam(1), lat: 68, lon: -10, aurora: true }
  const night = Date.UTC(2026, 11, 21, 0)
  assert.equal(score(c, night), 0)
  assert.ok(score(c, night, auroraCells({ coordinates: [[350, 69, 40]] })) > 0.8)
})

test('catalogue is well formed', () => {
  assert.equal(new Set(cams.map(c => c.id)).size, cams.length)
  assert.equal(new Set(cams.map(c => c.youtube)).size, cams.length)
  for (const c of cams) {
    assert.match(c.youtube, /^[\w-]{11}$/, c.id)
    assert.ok(c.name && c.credit && c.kind && c.beauty >= 1 && c.beauty <= 10, c.id)
    assert.ok(Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180, c.id)
  }
})

test('somewhere good is available every hour of the year', () => {
  for (let m = 0; m < 12; m++) {
    for (let h = 0; h < 24; h++) {
      const good = cams.filter(c => score(c, Date.UTC(2026, m, 15, h)) >= 0.45).length
      assert.ok(good >= 4, `month ${m + 1}, ${h}:00 UTC has ${good}`)
    }
  }
})

test('plays the best view, then moves on after 20 minutes', () => {
  const t = setup()
  t.w.tick()
  assert.equal(t.last(), 'open vid1')
  t.play(1)
  assert.equal(t.saved.now, 'c1')
  t.wait(19 * MIN)
  assert.equal(t.calls.length, 1)
  t.wait(2 * MIN)
  assert.equal(t.last(), 'open vid2')
})

test('a sunset gets twice as long', () => {
  // At the pole on the equinox the sun sits on the horizon: a sunset lasting all day.
  const t = setup({ cams: [{ ...cam(1, 10), lat: 90 }, { ...cam(2, 9), lat: 90 }] })
  t.now = Date.UTC(2026, 2, 21)
  t.w.tick(); t.play(1)
  assert.equal(t.saved.state.phase, 'golden')
  t.wait(21 * MIN)
  assert.equal(t.calls.length, 1)
  t.wait(20 * MIN)
  assert.equal(t.last(), 'open vid2')
})

test('blocked, ended and no-longer-live streams are skipped and rested longer each time', () => {
  const t = setup()
  t.w.tick()
  t.w.onError(150)
  assert.equal(t.last(), 'open vid2')
  t.play(2, { isLive: false })
  assert.equal(t.last(), 'open vid3')
  t.play(3)
  t.w.onState(0, { video_id: 'vid3' })
  assert.equal(t.last(), 'open vid4')
  assert.equal(t.saved.state.cooldown.c1, NOON + 15 * MIN)
  t.play(4)
  t.wait(21 * MIN)
  assert.equal(t.last(), 'open vid1')
  t.w.onError(150)
  assert.equal(t.saved.state.cooldown.c1, t.now + 30 * MIN)
})

test('late events from the previous stream are ignored', () => {
  const t = setup()
  t.w.tick(); t.play(1); t.w.next()
  const n = t.calls.length
  t.w.onState(0, { video_id: 'vid1' })
  assert.equal(t.calls.length, n)
})

test('when everything fails, it backs off instead of trying every camera', () => {
  const t = setup({ cams: Array.from({ length: 40 }, (_, i) => cam(i)) })
  t.w.tick()
  for (let i = 0; i < 20; i++) t.w.onError(150)
  assert.equal(t.calls.length, 5)
  assert.ok(Object.values(t.saved.state.fails).every(n => n === 0))
  assert.equal(t.onScreen, null) // no error left on the desktop
  t.wait(MIN / 2)
  assert.equal(t.calls.length, 5)
  t.wait(MIN)
  assert.equal(t.calls.length, 6)
  for (let i = 0; i < 5; i++) t.w.onError(150)
  t.wait(1.5 * MIN) // the wait doubles
  assert.equal(t.calls.length, 10)
  t.wait(MIN)
  assert.equal(t.calls.length, 11)
})

test('an advert is not mistaken for a broken camera', () => {
  const t = setup()
  t.w.tick()
  t.code = -1                                      // what YouTube reports while one plays
  t.wait(80e3)
  assert.equal(t.onScreen, 'vid1')
  t.wait(20e3)                                     // too long for an advert
  assert.equal(t.last(), 'open vid2')
})

test('a camera that never loads is given up, also when it is the only one', () => {
  const t = setup({ cams: [cam(1)] })
  t.w.tick(); t.w.next()
  t.wait(25e3)
  assert.equal(t.onScreen, null)
})

test('what YouTube does not report is noticed anyway', () => {
  const t = setup()
  t.w.tick()
  t.code = -1; t.video.errorCode = 'embedder.identity.denied'   // error 152
  t.wait(5e3)
  assert.equal(t.last(), 'open vid2')
  t.code = 1
  t.wait(5e3)
  assert.equal(t.saved.now, 'c2')
})

test('a stream that stalls while playing is replaced', () => {
  const t = setup()
  t.w.tick(); t.play(1)
  t.code = 3
  t.w.onState(3, { video_id: 'vid1' })
  t.wait(MIN)
  assert.equal(t.calls.length, 1)
  t.wait(MIN)
  assert.equal(t.last(), 'open vid2')
})

test('never plays out of sight, and goes on at once when someone returns, however late', () => {
  const t = setup()
  t.w.tick(); t.play(1)
  for (const [away, start] of [
    [5e3, 'play'], [10 * MIN, 'play'], [160 * MIN, 'play'],   // a new player would show a still picture first
    [10 * MIN, 'live'], [12 * 60 * MIN, 'live'],   // three hours behind in all, and more: to the live moment
    [160 * MIN, 'play']
  ]) {
    const n = t.calls.length
    t.w.setVisible(false); t.wait(away); t.w.setVisible(true)
    assert.deepEqual(t.calls.slice(n), ['pause', start])
  }
  assert.match(t.logs.at(-1), /^NOW: Cam 1$/)
  t.w.next(); t.play(2, { allowLiveDvr: false })   // a new camera is not behind
  assert.match(t.logs.at(-1), /^NOW: Cam 2 .no rewind.$/)
  t.w.setVisible(false); t.wait(60 * MIN); t.w.setVisible(true)
  assert.equal(t.last(), 'play')
})

test('a camera that never loads is given up even if someone only looks briefly', () => {
  const t = setup()
  const look = () => { t.now += 3e3; t.w.tick(); t.w.setVisible(false); t.now += 6 * MIN; t.w.setVisible(true) }
  t.w.tick(); t.play(1); look(); t.code = 2; look(); look()
  t.w.next()                                       // here it all starts afresh
  t.code = -1
  for (let i = 0; i < 10; i++) look()
  assert.ok(!t.logs.some(l => l.startsWith('SKIP')))   // it could still be an advert
  look(); look()
  assert.notEqual(t.onScreen, 'vid2')
  assert.ok(t.logs.some(l => l.startsWith('SKIP: c2: no picture')))
})

test('after a long absence the next camera waits until someone really looks', () => {
  const t = setup()
  t.w.tick(); t.play(1)
  t.w.setVisible(false); t.wait(60 * MIN); t.w.setVisible(true); t.play(1)
  t.look(15e3)
  assert.equal(t.onScreen, 'vid1')
  t.look(5e3)
  assert.equal(t.onScreen, 'vid2')
})

test('short looks never bring another view, unless its light has gone', () => {
  const t = setup()
  t.w.tick(); t.play(1)
  for (let i = 0; i < 40; i++) {
    t.w.setVisible(false); t.wait(5 * MIN); t.w.setVisible(true)
    t.code = 2; t.w.tick()                         // a check that comes before it moves again
    t.play(1); t.look(15e3)
    assert.equal(t.onScreen, 'vid1')
  }
  t.look(5e3)
  assert.equal(t.onScreen, 'vid2')

  const dark = setup({ cams: [cam(1, 10), { ...cam(2), lon: 180, light: { night: 0.5 } }] })
  dark.w.tick(); dark.play(1)
  dark.w.setVisible(false); dark.wait(9 * 60 * MIN)   // the sun has set there: sooner
  dark.w.setVisible(true); dark.play(1); dark.w.tick(true); dark.w.tick(true); dark.look(5e3)
  assert.equal(dark.onScreen, 'vid1')
  dark.w.setVisible(false); dark.w.setVisible(true)
  dark.code = 2; dark.w.tick()
  assert.equal(dark.onScreen, 'vid1')              // not before it moves again
  dark.play(1)
  assert.equal(dark.onScreen, 'vid2')
})

test('when the connection is back, a picture that stands still gets a new player at once', () => {
  const t = setup()
  const during = f => { const n = t.calls.length; f(); return t.calls.slice(n) }
  const stall = () => { t.code = 3; t.w.onState(3, { video_id: 'vid1' }) }
  t.w.tick(); t.play(1)
  assert.deepEqual(during(() => { t.w.setOnline(false); stall(); t.look(5 * MIN); t.w.setOnline(false) }), [])   // nothing would load
  assert.deepEqual(during(() => t.w.setOnline(true)), ['open vid1'])
  t.play(1)
  // The same on waking up, if the connection comes later than the desktop.
  t.w.setVisible(false); t.w.setOnline(false); t.wait(MIN)
  assert.deepEqual(during(() => { t.w.setVisible(true); stall(); t.wait(4e3) }), ['play'])
  assert.deepEqual(during(() => t.w.setOnline(true)), ['open vid1'])
  // It may be back too early for the new player. One that does not load gets a second try, but only one,
  t.wait(5e3)
  assert.deepEqual(during(() => t.wait(100)), ['open vid1'])
  assert.deepEqual(during(() => t.wait(10e3)), ['play'])
  t.w.setOnline(false)
  assert.deepEqual(during(() => { t.w.setOnline(true); t.wait(5100) }), ['open vid1', 'open vid1'])
  // and one that has loaded gets its time: it may be showing an advert.
  t.play(1); t.w.setOnline(false); stall(); t.w.setOnline(true); t.code = 3
  assert.deepEqual(during(() => t.look(MIN)), [])
  // Never out of sight.
  t.play(1); t.w.setOnline(false); stall(); t.now += 2e3; t.w.setVisible(false)
  assert.deepEqual(during(() => { t.w.setOnline(true); t.wait(MIN) }), [])
  assert.deepEqual(during(() => t.w.setVisible(true)), ['open vid1'])
})

// Measured on real Macs: it goes on if it still has some video in store, and else not at all.
test('after a lost connection the player has a short chance to go on', () => {
  const t = setup()
  const lose = () => { t.w.setVisible(false); t.w.setOnline(false); t.wait(MIN); t.w.setOnline(true); t.w.setVisible(true) }
  const opens = () => t.calls.filter(c => c.startsWith('open')).length
  t.w.tick(); t.play(1)
  lose(); t.now += 500; t.play(1); t.look(20e3)
  assert.equal(opens(), 1)
  t.code = 3; t.w.onState(3, { video_id: 'vid1' })   // now the store is used up
  t.now += 1500; t.w.tick(true)
  assert.equal(opens(), 1)
  t.now += 100; t.w.tick(true)
  assert.equal(opens(), 2)
  t.play(1)
  lose(); t.code = 3; t.now += 1600; t.w.tick(true)
  assert.equal(opens(), 3)
  t.play(1); lose(); t.now += 1600                 // in a look that is too short, the next one gets the new player
  t.w.setVisible(false); t.w.setVisible(true)
  assert.equal(opens(), 4)
  t.play(1); t.look(MIN)                           // gone and back while in view: it does not notice at first
  t.w.setOnline(false); t.w.setOnline(true); t.look(20e3)
  t.code = 3; t.w.onState(3, { video_id: 'vid1' }); t.now += 1600; t.w.tick(true)
  assert.equal(opens(), 5)
  t.play(1); lose(); t.play(1); t.look(MIN)        // after a minute all is well again
  t.w.setVisible(false); t.wait(10 * MIN); t.w.setVisible(true); t.code = 3; t.now += 3e3; t.w.tick(true)
  assert.equal(opens(), 5)
})

test('a new player that has not loaded after five seconds gets one more try', () => {
  const t = setup()
  const opens = () => t.calls.filter(c => c.startsWith('open')).join()
  t.w.tick(); t.wait(5e3)
  assert.equal(opens(), 'open vid1')
  t.wait(100)
  assert.equal(opens(), 'open vid1,open vid1')
  t.look(20e3)
  assert.equal(opens(), 'open vid1,open vid1')     // on a slow connection, more tries would only do harm
  t.wait(100)
  assert.equal(t.last(), 'open vid2')              // then the next camera, as ever
  t.code = -1; t.look(MIN)                         // this one has loaded, perhaps with an advert
  assert.equal(opens(), 'open vid1,open vid1,open vid2')

  const slow = setup()                             // starts, but stalls again and again: no reason
  slow.w.tick(); slow.play(1); slow.code = 3; slow.w.onState(3, { video_id: 'vid1' }); slow.look(MIN)
  assert.equal(slow.calls.length, 1)
})

test('no camera is blamed for a lost connection', () => {
  const t = setup()
  t.w.tick(); t.play(1); t.w.setOnline(false)
  t.w.onState(0, { video_id: 'vid1' })             // "the stream has ended"
  assert.equal(t.onScreen, null)
  assert.equal(t.saved.now, undefined)
  t.look(MIN); t.w.next()
  t.w.setVisible(false); t.wait(MIN); t.w.setVisible(true); t.look(MIN)
  assert.equal(t.onScreen, null)
  t.w.setOnline(true)
  assert.equal(t.onScreen, 'vid1')
  t.play(1); t.w.setVisible(false); t.w.setOnline(false); t.w.onError(5); t.w.setOnline(true); t.w.onError(5)
  assert.equal(t.onScreen, null)                   // out of sight
  t.w.setVisible(true)
  assert.equal(t.last(), 'open vid1')
  t.play(1); t.w.setOnline(false); t.w.setOnline(true); t.w.onError(5)   // back, but this comes from before
  assert.equal(t.last(), 'open vid1')
  assert.deepEqual(t.logs.filter(l => /LINE$|SKIP/.test(l)), ['OFFLINE', 'ONLINE', 'OFFLINE', 'ONLINE', 'OFFLINE', 'ONLINE'])
  t.w.onError(5)
  assert.match(t.logs.at(-1), /^SKIP: c1/)         // now it is the camera

  const login = setup()                            // no Wi-Fi yet
  login.w.setOnline(false); login.w.tick()
  assert.deepEqual(login.calls, [])
  login.w.setOnline(true)
  assert.deepEqual(login.calls, ['open vid1'])
})

test('another connection, or waking up: the player stays, but not if it stands still', () => {
  const t = setup()
  t.w.tick(); t.play(1)
  const n = t.calls.length
  t.w.setOnline(true); t.wait(5e3)
  assert.equal(t.calls.length, n)
  t.w.setVisible(false); t.wait(MIN); t.w.setOnline(true); t.w.setVisible(true)
  t.code = 3; t.w.onState(3, { video_id: 'vid1' }); t.wait(3e3)
  assert.deepEqual(t.calls.slice(n), ['pause', 'play'])
  t.wait(100)
  assert.equal(t.last(), 'open vid1')
  t.code = 3; t.w.setOnline(true); t.look(MIN)     // the new one may be showing an advert
  assert.equal(t.calls.length, n + 3)
})

test('the log tells when the desktop stood still after a return', () => {
  const t = setup()
  const still = () => t.logs.filter(m => m.startsWith('STILL'))
  t.w.tick(); t.now += 3e3; t.play(1)              // a new player always needs a moment
  t.w.onError(150); t.now += 3e3                   // covered before the next one has loaded
  t.w.setVisible(false); t.w.setVisible(true); t.play(2)
  t.w.onError(150); t.play(3)
  t.w.setVisible(false); t.now += 10 * MIN; t.w.setVisible(true); t.now += 300; t.play(3)
  t.look(MIN)
  t.w.setVisible(false)
  assert.deepEqual(still(), [])
  t.now += 10 * MIN; t.w.setVisible(true); t.now += 4e3; t.play(3)
  assert.deepEqual(still(), ['STILL: Cam 3, for 4 s after 10 min out of sight'])
  t.w.setVisible(false); t.now += 7 * MIN; t.w.setVisible(true); t.now += 3e3; t.w.setVisible(false)
  assert.equal(still()[1], 'STILL: Cam 3, for 3 s after 7 min out of sight, then the desktop was covered again')
  t.w.setVisible(true); t.code = 1; t.wait(5e3); t.w.setVisible(false)
  assert.equal(still().length, 2)                  // YouTube's message got lost, but it moves
  t.now += 6 * MIN; t.w.setVisible(true); t.now += 200; t.play(3); t.now += 300
  t.code = 3; t.w.onState(3, { video_id: 'vid3' }); t.now += 5e3; t.w.setVisible(false)
  assert.equal(still().pop(), 'STILL: Cam 3, for 5 s after 6 min out of sight, then the desktop was covered again')
  t.w.setVisible(true); t.now += 500; t.w.setVisible(false)
  assert.equal(still().length, 3)                  // only swiped past
  t.w.setVisible(true)
  for (let i = 0; i < 5; i++) t.w.onError(5)       // nothing left to show
  t.now += 2e3; t.w.setVisible(false)
  assert.match(still().pop(), /no picture/)
})

// YouTube's player sometimes insists on a place that the stream no longer has. Seen on a real Mac after a minute.
test('a stream that cannot go on after a return is opened again soon, but only once', () => {
  for (const away of [5e3, MIN, 10 * MIN]) {
    const t = setup()
    t.w.tick(); t.play(1); t.look(2 * MIN)
    t.w.setVisible(false); t.wait(away); t.w.setVisible(true)
    t.code = 3; t.w.onState(3, { video_id: 'vid1' })
    t.wait(3e3)
    assert.equal(t.last(), 'play')
    t.wait(100)
    assert.equal(t.last(), 'open vid1')
    const n = t.calls.length
    t.code = 3; t.look(60e3)                       // from here on, as patient as with any other:
    t.play(1)                                      // it may be showing an advert
    assert.match(t.logs.at(-1), /^STILL: Cam 1, for 63 s after/)
    t.code = 3; t.w.onState(3, { video_id: 'vid1' }); t.look(60e3)   // a slow connection: no reason
    assert.ok(!t.calls.slice(n).some(c => c.startsWith('open')))
  }

  const late = setup()                             // if it has had its time: the next one
  late.w.tick(); late.play(1)
  late.w.setVisible(false); late.wait(60 * MIN); late.w.setVisible(true)
  late.code = 3; late.wait(3100)
  assert.equal(late.last(), 'open vid2')

  const dark = setup({ cams: [{ ...cam(1, 10), light: { dusk: 0 } }, cam(2)] })
  dark.now += 6.2 * 60 * MIN                       // or its light has gone
  dark.w.tick(); dark.play(1)
  dark.w.setVisible(false); dark.wait(15 * MIN); dark.w.setVisible(true)
  dark.code = 3; dark.wait(3100)
  assert.equal(dark.last(), 'open vid2')
})

test('on a slow connection the old player gets as long as the last new one took', () => {
  const moves = (t, seconds) => { t.now += seconds * 1e3; t.play(+t.onScreen.at(-1)) }
  const start = seconds => { const t = setup(); t.w.tick(); moves(t, seconds); return t }
  const replaced = (t, seconds) => {               // it goes on after so many seconds: too late?
    const n = t.calls.length
    t.w.setVisible(false); t.now += MIN; t.w.setVisible(true)
    t.code = 3; t.w.onState(3, { video_id: t.onScreen })
    for (let i = 0; i < seconds; i++) { t.now += 1e3; t.w.tick(true) }
    moves(t, 0); t.look(MIN)
    return t.calls.slice(n).some(c => c.startsWith('open'))
  }
  const slow = start(7)
  assert.deepEqual([replaced(slow, 7), replaced(slow, 8)], [false, true])
  slow.look(MIN); slow.code = 3; slow.w.onState(3, { video_id: slow.onScreen }); moves(slow, 2)
  assert.deepEqual([replaced(slow, 3), replaced(slow, 4)], [false, true])       // that new one was fast
  slow.w.next(); moves(slow, 7)                    // and this one slow again
  slow.w.next(); slow.now += 1e3                   // the next one is no measure: it loads out of sight
  slow.w.setVisible(false); slow.now += MIN; slow.w.setVisible(true); moves(slow, 1)
  assert.equal(slow.onScreen, 'vid3')
  assert.deepEqual([replaced(slow, 7), replaced(slow, 8)], [false, true])
  const advert = start(40)
  assert.deepEqual([replaced(advert, 12), replaced(advert, 13)], [false, true])
})

test('and a new player gets as long to load, before there is one more try', () => {
  const t = setup()
  const next = seconds => {                        // the next camera shows its picture after so many seconds
    t.now += 24 * 60 * MIN; t.w.next()
    t.now += seconds * 1e3; t.play(+t.onScreen.at(-1))
  }
  const opened = seconds => {                      // it loads after so many seconds: how many were opened?
    const n = t.calls.length
    t.now += 24 * 60 * MIN; t.w.next()
    for (let i = 0; i < seconds; i++) { t.now += 1e3; t.w.tick(true) }
    t.code = -1; t.w.tick(true)
    t.play(+t.onScreen.at(-1))
    return t.calls.slice(n).filter(c => c.startsWith('open')).length
  }
  next(2)
  assert.deepEqual([opened(5), opened(6)], [1, 2])
  next(8)                                          // a slow connection
  assert.deepEqual([opened(8), opened(9)], [1, 2])
  next(40)                                         // that was an advert
  assert.equal(opened(12), 1)
  next(40)
  assert.equal(opened(13), 2)
})

test('short looks are enough for all this, even if the regular check never falls into one', () => {
  const look = (t, moves) => {
    t.w.setVisible(false); t.now += 10 * MIN
    const n = t.calls.length
    t.w.setVisible(true); t.now += 500
    if (moves) t.play(1)
    if (moves === 'briefly') { t.now += 300; t.code = 3; t.w.onState(3, { video_id: 'vid1' }) }
    t.now += 2500
    return t.calls.slice(n)
  }
  const t = setup({ cams: [cam(1)] })              // it cannot go on: opened again after 3 s in all
  t.w.tick(); t.play(1)
  for (let i = 0; i < 2; i++) assert.deepEqual(look(t, false), ['play'])
  assert.deepEqual(look(t, false), ['open vid1'])
  for (let i = 0; i < 9; i++) assert.deepEqual(look(t, i % 2 === 0), ['play'])   // slow now and then: no reason
  look(t, true); look(t, false); look(t, false)
  t.code = 3; t.wait(3e3)                          // the last of these looks is longer
  assert.equal(t.last(), 'open vid1')
  look(t, true)
  for (let i = 0; i < 2; i++) assert.deepEqual(look(t, 'briefly'), ['play'])     // moving for a moment is not enough
  assert.deepEqual(look(t, 'briefly'), ['open vid1'])
  look(t, true); look(t, false); look(t, true); t.wait(5e3)      // it went on: a new count
  t.code = 3; t.w.onState(3, { video_id: 'vid1' }); t.wait(3e3)
  assert.equal(t.last(), 'play')

  const dark = setup({ cams: [cam(1, 10), { ...cam(2), lon: 180, light: { night: 0.5 } }] })
  dark.w.tick(); dark.play(1)
  dark.w.setVisible(false); dark.now += 9 * 60 * MIN; dark.w.setVisible(true); dark.play(1)
  look(dark, true)
  assert.equal(dark.onScreen, 'vid1')
  look(dark, true)
  assert.equal(dark.onScreen, 'vid2')
})

test('once the picture has moved for a minute after a return, an advert may take its time', () => {
  const t = setup()
  t.w.tick(); t.play(1)
  t.w.setVisible(false); t.wait(10 * MIN); t.w.setVisible(true); t.play(1)
  for (let i = 0; i < 20; i++) { t.now += 1e3; t.w.tick(true) }                  // not even half a minute yet
  t.code = 3; t.w.onState(3, { video_id: 'vid1' }); t.wait(5e3)
  assert.equal(t.last(), 'open vid1')
  t.play(1)
  t.w.setVisible(false); t.wait(10 * MIN); t.w.setVisible(true); t.play(1); t.look(MIN)
  const n = t.calls.length
  t.code = 3; t.w.onState(3, { video_id: 'vid1' }); t.look(MIN)
  assert.equal(t.calls.length, n)
})

test('a stream that starts after being covered is paused', () => {
  const t = setup()
  t.w.tick(); t.w.setVisible(false); t.play(1)
  assert.equal(t.last(), 'pause')
  t.w.setVisible(true); t.now += 500; t.w.setVisible(false); t.now += MIN; t.play(1)
  assert.equal(t.last(), 'pause')
  assert.ok(!t.logs.some(l => l.startsWith('STILL')))   // nobody saw it stand still
})

test('next moves on, hidden cameras stay away, and a restart carries on', () => {
  const t = setup()
  t.w.tick(); t.play(1)
  t.w.next(['c2'])
  assert.equal(t.last(), 'open vid3')
  t.play(3)
  const again = setup({ state: t.saved.state })
  again.now = NOON + 5 * MIN
  again.w.tick()
  assert.equal(again.last(), 'open vid3')
})

test('nothing worth showing: waits instead of looping', () => {
  const dark = { ...cam(1), lon: 180 }
  assert.ok(score(dark, NOON) < MIN_SCORE)
  const t = setup({ cams: [dark] })
  t.w.tick(); t.w.tick()
  assert.equal(t.calls.length, 0)
})

test('an error is hidden and replaced at once, whatever its code', () => {
  for (const code of [2, 5, 100, 101, 150, 152, 153]) {
    const t = setup()
    t.w.tick(); t.play(1); t.wait(MIN)
    t.w.onError(code)
    assert.equal(t.onScreen, 'vid2')
  }
})

test('after four bad cameras it returns to one that worked', () => {
  const t = setup({ cams: Array.from({ length: 9 }, (_, i) => cam(i, 10 - i)) })
  t.w.tick(); t.play(0)
  t.w.next()
  for (let i = 1; i <= 4; i++) { assert.equal(t.last(), `open vid${i}`); t.w.onError(152) }
  assert.equal(t.last(), 'open vid0')
  t.play(0)
  assert.equal(t.onScreen, 'vid0')
  assert.equal(t.saved.state.fails.c1, 1) // the bad ones stay marked
})

test('back at the camera that works, it stays for a full turn', () => {
  const t = setup({ cams: Array.from({ length: 12 }, (_, i) => cam(i, 10 - i / 2)) })
  t.w.tick(); t.play(0)
  t.wait(21 * MIN)
  for (let i = 0; i < 4; i++) t.w.onError(150)
  assert.equal(t.last(), 'open vid0')
  t.play(0)
  const n = t.calls.length
  t.wait(5e3); t.wait(10 * MIN)
  assert.equal(t.calls.length, n)
})

test('a camera that failed often still gets another chance', () => {
  const t = setup({ cams: [cam(1, 8)], state: { fails: { c1: 9 } } })
  t.w.tick()
  assert.equal(t.last(), 'open vid1')
})

test('a restart does not return to a camera that is being rested', () => {
  const t = setup({ state: { current: 'c1', since: NOON - MIN, cooldown: { c1: NOON + 10 * MIN } } })
  t.w.tick()
  assert.equal(t.last(), 'open vid2')
})

test('the only camera left is opened again if it cannot go on', () => {
  const t = setup({ cams: [cam(1)] })
  t.w.tick(); t.play(1)
  t.w.setVisible(false); t.wait(60 * MIN); t.w.setVisible(true)
  assert.equal(t.last(), 'play')
  t.code = 3; t.wait(3100)
  assert.equal(t.last(), 'open vid1')
})

test('when the connection returns, a rest ends early', () => {
  const t = setup({ cams: Array.from({ length: 25 }, (_, i) => cam(i)) })
  const refuse = () => { for (let i = 0; i < 5; i++) t.w.onError(5) }
  const back = () => { t.w.setOnline(false); t.w.setOnline(true) }
  t.w.tick(); refuse(); t.wait(MIN); refuse()
  t.w.setVisible(false); t.w.setVisible(true)
  assert.equal(t.onScreen, null)                   // being uncovered does not end it
  back()
  assert.ok(t.onScreen)
  refuse(); t.wait(MIN)
  assert.ok(t.onScreen)                            // the waits start from one minute again
  refuse()
  t.w.setVisible(false); back()
  assert.equal(t.onScreen, null)                   // nobody can see it
  t.w.setVisible(true)
  assert.ok(t.onScreen)
})

test('next and hide also work while the desktop is covered', () => {
  for (const hidden of [[], ['c1']]) {
    const t = setup()
    t.w.tick(); t.play(1)
    t.w.setVisible(false); t.w.next(hidden)
    assert.equal(t.onScreen, null)
    t.w.setVisible(true)
    assert.equal(t.last(), 'open vid2')
  }
})

test('a hidden camera goes away even if there is no other', () => {
  const t = setup({ cams: [cam(1)] })
  t.w.tick(); t.play(1); t.w.next(['c1'])
  assert.equal(t.onScreen, null)
})

test('a player that stops without an error is replaced', () => {
  const t = setup()
  t.w.tick(); t.play(1); t.wait(MIN)
  t.code = 2
  t.wait(5e3)
  assert.deepEqual([t.onScreen, t.last()], ['vid1', 'play'])   // first told to go on
  t.wait(20e3)
  assert.equal(t.last(), 'open vid2')
})
