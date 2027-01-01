'use strict'

const {InputError, lights, validate} = require('./protocol')
const palette = require('./palette.json')

const fan = on => ({type: 'fan', on})
const white = on => ({type: 'white', on})
const timed = minutes => [fan(true), {type: 'timer', target: 'all', minutes}]
const color = (rgb, brightness = 100) => ({type: 'color', rgb, brightness})
const minutesText = n => n + (n === 1 ? ' minute' : ' minutes')
const onOff = on => on ? 'on' : 'off'

const table = []
function add(phrases, action, ...commands) {
  for (const phrase of phrases) table.push({phrase, action, commands})
}

add(['I pooped', 'Grandpa pooped', 'someone pooped in the guest bath',
  'it stinks in the guest bathroom', 'clear the air'], 'Run the fan for 30 minutes', ...timed(30))
add(['turn on the guest bathroom fan', 'turn the bathroom fan on', 'fan on'],
  'Turn on the fan', fan(true))
add(['turn off the guest bathroom fan', 'turn the bathroom fan off', 'fan off'],
  'Turn off the fan', fan(false))
add(['run the fan for 20 minutes', 'fan for 20'], 'Run the fan for 20 minutes', ...timed(20))
add(['fan for an hour'], 'Run the fan for 60 minutes', ...timed(60))
add(['turn on the guest bathroom light', 'bathroom light on'], 'Turn on the white light', white(true))
add(['turn off the guest bathroom lights', 'turn off the light in the bathroom', 'bathroom light off'],
  'Turn off the white light', white(false))
add(['turn the guest bath light red'], 'Set the light to red', color(palette.red))
add(['make the bathroom green'], 'Set the light to green', color(palette.green))
add(['set the guest bathroom light to blue'], 'Set the light to blue', color(palette.blue))
add(['party mode', 'start the colors'], 'Start the color sweep', {type: 'sweep', on: true})
add(['stop the colors'], 'Stop the color sweep', {type: 'sweep', on: false})
add(['back to white'], 'Switch to white light', {type: 'backwhite'})
add(['shower mode'], 'Turn on the fan and set the white light to 100%', fan(true), {type: 'backwhite'})
add(['night light'], 'Set the night light to warm white at 25%', color([255, 180, 90], 25))
add(['turn off everything in the guest bathroom', 'reset the guest bath', 'all off'],
  'Turn everything off and clear the timer', {type: 'alloff'})
add(['is the fan on'], 'Check the fan', {type: 'read'})
add(['is anything on in the guest bathroom'], 'Check the fan and lights', {type: 'read'})
add(['how long has the fan been on'], 'Check the fan run time', {type: 'read'})

