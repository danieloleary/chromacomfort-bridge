# ChromaComfort Bridge

Set it once. Forget it forever.

HomeKit, Home Assistant, and MCP for the ChromaComfort fan you already own.

The Mac talks to one fan over Bluetooth. The controller checks status after writes and turns off loads that run too long. Color overwrites Favorite 1 and is only known from the last command. Keep the Mac awake and within range.

[Operator guide](docs/AGENTS.md) · [The BLE protocol](docs/PROTOCOL.md)

[Homebridge setup](homebridge/README.md) adds a fan and two lights to Apple Home.

[Experimental MCP server](mcp/README.md) controls the fan over stdio. Use `--demo` for a simulated fan.

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
