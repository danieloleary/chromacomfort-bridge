# Home Assistant with ChromaComfort Bridge

Use Home Assistant’s RESTful switches and RESTful Command. A native integration is on the roadmap.

**Auto-off** applies to Home Assistant switches. The one-shot timer in the controller shuts off the fan and lights together. Even without a timer, the standing max-run guard stops each load at its own limit. In **Settings**, enable **Auto-off** and set the fan and light limits in minutes. Our house uses 30 and 120 respectively.

## Connect the Mac

1. Complete setup on the Mac. Open **Settings** in the controller. The house brain uses `http://127.0.0.1:8935/`.
2. Select **Allow local network access**. After the bridge restarts, open **Settings** again and copy the bearer token.
3. Use the Mac’s local address or a local hostname that Home Assistant can resolve. Keep the bridge on a trusted network. The bridge uses plain HTTP.

Add these entries to `secrets.yaml`. Replace the example address and token. Use the port the installer opens if it differs from the house example. Keep the word `Bearer` and the space.

```yaml
chroma_state: "http://192.0.2.10:8935/state"
chroma_cmd: "http://192.0.2.10:8935/cmd"
chroma_auth: "Bearer YOUR_TOKEN"
```

## Add the switches

Merge the entries into the existing `switch` and `rest_command` sections of `configuration.yaml`. Each switch reads the bridge’s last status and sends a JSON POST for changes.

```yaml
switch:
  - platform: rest
    name: ChromaComfort Fan
    resource: !secret chroma_cmd
    state_resource: !secret chroma_state
    method: post
    headers:
      Authorization: !secret chroma_auth
      Content-Type: application/json
    body_on: '{"type":"fan","on":true}'
    body_off: '{"type":"fan","on":false}'
    is_on_template: "{{ value_json.fan }}"
    availability: "{{ value_json.reached and not value_json.busy and not value_json.problem }}"
    scan_interval: 15
    timeout: 60
  - platform: rest
    name: ChromaComfort White Light
    resource: !secret chroma_cmd
    state_resource: !secret chroma_state
    method: post
    headers:
      Authorization: !secret chroma_auth
      Content-Type: application/json
    body_on: '{"type":"backwhite"}'
    body_off: '{"type":"white","on":false}'
    is_on_template: "{{ value_json.white }}"
    availability: "{{ value_json.reached and not value_json.busy and not value_json.problem }}"
    scan_interval: 15
    timeout: 60

rest_command:
  chroma_color:
    url: !secret chroma_cmd
    method: post
    headers:
      Authorization: !secret chroma_auth
    content_type: application/json
    timeout: 90
    payload: >-
      {"type":"color","rgb":[{{ red | int }},{{ green | int }},{{ blue | int }}],"brightness":{{ brightness | int }}}
  chroma_color_off:
    url: !secret chroma_cmd
    method: post
    headers:
      Authorization: !secret chroma_auth
    content_type: application/json
    payload: '{"type":"coloroff"}'
```

Check the configuration and restart Home Assistant. Try the fan switch, then the white light. Polling every 15 seconds reads the cached status. The Mac refreshes the fan roughly once a minute and after each command.

## Set a color

**This replaces Favorite 1.** In **Developer tools → Actions**, run the following action in YAML mode.

```yaml
action: rest_command.chroma_color
data:
  red: 0
  green: 255
  blue: 0
  brightness: 65
```

Use RGB values from 0 to 255 and brightness from 1 to 100. The fan confirms the light mode and brightness. Look at the light to check the color. Run `rest_command.chroma_color_off` to stop color without cycling the fan.

A 401 means the token is missing or expired. Turning LAN access off revokes the token. If readings stop, check **Doctor** on the Mac and close the phone app.

[RESTful Switch](https://www.home-assistant.io/integrations/switch.rest/) · [RESTful Command](https://www.home-assistant.io/integrations/rest_command/) · [API reference](AGENTS.md)
