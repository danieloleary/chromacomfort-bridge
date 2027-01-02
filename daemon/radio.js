'use strict'

const net = require('node:net')
const {execFile} = require('node:child_process')
const {promisify} = require('node:util')
const run = promisify(execFile)

function radio(request) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({host: '127.0.0.1', port: 8934})
    const timeout = setTimeout(() => fail('Radio timed out. Check Bluetooth and retry.', true),
      request.op === 'btstate' ? 2000 : request.op === 'discover' ? 12000 : 55000)
    let buffer = ''
    function fail(message, timedOut = false) {
      clearTimeout(timeout)
      // The radio treats FIN as a half-close and keeps working. On a timeout
      // abort the transaction so it can release the peer and cancel Bluetooth.
      if (timedOut && !socket.connecting && !socket.destroyed && socket.resetAndDestroy) {
        socket.resetAndDestroy()
      } else {
        socket.destroy()
      }
      reject(new Error(message))
    }
    socket.setEncoding('utf8')
    socket.once('connect', () => socket.write(JSON.stringify(request) + '\n'))
    socket.on('error', () => fail('Radio unavailable. Check ChromaComfort Bridge and retry.'))
    socket.on('close', () => fail('Radio disconnected. Check ChromaComfort Bridge and retry.'))
    socket.on('data', data => {
      buffer += data
      if (buffer.length > 4096) return fail('Invalid radio reply. Retry the request.')
      if (!buffer.endsWith('\n')) return
      let reply
      try { reply = JSON.parse(buffer) }
      catch { return fail('Invalid radio reply. Retry the request.') }
      if (!reply || reply.error) return fail(reply?.error || 'Empty radio reply. Retry the request.')
      clearTimeout(timeout)
      socket.destroy()
      if (request.op !== 'btstate' || reply.phase === 'idle') blockedPhase = null
      resolve(reply)
    })
  })
}

// Older signed radios can survive a reboot with a phase but no owner.
// A diagnostic socket counts itself. Give normal teardown time to finish,
// then recheck immediately before restarting just this LaunchAgent.
let nextReset = 0
let blockedSince = 0
let blockedPhase
radio.recoverOrphan = async () => {
  if (performance.now() < nextReset) return false
  const diagnostic = () => radio({op: 'btstate', details: true})
  const first = await diagnostic()
  if (!first.powered || !first.phase || first.phase === 'idle' || ![1, 2].includes(first.peers)) {
    blockedPhase = null
    return false
  }
  if (blockedPhase !== first.phase) {
    blockedPhase = first.phase
    blockedSince = performance.now()
  }
  // A client can also disappear without closing its socket. Allow even
  // the maximum multi-frame transaction to finish before intervening.
  if (first.peers !== 1 && performance.now() - blockedSince < 160000) return false
  await new Promise(resolve => setTimeout(resolve, 2250))
  const current = await diagnostic()
  if (!current.powered || current.phase !== first.phase || current.peers !== first.peers ||
      current.sent !== first.sent) return false
  blockedPhase = null
  nextReset = performance.now() + 60000
  const label = 'gui/' + process.getuid() + '/org.chromacomfort.bridge.radio'
  await run('/bin/launchctl', ['kickstart', '-k', label], {timeout: 5000})
  return true
}

module.exports = radio
