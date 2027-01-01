# ChromaComfort Bridge operator contract

## Connection

Use `http://127.0.0.1:8935` as the brain's base URL on the Mac. From another device on the trusted home LAN, replace `127.0.0.1` with the Mac's LAN address and keep the port. Set `CHROMA_API` to the same base URL for MCP.

Before guessing phrase wording, call `GET /phrases`. Choose a returned `phrase` by its `action` and send it as `text` to `POST /phrase`.

## Doctor

Verify that the client's port matches [Connection](#connection). Append `/state` to the base URL and send a GET request. Expect JSON with `bluetooth`, `reached` and `timer_until`. If the connection fails or the response belongs to another service, check the address and port before sending commands.

Check `updated_at`, `reached`, `problem`, `busy` and `unreachable`. Null flags are unknown. A snapshot can be cached. Request a fresh read before acting on an old sample.

## HTTP

Send JSON with Content-Length up to 8192 bytes. Treat 400 as an input error, 403 as a denied request, 404 as an unknown route and 503 as unavailable. A failure may include a state snapshot.

| Method and path | Body or result |
| --- | --- |
| GET / | HTML |
| GET /state | Flags, brightness, last_color_rgb, updated_at, timer_until, bluetooth, maxrun and reachability |
| GET /discover | Candidates with local IDs, compatibility and RSSI |
| GET /phrases | Supported phrases, actions and usage counts |
| POST /phrase | `{"text":"fan for 20 minutes"}` returns action and state |
| POST /settings | Partial object with maxRunFanMinutes, maxRunLightMinutes (0–10080), maxRunEnabled (boolean), colorSaveMinIntervalSeconds (5–86400) |
| POST /cmd | One command below |
| POST /authorize | Local owner only. Start the Bluetooth permission flow |
| POST /select | Local owner only. `{"id":"ID from discovery"}` |
| POST /test | Local owner only. Fresh read, fan on and off. Requires fan off |
| POST /notice | Acknowledge the Favorite 1 notice |
| POST /answer | `{"green":true}` records a human answer |

### Command bodies for POST /cmd

- `{"type":"read"}` requests a new status.
- `{"type":"fan","on":true}`, `{"type":"white","on":false}`, `{"type":"sweep","on":true}` accept boolean on.
- `{"type":"color","rgb":[0,255,0],"brightness":80}` overwrites Favorite 1. Choose RGB bytes from the [color palette](#color-palette) or supply three values from 0 to 255. Brightness is 1–100.
- `{"type":"brightness","value":30}` requires an active light and known color for RGB.
- `{"type":"backwhite"}` returns to white at 100%. `{"type":"coloroff"}` stops color without cycling the fan or clearing the timer.
- `{"type":"alloff"}` verifies all five bits clear and cancels the timer.

### Run for N minutes

Turn the requested load on first. After it succeeds, set the timer. For a 20-minute fan run, send two separate requests to `POST /cmd` in this order.

1. `{"type":"fan","on":true}`
2. `{"type":"timer","minutes":20,"target":"all"}`

For a timed light, use a light-on command in step 1. For example, `{"type":"color","rgb":[168,216,234],"brightness":80}` turns on sea foam and overwrites Favorite 1. Use 1–10080 whole minutes in step 2 and check `timer_until` in the response. If the timer fails, check the active load immediately.

A timer by itself sets or replaces the shared deadline and starts nothing. The only accepted `target` is `"all"`. At expiry the bridge turns off the fan and all lights together. Set `minutes` to zero to cancel the timer.

The guard tracks continuous on time. Default limits are 60 minutes for the fan and 120 for lights. Zero disables an individual limit. A timer or limit can expire while the link is busy. Check a new status after expiry. The save queue coalesces adjacent pending colors and enforces the minimum interval even across a restart. Never infer hue from the favorite bit. Tell the user before replacing Favorite 1.

### Color palette

For HTTP, send the RGB triplet in `rgb` with a `brightness` of 1–100. For MCP, use the name in `color` or the triplet in `rgb`.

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

## Homebridge

The platform polls /state with `X-Chroma-Client: homebridge`. The doctor reports a recent poll for 45 seconds. A busy, unreachable or invalid state makes the accessories unavailable. A HAP setter can return after 2.5 seconds while the serialized HTTP command continues. Check the next poll. Color off uses coloroff. The fan has no speed control.

## Experimental MCP

Run `node mcp/server.js` over stdio. Use `--demo` for an isolated simulated fan. Every successful call returns structuredContent and equivalent JSON text. The colorSource field identifies RGB as last-commanded. A tool error has isError true. Read status before retrying. The live session is in [MCP-TEST.md](MCP-TEST.md).

| Tool | Example arguments | Effect |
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
| chroma_set_max_run | `{"fan_minutes":60,"light_minutes":120,"enabled":true}` | Update limits |

Use either a name from the [color palette](#color-palette) or an RGB triplet. Default brightness is 100. Timed runs accept 1–10080 whole minutes. The timer and limits also accept zero. Timed calls perform two requests. If the timer fails, check the active load immediately.

## Network security

ChromaComfort Bridge is built for a trusted home network. The phone GUI connects to the Mac over your home LAN. Anyone on that network can reach the API and control the fan and lights without a token. Do not expose the bridge beyond your home network.

HTTP is unencrypted. Open the controller directly at the brain's address. Browser commands must come from the same origin.

## Radio transport

Read [the frame reference](PROTOCOL.md) before making changes to the transport. Service `A08F7710-C37C-11E3-99CC-0228AC012A70`, notify `B34AE89E-C37C-11E3-940E-0228AC012A70`, write `BB8A27E0-C37C-11E3-B953-0228AC012A70`. Commands are 19 bytes, `3a 11 05 00 40 OP R G B DIM SPEED 01 18 00 00 00 00 00 00`. Repeat 14 times at 120 ms. Save colors with `0b → 0d → 0b` in one link. Require status `3a 11 05 a0 41 MASK 00 DIM` plus 11 opaque bytes. Mask bits are fan 0x80, white 0x40, RGB 0x20, sweep 0x10, favorite 0x08. Never trust echoed state.
