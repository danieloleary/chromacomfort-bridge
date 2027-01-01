'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {Controller} = require('./controller')
const {steps, flags} = require('./protocol')

async function check() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-'))
  let mask = 128
  const writes = []
  const radio = async ({frames = []}) => {
    const status = () => ({mask, brightness: 100, tail: '0'.repeat(22)})
    if (!frames.length) return status()
    const statuses = frames.map(frame => {
      const bytes = Buffer.from(frame, 'hex')
      assert.equal(bytes.length, 19)
      writes.push(bytes[5])
      if (bytes[5] === 2) mask &= ~128
      if (bytes[5] === 11) mask |= 8
      if (bytes[5] === 12) mask &= ~8
      return status()
    })
    return statuses.length === 1 ? statuses[0] : {statuses}
  }
  try {
    const brain = new Controller(root, radio)
    await brain.submit({type: 'read'})
    assert.equal(brain.snapshot().fan, true)
    const color = rgb => brain.submit({type: 'color', rgb, brightness: 100})
    const [a, b] = await Promise.all([color([1, 2, 3]), color([4, 5, 6])])
    assert.deepEqual(a.last_color_rgb, [4, 5, 6])
    assert.deepEqual(b.last_color_rgb, a.last_color_rgb)
    assert.deepEqual(writes, [11, 13, 11])
    const restarted = new Controller(root, radio)
    await restarted.submit({type: 'read'})
    assert.equal(restarted.snapshot().last_color_rgb, null)
    const timer = await restarted.submit({type: 'timer', target: 'all', minutes: 30})
    const off = await restarted.submit({type: 'coloroff'})
    assert.equal(off.fan, true)
    assert.equal(off.favorite, false)
    assert.equal(off.timer_until, timer.timer_until)
    assert.deepEqual(writes, [11, 13, 11, 12])
    restarted.state.fanSince = Date.now() - 3600001
    assert.equal(restarted.due().type, 'fan')
    await restarted.advance()
    assert.equal(restarted.snapshot().fan, false)
    assert.equal(flags(0x80).fan, true)
    assert.equal(steps({type: 'sweep', on: true})[0].bytes.repeat, 32)
    console.log('Frame, coalescing, restart, color off, timer and watchdog checks passed.')
  } finally { fs.rmSync(root, {recursive: true, force: true}) }
}
check().catch(error => { console.error(error); process.exitCode = 1 })
