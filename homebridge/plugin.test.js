'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { HomebridgeAPI } = require(path.join(path.dirname(require.resolve('homebridge')), 'api.js'));
const { version, name } = require('./package.json');
const { pluginAlias } = require('./config.schema.json');
const register = require('./index');

function state() {
  return {
    reached: true, busy: false, unreachable: false, problem: null,
    fan: false, white: false, rgb_on: false, favorite: false, sweep: false,
    brightness: 0, last_color_rgb: null, updated_at: new Date().toISOString(),
    bluetooth: { powered: true }, maxrun: { enabled: true },
    fanId: '0123456789abcdef0123456789abcdef', model: { id: 'SPKN110RGBL' },
  };
}

function start(t, config, cached = []) {
  const api = new HomebridgeAPI();
  const accessories = [...cached];
  const logs = [];
  const log = { info: line => logs.push(line), warn: line => logs.push(line) };
  let Platform;
  api.on('registerPlatform', (alias, constructor, plugin) => {
    assert.equal(alias, pluginAlias);
    assert.equal(plugin, name);
    Platform = constructor;
  });
  register(api);
  api.on('registerPlatformAccessories', items => accessories.push(...items));
  const platform = new Platform(log, config, api);
  for (const accessory of cached) platform.configureAccessory(accessory);
  t.after(() => api.emit('shutdown'));
  api.emit('didFinishLaunching');
  return { api, platform, accessories, logs };
}

function checkInformation({ api, accessories }, model) {
  const { Service, Characteristic: C } = api.hap;
  assert.equal(accessories.length, 3);
  const serials = new Set();
  for (const accessory of accessories) {
    const info = accessory.getService(Service.AccessoryInformation);
    const read = key => info.getCharacteristic(key).value;
    assert.equal(read(C.Manufacturer), 'Broan-NuTone');
    assert.equal(read(C.Model), model);
    assert.equal(read(C.FirmwareRevision), version);
    const serial = read(C.SerialNumber);
    assert.match(serial, /^[a-f0-9]{16}-(fan|white|color)$/i);
    serials.add(serial);
  }
  assert.equal(serials.size, 3);
}

test('registration and cache recovery keep three distinct accessory identities', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(state()));
  const fresh = start(t, {});
  checkInformation(fresh, 'ChromaComfort');
  await fresh.platform.queue;
  checkInformation(fresh, 'SPKN110RGBL');
  const ids = fresh.accessories.map(a => a.UUID);
  const restored = start(t, { name: 'Guest Bath Fan' }, fresh.accessories);
  checkInformation(restored, 'ChromaComfort');
  await restored.platform.queue;
  checkInformation(restored, 'SPKN110RGBL');
  assert.deepEqual(restored.accessories.map(a => a.UUID), ids);
});

test('one address controls both routes and existing URL pairs still work', async t => {
  const { baseUrl } = require('./config.schema.json').schema.properties;
  assert.match(baseUrl.default, new RegExp(baseUrl.pattern, 'v'));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([options.method || 'GET', url]);
    return Response.json(state());
  });
  for (const config of [
    { baseUrl: 'http://127.0.0.1:8931/' },
    { stateUrl: 'http://127.0.0.1:8931/state', cmdUrl: 'http://127.0.0.1:8931/cmd' },
  ]) {
    const { platform } = start(t, config);
    await platform.queue;
    await platform.write(() => ({ type: 'fan', on: false }));
    await platform.queue;
    assert.deepEqual(calls.splice(0), [
      ['GET', 'http://127.0.0.1:8931/state'],
      ['POST', 'http://127.0.0.1:8931/cmd'],
      ['GET', 'http://127.0.0.1:8931/state'],
    ]);
  }
  for (const baseUrl of ['', 'file:///tmp', 'http://user:secret@localhost', 'http://localhost/state',
    'http://localhost\\state',
    'http://localhost?token=secret', 'http://localhost:99999', 'http://localhost/#fragment']) {
    const { platform } = start(t, { baseUrl });
    await platform.queue;
    assert.equal(platform.failures, 3);
  }
  assert.deepEqual(calls, []);
});

test('invalid settings, stale readings and controller errors fail without logging input', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(state()));
  for (const stateUrl of ['bad url', 'http://127.0.0.1:99999/state',
    'http://user:secret@127.0.0.1:8935/state', 'http://127.0.0.1:8935/state?token=secret',
    'http://127.0.0.1:8931/state']) {
    const { platform, logs } = start(t, { stateUrl });
    await platform.queue;
    assert.equal(platform.failures, 3);
    assert.doesNotMatch(logs.join(' '), /secret/);
  }
  assert.equal(fetch.mock.callCount(), 0);
  const { platform, logs } = start(t, {});
  await platform.queue;
  assert.equal(platform.failures, 0);
  for (const invalid of [{ updated_at: new Date(Date.now() - 121000).toISOString() },
    { fanId: 42 }, { problem: 'secret' }, { error: 'secret' }, { busy: true }]) {
    fetch.mock.mockImplementation(async () => Response.json({ ...state(), ...invalid }));
    await platform.refresh();
    assert.equal(platform.failures, 3);
    await assert.rejects(platform.write(() => ({ type: 'fan', on: true })));
    await platform.queue;
  }
  assert.doesNotMatch(logs.join(' '), /secret/);
});

test('slow writes report an error and keep the next write behind readback', async t => {
  const order = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    order.push(opts.method || 'GET');
    if (opts.method === 'POST') await pending;
    return Response.json(state());
  });
  const { platform } = start(t, {});
  await platform.queue;
  const write = () => platform.write(() => ({ type: 'fan', on: false }));
  await assert.rejects(write());
  const next = write();
  finish();
  await next;
  await platform.queue;
  assert.deepEqual(order, ['GET', 'POST', 'GET', 'POST', 'GET']);
});

test('shutdown aborts a pending request', async t => {
  let signal;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    signal = options.signal;
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  const { api, platform } = start(t, {});
  api.emit('shutdown');
  assert.ok(signal.aborted);
  await platform.queue;
});
