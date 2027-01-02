'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {setTimeout: delay} = require('node:timers/promises')
const {flags, lights, integer, steps, InputError} = require('./protocol')

const defaults = {maxRunFanMinutes: 60, maxRunLightMinutes: 120, maxRunEnabled: true, colorSaveMinIntervalSeconds: 5}
const iso = t => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')

// Only these send-stage responses prove that the radio never wrote a frame.
// A disconnect, a missing reply or a timeout while waiting can follow a save.
const preWrite = [
  'Radio busy.', 'Fan not found.', 'Bluetooth unavailable or recovering.',
  'Bluetooth connecting timed out.', 'Bluetooth services timed out.',
  'Bluetooth characteristics timed out.', 'Bluetooth subscribing timed out.',
  'Fan service missing.', 'Fan channels unavailable.', 'Subscription failed.'
]
const beforeWrite = error => preWrite.some(prefix => error.message.startsWith(prefix))

function describeFailure(message) {
  if (message.startsWith('Fan disconnected.')) return 'The Bluetooth link dropped. Check wall power and read the fan state.'
  if (message.startsWith('Fan not found.')) return 'Fan not found. Check the wall switch and Bluetooth range.'
  if (message.startsWith('Subscription failed.')) return 'Bluetooth notifications could not start. Retry shortly.'
  return message.replace(/\. Close the phone app and retry\.$/, '. Check Bluetooth range and retry.')
}

class SweepError extends Error {}

function settingsPatch(data) {
  const keys = Object.keys(data ?? {})
  if (!keys.length || keys.some(k => !(Object.hasOwn(defaults, k))))
    throw new InputError('Send fan minutes, light minutes, the auto-off switch or the color save interval.')
  for (const key of keys) {
    if (key === 'colorSaveMinIntervalSeconds') {
      if (!integer(data[key], 5, 86400)) throw new InputError('Use 5 to 86400 seconds between color saves.')
      continue
    }
    if (key === 'maxRunEnabled' ? typeof data[key] !== 'boolean' : !integer(data[key], 0, 10080))
      throw new InputError('Use whole minutes from 0 to 10080 and true or false for auto-off.')
  }
  return data
}

function save(file, data) {
  const temp = file + '.new'
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', {mode: 0o600})
  fs.renameSync(temp, file)
}

class Controller {
  constructor(folder, radio) {
    this.radio = radio
    this.folder = folder
    this.stateFile = path.join(folder, 'state.json')
    this.settingsFile = path.join(folder, 'settings.json')
    this.settings = fs.existsSync(this.settingsFile) ? JSON.parse(fs.readFileSync(this.settingsFile)) : {}
    const limits = {}
    for (const k of Object.keys(defaults)) limits[k] = this.settings[k] ?? defaults[k]
    Object.assign(this.settings, settingsPatch(limits))
    save(this.settingsFile, this.settings)
    this.state = fs.existsSync(this.stateFile) ? JSON.parse(fs.readFileSync(this.stateFile)) : {}
    this.state.timer_until ??= null
    this.state.last_color_rgb = null
    // A restart during a save must also honor the cooldown.
    this.lastSave = performance.now() - Math.max(0, Date.now() - (this.state.lastColorSaveAt ?? 0))
    this.colorWake = null
    this.state.fanSince ??= null
    this.state.lightSince ??= null
    this.reached = false
    this.busy = false
    this.signal = null
    this.homebridgeSeen = 0
    this.fresh = false
    this.nextSession = 0
    this.nextRead = 0
    this.nextSafety = 0
    this.readDelay = 5000
    this.queue = []
    this.active = false
    this.bluetooth = {state: 'unknown', powered: false}
    this.lastError = null
  }

  log(message) {
    const file = path.join(this.folder, 'brain.log')
    try {
      if (fs.statSync(file, {throwIfNoEntry: false})?.size > 1000000) fs.renameSync(file, file + '.1')
      fs.appendFileSync(file, iso(Date.now()) + ' ' + message + '\n', {mode: 0o600})
    } catch { /* A log failure must never block an off command. */ }
  }