function normalize(text) {
  return text.toLowerCase()
    .replace(/[,!?]+|\.(?=\s|$)/g, ' ')
    .replace(/\b(?:hey\s+siri|please|um+|uh+|er+|thanks|thank\s+you)\b/g, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/^(?:can|could|would|will) you /, '')
    .replace(/\b(?:(?:guest|kids['’]?) )?bath(?:room)?\b/g, 'bathroom')
}

const units = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const numbers = new Map(units.map((word, n) => [word, n]))
for (const [index, word] of tens.entries()) {
  const value = (index + 2) * 10
  numbers.set(word, value)
  for (let i = 1; i < 10; i++) numbers.set(word + ' ' + units[i], value + i)
}

function underThousand(words) {
  const match = /^(one|two|three|four|five|six|seven|eight|nine|a) hundred(?: (?:and )?(.+))?$/.exec(words)
  if (!match) return numbers.get(words)
  const hundreds = match[1] === 'a' ? 1 : numbers.get(match[1])
  return hundreds * 100 + (match[2] ? numbers.get(match[2]) : 0)
}

function number(text) {
  if (/^\d+$/.test(text)) return Number(text)
  const words = text.replace(/-/g, ' ')
  const match = /^(a|one|two|three|four|five|six|seven|eight|nine|ten) thousand(?: (?:and )?(.+))?$/.exec(words)
  if (!match) return underThousand(words)
  const thousands = match[1] === 'a' ? 1 : numbers.get(match[1])
  return thousands * 1000 + (match[2] ? underThousand(match[2]) : 0)
}

const byText = new Map(table.map(row => [normalize(row.phrase), row]))
const defaults = ['clear the air', 'fan on', 'fan off', 'shower mode', 'night light', 'all off']

function phrases(usage = {}) {
  return table.map(({phrase, action}) => ({phrase, action, uses: usage[phrase] ?? 0}))
    .sort((a, b) => b.uses - a.uses || Number(defaults.includes(b.phrase)) - Number(defaults.includes(a.phrase)))
}

// Only exact matches can issue commands. Edit distance is for suggestions.
function distance(a, b) {
  let previous = Array.from({length: b.length + 1}, (_, i) => i)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++) {
      next.push(Math.min(next[j] + 1, previous[j + 1] + 1, previous[j] + Number(a[i] !== b[j])))
    }
    previous = next
  }
  return previous[b.length]
}

function resolve(text) {
  if (typeof text !== 'string' || text.length > 512) throw new InputError('Send a phrase of up to 512 characters.')
  const input = normalize(text)
  let row = byText.get(input)
  const duration = /^(run the fan|fan) for (.+)$/.exec(input)
  if (!row && duration) {
    const hours = /^(.+) hours?$/.exec(duration[2])
    const n = hours ? (hours[1] === 'an' ? 1 : number(hours[1])) * 60 :
      number(duration[2].replace(/ min(?:ute)?s?$/, ''))
    if (n >= 1 && n <= 10080) {
      const example = duration[1] === 'fan' ? 'fan for 20' : 'run the fan for 20 minutes'
      row = {phrase: example, action: 'Run the fan for ' + minutesText(n), commands: timed(n)}
    }
  }
  const match = /^(turn the bathroom light|make the bathroom|set the bathroom light to) (.+)$/.exec(input)
  if (!row && match && Object.hasOwn(palette, match[2])) {
    const example = {'turn the bathroom light': 'turn the guest bath light red',
      'make the bathroom': 'make the bathroom green', 'set the bathroom light to': 'set the guest bathroom light to blue'}
    row = {phrase: example[match[1]], action: 'Set the light to ' + match[2], commands: [color(palette[match[2]])]}
  }
  if (row) return {...row, commands: row.commands.map(validate)}
  const suggestions = table.map(({phrase}) => ({phrase, score: distance(input, normalize(phrase))}))
    .sort((a, b) => a.score - b.score).slice(0, 3).map(item => item.phrase)
  return {error: 'I didn’t understand that. Try one of these phrases.', suggestions}
}

function answer(row, state) {
  if (row.commands[0].type !== 'read') {
    const past = {Run: 'Started', Turn: 'Turned', Set: 'Set', Start: 'Started', Stop: 'Stopped', Switch: 'Switched'}
    return row.action.replace(/^\w+/, verb => past[verb]).replace('and clear the timer', 'and cleared the timer') + '.'
  }
  if (row.phrase === 'is the fan on') return 'The fan is ' + onOff(state.fan) + '.'
  if (row.phrase === 'is anything on in the guest bathroom') {
    return 'The fan is ' + onOff(state.fan) + ' and the light is ' + onOff(lights(state)) + '.'
  }
  if (!state.fan) return 'The fan is off.'
  const seconds = Math.round(state.maxrun.fan_on_min * 60)
  const rest = seconds % 60
  const secondsText = rest + (rest === 1 ? ' second' : ' seconds')
  const duration = seconds < 60 ? secondsText : minutesText(Math.floor(seconds / 60)) + (rest ? ' and ' + secondsText : '')
  return 'The fan has been on for ' + duration + '.'
}

module.exports = {phrases, resolve, answer, palette}
