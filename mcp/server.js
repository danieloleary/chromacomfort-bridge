'use strict'

const {McpServer} = require('@modelcontextprotocol/sdk/server/mcp.js')
const {StdioServerTransport} = require('@modelcontextprotocol/sdk/server/stdio.js')
const {z} = require('zod')

const server = new McpServer({name: 'chromacomfort-mcp', version: '1.0.0'})
const demo = process.argv.includes('--demo') ? require('../gui/demo')() : null
const api = (process.env.CHROMA_API || 'http://127.0.0.1:8931').replace(/\/+$/, '')
const palette = require('../daemon/palette.json')
const examples = {
  get_state: ['is the fan on', 'how long has the fan been on'],
  fan: ['turn on the bathroom fan', 'fan off'],
  white_light: ['bathroom light on', 'turn off the light in the bathroom'],
  set_color: ['make the bathroom green', 'night light'],
  set_brightness: ['dim the light to 25 percent', 'make the light brighter at 100 percent'],
  run_fan_for: ['clear the air', 'fan for 30', 'fan for an hour', 'I pooped', 'Grandpa pooped', 'someone pooped in the guest bath'],
  run_color_for: ['set the bathroom light to blue for 20 minutes', 'run sea foam for five minutes'],
  timer: ['turn everything off in 20 minutes', 'cancel the off timer'],
  all_off: ['reset the bath', 'all off'],
  set_max_run: ['limit the fan to one hour', 'set the light limit to 120 minutes']
}
const minutes = z.number().int().min(1).max(10080).describe('Duration in whole minutes')
const limit = z.number().int().min(0).max(10080).optional().describe('Continuous minutes before auto-off. Zero disables this limit.')
const brightness = z.number().int().min(1).max(100).describe('Brightness percentage from 1 to 100')
const color = {
  color: z.string().optional().describe('Color name such as green, sea foam or warm white. Use either color or rgb.'),
  rgb: z.array(z.number().int().min(0).max(255)).length(3).optional().describe('Red, green and blue bytes, each from 0 to 255.'),
  brightness: brightness.optional().describe('Brightness percentage from 1 to 100. Defaults to 100.')
}
const on = {on: z.boolean().describe('True turns it on. False turns it off.')}

function colorCommand(args) {
  if ((args.color == null) === (args.rgb == null)) throw new Error('Choose one color name or one RGB triplet.')
  const name = args.color?.trim().toLowerCase().replace(/\s+/g, ' ')
  if (name != null && !Object.hasOwn(palette, name)) throw new Error('Choose a color from ' + Object.keys(palette).join(', ') + '.')
  return {type: 'color', rgb: args.rgb ?? palette[name], brightness: args.brightness ?? 100}
}

async function request(path, payload, signal) {
  if (demo) return demo(path, payload)
  const response = await fetch(api + path, {
    method: payload ? 'POST' : 'GET',
    headers: {'Content-Type': 'application/json', ...(process.env.CHROMA_TOKEN && {Authorization: 'Bearer ' + process.env.CHROMA_TOKEN})},
    body: payload ? JSON.stringify(payload) : undefined,
    redirect: 'error',
    signal
  })
  const data = await response.json()
  if (!response.ok || data.error) throw new Error(data.error || 'Check ChromaComfort Bridge and retry.')
  if (!data.reached || data.busy || data.problem || typeof data.fan !== 'boolean' || typeof data.white !== 'boolean' || !data.updated_at)
    throw new Error('Waiting for verified fan status. Check wall power, close the phone app and retry.')
  return {...data, colorSource: 'Last commanded only. The fan does not report RGB.'}
}

let pending = Promise.resolve()
function tool(name, description, inputSchema, operation) {
  server.registerTool('chroma_' + name, {
    description: 'Experimental. ' + description + ' Color is last-commanded only. The fan cannot report RGB. Examples include “' + examples[name].join('” and “') + '”.',
    inputSchema,
    annotations: {readOnlyHint: name === 'get_state', destructiveHint: ['set_color', 'run_color_for'].includes(name), openWorldHint: false}
  }, (args, extra) => {
    const signal = AbortSignal.any([extra.signal, AbortSignal.timeout(90000)])
    const result = pending.then(async () => {
      try {
        const state = await operation(args, (path, body) => request(path, body, signal))
        return {content: [{type: 'text', text: JSON.stringify(state)}], structuredContent: state}
      } catch (err) {
        const text = signal.aborted ? 'ChromaComfort Bridge timed out. Check the current state before retrying.' :
          err.message === 'fetch failed' ? 'Check that ChromaComfort Bridge is running and retry.' : err.message
        return {isError: true, content: [{type: 'text', text}]}
      }
    })
    pending = result
    return result
  })
}

tool('get_state', 'Is the bathroom fan running? Read the last verified fan and light state, brightness, saved color, timer, Bluetooth and continuous run limits. Check updated_at for the reading time.', {},
  (_, call) => call('/cmd', {type: 'read'}))
tool('fan', 'Turn the bathroom exhaust fan on or off. Use this for ventilation without a timer.', on,
  (args, call) => call('/cmd', {type: 'fan', on: args.on}))
tool('white_light', 'Turn the bathroom white light on or off. Use this for ordinary white lighting.', on,
  (args, call) => call('/cmd', {type: 'white', on: args.on}))
const names = Object.keys(palette).join(', ')
tool('set_color', 'Set the bathroom light to a named color or RGB triplet, optionally dimmed. Overwrites Favorite 1. For night light use RGB [255, 180, 90] at 25%. Names include ' + names + '.', color,
  (args, call) => call('/cmd', colorCommand(args)))
tool('set_brightness', 'Dim or brighten the active light without choosing a new color. Turn a light on first.', {value: brightness},
  (args, call) => call('/cmd', {type: 'brightness', value: args.value}))
async function timed(call, command, minutes) {
  await call('/cmd', command)
  return call('/cmd', {type: 'timer', minutes, target: 'all'})
}
tool('run_fan_for', 'Run the bathroom fan for a set number of minutes. Use 30 minutes for “clear the air” or when someone says they pooped. The shared timer turns off the fan and all lights at expiry. Auto-off limits can stop a load sooner.', {minutes},
  (args, call) => timed(call, {type: 'fan', on: true}, args.minutes))
tool('run_color_for', 'Overwrite Favorite 1 with a color for a number of minutes, then turn off all lights and the fan. Choose an RGB triplet or one of ' + names + '.', {...color, minutes},
  (args, call) => timed(call, colorCommand(args), args.minutes))
tool('timer', 'Set or replace the shared off timer for the fan and lights. Use zero minutes to cancel it. This does not start a load.', {
  minutes: z.number().int().min(0).max(10080).describe('Whole minutes until all off. Zero cancels the timer.'),
  target: z.literal('all').describe('Turn off both fan and lights at expiry.')
}, (args, call) => call('/cmd', {type: 'timer', ...args}))
tool('all_off', 'Turn off the exhaust fan and every light mode, verify that both are off and clear the timer.', {},
  (_, call) => call('/cmd', {type: 'alloff'}))
tool('set_max_run', 'Set persistent auto-off limits for continuous fan and light use. Set one limit to zero to disable it or set enabled false to pause both limits.', {
  fan_minutes: limit, light_minutes: limit, enabled: z.boolean().optional().describe('Enable or pause both auto-off limits.')
}, (args, call) => call('/settings', {
  maxRunFanMinutes: args.fan_minutes, maxRunLightMinutes: args.light_minutes, maxRunEnabled: args.enabled
}))

server.connect(new StdioServerTransport()).catch(err => {
  console.error(err.message)
  process.exitCode = 1
})