  snapshot() {
    const s = this.state
    const elapsed = since => since ? Math.max(0, Math.floor((Date.now() - since) / 600) / 100) : 0
    return {
      ...flags(this.fresh ? s.mask : null),
      brightness: this.fresh ? s.brightness : null,
      last_color_rgb: this.fresh ? s.last_color_rgb : null,
      updated_at: this.fresh ? s.updated_at : null,
      timer_until: s.timer_until,
      connected: this.connected ?? false,
      radioPhase: this.radioPhase ?? null,
      bluetooth: this.bluetooth,
      reached: this.reached,
      problem: this.lastError,
      busy: this.busy,
      unreachable: !this.reached && !this.busy,
      signal: this.signal,
      homebridge: Date.now() - this.homebridgeSeen < 45000,
      favoriteNotice: !this.state.favoriteNotice,
      colorSource: 'Last commanded only. The fan does not report RGB.',
      selfTest: this.state.selfTest ?? null,
      maxrun: {
        fan_limit_min: this.settings.maxRunFanMinutes, light_limit_min: this.settings.maxRunLightMinutes,
        fan_on_min: elapsed(s.fanSince), light_on_min: elapsed(s.lightSince),
        enabled: this.settings.maxRunEnabled
      }
    }
  }

  async btstate() {
    try {
      const reply = await this.radio({op: 'btstate', details: true})
      this.connected = reply.connected === true
      this.radioPhase = reply.phase ?? null
      this.busy = !!this.radioPhase && this.radioPhase !== 'idle'
      this.bluetooth = {state: reply.authorization, powered: reply.powered}
    } catch (error) {
      if (this.bluetooth.state !== 'unavailable') this.log('RADIO_UNAVAILABLE ' + error.message)
      this.bluetooth = {state: 'unavailable', powered: false}
      this.connected = false
      this.radioPhase = null
      this.busy = false
    }
  }

  async session(request) {
    // The radio replies after local teardown. Give the peripheral time to
    // advertise again, including after an interrupted or timed-out request.
    const wait = this.nextSession - performance.now()
    if (wait > 0) await delay(Math.ceil(wait))
    try {
      return await this.radio(request)
    } catch (err) {
      if (err.message.startsWith('Radio busy.') && this.radio.recoverOrphan) {
        try {
          if (await this.radio.recoverOrphan()) this.log('RADIO_RESET orphaned session')
        } catch (error) {
          this.log('RADIO_RESET_FAILED ' + error.message)
        }
      }
      throw err
    } finally {
      this.nextSession = performance.now() + 2000
      // A transport error is not evidence of an ongoing radio transaction.
      this.busy = false
      this.connected = false
      this.radioPhase = null
    }
  }

  observe(reply) {
    if (!integer(reply?.mask, 0, 255) || !integer(reply.brightness, 0, 255) ||
        !/^[0-9a-f]{22}$/i.test(reply.tail)) throw new Error('Invalid status. Reconnect and retry.')
    const now = Date.now()
    const s = this.state
    // A successful new transaction proves that a pre-crash burst has drained.
    if (s.colorSavePending) this.finishColorSave()
    const current = flags(reply.mask)
    s.fanSince = current.fan ? Math.min(now, s.fanSince ?? now) : null
    s.lightSince = lights(current) ? Math.min(now, s.lightSince ?? now) : null
    s.mask = reply.mask
    s.brightness = reply.brightness
    s.updated_at = iso(now)
    this.reached = this.fresh = true
    this.busy = false
    this.lastError = null
    this.readDelay = 5000
    this.nextRead = now + 60000
    save(this.stateFile, s)
    return {...current, brightness: s.brightness}
  }

