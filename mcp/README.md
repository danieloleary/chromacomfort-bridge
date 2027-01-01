<img src="https://raw.githubusercontent.com/danieloleary/chromacomfort-bridge/50a76357f0b71b1a474a5c07b6b4f304218582db/homebridge/icon.png" width="88" alt="The smiling ChromaComfort fan grille">

# chromacomfort-mcp (experimental)

Use Node 24. Install with `npm install -g chromacomfort-mcp` and configure your MCP client to launch the server over stdio. Start with the simulator.

```json
{
  "mcpServers": {
    "chromacomfort-mcp": {
      "command": "chromacomfort-mcp",
      "args": ["--demo"]
    }
  }
}
```

The demo runs entirely in the server process. For the real fan, complete [controller setup](https://github.com/danieloleary/chromacomfort-bridge#setup) and remove `--demo`. The default API is `http://127.0.0.1:8931` for the v1.0.0 installer. Set `CHROMA_API` in the client environment if your controller uses another address. For the v1.0.0 controller on a trusted LAN, enable LAN access in Settings and set `CHROMA_TOKEN` privately.

Try `chroma_get_state`, then `chroma_run_fan_for` with `{"minutes":20}`. The timer stops both lights and the fan. Color tools overwrite Favorite 1. The returned RGB is last-commanded only. The fan reports mode and brightness, and cannot report hue.

[Tools and safety rules](https://github.com/danieloleary/chromacomfort-bridge/blob/main/docs/AGENTS.md) · [Live session](https://github.com/danieloleary/chromacomfort-bridge/blob/main/docs/MCP-TEST.md)

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
