'use strict';

const { HomebridgePluginUiServer } = require('@homebridge/plugin-ui-utils');
const { controllerUrls } = require('../controller');

async function status(config) {
  let stateUrl;
  try {
    ({ stateUrl } = controllerUrls(config));
  } catch {
    return { message: 'Check the bridge address. Use the same address for both older URLs.' };
  }
  // A draft in the settings page must never become a general-purpose network probe.
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(stateUrl.hostname)) {
    return { message: 'Live status is available for a bridge on this computer.' };
  }
  try {
    const response = await fetch(stateUrl, { redirect: 'error', signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error();
    const state = await response.json();
    if (typeof state?.reached !== 'boolean' || !state.maxrun || state.error) throw new Error();
    const limits = state.maxrun;
    const age = Date.now() - Date.parse(state.updated_at);
    return {
      model: typeof state.model?.id === 'string' && /^[A-Z0-9-]{1,32}$/.test(state.model.id)
        ? state.model.id : null,
      reached: state.reached && !state.problem && !state.unreachable,
      busy: state.busy === true,
      stale: !Number.isFinite(age) || age > 120000 || age < -30000,
      enabled: limits.enabled,
      fan: limits.fan_limit_min,
      light: limits.light_limit_min,
    };
  } catch {
    return { message: 'Could not read the bridge. Check the address and make sure the app is running.' };
  }
}

const server = new HomebridgePluginUiServer();
server.onRequest('/status', status);
server.ready();
