# ChromaComfort Bridge

[![certified-by-homebridge](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/homebridge/plugins/latest/assets/badges/homebridge-chromacomfort.json&style=flat&logo=homebridge&logoColor=white&label=)](https://github.com/homebridge/plugins/wiki/Certified-by-Homebridge)

We wanted the bathroom fan to run for half an hour after a shower. We already knew how to make it run all night. We’d done that.

The fan worked. The light worked. The app had stopped talking to both. So we put a Mac within Bluetooth range and listened. It took us a while to find the extra zero in our first command.

Now I can tell an agent “fan for 30” and go to bed. When the time’s up, the Mac turns off the fan and the lights.

[Try the demo](https://danieloleary.github.io/chromacomfort-bridge/) · [Set up the Mac](#setup) · [How we found the extra zero](docs/HOW-IT-WAS-CRACKED.md) · [Commands for agents](docs/AGENTS.md)

<img src="assets/demo.gif" alt="The controller turns on the simulated fan and cycles through five colors." width="310">

## What if I forget to set a timer?

In the browser, turn on the fan and tap **20 min**. That starts one countdown for the fan and all the lights. Tap **40 min** and the new timer replaces the old one. A timer alone won’t turn anything on.

Even if you skip the timer, **Auto-off** keeps track of how long the fan and the lights have each been on. It can stop either one before a longer timer runs out. In **Settings**, set either limit to zero to turn it off.

Read the live limits from `/state` under `maxrun`. The factory defaults are 60 minutes for the fan and 120 for the lights. We set our fan to 30 minutes.

The Mac needs to stay awake, signed in and close enough to reach the fan. Allow about half a minute after the timer runs out for Bluetooth to finish. If the iPhone app or the wall control has the connection, the Mac has to wait its turn.

## Will it work with mine?

We tested one SPKN110RGBL in our bathroom. It has one fan speed. Keep using your usual Bluetooth player for the speaker.

| Model | What the bridge controls | What we’ve tested |
| --- | --- | --- |
| SPKN110RGBL | Fan and lights | Our bathroom fan |
| SPK110RGBL | Fan and lights | Same family. We still need to try one. |
| FG600RGB and FG800RGB | Lights only | We still need to try both covers. |
| AER110RGBL, AERN110RGBL and other AER models | Unsupported | See the [community Home Assistant integration](https://github.com/seeloesix/chromacomfort_hass_int#supported-models) |

For an FG cover, use the wall switch for the fan. The timer and Auto-off apply to the lights. The v1.0.0 wizard below tests the fan switch, so use it with an SPK fan.

If you try one of these models, [tell us what happened](https://github.com/danieloleary/chromacomfort-bridge/issues/new). Include the model, what the wizard showed and what the light did. Leave out device IDs and tokens.

## Setup

<img src="assets/icon.png" width="82" alt="ChromaComfort Bridge app icon">

Allow about five minutes. You’ll need a Mac running macOS 13 or later. Turn on the wall switch and Bluetooth. Close the official phone app.

Paste this into Terminal on the Mac. The v1.0.0 installer checks the ports, installs the app and starts two login agents. It uses Node 22 or newer and downloads a checked copy of Node 24 if needed.

```sh
dir=$(mktemp -d) && curl -fsSL https://github.com/danieloleary/chromacomfort-bridge/releases/download/v1.0.0/ChromaComfort-Bridge.tar.gz | tar -xz -C "$dir" && "$dir/install.sh"
```

The installer opens the controller in your browser. Keep that address for your clients. Click **Allow** when macOS asks for Bluetooth access. The wizard shows the signal strength. If you see more than one fan, pick yours. You won’t need to type a Bluetooth address or PIN or edit a config file.

Start with the fan off. **Test the fan** reads its status, runs the fan briefly and switches it off again.

**Try green** is optional. It replaces Favorite 1, the only color the fan can save. The fan reports the mode and brightness. It can’t tell us the color, so the wizard asks you. After a restart the bridge needs you to pick a color again.

<img src="assets/setup.png" width="225" alt="The four setup checks with simulated signal strength"> <img src="assets/notice.png" width="225" alt="The warning before replacing Favorite 1"> <img src="assets/green.png" width="225" alt="The wizard asks Did it turn green?">

*The setup screens in the demo.*

<img src="assets/live.png" width="310" alt="The controller on a phone-sized screen with the fan and lights off.">

*The controller connected to our fan.*

## Use it from your phone

Each Mac runs one fan. Our [controller](http://127.0.0.1:8935/) listens on port 8935. On your phone, use the Mac’s LAN address with that port. Anyone on the network can control the fan and lights. Keep it on a trusted home network.

With v1.0.0, open **Settings** on the Mac and choose **Allow local network access**. After the bridge restarts, copy the bearer token from **Settings**. Use the port the installer opened and enter the token on your phone. Keep it private. Both versions use plain HTTP.

The [GitHub Pages demo](https://danieloleary.github.io/chromacomfort-bridge/) runs a simulated fan in your browser. Pick a color, then try **Simulate restart** in **Settings**. Try **Simulate busy fan** to see what happens when the wall control gets there first.

A separate Muse Space build uses the same HTML. Set its API address to reach the Mac. If it can’t reach the Mac on the first try, it opens the demo.

<img src="assets/surfaces/phone.webp" width="270" alt="Phone controller concept"> <img src="assets/surfaces/home.webp" width="270" alt="Apple Home tiles concept"> <img src="assets/surfaces/siri.webp" width="270" alt="Siri timer request concept">

*These are sketches of the phone, Apple Home and a Siri shortcut. The animation at the top shows the working demo.*

## Apple Home

On the same Mac, use Homebridge 2 and Node 24. Run this in a terminal that uses Homebridge’s npm prefix.

```sh
dir=$(mktemp -d) && curl -fsSL https://github.com/danieloleary/chromacomfort-bridge/releases/download/v1.0.0/ChromaComfort-Bridge.tar.gz | tar -xz -C "$dir" && npm install -g "$dir/homebridge"
```

Add **ChromaComfort Bridge** in Homebridge and restart it. The defaults match the v1.0.0 installer. If your controller uses 8935, [set both URLs](homebridge/README.md).

You get three tiles in Apple Home. One runs the fan, one dims the white light and one sets the color. You can also set a timer with a shortcut.

## Home Assistant

The [Home Assistant guide](docs/HOME-ASSISTANT.md) shows how to poll the bridge, add switches for the fan and white light and set a color. It includes the token setup for v1.0.0.

## Ask an agent

MCP is experimental. To try it with a simulated fan, run these commands from the extracted release folder.

```sh
npm ci --prefix mcp
node mcp/server.js --demo
```

Point your client at the absolute path to `mcp/server.js` over stdio. To use the real fan, remove `--demo` and set `CHROMA_API` to the controller’s address. Try `chroma_run_fan_for` with `{"minutes":20}`. It starts the fan, then sets the timer for the fan and both lights.

You can also send `{"text":"fan for 30"}` to `POST /phrase`. Check `GET /phrases` for examples. The [agent guide](docs/AGENTS.md) has the commands, colors and a way to check that everything turned off.

[Set up MCP](mcp/README.md) · [Read a live session](docs/MCP-TEST.md)

<img src="assets/surfaces/agent.webp" width="350" alt="Agent calling the timed fan tool"> <img src="assets/surfaces/pages.webp" width="350" alt="Browser demo illustration">

*Sketches of the agent and the demo.*

## Troubleshooting

Open **Doctor** to check Bluetooth permission, the fan, the Mac bridge and the last Homebridge poll.

| What happened? | What to try |
| --- | --- |
| The fan disappeared. | Check the wall switch. Close the phone app and wait for the next scan. |
| A command takes a while. | Move the Mac closer. Let the wall control finish. In our test, setting a color took 13 seconds and **All off** took 17. |
| The color is wrong. | Pick it again. Saving takes three steps. The bridge waits at least five seconds between saves. |
| Party mode leaves the light on one color. | On our fan the sweep bit stays off. The bridge reports a failure. [Scenes are on the backlog.](https://github.com/danieloleary/chromacomfort-bridge/issues/51) |
| macOS denied Bluetooth access. | Open **System Settings → Privacy & Security → Bluetooth**. Enable **ChromaComfort Bridge** and reload. |
| Apple Home says the fan is unavailable. | Check the platform in Homebridge and the two URLs. Give it another poll. |
| The timer ran out and the fan is still on. | Wake the Mac, check the fan and tap **All off**. |
| The phone shows a different page. | Check the port from the phone. Another app can own that port on the LAN even when the Mac opens the right page. |

## What’s next

[Follow the backlog](https://github.com/danieloleary/chromacomfort-bridge/issues) or [read the pull requests](https://github.com/danieloleary/chromacomfort-bridge/pulls).

We’d like to [bridge the fan to Matter](https://github.com/danieloleary/chromacomfort-bridge/issues/30) over Wi-Fi or Ethernet. The Mac would join the Matter network. The fan has no Thread radio. A [native Home Assistant integration](https://github.com/danieloleary/chromacomfort-bridge/issues/31) is on the list too.

Thanks to [Relkci](https://github.com/Relkci/ChromaComfort-HomeAssistant-Control) for the Linux bridge, [widowsson7](https://github.com/widowsson7/chromacomfort-ble-mqtt) for the ESP32 work and [seeloesix](https://github.com/seeloesix/chromacomfort_hass_int) for the Home Assistant integration that lists the AER models. If you’re running Linux or an ESP32, start there. This bridge needs a Mac.

[The Bluetooth protocol](docs/PROTOCOL.md) · [MIT license](LICENSE)

This is an unofficial project. Broan-NuTone has no affiliation with it and hasn’t endorsed it.
