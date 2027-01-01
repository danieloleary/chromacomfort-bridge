# ChromaComfort Bridge in Home Assistant

The Mac talks to the fan over Bluetooth. Home Assistant asks the Mac for the last reading and sends it commands. You’ll get a fan switch, a white light switch and an action for color.

## Find the Mac

Finish [setup](../README.md#setup) first. Use the Mac’s LAN address or a hostname Home Assistant can resolve. On our Mac the bridge listens on 8935. Open `/state` from a second device and look for `bluetooth`, `reached` and `timer_until` in the JSON.

Anyone on the live bridge’s network can control the fan and lights. Keep it on a trusted home network. HTTP sends everything in plain text.

If you installed v1.0.0, use the port your installer opened. On the Mac, open **Settings** and choose **Allow local network access**. After the bridge restarts, open **Settings** again and copy the bearer token. Keep it private.

## Add the switches

Put these entries in `secrets.yaml`. Replace `192.0.2.10` with your Mac’s address. For v1.0.0, change both ports and replace `YOUR_TOKEN`. Keep `Bearer` and the space.

```yaml
chroma_state: "http://192.0.2.10:8935/state"
chroma_cmd: "http://192.0.2.10:8935/cmd"
chroma_auth: "Bearer YOUR_TOKEN"
```

For the live bridge on 8935, leave out `chroma_auth` and all four `Authorization` lines below. Leave out the empty `headers:` under `chroma_color` and `chroma_color_off` too.

Merge these entries into `switch` and `rest_command` in `configuration.yaml`. For an FG600RGB or FG800RGB cover, skip the fan switch. The wall switch runs the fan.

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

Check the configuration and restart Home Assistant. Try the fan switch, then the white light. Home Assistant checks the cached state every 15 seconds. The Mac reads the fan about once a minute and after each command.

Give the Mac time to answer. A command can take about 20 seconds. If a call times out, check the state before you send it again.

## Set a color

The fan saves one color. This action replaces Favorite 1. Open **Developer tools → Actions**, switch to YAML mode and try green.

```yaml
action: rest_command.chroma_color
data:
  red: 0
  green: 255
  blue: 0
  brightness: 65
```

Use three RGB values from 0 to 255 and a brightness from 1 to 100. The fan reports the mode and brightness. Look at the light to check the color. Run `rest_command.chroma_color_off` to turn off color and leave the fan alone.

## If the switches stop updating

Open **Doctor** on the Mac. Check the wall switch and close the phone app. If you get a 401 from v1.0.0, check the token. Turning off LAN access revokes it.

A [native integration](https://github.com/danieloleary/chromacomfort-bridge/issues/31) is on the backlog.

[RESTful Switch](https://www.home-assistant.io/integrations/switch.rest/) · [RESTful Command](https://www.home-assistant.io/integrations/rest_command/) · [Bridge commands](AGENTS.md)
