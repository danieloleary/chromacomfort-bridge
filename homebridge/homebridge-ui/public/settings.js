'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const ui = window.homebridge;
  const fields = byId('fields');
  const status = byId('status');
  const refresh = byId('refresh');
  const details = byId('details');
  let requestNumber = 0;

  function limit(enabled, minutes) {
    if (enabled === false || minutes === 0) return 'Off';
    if (enabled !== true || !Number.isInteger(minutes) || minutes < 0) return 'Unknown';
    return minutes === 1 ? '1 minute' : minutes + ' minutes';
  }

  function showStatus(message, ok = false) {
    status.textContent = message;
    status.dataset.ok = ok;
    details.hidden = true;
  }

  async function check(config) {
    const request = ++requestNumber;
    showStatus('Checking the bridge…');
    refresh.disabled = true;
    try {
      const result = await ui.request('/status', config);
      if (request !== requestNumber) return;
      if (result.message) return showStatus(result.message);
      if (result.busy) showStatus('Bridge reached. The fan is busy.');
      else if (!result.reached) showStatus('Bridge reached. Check the wall switch and Bluetooth.');
      else if (result.stale) showStatus('Bridge reached. Waiting for a fresh reading.');
      else showStatus('Bridge and fan reached.', true);
      byId('model').textContent = result.model || 'Not reported';
      byId('fan').textContent = limit(result.enabled, result.fan);
      byId('light').textContent = limit(result.enabled, result.light);
      details.hidden = false;
    } catch {
      if (request === requestNumber) showStatus('Could not check the bridge. Try again.');
    } finally {
      if (request === requestNumber) refresh.disabled = false;
    }
  }

  async function load() {
    const [schema, blocks] = await Promise.all([ui.getPluginConfigSchema(), ui.getPluginConfig()]);
    const config = { platform: schema.pluginAlias, ...blocks[0] };
    const properties = schema.schema.properties;
    const legacy = config.baseUrl === undefined && (config.stateUrl || config.cmdUrl);
    const address = typeof legacy === 'string' ? legacy.replace(/\/(state|cmd)$/, '') : '';
    for (const key of schema.layout) {
      const field = properties[key];
      const label = document.createElement('label');
      label.htmlFor = key;
      label.textContent = field.title;
      const input = document.createElement('input');
      input.id = key;
      input.required = true;
      input.type = field.type === 'integer' ? 'number' : 'text';
      input.value = config[key] ?? (key === 'baseUrl' && address ? address : field.default);
      input.setAttribute('aria-describedby', key + '-hint');
      if (field.pattern) input.pattern = field.pattern;
      if (field.minimum) input.min = field.minimum;
      if (field.maximum) input.max = field.maximum;
      const hint = document.createElement('p');
      hint.id = key + '-hint';
      hint.className = 'hint';
      hint.textContent = field.description;
      fields.append(label, input, hint);
    }
    const name = byId('name');
    const baseUrl = byId('baseUrl');
    const seconds = byId('pollSeconds');
    const error = byId('error');
    let update = Promise.resolve();
    function draft() {
      const next = { ...config, name: name.value.trim(), pollSeconds: seconds.valueAsNumber };
      if (!legacy || baseUrl.value !== address) {
        next.baseUrl = baseUrl.value;
        delete next.stateUrl;
        delete next.cmdUrl;
      }
      return next;
    }
    function valid() {
      name.setCustomValidity(name.value.trim() ? '' : 'Enter a name for the fan.');
      baseUrl.setCustomValidity(URL.canParse(baseUrl.value) ? '' : 'Check the bridge address and port.');
      const invalid = fields.querySelector(':invalid');
      error.textContent = invalid ? invalid.validationMessage : '';
      if (invalid) ui.disableSaveButton();
      return !invalid;
    }
    fields.addEventListener('submit', event => event.preventDefault());
    fields.addEventListener('input', event => {
      if (event.target === baseUrl) {
        requestNumber++;
        refresh.disabled = false;
        showStatus('Check the new address.');
      }
      if (!valid()) return;
      const next = draft();
      ui.disableSaveButton();
      update = update.then(() => ui.updatePluginConfig([next, ...blocks.slice(1)]))
        .then(() => { if (fields.checkValidity()) ui.enableSaveButton(); })
        .catch(() => { error.textContent = 'Could not update settings. Reopen this page and try again.'; });
    });
    refresh.addEventListener('click', () => {
      if (baseUrl.reportValidity()) check(draft());
    });
    byId('loading').hidden = true;
    byId('settings').hidden = false;
    if (valid()) check(draft());
    else showStatus('Check the settings and try again.');
  }

  load().catch(() => {
    byId('loading').textContent = 'Could not load settings. Reopen the plugin in Homebridge.';
  });
})();
