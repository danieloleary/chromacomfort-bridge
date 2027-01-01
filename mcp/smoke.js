'use strict'

const assert = require('node:assert/strict')
const {Client} = require('@modelcontextprotocol/sdk/client/index.js')
const {StdioClientTransport} = require('@modelcontextprotocol/sdk/client/stdio.js')
const live = process.argv.includes('--live')
const client = new Client({name: 'bridge-check', version: '1.0.0'})
const transport = new StdioClientTransport({
  command: process.execPath, args: [require.resolve('./server'), ...(live ? [] : ['--demo'])],
  env: {CHROMA_API: 'http://127.0.0.1:8931'}
})

async function call(name, args = {}) {
  const params = {name: 'chroma_' + name, arguments: args}
  console.log('tools/call', JSON.stringify(params))
  const result = await client.callTool(params, undefined, {timeout: 95000})
  assert.ok(!result.isError, result.content[0].text)
  const state = result.structuredContent
  assert.deepEqual(JSON.parse(result.content[0].text), state)
  assert.ok(state.reached && state.updated_at && !state.problem)
  assert.equal(Boolean(state.demo), !live)
  console.log(JSON.stringify(state))
  return state
}

async function main() {
  await client.connect(transport)
  try {
    const {tools} = await client.listTools()
    console.log('tools/list', JSON.stringify(tools.map(tool => tool.name)))
    assert.equal(tools.length, 10)
    const before = await call('get_state')
    assert.ok(!before.fan && !before.white && !before.favorite && !before.rgb_on && !before.sweep && !before.timer_until)
    try {
      assert.equal((await call('fan', {on: true})).fan, true)
      if (!live) {
        const color = await call('set_color', {color: 'green', brightness: 80})
        assert.deepEqual(color.last_color_rgb, [0, 255, 0])
        assert.equal(color.favorite, true)
        assert.equal((await call('set_brightness', {value: 25})).brightness, 25)
        assert.ok((await call('timer', {target: 'all', minutes: 20})).timer_until)
      }
    } finally {
      const off = await call('all_off')
      assert.ok(!off.fan && !off.white && !off.favorite && !off.rgb_on && !off.sweep && !off.timer_until)
    }
    assert.equal((await call('get_state')).fan, false)
  } finally { await client.close() }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
