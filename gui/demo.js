'use strict'

// This function is embedded in the standalone HTML and used by the stdio server.
function simulatedFan(phraseBook) {
  let fan = false, white = false, favorite = false, sweep = false, brightness = 0
  let color = null, slot = null, saved = 0, deadline = 0, fanSince = 0, lightSince = 0
  let notice = true, selfTest = null, busyUntil = 0, updated = Date.now()
  const limits = {maxRunFanMinutes: 60, maxRunLightMinutes: 120, maxRunEnabled: true, colorSaveMinIntervalSeconds: 5}
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const iso = value => new Date(value).toISOString()
  const lit = () => white || favorite || sweep

  function state() {
    const now = Date.now()
    const elapsed = time => time ? Math.round((now - time) / 600) / 100 : 0
    if (deadline && deadline <= now) {
      fan = white = favorite = sweep = false
      deadline = 0
    }
    if (limits.maxRunEnabled) {
      if (limits.maxRunFanMinutes && elapsed(fanSince) >= limits.maxRunFanMinutes) fan = false
      if (limits.maxRunLightMinutes && elapsed(lightSince) >= limits.maxRunLightMinutes)
        white = favorite = sweep = false
    }
    fanSince = fan ? fanSince || now : 0
    lightSince = lit() ? lightSince || now : 0
    const busy = busyUntil > now
    return {
      demo: true, fan: busy ? null : fan, white: busy ? null : white, favorite: busy ? null : favorite,
      rgb_on: busy ? null : sweep, sweep: busy ? null : sweep, brightness: busy ? null : lit() ? brightness : 0,
      last_color_rgb: busy ? null : color, colorSource: 'Last commanded only. The fan does not report RGB.',
      updated_at: busy ? null : iso(updated), timer_until: deadline ? iso(deadline) : null,
      connected: false, reached: !busy, busy, unreachable: false, problem: busy ? 'Fan busy. Waiting for the wall control.' : null,
      bluetooth: {state: 'allowedAlways', powered: true}, signal: -52, homebridge: false,
      favoriteNotice: notice, selfTest,
      maxrun: {fan_limit_min: limits.maxRunFanMinutes, light_limit_min: limits.maxRunLightMinutes,
        fan_on_min: elapsed(fanSince), light_on_min: elapsed(lightSince), enabled: limits.maxRunEnabled}
    }
  }
  async function call(path, body = {}) {
    if (path === '/phrase') {
      const row = phraseBook.resolve(body.text)
      if (row.error) throw Error(row.error + ' ' + row.suggestions.join(', '))
      for (const command of row.commands) await call('/cmd', command)
      const result = state()
      return {action: phraseBook.answer(row, result), state: result}
    }
    if (path === '/state') return state()
    if (path === '/discover') return [{name: 'Chroma-Comfort', id: 'demo', rssi: -52, compatible: true, selected: true}]
    if (path === '/busy') { busyUntil = Date.now() + 3000; return state() }
    if (path === '/restart') { color = null; return state() }
    if (path === '/notice') { notice = false; return state() }
    if (path === '/answer') { selfTest = body.green; return state() }
    if (path === '/settings') {
      for (const [k, v] of Object.entries(body)) if (v !== undefined) limits[k] = v
      return state()
    }
    if (path === '/test') {
      if (fan) throw Error('Turn off the fan before testing.')
      await wait(800)
      return {...state(), checks: {link: true, status: true, write: true}}
    }
    if (path !== '/cmd') throw Error('This action requires the Mac bridge.')
    await wait(Math.max(350, busyUntil - Date.now()))
    if (body.type === 'color') {
      await wait(Math.max(0, saved + limits.colorSaveMinIntervalSeconds * 1000 - Date.now()))
      slot = body.rgb.slice()
      saved = Date.now()
      color = slot.slice()
      brightness = body.brightness
      favorite = true
      white = sweep = false
    } else if (body.type === 'fan') fan = body.on
    else if (body.type === 'backwhite' || body.type === 'white') {
      white = body.type === 'backwhite' || body.on
      if (white) { favorite = sweep = false; brightness = 100 }
    } else if (body.type === 'brightness') {
      if (!lit() || (!white && !color)) throw Error('Choose a light first.')
      brightness = body.value
    } else if (body.type === 'sweep') {
      if (body.on) throw Error('Party mode is not yet working. The light did not confirm the change.')
      sweep = false
      favorite = white = false
      brightness = 100
    } else if (body.type === 'coloroff') favorite = sweep = false
    else if (body.type === 'alloff') { fan = white = favorite = sweep = false; deadline = 0 }
    else if (body.type === 'timer') deadline = body.minutes ? Date.now() + body.minutes * 60000 : 0
    else if (body.type !== 'read') throw Error('Choose a supported command.')
    updated = Date.now()
    return state()
  }
  return call
}

if (typeof module !== 'undefined') module.exports = simulatedFan
