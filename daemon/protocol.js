'use strict'

const opcode = {
  fanOn: 1, fanOff: 2, whiteOn: 3, whiteOff: 4, wallOn: 5, wallOff: 6,
  activate: 11, deactivate: 12, save: 13
}

function frame(code, rgb = [0, 0, 0], dim = 0, speed = 0x1e) {
  return Buffer.from([0x3a, 0x11, 5, 0, 0x40, code, ...rgb, dim, speed, 1, 0x18,
    0, 0, 0, 0, 0, 0]).toString('hex')
}

function flags(mask) {
  const bit = n => mask == null ? null : Boolean(mask & n)
  return {fan: bit(128), white: bit(64), rgb_on: bit(32), sweep: bit(16), favorite: bit(8)}
}

function lights(s) {
  return Boolean(s.white || s.rgb_on || s.favorite || s.sweep)
}

class InputError extends Error {}

function integer(n, min, max) {
  return Number.isInteger(n) && n >= min && n <= max
}

function validate(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new InputError('Send a JSON command.')
  switch (c.type) {
    case 'fan':
    case 'white':
    case 'sweep':
      if (typeof c.on !== 'boolean') throw new InputError('Set on to true or false.')
      break
    case 'color':
      if (!Array.isArray(c.rgb) || c.rgb.length !== 3 || !c.rgb.every(x => integer(x, 0, 255)))
        throw new InputError('Choose three RGB values from 0 to 255.')
      if (!integer(c.brightness, 1, 100)) throw new InputError('Choose brightness from 1 to 100.')
      break
    case 'brightness':
      if (!integer(c.value, 1, 100)) throw new InputError('Choose a brightness from 1 to 100.')
      break
    case 'timer':
      if (!integer(c.minutes, 0, 10080) || c.target !== 'all')
        throw new InputError('Use 0 to 10080 minutes and target all.')
      break
    case 'coloroff':
    case 'backwhite':
    case 'read':
    case 'alloff': break
    default: throw new InputError('Choose fan, white, color, sweep, backwhite, brightness, alloff, timer or read.')
  }
  return c
}

function steps(c, state) {
  const step = (bytes, verify) => ({bytes, verify})
  switch (c.type) {
    case 'fan':
      return [step(frame(c.on ? opcode.fanOn : opcode.fanOff), s => s.fan === c.on)]
    case 'white':
      return [step(frame(c.on ? opcode.whiteOn : opcode.whiteOff, undefined, c.on ? 100 : 0),
        s => s.white === c.on)]
    case 'backwhite':
      return [step(frame(opcode.whiteOn, undefined, 100),
        s => s.white && s.brightness === 100 && !s.favorite && !s.rgb_on && !s.sweep)]
    case 'sweep': {
      // The wall control uses a long press to start a sweep. Use the radio's
      // longest supported burst and require the fan's sweep bit on readback.
      const bytes = c.on ? {hex: frame(opcode.wallOn, undefined, 0, 0), repeat: 32} : frame(opcode.wallOff)
      return [step(bytes, s => s.sweep === c.on && (c.on || !s.rgb_on))]
    }
    case 'color':
      return [
        step(frame(opcode.activate, undefined, 100), s => s.favorite),
        step(frame(opcode.save, c.rgb, 100), s => s.favorite),
        step(frame(opcode.activate, c.rgb, c.brightness), s => s.favorite && s.brightness === c.brightness)
      ]
    case 'brightness': {
      if (!lights(state)) throw new InputError('Turn on a light first.')
      if (state.white) return [step(frame(opcode.whiteOn, undefined, c.value),
        s => s.white && s.brightness === c.value)]
      if (!state.last_color_rgb) throw new InputError('Choose a color first.')
      const code = state.favorite ? opcode.activate : opcode.wallOn
      return [step(frame(code, state.last_color_rgb, c.value),
        s => (state.favorite ? s.favorite : s.rgb_on) && s.brightness === c.value)]
    }
    case 'coloroff': {
      const off = s => !s.favorite && !s.rgb_on && !s.sweep
      return [step(frame(opcode.deactivate), off), step(frame(opcode.wallOff), off)]
    }
    case 'alloff':
    case 'lightoff': {
      const all = c.type === 'alloff'
      const off = s => !lights(s) && (!all || !s.fan)
      const list = []
      if (all) list.push(step(frame(opcode.fanOff), off))
      list.push(step(frame(opcode.whiteOff), off), step(frame(opcode.deactivate), off),
        step(frame(opcode.wallOff), off))
      return list
    }
    case 'read': return []
    default: throw new InputError('Choose a supported command.')
  }
}

module.exports = {flags, lights, InputError, integer, steps, validate}
