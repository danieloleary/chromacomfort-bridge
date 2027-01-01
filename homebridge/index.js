'use strict';

const { setTimeout: delay } = require('node:timers/promises');
const { version } = require('./package.json');
const PLUGIN = 'homebridge-chromacomfort';
const PLATFORM = 'ChromaComfortBridge';
const TIMEOUT_MS = 90_000;

module.exports = api => api.registerPlatform(PLUGIN, PLATFORM, ChromaComfortBridge);

async function request(url, shutdown, command) {
  const response = await fetch(url, {
    signal: AbortSignal.any([shutdown, AbortSignal.timeout(command ? TIMEOUT_MS : 5000)]),
    headers: { 'X-Chroma-Client': 'homebridge' },
    redirect: 'error',
    ...(command && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Chroma-Client': 'homebridge' },
      body: JSON.stringify(command),
    }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(response.ok ? 'Expected ChromaComfort state in JSON' : `HTTP ${response.status}`);
  }
  if (!response.ok && !result?.error) throw new Error(`HTTP ${response.status}`);
  if (result?.error != null) throw new Error('Controller rejected the request');
  return result;
}

function controllerUrl(value, path) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || url.search || url.hash || url.pathname !== path) {
    throw new Error('Invalid controller URL');
  }
  return url;
}

function validateState(state) {
  if (typeof state?.reached !== 'boolean' || !state.bluetooth || !state.maxrun) {
    throw new Error('Expected ChromaComfort state');
  }
  if (!state.reached || state.busy || state.unreachable || state.problem || !state.updated_at) {
    throw new Error('Fan unavailable. Check Bluetooth and the wall switch.');
  }
  const { brightness, last_color_rgb: rgb } = state;
  const age = Date.now() - Date.parse(state.updated_at);
  if (!Number.isFinite(age) || age > 120_000 || age < -30_000
    || (state.fanId != null && (typeof state.fanId !== 'string' || !/^[a-f0-9]{32}$/i.test(state.fanId)))
    || (state.model?.id != null && (typeof state.model.id !== 'string' || !/^[A-Z0-9-]{1,32}$/.test(state.model.id)))
    || ['fan', 'white', 'rgb_on', 'favorite', 'sweep'].some(key => typeof state[key] !== 'boolean')
    || (brightness !== null && !(Number.isFinite(brightness) && brightness >= 0 && brightness <= 100))
    || (rgb !== null && !(Array.isArray(rgb) && rgb.length === 3
      && rgb.every(value => Number.isInteger(value) && value >= 0 && value <= 255)))) {
    throw new Error('Invalid ChromaComfort state');
  }
}

function rgbToHsv(rgb, previousHue) {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (!range) return { hue: previousHue, saturation: 0 };
  let sector;
  if (max === r) sector = (g - b) / range;
  else if (max === g) sector = 2 + (b - r) / range;
  else sector = 4 + (r - g) / range;
  return {
    hue: Math.round((sector * 60 + 360) % 360),
    saturation: Math.round(100 * range / max),
  };
}

function hsvToRgb(hue, saturation) {
  const sector = (hue % 360) / 60;
  const chroma = saturation / 100;
  const x = chroma * (1 - Math.abs(sector % 2 - 1));
  const channels = [
    [chroma, x, 0], [x, chroma, 0], [0, chroma, x],
    [0, x, chroma], [x, 0, chroma], [chroma, 0, x],
  ];
  return channels[Math.floor(sector)].map(value => Math.round(255 * (value + 1 - chroma)));
}

class ChromaComfortBridge {
  constructor(log, config = {}, api) {
    this.log = log;
    this.api = api;
    this.name = (typeof config.name === 'string' && config.name.trim()) || 'Bathroom Fan';
    this.stateUrl = config.stateUrl || 'http://127.0.0.1:8935/state';
    this.cmdUrl = config.cmdUrl || 'http://127.0.0.1:8935/cmd';
    this.pollSeconds = Number.isInteger(config.pollSeconds) && config.pollSeconds >= 5
      && config.pollSeconds <= 60 ? config.pollSeconds : 15;
    this.cached = new Map();
    this.characteristics = [];
    this.failures = 3;
    this.state = {};
    this.brightness = 100;
    this.hue = 0;
    this.saturation = 100;
    this.rgb = null;
    this.queue = Promise.resolve();
    this.shutdown = new AbortController();
    this.pending = 0;
    api.on('didFinishLaunching', () => this.start());
    api.on('shutdown', () => {
      clearInterval(this.timer);
      this.stopped = true;
      this.shutdown.abort();
    });
  }

