# ChromaComfort Bridge operator contract

Read [the frame reference](PROTOCOL.md) before making changes to the transport. Service `A08F7710-C37C-11E3-99CC-0228AC012A70`, notify `B34AE89E-C37C-11E3-940E-0228AC012A70`, write `BB8A27E0-C37C-11E3-B953-0228AC012A70`. Commands are 19 bytes, `3a 11 05 00 40 OP R G B DIM SPEED 01 18 00 00 00 00 00 00`. Repeat 14 times at 120 ms. Save colors with `0b → 0d → 0b` in one link. Require status `3a 11 05 a0 41 MASK 00 DIM` plus 11 opaque bytes. Mask bits are fan 0x80, white 0x40, RGB 0x20, color sequence 0x10, favorite 0x08. Never trust echoed state.

## HTTP

House brain `http://127.0.0.1:8935`. For the packaged bridge, use the address opened by the installer. Use JSON with Content-Length up to 8192 bytes. Treat 400 as an input error, 401 as an authorization failure, 404 as an unknown route and 503 as unavailable. A failure may include a state snapshot. Check `updated_at`, `reached`, `problem`, `busy` and `unreachable`. Null flags are unknown. A snapshot can be cached. Request a fresh read before acting on an old sample.

| Method and path | Body or result |
| --- | --- |
| GET / | HTML |
| GET /state | Flags, brightness, last_color_rgb, updated_at, timer_until, bluetooth, maxrun and reachability |
| GET /discover | Candidates with local IDs, compatibility and RSSI |
| GET /phrases | [Phrase examples](PHRASES.md#phrase-table), actions and usage counts |
| POST /phrase | `{"text":"fan for 30"}` returns action and state. Unknown text returns suggestions without executing a command |
| POST /settings | Partial object with maxRunFanMinutes, maxRunLightMinutes (0–10080), maxRunEnabled (boolean), colorSaveMinIntervalSeconds (5–86400) |
| POST /cmd | One command below |
| POST /authorize | Local owner only. Start the Bluetooth permission flow |
| POST /select | Local owner only. `{"id":"ID from discovery"}` |
| POST /test | Local owner only. Fresh read, fan on and off. Requires fan off |
| POST /notice | Acknowledge the Favorite 1 notice |
| POST /answer | `{"green":true}` records a human answer |
| GET /lan, POST /lan | Local owner only. Read the token or set `{"enabled":true}` |

The GUI sends its phrase chips to the brain. Agents use MCP descriptions to choose typed tools. Use the [phrase reference](PHRASES.md) for direct HTTP, including “I pooped” and “Grandpa pooped.”

Command bodies

- `{"type":"read"}` requests a new status.
- `{"type":"fan","on":true}`, `{"type":"white","on":false}` accept boolean on.
- `{"type":"color","rgb":[0,255,0],"brightness":80}` overwrites Favorite 1. RGB bytes are 0–255. Brightness is 1–100.
- `{"type":"brightness","value":30}` requires an active light and known color for RGB.
- `{"type":"backwhite"}` returns to white at 100%. `{"type":"coloroff"}` stops color without cycling the fan or clearing the timer.
- `{"type":"timer","minutes":20,"target":"all"}` sets one shared deadline. Zero cancels it.
- `{"type":"alloff"}` verifies all five bits clear and cancels the timer.

## Auto-off

Use “fan for 30” at `POST /phrase`, a GUI timer pill or `chroma_run_fan_for` over MCP. A one-shot timer stops the fan and lights together. The standing max-run guard stops each load at its continuous limit even without a timer. Defaults are 60 minutes for the fan and 120 for lights. To match the house, enable **Auto-off** in **Settings** and set fan to 30 and light to 120, or send `{"maxRunFanMinutes":30,"maxRunLightMinutes":120,"maxRunEnabled":true}` to `POST /settings`. Zero disables an individual limit.

## Limitations

Allow about half a minute after expiry for the radio to connect, send a burst and verify the off command. Read fresh status before reporting success. The Mac must stay awake and in range.

Party mode is not yet working. The tested unit sets the color but leaves the sweep bit off even with the vendor app’s own frame. The bridge reports failure. The `sweep` command takes a boolean `on` and requires readback.

The save queue coalesces adjacent pending colors and enforces the minimum interval even across a restart. Never infer hue from the favorite bit. Tell the user before replacing Favorite 1.

## Homebridge

The [three accessories and voice setup](../homebridge/README.md) use the brain’s timer and max-run guard. The color tile shows the last commanded color. The platform polls /state with `X-Chroma-Client: homebridge`. The doctor reports a recent poll for 45 seconds. A busy, unreachable or invalid state makes the accessories unavailable. A HAP setter can return after 2.5 seconds while the serialized HTTP command continues. Check the next poll. Color off uses coloroff. The fan has no speed control.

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
| chroma_set_max_run | `{"fan_minutes":30,"light_minutes":120,"enabled":true}` | Update limits |

Use either a name from [the palette](../daemon/palette.json) or an RGB triplet. Default brightness is 100. Timed runs accept 1–10080 whole minutes. The timer and limits also accept zero. Timed calls perform two requests. If the timer fails, check the active load immediately.

## Local network

The default listener is loopback. In Settings the owner can enable LAN access. The brain generates a token and restarts. Supply `Authorization: Bearer TOKEN` for remote calls. The local owner can disable access to revoke it. Keep it out of URLs, logs, prompts and public files. CORS allows any origin to read permitted responses. Cross-origin calls require a token, including from local pages. The owner endpoints require loopback and a matching origin or a local non-browser client. HTTP is unencrypted. Use only on a trusted private network.
