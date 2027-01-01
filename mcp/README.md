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

Remove `--demo` for the real fan on the same Mac. The default API is `http://127.0.0.1:8931`. For a trusted LAN set `CHROMA_API` and `CHROMA_TOKEN` in the client environment. Keep the token private. The demo runs entirely in the server process.

Try `chroma_get_state`, then `chroma_run_fan_for` with `{"minutes":20}`. The timer stops both lights and the fan. Color tools overwrite Favorite 1. The returned RGB is last-commanded only. The fan reports mode and brightness, and cannot report hue.

[Tools and safety rules](../docs/AGENTS.md) · [Live session](../docs/MCP-TEST.md)

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