  configureAccessory(accessory) {
    this.cached.set(accessory.UUID, accessory);
  }

  start() {
    const { Service, Characteristic: C, Categories } = this.api.hap;
    const base = this.name.replace(/ Fan$/i, '');
    const fan = this.service('fan', this.name, Service.Fanv2, Categories.FAN);
    const white = this.service('white', `${base} Light`, Service.Lightbulb, Categories.LIGHTBULB);
    const color = this.service('color', `${base} Color`, Service.Lightbulb, Categories.LIGHTBULB);

    this.bind(fan, C.Active, () => Number(this.state.fan),
      value => ({ type: 'fan', on: value === C.Active.ACTIVE }));

    this.bind(white, C.On, () => this.state.white, on => ({ type: on ? 'backwhite' : 'white', on }));
    this.bind(color, C.On, () => this.colorOn(), on => this.switchColor(on));
    for (const light of [white, color]) {
      this.bind(light, C.Brightness, () => this.brightness, value =>
        (light === white ? this.state.white : this.colorOn()) && value > 0 ? { type: 'brightness', value } : null);
    }
    this.bind(color, C.Hue, () => this.rgb ? this.hue : undefined, hue => this.setColor(hue, this.saturation));
    this.bind(color, C.Saturation, () => this.rgb ? this.saturation : undefined, saturation => this.setColor(this.hue, saturation));

    this.poll();
    this.timer = setInterval(() => this.poll(), this.pollSeconds * 1000);
  }

  service(key, name, type, category) {
    const uuid = this.api.hap.uuid.generate(`${PLUGIN}:${key}`);
    const cached = this.cached.get(uuid);
    const accessory = cached || new this.api.platformAccessory(name, uuid, category);
    const renamed = accessory.displayName !== name;
    if (renamed) accessory.displayName = name;
    const info = accessory.getService(this.api.hap.Service.AccessoryInformation);
    if (info) {
      const HC = this.api.hap.Characteristic;
      info.setCharacteristic(HC.Name, name);
      info.setCharacteristic(HC.Manufacturer, 'Broan-NuTone');
      info.setCharacteristic(HC.Model, 'ChromaComfort');
      info.setCharacteristic(HC.SerialNumber, `${uuid.replace(/-/g, '').slice(0, 16).toUpperCase()}-${key.toUpperCase()}`);
      info.setCharacteristic(HC.FirmwareRevision, version);
    }
    (this.accessories ||= []).push({ accessory, key });
    const service = accessory.getService(type) || accessory.addService(type, name);
    service.setCharacteristic(this.api.hap.Characteristic.Name, name);
    if (service.testCharacteristic(this.api.hap.Characteristic.ConfiguredName)) {
      service.setCharacteristic(this.api.hap.Characteristic.ConfiguredName, name);
    }
    service.setPrimaryService(true);
    if (!cached) {
      this.api.registerPlatformAccessories(PLUGIN, PLATFORM, [accessory]);
    } else if (renamed) {
      this.api.updatePlatformAccessories([accessory]);
    }
    this.log.info(`${cached ? 'Restored' : 'Registered'} ${name} (${type.name})`);
    return service;
  }

  bind(service, type, read, command) {
    const characteristic = service.getCharacteristic(type);
    characteristic.onGet(() => {
      const value = read();
      if (this.failures >= 3 || value == null) throw this.communicationError();
      return value;
    });
    characteristic.onSet(value => this.write(() => command(value)));
    this.characteristics.push({ characteristic, read });
    return characteristic;
  }

  communicationError() {
    const { HapStatusError, HAPStatus } = this.api.hap;
    return new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
  }

