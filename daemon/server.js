'use strict'

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const {homedir} = require('node:os')
const {randomBytes, timingSafeEqual} = require('node:crypto')
const {Controller, settingsPatch} = require('./controller')
const {InputError, validate} = require('./protocol')
const {phrases, resolve, answer} = require('./phrases')
const radio = require('./radio')

const root = path.join(homedir(), 'Library/Application Support/ChromaComfort Bridge')
fs.mkdirSync(root, {recursive: true, mode: 0o700})
const controller = new Controller(root, radio)
const keyFile = path.join(root, 'lan.key')
const lan = fs.existsSync(keyFile)
const key = lan ? fs.readFileSync(keyFile, 'utf8') : ''
if (lan && !/^[a-f0-9]{64}$/.test(key)) throw new Error('Check the LAN key in Settings.')

function respond(res, status, body, type = 'application/json') {
  if (res.destroyed) return
  res.writeHead(status, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Chroma-Client',
    'Access-Control-Allow-Private-Network': 'true', 'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY'
  })
  res.end(type === 'application/json' ? JSON.stringify(body) : body)
}

async function body(req) {
  const length = Number(req.headers['content-length'])
  if (!Number.isInteger(length) || length < 1 || length > 8192 ||
      req.headers['content-type']?.split(';')[0].toLowerCase() !== 'application/json')
    throw new InputError('Send up to 8192 bytes of JSON with Content-Length.')
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  try { return JSON.parse(Buffer.concat(chunks).toString()) }
  catch { throw new InputError('Check the JSON and retry.') }
}

function authorized(req) {
  const value = Buffer.from(req.headers.authorization || '')
  const expected = Buffer.from('Bearer ' + key)
  return lan && value.length === expected.length && timingSafeEqual(value, expected)
}

async function handle(req, res) {
  const {host, origin} = req.headers
  const local = req.socket.remoteAddress === '127.0.0.1' && /^(127\.0\.0\.1|localhost):8931$/i.test(host)
  const owner = local && (!origin || origin === 'http://' + host)
  if (req.method === 'OPTIONS') return respond(res, 204, '')
  if (req.method === 'GET' && req.url === '/')
    return respond(res, 200, await fs.promises.readFile(path.join(__dirname, '../gui/index.html')), 'text/html; charset=utf-8')
  if (req.method === 'GET' && req.url === '/icon.png')
    return respond(res, 200, await fs.promises.readFile(path.join(__dirname, '../assets/icon.png')), 'image/png')
  if (!owner && !authorized(req)) return respond(res, 401, {error: 'Use the bearer token from the Mac.'})

  if (req.method === 'GET') {
    if (req.url === '/lan' && owner) return respond(res, 200, {enabled: lan, token: key})
    if (req.url === '/phrases') return respond(res, 200, phrases(controller.state.phraseUsage))
    const fresh = req.url === '/state?fresh=1' && req.socket.remoteAddress === '127.0.0.1'
    if (req.url === '/state' || fresh) {
      if (req.headers['x-chroma-client'] === 'homebridge') controller.homebridgeSeen = Date.now()
      // Keep polling cheap. A requested fresh read goes through the same
      // queue as a command.
      const state = fresh ? await controller.submit({type: 'read'}) : null
      await controller.btstate()
      if (!state) return respond(res, 200, controller.snapshot())
      const {bluetooth, connected, radioPhase, busy} = controller
      return respond(res, 200, {...state, bluetooth, connected, radioPhase, busy})
    }
    if (req.url === '/discover') return respond(res, 200, await controller.submit({type: 'discover'}))
  }
  if (req.method === 'POST') {
    const data = await body(req)
    if (req.url === '/lan' && owner) {
      if (typeof data?.enabled !== 'boolean') throw new InputError('Choose whether to allow local network access.')
      if (data.enabled && !lan) fs.writeFileSync(keyFile, randomBytes(32).toString('hex'), {mode: 0o600, flag: 'wx'})
      if (!data.enabled && lan) fs.unlinkSync(keyFile)
      respond(res, 200, {enabled: data.enabled})
      if (data.enabled !== lan) server.close(() => process.exit(0))
      return
    }
    if (req.url === '/authorize' && owner) return respond(res, 200, await radio({op: 'authorize'}))
    if (req.url === '/phrase') {
      const row = resolve(data?.text)
      if (row.error) return respond(res, 400, row)
      const [command, ...following] = row.commands
      const state = await controller.submit(command, {phrase: row.phrase, following})
      return respond(res, 200, {action: answer(row, state), state})
    }
    if (req.url === '/settings')
      return respond(res, 200, await controller.submit({type: 'settings', patch: settingsPatch(data)}))
    if (req.url === '/cmd') return respond(res, 200, await controller.submit(validate(data)))
    if (req.url === '/select' && owner && typeof data?.id === 'string')
      return respond(res, 200, await controller.submit({type: 'select', id: data.id}))
    if (req.url === '/test' && owner) return respond(res, 200, await controller.submit({type: 'test'}))
    if (req.url === '/notice') return respond(res, 200, await controller.submit({type: 'notice'}))
    if (req.url === '/answer' && typeof data?.green === 'boolean')
      return respond(res, 200, await controller.submit({type: 'answer', green: data.green}))
  }
  respond(res, 404, {error: 'Open / for the fan controls.'})
}

const server = http.createServer({requestTimeout: 10000, headersTimeout: 5000}, (req, res) => {
  handle(req, res).catch(err => {
    const message = err.code ? 'Check the controller files and retry.' : err.message
    respond(res, err instanceof InputError ? 400 : 503, {error: message, state: controller.snapshot()})
  })
})
server.listen(8931, lan ? '0.0.0.0' : '127.0.0.1')
setInterval(() => controller.tick(), 500)
