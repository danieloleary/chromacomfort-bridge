<img src="https://raw.githubusercontent.com/danieloleary/chromacomfort-bridge/50a76357f0b71b1a474a5c07b6b4f304218582db/homebridge/icon.png" width="96" alt="The smiling ChromaComfort fan grille">

# ChromaComfort Bridge for Homebridge

Turn on the bathroom fan from Apple Home. Use the white light for getting ready and the color light for winding down. A nearby Mac runs [ChromaComfort Bridge](https://github.com/danieloleary/chromacomfort-bridge#setup) and talks to the fan over Bluetooth.

**Choosing a color replaces Favorite 1 on the fan.** The fan reports brightness and mode. The bridge remembers the last color you chose.

## Install

Finish setup in ChromaComfort Bridge first. Keep the Mac awake and within Bluetooth range. Use Homebridge 2 with Node 22.20 or later in the 22 series, Node 24 or Node 26.

Search for **homebridge-chromacomfort** in Homebridge, or install it in the global npm prefix used by your Homebridge service.

```sh
npm install -g homebridge-chromacomfort
```

## Connect the fan

1. Open **ChromaComfort Bridge** in Homebridge. Leave **Fan name in Apple Home** as Bathroom Fan or use your room name followed by Fan.
2. Enter the address you use to open the bridge in a browser. Keep http://127.0.0.1:8935 for the default local bridge. If you used the v1.0.0 Mac installer, enter http://127.0.0.1:8931.
3. Select **Check again**. When the page says **Bridge and fan reached**, check the model and auto-off limits. Leave the check interval at 15 seconds to start.
4. Save and restart Homebridge. Look for Bathroom Fan, Bathroom Light and Bathroom Color in Apple Home.

The settings page reads the last reported status on this computer. It can show **Not reported** on older controllers that lack model information. Change the limits in the ChromaComfort app.

## Manual setup

Add one entry to the Homebridge platforms array. This example uses the default address.

```json
{
  "platform": "ChromaComfortBridge",
  "name": "Bathroom Fan",
  "baseUrl": "http://127.0.0.1:8935",
  "pollSeconds": 15
}
```

Existing `stateUrl` and `cmdUrl` settings still work together. To switch to one address, remove both and set `baseUrl` to their shared origin. The plugin adds the `/state` and `/cmd` paths for you.

Use loopback for the Mac installer. The plugin works with a trusted HTTP or HTTPS controller that needs no bearer token. Anyone with network access to an unprotected controller can operate the fan. HTTP sends data in plain text.

## What you can control

- **Fan** switches ventilation on or off at one speed.
- **Light** switches to white and adjusts brightness.
- **Color** sets the hue and brightness. Turning it off leaves the fan and timer alone.

## If Apple Home shows No Response

| What you see | What to try |
| --- | --- |
| The bridge is offline | Open the address on the Homebridge computer. Check the port and start ChromaComfort Bridge. |
| The fan is busy or unreachable | Check the wall switch and Bluetooth. Close the official phone app and check again. |
| The reading is old | Homebridge treats readings over two minutes old as unavailable. Check the controller for a fresh reading. |
| A command times out | Apple Home can report an error after 2.5 seconds while the bridge finishes. Wait for the next check before retrying. |
| Color will not turn on after a restart | Choose a hue first if the bridge has forgotten the last color. |

[Controller setup](https://github.com/danieloleary/chromacomfort-bridge#setup) · [Report a problem](https://github.com/danieloleary/chromacomfort-bridge/issues)

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
