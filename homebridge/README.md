# ChromaComfort Bridge for Homebridge

Start the Mac bridge and complete setup. On the same Mac, from the release folder, run

```sh
npm install -g ./homebridge
```

Use the global npm prefix your Homebridge service loads. In Homebridge, add **ChromaComfort Bridge** and restart the bridge. The defaults use loopback port 8931. For manual platform setup add this object to the platforms array.

```json
{"platform":"ChromaComfortBridge","name":"Bathroom Fan"}
```

The plugin adds a fan, a white light and a color light. The fan has on and off controls. Choosing a color replaces Favorite 1. After a restart, select a hue before turning on the color light. Turning off color leaves the fan and timer alone. The bridge reports unavailable when it loses the fan. Apple Home can return before a slow Bluetooth transaction finishes. Check the tile again after the next poll.

Requires macOS, Homebridge 2 and Node 22.20+, 24 or 26. This package ships with the release.

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
