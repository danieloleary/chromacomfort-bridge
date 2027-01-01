# A fan run over MCP

We asked four questions of an SPKN110RGBL. Was the fan off? Did it turn on? Did `chroma_all_off` stop it? Would a fresh read agree? Yes to all four.

We ran `node mcp/smoke.js --live` on December 31, 2026, Pacific time. The client started the experimental MCP server over stdio and printed the tool names, arguments and full replies. The timestamps below are UTC.

Look at `brightness` and `last_color_rgb`. Both stay put while every light is off. We sent no color command. The fan reports the mode and brightness. The bridge remembers the last color it sent.

Read your live limits from `/state` under `maxrun`. The numbers in this transcript are what the bridge reported that night.

```text
tools/list ["chroma_get_state","chroma_fan","chroma_white_light","chroma_set_color","chroma_set_brightness","chroma_run_fan_for","chroma_run_color_for","chroma_timer","chroma_all_off","chroma_set_max_run"]
tools/call {"name":"chroma_get_state","arguments":{}}
{"fan":false,"white":false,"rgb_on":false,"sweep":false,"favorite":false,"brightness":10,"last_color_rgb":[255,180,90],"updated_at":"2027-01-01T03:43:43Z","timer_until":null,"connected":false,"bluetooth":{"state":"allowedAlways","powered":true},"reached":true,"problem":null,"maxrun":{"fan_limit_min":60,"light_limit_min":120,"fan_on_min":0,"light_on_min":0,"enabled":true},"colorSource":"Last commanded only. The fan does not report RGB."}
tools/call {"name":"chroma_fan","arguments":{"on":true}}
{"fan":true,"white":false,"rgb_on":false,"sweep":false,"favorite":false,"brightness":10,"last_color_rgb":[255,180,90],"updated_at":"2027-01-01T03:43:48Z","timer_until":null,"connected":false,"bluetooth":{"state":"allowedAlways","powered":true},"reached":true,"problem":null,"maxrun":{"fan_limit_min":60,"light_limit_min":120,"fan_on_min":0,"light_on_min":0,"enabled":true},"colorSource":"Last commanded only. The fan does not report RGB."}
tools/call {"name":"chroma_all_off","arguments":{}}
{"fan":false,"white":false,"rgb_on":false,"sweep":false,"favorite":false,"brightness":10,"last_color_rgb":[255,180,90],"updated_at":"2027-01-01T03:43:53Z","timer_until":null,"connected":false,"bluetooth":{"state":"allowedAlways","powered":true},"reached":true,"problem":null,"maxrun":{"fan_limit_min":60,"light_limit_min":120,"fan_on_min":0,"light_on_min":0,"enabled":true},"colorSource":"Last commanded only. The fan does not report RGB."}
tools/call {"name":"chroma_get_state","arguments":{}}
{"fan":false,"white":false,"rgb_on":false,"sweep":false,"favorite":false,"brightness":10,"last_color_rgb":[255,180,90],"updated_at":"2027-01-01T03:43:55Z","timer_until":null,"connected":false,"bluetooth":{"state":"allowedAlways","powered":true},"reached":true,"problem":null,"maxrun":{"fan_limit_min":60,"light_limit_min":120,"fan_on_min":0,"light_on_min":0,"enabled":true},"colorSource":"Last commanded only. The fan does not report RGB."}
```
