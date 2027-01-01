# ChromaComfort Bridge over MCP

“Is the fan on?” is a good first question. It’s also a good last question after you ask an agent to turn it off.

The MCP server is experimental. Use Node 24. From the project folder, run `npm ci --prefix mcp`. Give your client the absolute path to `mcp/server.js` and use stdio.

## Try it with a simulated fan

The demo runs inside the server process. Replace the path below with yours.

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

Call `chroma_get_state` for a fresh reading. Try `chroma_run_fan_for` with `{"minutes":20}`. It turns on the fan and sets the timer. The reply gives you the deadline in `timer_until`. When time’s up, the bridge turns off the fan and both lights.

To stop sooner, call `chroma_all_off`. Check again with `chroma_get_state`. The five flags should be false and `timer_until` should be null.

## Use the real fan

Remove `--demo`. Set `CHROMA_API` in the client’s environment to the controller’s base URL. On our Mac that’s `http://127.0.0.1:8935`. Check `/state` first. The server’s built-in address follows the v1.0.0 installer.

From another machine, use the Mac’s LAN address on a trusted home network. On the live brain anyone on that network can control the fan. For v1.0.0, enable LAN access on the Mac and set `CHROMA_TOKEN` in the client’s environment. Keep the token private.

Read the live limits from `/state` under `maxrun`. They can stop the fan or lights before the timer runs out. Give each call time to finish. A timed run sends two commands. If the call times out, check the fan before retrying.

Both color tools overwrite Favorite 1. Tell the user before you call them. The fan reports the mode and brightness. The RGB in the reply is the last color the bridge sent.

[Tools, colors and HTTP commands](../docs/AGENTS.md) · [A live session](../docs/MCP-TEST.md)

This is an unofficial project. Broan-NuTone has no affiliation with it and hasn’t endorsed it.
