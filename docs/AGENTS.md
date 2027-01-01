# ChromaComfort Bridge for agents

## Find the bridge

On the Mac, use `http://127.0.0.1:8935`. From another device on the trusted home network, use the Mac’s LAN address with the same port. Set `CHROMA_API` to that base for MCP.

Check the address before sending a command.

```sh
base=http://127.0.0.1:8935
curl -fsS "$base/state"
```

Look for JSON with `bluetooth`, `reached`, `timer_until` and `maxrun`. If the request fails or you get another service’s page, stop and check the address. The same port can belong to different services on localhost and the LAN.

**History**. The v1.0.0 installer opened port 8931. If you’re using that release, check `/state` at the address it opened.

## Read the room

`GET /state` can return a cached reading. Check `updated_at`, `reached`, `busy`, `unreachable` and `problem`. A null flag means unknown. For a fresh reading, send `{"type":"read"}` to `POST /cmd`.

On the live brain, `model.id` identifies the model and `fanId` identifies the unit. Keep device IDs private. Check the label if two devices share a Bluetooth name. The SPK fans have one speed. On an FG600RGB or FG800RGB cover, use the wall switch for the fan. Skip fan commands on covers. Skip AER models.

## How long to wait

A single `POST /cmd` can take up to about 20 seconds. In the [January 1 test](https://github.com/danieloleary/chromacomfort-bridge/issues/54), `read` took 4 seconds, `fan` took 5, `color` took 13 and `alloff` took 17. A 10-second timeout would have reported two successes as failures.

Allow 90 seconds for a direct call. A busy link or a retry can take longer. If you time out, check the state before trying again. The fan may already have done what you asked.

```sh
curl -fsS --max-time 90 "$base/cmd" -H 'Content-Type: application/json' -d '{"type":"read"}'
```

## Run the fan for one minute

Send these two bodies separately to `POST /cmd`. Wait for the first reply and check that `fan` is true before sending the second.

1. `{"type":"fan","on":true}`
2. `{"type":"timer","minutes":1,"target":"all"}`

The only accepted `target` is `"all"` for both HTTP and MCP. It turns off the fan and every light together. On a cover it turns off the lights. For a timed light, start the light in step 1. A timer alone starts nothing.

Use 1 to 10,080 whole minutes. A new timer replaces the old one. The reply gives you `timer_until` right away. If the timer fails, check what’s still on. To cancel the timer without switching anything off, send `{"type":"timer","minutes":0,"target":"all"}`.

For a phrase, check `GET /phrases` first. Pick a `phrase` by its `action` or send `{"text":"fan for 1 minute"}` to `POST /phrase`. Check `state.timer_until` in the reply.

## Check the limits

Read the live limits from `GET /state` before estimating how long the fan will run. Check `maxrun.enabled`, `maxrun.fan_limit_min` and `maxrun.light_limit_min`. The factory defaults are 60 minutes for the fan and 120 for the lights. Owners can change both. We set our fan to 30 minutes.

The guard counts continuous use separately for the fan and lights. It works without a timer and can shut either off sooner. On covers it watches the lights. Set either limit to zero to disable it. Send `{"maxRunEnabled":false}` to `POST /settings` to pause both.

## Check that everything is off

For immediate shutdown, send `{"type":"alloff"}`. It clears the timer and checks all five flags. The link can be busy when a timer or limit expires. Give Bluetooth time to finish. The Mac has to be awake, signed in and within range.

Send `{"type":"read"}` to `POST /cmd`. For all off, check that `fan`, `white`, `rgb_on`, `sweep` and `favorite` are all false and `timer_until` is null. The brightness and last color can still be there. If only the fan is on, send `{"type":"fan","on":false}` and read again. Report any conflicting readings.

## Favorite 1

Tell the user before setting a color. It replaces Favorite 1, the fan’s only saved color. The same goes for a color phrase or an MCP color tool.

In v1.0.0, `GET /state` and successful `POST /cmd` replies include `favoriteNotice` at the top level. Check it before the write.

- `"favoriteNotice":true` means show the warning. If the user chooses **Set color**, send `{}` to `POST /notice` to record that choice, then send the color command. Cancel leaves the favorite alone.
- `"favoriteNotice":false` means the bridge already recorded the acknowledgment. Skip `/notice`.
- If the field is missing, warn the user and skip `/notice`. The live brain omits `favoriteNotice` and has no `/notice` route. The browser remembers the choice locally.

The bridge can save a color without an acknowledgment. `POST /answer` is for the separate “Did it turn green?” test in v1.0.0.

## Color palette

For HTTP, send three RGB bytes from 0 to 255 and a `brightness` from 1 to 100. For MCP, use the name in `color` or the triplet in `rgb`. The browser swatches have their own values.

| Name | RGB |
| --- | --- |
| red | `[255, 0, 0]` |
| green | `[0, 255, 0]` |
| blue | `[0, 0, 255]` |
| warm white | `[255, 228, 181]` |
| sea foam | `[168, 216, 234]` |
| lavender | `[195, 166, 232]` |
| grapefruit | `[255, 90, 95]` |
| sunflower | `[255, 210, 63]` |
| cantaloupe | `[255, 159, 69]` |
| cucumber | `[198, 241, 109]` |
| orange | `[255, 120, 0]` |
| pink | `[255, 105, 180]` |
| purple | `[128, 0, 255]` |

For sea foam at 80%, send `{"type":"color","rgb":[168,216,234],"brightness":80}`. Check `favorite` and `brightness`. The fan reports the mode and brightness. The bridge puts the last RGB it sent in `last_color_rgb`. Look at the light to verify the hue.

If you pick several colors in a row while the bridge is busy, it can combine the waiting requests and save just the last one. It waits at least five seconds between saves, even across a restart.

## HTTP

For POST requests, send `application/json` with a `Content-Length` of 1 to 8,192 bytes. A 400 means bad input, 401 means check the token, 403 means access denied, 404 means unknown route and 503 means the bridge couldn’t finish. On failure, check `error` and any `state` snapshot.

| Method and path | What it does |
| --- | --- |
| GET / | Open the controller. |
| GET /state | Read flags, brightness, last color, timer, Bluetooth, limits and reachability. |
| GET /discover | List candidates, local IDs, compatibility, selection and signal strength (RSSI). |
| GET /phrases | List phrases, actions and usage counts. |
| POST /phrase | Send `{"text":"fan for 20 minutes"}`. The reply includes `action` and `state`. |
| POST /settings | Change just the settings you send. |
| POST /cmd | Send one command. A successful reply is the state itself. |
| POST /select | On the Mac, send `{"id":"ID from discovery","model":"SPK110RGBL"}`. Match the model on the label. Turn everything off and clear the timer before switching. |

Read the live limits from `/state` before calling `POST /settings`. Set `maxRunFanMinutes` and `maxRunLightMinutes` in whole minutes from 0 to 10,080. Use `true` or `false` for `maxRunEnabled`. Set `colorSaveMinIntervalSeconds` in whole seconds from 5 to 86,400.

### Command bodies for POST /cmd

| Body | Effect |
| --- | --- |
| `{"type":"read"}` | Get a fresh status. |
| `{"type":"fan","on":true}` | Switch the fan on or off. |
| `{"type":"white","on":false}` | Switch the white light on or off. |
| `{"type":"sweep","on":true}` | Request a sweep. On our unit the sweep bit stays off and the bridge reports failure. |
| `{"type":"color","rgb":[0,255,0],"brightness":80}` | Save green to Favorite 1. |
| `{"type":"brightness","value":30}` | Dim the active light. For RGB, pick a color first if the bridge has forgotten it. |
| `{"type":"backwhite"}` | Return to white at 100%. |
| `{"type":"coloroff"}` | Turn off color and leave the fan and timer alone. |
| `{"type":"timer","minutes":20,"target":"all"}` | Set the shared deadline. Zero cancels it. |
| `{"type":"alloff"}` | Turn everything off and clear the timer. |

For switches, `on` takes `true` or `false`. To stop a sweep, send `{"type":"sweep","on":false}`.

### Setup on v1.0.0

For `/select` in v1.0.0, send just the `id`. The packaged bridge also handles the requests below. On the live brain the controller uses `/cmd` for the fan test and stores the green answer in the browser.

| Method and path | What it does |
| --- | --- |
| POST /authorize | Start the Bluetooth permission prompt on the Mac. |
| POST /test | On the Mac, read status, turn the fan on briefly and turn it back off. Start with the fan off. |
| POST /notice | Record the Favorite 1 acknowledgment with `{}`. |
| POST /answer | Send `{"green":true}` or `{"green":false}` after the person checks the light. |
| GET /lan, POST /lan | On the Mac, read the token or set `{"enabled":true}` to allow LAN access. |

## Homebridge

Homebridge polls `/state` with `X-Chroma-Client: homebridge`. Doctor shows the link as active for 45 seconds after a poll. A busy, unreachable or invalid reading makes the tiles unavailable. Apple Home can return after 2.5 seconds while the bridge finishes the command. Check the next poll. The color tile uses `coloroff` to switch off.

## Experimental MCP

Run `node mcp/server.js` over stdio. Add `--demo` for a simulated fan. Successful calls return `structuredContent` and the same JSON as text. `colorSource` describes the last commanded RGB. On `isError: true`, read the state before retrying. See the [live session](MCP-TEST.md).

| Tool | Arguments | Effect |
| --- | --- | --- |
| chroma_get_state | `{}` | Fresh read |
| chroma_fan | `{"on":true}` | Fan switch |
| chroma_white_light | `{"on":false}` | White switch |
| chroma_set_color | `{"color":"sea foam","brightness":80}` | Save Favorite 1 |
| chroma_set_brightness | `{"value":25}` | Dim the active light |
| chroma_run_fan_for | `{"minutes":20}` | Fan on, then shared timer |
| chroma_run_color_for | `{"rgb":[0,255,0],"minutes":5}` | Save color, then shared timer |
| chroma_timer | `{"target":"all","minutes":0}` | Cancel the timer |
| chroma_all_off | `{}` | All off, clear timer |
| chroma_set_max_run | `{"fan_minutes":30,"enabled":true}` | Change the fan limit. Read the live limits from `/state` first. |

MCP defaults to 100% brightness. Timed runs take 1 to 10,080 whole minutes and make two requests. If the timer fails, check what’s on immediately. A timer or limit also accepts zero. For a final report, call `chroma_get_state` after shutdown.

Codex may ask for approval to overwrite Favorite 1. If the client blocks the color write, say so and finish any requested shutdown.

## Local network

Anyone on the trusted home LAN can control the live brain without a token. Keep it off the public internet. HTTP is unencrypted. Open the controller directly at the brain’s address. Browser commands must come from the same origin.

The v1.0.0 package starts on loopback. Enabling LAN access in Settings generates a token and restarts the bridge. Send `Authorization: Bearer TOKEN` for remote or cross-origin calls, even from a local page. CORS lets any origin read permitted responses. Keep tokens out of URLs, logs, prompts and public files. Turn LAN access off to revoke the token.

For owner requests, use loopback from a local client or a browser on the same origin.

## Radio

Read the [frame reference](PROTOCOL.md) before changing the transport. Subscribe to `B34AE89E-C37C-11E3-940E-0228AC012A70` and write to `BB8A27E0-C37C-11E3-B953-0228AC012A70` on service `A08F7710-C37C-11E3-99CC-0228AC012A70`.

The 19-byte command is `3a 11 05 00 40 OP R G B DIM SPEED 01 18 00 00 00 00 00 00`. Send 14 copies at 120 ms intervals. Save a color with `0b → 0d → 0b` on one connection.

Require `3a 11 05 a0 41 MASK 00 DIM` followed by 11 opaque bytes. Reject command echoes. The mask uses `0x80` for fan, `0x40` for white, `0x20` for RGB, `0x10` for sweep and `0x08` for favorite.
