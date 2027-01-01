# ChromaComfort Bridge for Homebridge

Set up the [ChromaComfort controller](https://github.com/danieloleary/chromacomfort-bridge#setup) first. The controller handles Bluetooth. This plugin talks to it over HTTP. Install **homebridge-chromacomfort** in the Homebridge UI or use the global npm prefix that your Homebridge service loads.

```sh
npm install -g homebridge-chromacomfort
```

Add **ChromaComfort Bridge** in Homebridge. Check the controller's address with a read-only GET to `/state`. Look for `reached`, `bluetooth` and `maxrun`. The plugin defaults to loopback port 8935. For the v1.0.0 Mac installer on the same host, use port 8931 for both URLs. For manual setup, add this object once to the platforms array, save and restart Homebridge.

```json
{
  "platform": "ChromaComfortBridge",
  "name": "Bathroom Fan",
  "stateUrl": "http://127.0.0.1:8931/state",
  "cmdUrl": "http://127.0.0.1:8931/cmd",
  "pollSeconds": 15
}
```

The plugin adds a fan, a white light and a color light. The fan has on and off controls. Choosing a color replaces Favorite 1. After a restart, select a hue before turning on the color light. Turning off color leaves the fan and timer alone. The bridge reports unavailable when it loses the fan. Apple Home can return before a slow Bluetooth transaction finishes. Check the tile again after the next poll.

Requires Homebridge 2 and Node 22.20+, 24 or 26. The public controller installer requires macOS. The plugin expects both URLs to share an origin and accepts no bearer token. Use loopback for the v1.0.0 controller. On a LAN with an unauthenticated controller, anyone on that network can operate the fan. Keep it on a trusted network. HTTP sends data in plain text.

The plugin reports a communication error for readings over two minutes old. An unconfirmed write returns an error after 2.5 seconds while the controller finishes the request. Check the next poll before retrying. If the controller has forgotten the last color, choose a hue before switching on the color light.

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
