'use strict'

const net = require('node:net')

function radio(request) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({host: '127.0.0.1', port: 8934})
    const timeout = setTimeout(() => fail('Radio timed out. Check Bluetooth and retry.'),
      request.op === 'btstate' ? 2000 : request.op === 'discover' ? 12000 : 55000)
    let buffer = ''
    function fail(message) {
      clearTimeout(timeout)
      socket.destroy()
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
      resolve(reply)
    })
  })
}

module.exports = radio