  async run(c) {
    const previousColor = this.state.last_color_rgb
    const off = ['alloff', 'lightoff', 'coloroff'].includes(c.type)
    const switchCommand = off || ['fan', 'white', 'sweep', 'backwhite'].includes(c.type)
    // A scan and connect can take 22 seconds before the first write.
    const foreground = !c.background && (switchCommand || c.type === 'read')
    const end = performance.now() + (foreground ? 60000 : 30000)
    // A matching snapshot only prompts a fresh check. It cannot confirm a command.
    let checkFirst = ['fan', 'white', 'sweep'].includes(c.type) && this.snapshot()[c.type] === c.on
    let backoff = 500
    let lastFailure
    for (let attempt = 1; ; attempt++) {
      if (lastFailure) this.log('RETRY ' + c.type + ' ' + attempt + ' ' + lastFailure)
      let sending = false
      try {
        if (c.type === 'read' || c.type === 'brightness' || checkFirst ||
            (c.type === 'sweep' && c.on && !this.fresh))
          this.observe(await this.session({op: 'status'}))
        const current = this.snapshot()
        const list = steps(c, current)
        const confirmed = checkFirst && list[0].verify(current)
        checkFirst = false
        if (list.length && !off && !confirmed) {
          const request = {op: 'send', frames: list.map(s => s.bytes)}
          sending = true
          const reply = c.type === 'color' ? await this.saveColor(request) : await this.session(request)
          const readings = reply.statuses ?? [reply]
          if (readings.length !== list.length) throw new Error('Incomplete status. Retry the command.')
          const observed = readings.map(r => this.observe(r))
          if (c.type === 'sweep' && c.on && !observed[0].sweep && observed[0].rgb_on) {
            // A failed start must not leave a previously dark bathroom lit.
            if (current.updated_at && !lights(current)) await this.run({type: 'sweep', on: false})
            throw new SweepError('The light reported RGB mode with the sweep flag off.')
          }
          if (!list.every((step, i) => step.verify(observed[i])))
            throw new Error('The fan did not confirm the requested state. Check the current state and retry.')
          if (c.type === 'color') {
            const frames = readings.map(r => 'mask=' + r.mask + ' brightness=' + r.brightness)
            this.log('VERIFIED color ' + frames.join(' | '))
          }
        }
        if (off && !confirmed) {
          let done = false
          for (const step of list) {
            sending = true
            const value = this.observe(await this.session({op: 'send', frames: [step.bytes]}))
            if (step.verify(value)) { done = true; break }
          }
          if (!done) throw new Error('Still on. Check the wall switch and retry.')
        }
        if (lastFailure) this.log('RECOVERED ' + c.type + ' ' + attempt)
        if (c.type === 'color') this.state.last_color_rgb = c.rgb
        if (c.type === 'alloff') this.state.timer_until = null
        save(this.stateFile, this.state)
        return this.snapshot()
      } catch (err) {
        if (err instanceof InputError) throw err
        const safe = beforeWrite(err)
        // A dropped reply can follow a successful write. Keep checking until
        // a fresh status tells us whether another burst is necessary.
        if (sending && switchCommand && !safe) checkFirst = true
        const message = describeFailure(err.message)
        this.lastError = message
        this.fresh = this.reached = false
        if (c.type === 'color' && safe) this.state.last_color_rgb = previousColor
        const remaining = end - performance.now()
        const setup = /Choose a fan|Bluetooth permission/.test(err.message)
        const unavailable = err.message.startsWith('Bluetooth unavailable')
        const defer = c.background && (unavailable || err.message.startsWith('Radio ') ||
          this.queue.length || this.due())
        const stop = setup || defer || (unavailable && !safe) || err instanceof SweepError ||
          (c.type === 'color' && !safe)
        if (!stop && remaining > 0) {
          await delay(Math.min(backoff, remaining))
          if (performance.now() < end) {
            lastFailure = message
            backoff = Math.min(backoff * 2, 5000)
            continue
          }
        }
        // Release the queue between background probes. Explicit commands and
        // overdue shutoffs can still run immediately during recovery.
        this.nextRead = Date.now() + (c.background ? this.readDelay : 5000)
        if (c.background) this.readDelay = Math.min(this.readDelay * 2, 60000)
        this.log((defer ? 'DEFERRED' : 'FAILED') + ' ' + c.type + ' ' + attempt + ' ' + message)
        throw new Error(message)
      }
    }
  }

  finishColorSave() {
    this.lastSave = performance.now()
    this.state.lastColorSaveAt = Date.now()
    this.state.colorSavePending = false
    save(this.stateFile, this.state)
  }

  async saveColor(request) {
    this.state.last_color_rgb = null
    this.state.colorSavePending = true
    save(this.stateFile, this.state)
    let reply
    try {
      reply = await this.session(request)
    } catch (err) {
      // A lost reply leaves the marker in place until the next verified
      // transaction, including after restart.
      if (beforeWrite(err)) {
        this.state.colorSavePending = false
        save(this.stateFile, this.state)
      }
      throw err
    }
    this.finishColorSave()
    return reply
  }