  colorOn() {
    return this.state.rgb_on || this.state.favorite || this.state.sweep;
  }

  applyInfo() {
    if (!this.state?.fanId || !this.accessories) return;
    const HC = this.api.hap.Characteristic;
    for (const { accessory, key } of this.accessories) {
      const info = accessory.getService(this.api.hap.Service.AccessoryInformation);
      if (!info) continue;
      if (this.state.model?.id) info.setCharacteristic(HC.Model, this.state.model.id);
      info.setCharacteristic(HC.SerialNumber, `${this.state.fanId.slice(0, 16)}-${key}`);
    }
  }

  setColor(hue, saturation) {
    this.hue = hue;
    this.saturation = saturation;
    return { type: 'color', rgb: hsvToRgb(hue, saturation), brightness: this.brightness };
  }

  switchColor(on) {
    if (on && !this.rgb) throw new Error('Choose a color first. The fan cannot report its saved color.');
    if (on) return { type: 'color', rgb: this.rgb, brightness: this.brightness };
    if (!this.colorOn()) return null;
    return { type: 'coloroff' };
  }

  updateCharacteristics() {
    for (const { characteristic, read } of this.characteristics) {
      const value = read();
      characteristic.updateValue(this.failures >= 3 || value == null ? this.communicationError() : value);
    }
  }

  async refresh(source) {
    let state;
    try {
      const stateUrl = controllerUrl(this.stateUrl, '/state');
      const cmdUrl = controllerUrl(this.cmdUrl, '/cmd');
      if (stateUrl.origin !== cmdUrl.origin) {
        throw new Error('State and command URLs must use the same controller');
      }
      state = await request(stateUrl.href, this.shutdown.signal);
      if (this.stopped) return;
      validateState(state);
    } catch {
      if (this.stopped) return;
      if (!this.lastFailure) {
        this.log.warn('ChromaComfort Bridge unavailable. Check the controller URLs and fan status.');
        this.lastFailure = true;
      }
      this.failures = 3;
      this.updateCharacteristics();
      return;
    }
    this.lastFailure = null;
    const recovered = this.failures >= 3;
    const fanChanged = !this.receivedState || this.state.fan !== state.fan;
    this.failures = 0;
    this.receivedState = true;
    this.state = state;
    this.applyInfo();
    if (state.brightness > 0) this.brightness = Math.round(state.brightness);
    this.rgb = state.last_color_rgb;
    if (state.last_color_rgb) {
      const { hue, saturation } = rgbToHsv(this.rgb, this.hue);
      this.hue = hue;
      this.saturation = saturation;
    }
    this.updateCharacteristics();
    if (recovered) this.log.info('ChromaComfort Bridge responding again');
    if (fanChanged || recovered) {
      this.log.info(`${source} /state fan=${state.fan}`);
    }
  }

  poll() {
    if (this.pending || this.stopped) return;
    this.pending++;
    this.queue = this.refresh('Poll').finally(() => { this.pending--; });
  }

  async write(makeCommand) {
    // Keep a slow daemon request in flight without holding the HAP write open.
    // Serialize writes and read back the actual state after each command.
    this.pending++;
    const operation = this.queue.then(async () => {
      if (this.stopped) throw this.communicationError();
      if (this.failures >= 3) throw new Error('Wait for verified ChromaComfort state.');
      const command = makeCommand();
      if (!command) return;
      for (const item of [command].flat()) {
        validateState(await request(this.cmdUrl, this.shutdown.signal, item));
      }
    });
    this.queue = operation.catch(() => {
      if (this.stopped) return;
      this.failures = 3;
      this.updateCharacteristics();
      this.log.warn('ChromaComfort Bridge command failed. Check the controller before retrying.');
    }).then(async () => {
      if (!this.stopped) await this.refresh('Command');
    }).finally(() => { this.pending--; });

    try {
      // Let the queued transaction finish, but never confirm a write before its reply.
      await Promise.race([operation, delay(2500).then(() => { throw this.communicationError(); })]);
    } catch {
      throw this.communicationError();
    }
  }
}
