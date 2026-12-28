// Chooses the most beautiful live view on Earth right now and plays it in
// YouTube's own embedded player. No page or Mac code here, so it can be tested
// with Node: the player, clock and storage are passed in.
'use strict'

const DWELL = 20 * 60e3            // time on one view (up to double for a sunset)
const REPEAT = 6 * 3600e3          // a view regains full appeal this long after showing
const COOLDOWN = 15 * 60e3         // rest a broken stream; doubles each time it fails
const COOLDOWN_MAX = 24 * 3600e3
const START_LIMIT = 90e3           // no picture after this long (may include an advert),
const LOOKS_LIMIT = 30e3           // or this long in all, if someone came back to a still picture
const SILENT_LIMIT = 20e3          // stopped or never loaded, without telling us
const STREAK = 5                   // this many failures in a row: not the cameras' fault
const RETRY_WAIT = 60e3            // then wait, doubling up to ten minutes
const RETRY_WAIT_MAX = 10 * 60e3
const MIN_SCORE = 0.15             // worse than this right now: not worth showing
const LAG_LIMIT = 3 * 3600e3       // this far behind the live moment: go to it
const RESUME_LIMIT = 3e3           // still this long in all after a return: open it again,
const LOST_LIMIT = 1.5e3           // or sooner, if the connection was gone meanwhile,
const LOAD_LIMIT = 5e3             // or if a new player has not loaded by then
const SLOW_LIMIT = 12e3            // (later on a slow connection, but not later than this)
const LONG_LOOK = 20e3             // the next view waits until someone looks this long,
const DARK_CHECKS = 3              // or, if this one's light has gone, for so many checks
const AURORA_URL = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json'
const AURORA_AGE = 30 * 60e3

// How good each kind of light is, unless the camera says otherwise.
const LIGHT = { day: 0.75, golden: 1.0, dusk: 0.35, night: 0.0 }

const rad = d => d * Math.PI / 180
const mod = (a, n) => ((a % n) + n) % n

// Degrees of the sun above the horizon (accurate to well under 1 degree).
function sunElevation (lat, lon, ts) {
  const d = ts / 86400e3 - 10957.5                 // days since J2000
  const g = rad(mod(357.529 + 0.98560028 * d, 360))
  const ecl = rad(mod(280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g), 360))
  const tilt = rad(23.439 - 0.00000036 * d)
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(ecl), Math.cos(ecl))
  const dec = Math.asin(Math.sin(tilt) * Math.sin(ecl))
  const sidereal = rad(mod(280.46062 + 360.98564737 * d + lon, 360))
  return Math.asin(Math.sin(rad(lat)) * Math.sin(dec) +
    Math.cos(rad(lat)) * Math.cos(dec) * Math.cos(sidereal - ra)) * 180 / Math.PI
}

function lightPhase (elevation) {
  if (elevation > 8) return 'day'
  if (elevation > -4) return 'golden'              // sunrise and sunset glow
  if (elevation > -9) return 'dusk'                // blue hour
  return 'night'
}

const phaseAt = (cam, ts) => lightPhase(sunElevation(cam.lat, cam.lon, ts))

// NOAA's forecast as {"lat,lon": percent}, keeping only places with a real chance.
function auroraCells (forecast) {
  const cells = {}
  for (const [lon, lat, p] of forecast.coordinates) if (p >= 5) cells[`${lat},${lon}`] = p
  return cells
}

// Aurora is visible from some way south (or north) of where it is overhead.
function auroraChance (cam, cells) {
  let best = 0
  for (let y = -3; y <= 3; y++) {
    for (let x = -3; x <= 3; x++) {
      best = Math.max(best, cells[`${Math.round(cam.lat) + y},${mod(Math.round(cam.lon) + x, 360)}`] || 0)
    }
  }
  return best / 100
}

// How much we want this view right now, 0 to about 1.2. Without `state`, this is
// the view on its own merits, ignoring what has been shown lately.
function score (cam, ts, cells = {}, state = null) {
  const phase = phaseAt(cam, ts)
  let light = { ...LIGHT, ...cam.light }[phase]
  if (cam.aurora && phase === 'night') light = Math.max(light, Math.min(1.2, 2.5 * auroraChance(cam, cells)))
  let s = cam.beauty / 10 * light
  if (cam.months && !cam.months.includes(new Date(ts).getUTCMonth() + 1)) s *= 0.5
  if (!state) return s
  const shown = state.shown[cam.id]
  if (shown !== undefined) s *= 0.15 + 0.85 * Math.min(1, Math.max(0, ts - shown) / REPEAT)
  if (cam.kind === state.lastKind) s *= 0.8        // variety
  s *= 0.7 ** Math.min(2, state.fails[cam.id] || 0)   // prefer cameras that work
  return s
}

