# ChromaComfort Bridge for Homebridge

Start the Mac bridge and complete setup. On the same Mac, from the release folder, run

```sh
npm install -g ./homebridge
```

Use the global npm prefix your Homebridge service loads. Add **ChromaComfort Bridge** in Homebridge. The plugin defaults follow the local v1.0.0 installer. For the house brain on port 8935, set both URLs explicitly.

## Configuration

Edit the existing platform in the `platforms` array or add this object once. Use the port the controller opens on your Mac. Save and restart Homebridge.

```json
{
  "platform": "ChromaComfortBridge",
  "name": "Guest Bath Fan",
  "stateUrl": "http://127.0.0.1:8935/state",
  "cmdUrl": "http://127.0.0.1:8935/cmd",
  "pollSeconds": 15
}
```

Homebridge reads `stateUrl` every 15 seconds and sends changes to `cmdUrl`. You can set the poll interval from 5 to 60 seconds in the Homebridge UI.

## Three accessories

- **Guest Bath Fan** turns ventilation on or off. The fan has one speed.
- **Guest Bath Light** turns the white light on or off and adjusts brightness.
- **Guest Bath Color** sets the color and brightness. Choosing a color replaces Favorite 1. Turning off color leaves the fan and timer alone.

## Voice

In Apple Home, open each accessory’s settings. Name the tiles **Guest Bath Fan**, **Guest Bath Light** and **Guest Bath Color**. Put all three in **Guest Bathroom**. Room assignment happens in the Home app. The plugin cannot assign a room.

Say “Hey Siri, guest bathroom light off” to turn off the white light.

## Auto-off

The brain handles auto-off for Homebridge commands. Use a timer pill in the controller, send “fan for 30” to `POST /phrase`, or ask an agent to run the fan for 30 minutes. The one-shot timer turns off the fan and all lights together.

The standing max-run guard works even when nobody sets a timer. Our house uses **30 minutes for the fan** and **120 minutes for the light**. In the controller, open **Settings**, enable **Auto-off** and change **Fan limit in minutes** and **Light limit in minutes**. Zero disables that limit. The guard can stop a load before the shared timer expires.

## Limitations

- The light reports mode and brightness. The color is the last one commanded. After a restart, choose a hue before turning on the color light.
- Keep the Mac awake and within Bluetooth range. Allow about half a minute after the timer expires for the radio to connect, send a burst and verify that the fan and lights are off.
- Apple Home can return before Bluetooth finishes. Check the tile after the next poll. The plugin reports unavailable when it loses the fan.

Requires macOS, Homebridge 2 and Node 22.20+, 24 or 26. This package ships with the release.

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
