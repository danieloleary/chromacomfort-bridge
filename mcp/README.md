# chromacomfort-mcp (experimental)

Run `npm ci --prefix mcp` from the project folder. Use Node 24 and point your MCP client at the absolute path to `mcp/server.js` over stdio.

```json
{
  "mcpServers": {
    "chromacomfort-mcp": {
      "command": "node",
      "args": ["/path/to/chromacomfort-bridge/mcp/server.js", "--demo"]
    }
  }
}
```

Remove `--demo` for the real fan on the same Mac. The server defaults to the local v1.0.0 installer’s address. For the house brain, set `CHROMA_API` to `http://127.0.0.1:8935`. For a trusted LAN set `CHROMA_API` and `CHROMA_TOKEN` in the client environment. Keep the token private. The demo runs entirely in the server process.

## Auto-off

Start with `chroma_get_state`. The agent uses the examples in tool descriptions to turn a request into a tool call. “Fan for 30,” “I pooped” and “Grandpa pooped” map to `chroma_run_fan_for` with `{"minutes":30}`. Use any whole number from 1 to 10,080. The one-shot timer stops the fan and lights together. A new timer replaces the previous one.

The standing max-run guard turns off each load even without a timer. Set the house limits with `chroma_set_max_run` and `{"fan_minutes":30,"light_minutes":120,"enabled":true}`. Zero disables that limit. The guard can stop a load sooner than the timer. You can also change both limits under **Settings** in the GUI.

For direct text requests, use the brain’s `POST /phrase` and `GET /phrases`. The GUI chips use the same phrase service. See the [full phrase table](../docs/PHRASES.md#phrase-table).

## Limitations

Keep the Mac awake and in range. Allow about half a minute after expiry for the radio to connect, send a burst and verify the off command. Color tools overwrite Favorite 1. The fan reports mode and brightness. RGB is the last commanded color.

[Tools and safety rules](../docs/AGENTS.md) · [Live session](../docs/MCP-TEST.md)

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
