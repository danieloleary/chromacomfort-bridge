# ChromaComfort Bridge for Homebridge

In Apple Home, “Hey Siri, turn off the bathroom fan” should turn off the fan. If you’ve named all three tiles “Bathroom,” you’re going to have a longer conversation than you wanted.

## Install

Finish [setup on the Mac](../README.md#setup). Use Homebridge 2 and Node 22.20 or later in the 22 series, Node 24 or Node 26. The plugin ships in the release folder. From that folder, run this with the global npm prefix your Homebridge service uses.

```sh
npm install -g ./homebridge
```

Add **ChromaComfort Bridge** in Homebridge. The defaults point to the local v1.0.0 bridge. If you use the live brain on 8935, set both URLs in the `platforms` array. Edit the existing entry or add it once.

```json
{
  "platform": "ChromaComfortBridge",
  "name": "Bathroom Fan",
  "stateUrl": "http://127.0.0.1:8935/state",
  "cmdUrl": "http://127.0.0.1:8935/cmd"
}
```

Save and restart Homebridge. The plugin checks `/state` every 15 seconds. You can set the interval from 5 to 60 seconds in Homebridge.

## Name the tiles

Put the three tiles in the same room in Apple Home. With the default name you get **Bathroom Fan**, **Bathroom White** and **Bathroom Color**. The fan has one speed. On an FG cover, use the wall switch for the fan and the two light tiles for the light.

Both light tiles can dim the light. Choosing a color replaces Favorite 1. The fan reports the mode and brightness. The bridge remembers the last color it sent. After a restart, pick a color before turning on the color tile. Turning off color leaves the fan and timer alone.

## Let the Mac turn it off

The Mac handles Auto-off even when you use Siri. Read the live limits from `/state` under `maxrun` or open **Settings** in the controller. To set a one-time timer, turn on the fan and tap a time in the controller. That timer turns off the fan and all the lights.

Keep the Mac awake and within Bluetooth range. Apple Home can finish before the fan answers. Check the tile after the next poll. If the plugin loses the fan, Apple Home shows the accessories as unavailable.

This is an unofficial plugin. Broan-NuTone has no affiliation with it and hasn’t endorsed it.
