'use strict';

const { setTimeout: delay } = require('node:timers/promises');
const PLUGIN = 'homebridge-chromacomfort';
const PLATFORM = 'ChromaComfortBridge';
const TIMEOUT_MS = 90_000;

module.exports = api => api.registerPlatform(PLUGIN, PLATFORM, ChromaComfortBridge);

async function request(url, command) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(command ? TIMEOUT_MS : 5000),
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
  if (result?.error != null) throw new Error(String(result.error));
  return result;
}

function endpoint(url) {
  try {
    const { origin, pathname } = new URL(url);
    return origin + pathname;
  } catch {
    return 'invalid URL';
  }
}

function validateState(state) {
  if (typeof state?.reached !== 'boolean' || !state.bluetooth || !state.maxrun) {
    throw new Error('Expected ChromaComfort state');
  }
  if (!state.reached || state.busy || state.unreachable || state.problem || !state.updated_at) {
    throw new Error(state.problem || 'Fan unavailable. Check Bluetooth and the wall switch.');
  }
  const { brightness, last_color_rgb: rgb } = state;
  if (!Number.isFinite(Date.parse(state.updated_at))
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
  constructor(log, config, api) {
    this.log = log;
    this.api = api;
    this.name = config.name || 'Bathroom Fan';
    this.stateUrl = config.stateUrl || 'http://127.0.0.1:8935/state';
    this.cmdUrl = config.cmdUrl || 'http://127.0.0.1:8935/cmd';
    this.pollSeconds = Number.isInteger(config.pollSeconds) && config.pollSeconds >= 1
      && config.pollSeconds <= 86400 ? config.pollSeconds : 15;
    this.cached = new Map();
    this.characteristics = [];
    this.failures = 3;
    this.state = { fan: false, white: false, rgb_on: false, favorite: false };
    this.brightness = 100;
    this.hue = 0;
    this.saturation = 100;
    this.rgb = null;
    this.queue = Promise.resolve();
    this.pending = 0;
    api.on('didFinishLaunching', () => this.start());
    api.on('shutdown', () => {
      clearInterval(this.timer);
      this.stopped = true;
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
    this.bind(color, C.Hue, () => this.hue, hue => this.setColor(hue, this.saturation));
    this.bind(color, C.Saturation, () => this.saturation, saturation => this.setColor(this.hue, saturation));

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
      try { info.setCharacteristic(HC.FirmwareRevision, require('./package.json').version); } catch { /* keep default */ }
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
      if (this.failures >= 3) throw this.communicationError();
      return read();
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
      characteristic.updateValue(this.failures >= 3 ? this.communicationError() : read());
    }
  }

  async refresh(source) {
    let state;
    try {
      const stateOrigin = new URL(this.stateUrl).origin;
      if (stateOrigin !== new URL(this.cmdUrl).origin) {
        throw new Error(`Command URL ${endpoint(this.cmdUrl)} points to a different bridge`);
      }
      state = await request(this.stateUrl);
      validateState(state);
    } catch (error) {
      const reason = error.cause?.code || error.message;
      if (this.lastFailure !== reason) {
        this.log.warn(`ChromaComfort Bridge unavailable at ${endpoint(this.stateUrl)}: ${reason}`);
        this.lastFailure = reason;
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
    if (recovered) this.log.info(`ChromaComfort Bridge responding at ${endpoint(this.stateUrl)}`);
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
      if (this.stopped) return;
      if (this.failures >= 3) throw new Error('Wait for verified ChromaComfort state.');
      const command = makeCommand();
      if (!command) return;
      for (const item of [command].flat()) {
        validateState(await request(this.cmdUrl, item));
      }
    });
    this.queue = operation.catch(error => {
      this.failures = 3;
      this.updateCharacteristics();
      this.log.warn(`ChromaComfort Bridge command failed at ${endpoint(this.cmdUrl)}: ${error.message}`);
    }).then(async () => {
      if (!this.stopped) await this.refresh('Command');
    }).finally(() => { this.pending--; });

    try {
      await Promise.race([operation, delay(2500)]);
    } catch {
      throw this.communicationError();
    }
  }
}
