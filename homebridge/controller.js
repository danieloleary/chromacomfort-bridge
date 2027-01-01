'use strict';

const { properties: defaults } = require('./config.schema.json').schema;
const addressPattern = new RegExp(defaults.baseUrl.pattern);

function controllerUrl(value, path) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || url.search || url.hash || url.pathname !== path) {
    throw new Error('Invalid controller URL');
  }
  return url;
}

function controllerUrls({ baseUrl, stateUrl, cmdUrl }) {
  if (baseUrl !== undefined) {
    if (typeof baseUrl !== 'string' || !addressPattern.test(baseUrl)) {
      throw new Error('Invalid bridge address');
    }
    const origin = controllerUrl(baseUrl, '/').origin;
    return { stateUrl: new URL('/state', origin), cmdUrl: new URL('/cmd', origin) };
  }

  // Keep the separate URLs from 1.0.0 until the owner changes the address.
  const origin = defaults.baseUrl.default;
  const state = controllerUrl(stateUrl || origin + '/state', '/state');
  const command = controllerUrl(cmdUrl || origin + '/cmd', '/cmd');
  if (state.origin !== command.origin) {
    throw new Error('State and command URLs must use the same controller');
  }
  return { stateUrl: state, cmdUrl: command };
}

module.exports = { controllerUrls, defaults };