function createWallpaper ({ cams, state, hidden = [], player, now = Date.now, random = Math.random, save = () => {}, log = () => {} }) {
  state = { shown: {}, cooldown: {}, fails: {}, ...state }
  let cells = {}
  let current = null                               // the camera loaded in the player
  let asked = 0                                    // when we last saw it play, or loaded it
  let playing = false
  let visible = true
  let online = true
  let lost = false                                 // the connection was gone since the player was opened
  let hiddenAt = 0
  let back = 0                                     // when the desktop last came into view
  let returning = false                            // in view again, but not moving yet
  let waited = 0                                   // how long it stood still in earlier looks
  let behind = 0                                   // how far it is behind the live moment
  let doubt = 0                                    // checks left in which it may not go on
  let fresh = false                                // a new player, which has not played yet
  let again = false                                // and the one before it had not either
  let opened = 0                                   // when it was opened
  let loads = [0, 0, 0]                            // how long the last new ones took to show their picture
  let unlit = 0                                    // checks in view since its light has gone
  let resting = 0                                  // no attempts until this time
  let retryWait = RETRY_WAIT
  let starting = true
  let failed = []                                  // cameras that failed in a row

  const ranked = () => cams
    .filter(c => !hidden.includes(c.id) && !((state.cooldown[c.id] || 0) > now()))
    .map(c => [score(c, now(), cells, state), c])
    .sort((a, b) => b[0] - a[0])

  // Standing still although it has shown its picture before. Moving for a moment
  // does not count as going on: a look has to end with a moving picture.
  const stopped = () => returning || !(playing || fresh)

  function note (end) {
    const still = now() - (returning ? back : asked)
    if (stopped() && still > 1e3) log(`STILL: ${current ? current.name : 'no picture'}, for ${Math.round(still / 1e3)} s after ${Math.round((back - hiddenAt) / 60e3)} min out of sight${end}`)
  }

  const report = () => save(state, current && playing ? current : null, ranked())

  function load (cam) {
    current = cam
    playing = false
    again = fresh
    fresh = true
    doubt = waited = behind = 0
    lost = false
    asked = opened = now()
    player.open(cam.youtube)
  }

  const dark = () => score(current, now(), cells) < MIN_SCORE

  // It will probably not go on by itself. A new player that does not load gets one
  // more try. Once it has loaded it has time: it may be showing an advert.
  const stuck = still => fresh
    ? !again && still > patient(LOAD_LIMIT) && player.state() === undefined
    : doubt && still > (lost ? LOST_LIMIT : patient(RESUME_LIMIT))

  // Waiting longer than a new player takes is no use, and giving up sooner would
  // only do harm on a slow connection. The middle one of the last three, because a
  // single slow one may have been an advert.
  const patient = limit => Math.min(SLOW_LIMIT, Math.max(limit, [...loads].sort((a, b) => a - b)[1]))

  // Is it time for another view? A sunset stays for all of it.
  function due () {
    const golden = phaseAt(current, now()) === 'golden' && state.phase === 'golden'
    return dark() || now() - state.since >= (golden ? 2 * DWELL : DWELL)
  }

  function choose () {
    if (!visible || !online) return
    const options = ranked().filter(([s, c]) => s >= MIN_SCORE && c !== current)
    // A little chance keeps the days from repeating.
    let [best] = options
      .map(([s, c]) => [s * (0.85 + 0.3 * random()), c])
      .sort((a, b) => b[0] - a[0])
    if (failed.length === STREAK - 1) {
      // One last try before resting: the camera that worked most recently.
      const lastShown = ([, c]) => state.shown[c.id] || 0
      const [proven] = ranked()
        .filter(o => lastShown(o) && score(o[1], now(), cells) >= MIN_SCORE)   // repeats are fine here
        .sort((a, b) => lastShown(b) - lastShown(a))
      best = proven || best
    }
    if (best) load(best[1])
    else if (current && playing) state.since = now()   // nothing better: stay put
    else if (!current) resting = now() + RETRY_WAIT
  }

  // It does not go on: open it again, or the next one if it has had its time.
  function reopen () {
    const before = current
    if (due()) choose()
    if (current === before) load(current)
  }

  // Another view, if it is time. Only while this one moves: a new player stands
  // still at first, for most of a short look.
  function turn () {
    unlit = dark() ? unlit + 1 : 0
    if (unlit >= DARK_CHECKS || (due() && now() - back >= LONG_LOOK)) { unlit = 0; choose(); report() }
  }

  function fail (why) {
    if (!current) return
    player.close()                                 // never leave YouTube's error on the desktop
    playing = false
    if (lost) {                                    // maybe only for lack of a connection: once more
      fresh = true
      if (online && visible) load(current)
      return report()
    }
    const id = current.id
    const n = state.fails[id] = (state.fails[id] || 0) + 1
    const wait = Math.min(COOLDOWN_MAX, COOLDOWN * 2 ** (n - 1))
    state.cooldown[id] = now() + wait
    log(`SKIP: ${id}: ${why}; resting it for ${wait / 60e3} min`)
    failed.push(id)
    current = null
    if (failed.length >= STREAK) {
      // Our connection is down, or YouTube is refusing this address ("confirm
      // you're not a bot"). Trying every camera would not help either.
      for (const f of failed) { state.fails[f]--; state.cooldown[f] = now() + COOLDOWN }
      failed = []
      resting = now() + retryWait
      log(`WARN: ${STREAK} cameras failed in a row; trying again in ${retryWait / 60e3} min`)
      retryWait = Math.min(RETRY_WAIT_MAX, retryWait * 2)
    } else choose()
    report()
  }

  return {
    // Call this every few seconds, and also `soon` after a picture may have stopped.
    tick (soon = false) {
      if (!visible || !online || now() < resting) return
      if (!current) {
        const last = ranked().map(o => o[1]).find(c => c.id === state.current)
        const carryOn = starting && last && now() - state.since < DWELL   // after a restart
        starting = false
        return carryOn ? load(last) : choose()
      }
      // YouTube's messages can get lost, so look for ourselves as well.
      const code = player.state()
      const video = player.video() || {}
      if (code === 1 && !playing) return this.onState(code, video)
      if (code === 1) {
        asked = now()
        waited = 0
        returning = false
        if (doubt && !soon && !--doubt) lost = false
      } else if (video.errorCode) return fail(`YouTube error ${video.errorCode}`)
      // During an advert it keeps saying "not started" (-1) or "buffering" (3).
      const patience = code !== -1 && code !== 3 ? SILENT_LIMIT : waited ? LOOKS_LIMIT : START_LIMIT
      const still = waited + now() - asked
      if (still > patience) return fail('no picture')
      if (stuck(still)) return reopen()
      // Standing still. Not while it buffers: a live stream would start over.
      if (code !== 1 && code !== 3) player.play()
      if (code === 1 && !soon) turn()
    },

    // YouTube's onStateChange. `video` is its getVideoData().
    onState (code, video = {}) {
      if (!current || (video.video_id && video.video_id !== current.youtube)) return
      if (code === 0) return fail('stream ended')
      if (code === 3 || code === -1) {             // buffering: start the clock
        if (playing) { playing = false; asked = now() }
        return
      }
      if (code !== 1) return
      // A finished stream lives on as an ordinary recording. isLive is not in
      // YouTube's documentation, so only a clear "false" counts.
      if (video.isLive === false && video.author) return fail('no longer live')
      const arrived = fresh && (failed.length || state.current !== current.id || !(now() - state.since < 2 * DWELL))
      note('')
      if (fresh && opened >= back) loads = [...loads.slice(1), now() - opened]   // it was in view all the time
      returning = fresh = false
      playing = true
      failed = []
      retryWait = RETRY_WAIT
      delete state.fails[current.id]
      state.shown[current.id] = now()
      if (arrived) {
        Object.assign(state, { current: current.id, since: now(), phase: phaseAt(current, now()), lastKind: current.kind })
        log(`NOW: ${current.name}${video.allowLiveDvr === false ? ' (no rewind)' : ''}`)   // not documented either
      }
      report()
      if (visible) turn()                          // a short look may end before the next check
      else player.pause()
    },

    // YouTube's onError: 100 gone, 101/150 refused, 152/153 player not recognised.
    onError (code) {
      fail(`YouTube error ${code}`)
    },

    // Is there a connection? Also call this when it has changed, and on waking up.
    // Measured on real Macs: without one, a player shows what it has in store. If
    // it has to stop, it does not go on when the connection is back.
    setOnline (v) {
      const was = online
      online = v
      if (v !== was) log(v ? 'ONLINE' : 'OFFLINE')
      if (!v) { lost = true; return }
      if (!was) {
        resting = 0
        retryWait = RETRY_WAIT
        if (!current) this.tick()
        else if (visible && !playing) reopen()
      }
      doubt = 12
      again = false                                // a new player may have come too early
    },

    // YouTube does not allow playing out of sight, and it would waste power.
    setVisible (v) {
      if (v === visible) return
      visible = v
      if (!v) {
        note(', then the desktop was covered again')
        waited = stopped() ? waited + now() - asked : 0
        returning = false
        hiddenAt = now()
        return player.pause()
      }
      asked = back = now()
      if (!current) return this.tick()
      // Always the same player, however late: it goes on at once from where it
      // stopped, or from the live moment if YouTube no longer has that. A new one
      // would stand still for seconds.
      returning = true
      behind += back - hiddenAt
      doubt = 12
      if (online && ((lost && fresh) || stuck(waited))) reopen()   // it had its chance
      else if (behind < LAG_LIMIT) player.play()
      else { behind = 0; player.live() }
    },

    next (nowHidden = hidden) {
      hidden = nowHidden
      resting = 0
      if (current && (!visible || hidden.includes(current.id))) {   // covered: choose later
        player.close()
        current = null
        playing = false
      }
      choose()
      report()
    },
    setAurora (forecast) { cells = auroraCells(forecast) },
    ranked
  }
}

if (typeof module !== 'undefined') {
  module.exports = { sunElevation, lightPhase, auroraCells, auroraChance, score, createWallpaper, MIN_SCORE }
}