  async execute(c) {
    if (c.type === 'settings') {
      const updated = {...this.settings, ...settingsPatch(c.patch)}
      save(this.settingsFile, updated)
      this.settings = updated
      this.nextSafety = 0
      return this.snapshot()
    }
    if (c.type === 'timer') {
      const timer_until = c.minutes ? iso(Date.now() + c.minutes * 60000) : null
      save(this.stateFile, {...this.state, timer_until})
      this.state.timer_until = timer_until
      this.nextSafety = 0
      return this.snapshot()
    }
    if (c.type === 'discover') {
      const end = performance.now() + 15000
      let found
      for (;;) {
        try {
          found = await this.session({op: 'discover'})
          break
        } catch (err) {
          if (!/^(Radio busy\.|Bluetooth unavailable or recovering\.)/.test(err.message) ||
              this.due() || performance.now() >= end) throw err
        }
      }
      const matches = found.filter(f => f.compatible)
      this.signal = matches.length === 1 ? matches[0].rssi : null
      return found
    }
    if (c.type === 'select') {
      if (this.state.fanSince || this.state.lightSince || this.state.timer_until)
        throw new InputError('Turn everything off before switching fans.')
      const fan = await this.radio({op: 'select', id: c.id})
      this.signal = fan.rssi
      this.fresh = this.reached = false
      this.state = {timer_until: null, last_color_rgb: null, favoriteNotice: this.state.favoriteNotice,
        lastColorSaveAt: this.state.lastColorSaveAt}
      save(this.stateFile, this.state)
      return this.run({type: 'read'})
    }
    if (c.type === 'notice' || c.type === 'answer') {
      if (c.type === 'notice') this.state.favoriteNotice = true
      else this.state.selfTest = c.green
      save(this.stateFile, this.state)
      return this.snapshot()
    }
    if (c.type === 'test') {
      const before = await this.run({type: 'read'})
      if (before.fan) throw new InputError('Turn off the fan before testing.')
      try { await this.run({type: 'fan', on: true}) }
      finally { await this.run({type: 'fan', on: false}) }
      return {...this.snapshot(), checks: {link: true, status: true, write: true}}
    }
    if (c.type === 'backwhite') {
      const state = this.snapshot()
      if (state.favorite || state.rgb_on || state.sweep) await this.run({type: 'lightoff'})
    }
    return this.run(c)
  }

  submit(command, {phrase, following = []} = {}) {
    const waiting = this.queue.reduce((count, job) => count + job.waiters.length, 0)
    if (waiting >= 16) throw new Error('Controller busy. Retry shortly.')
    return new Promise((resolve, reject) => {
      const last = this.queue.at(-1)
      // Preserve intervening commands. Adjacent colors share the final verified result.
      if (!phrase && command.type === 'color' && last?.command.type === 'color' && !last.phrase) {
        last.command = command
        last.waiters.push({resolve, reject})
        last.settleAt = performance.now() + 200
      } else {
        this.queue.push({command, phrase, following, waiters: [{resolve, reject}], settleAt: performance.now() + 200})
      }
      this.advance()
    })
  }

  due() {
    const now = Date.now()
    if (now < this.nextSafety) return null
    if (this.state.timer_until && now >= Date.parse(this.state.timer_until))
      return {type: 'alloff', reason: 'TIMER_OFF'}
    if (!this.settings.maxRunEnabled) return null
    for (const load of ['fan', 'light']) {
      const minutes = this.settings[load === 'fan' ? 'maxRunFanMinutes' : 'maxRunLightMinutes']
      const since = this.state[load + 'Since']
      if (minutes && since && now - since >= minutes * 60000)
        return {type: load === 'fan' ? 'fan' : 'lightoff', on: false, reason: 'MAXRUN_OFF ' + load}
    }
    return null
  }

  async advance() {
    if (this.active) return
    this.active = true
    try {
      for (;;) {
        const safety = this.due()
        const job = safety ? null : this.queue[0]
        const command = safety ?? job?.command
        if (!command) break
        if (command.type === 'color') {
          if (this.state.colorSavePending) {
            try {
              await this.run({type: 'read'})
            } catch (err) {
              this.queue.shift()
              for (const waiter of job.waiters) waiter.reject(err)
              continue
            }
            continue
          }
          const eligible = Math.max(job.settleAt, this.lastSave + this.settings.colorSaveMinIntervalSeconds * 1000)
          const wait = eligible - performance.now()
          if (wait > 0) {
            // Leave the job in the queue for coalescing and allow the watchdog to preempt it.
            clearTimeout(this.colorWake)
            this.colorWake = setTimeout(() => this.advance(), Math.ceil(wait))
            break
          }
        }
        if (job) this.queue.shift()
        try {
          let result = await this.execute(command)
          // Keep a phrase's timer or second load in the same queue slot.
          for (const next of job?.following ?? []) {
            result = await this.execute(next)
          }
          if (job?.phrase) {
            const usage = this.state.phraseUsage ??= {}
            usage[job.phrase] = (usage[job.phrase] ?? 0) + 1
            save(this.stateFile, this.state)
          }
          if (safety) this.log(safety.reason + ' mask=' + this.state.mask)
          for (const waiter of job?.waiters ?? []) waiter.resolve(result)
        } catch (err) {
          if (safety) {
            this.log(safety.reason + '_FAILED ' + err.message)
            this.nextSafety = Date.now() + 5000
          }
          for (const waiter of job?.waiters ?? []) waiter.reject(err)
        }
      }
    } finally { this.active = false }
  }

  tick() {
    if (this.active) return
    if (this.due() || this.queue.length) this.advance()
    else if (this.bluetooth.powered && Date.now() >= this.nextRead) this.submit({type: 'read', background: true}).catch(() => {})
  }
}

module.exports = {Controller, settingsPatch}
