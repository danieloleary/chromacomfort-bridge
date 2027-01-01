# ChromaComfort Bridge

![ChromaComfort Bridge. Set it once. Forget it forever.](assets/hero.webp)

**HomeKit, Home Assistant, and MCP for the ChromaComfort fan you already own.**

[Try the live demo](https://danieloleary.github.io/chromacomfort-bridge/) · [Set up the Mac](#setup) · [How we cracked it](docs/HOW-IT-WAS-CRACKED.md)

<img src="assets/demo.gif" alt="The controller turns the fan on and cycles through five colors in demo mode." width="310">

We had a perfectly good bathroom fan and a dead app. The fan could light up in a dozen colors. All we wanted was to turn it on, leave the room and have it turn itself off.

So we listened to what it said over Bluetooth. We got the packet length wrong. We figured out how to save a color. We learned that the iPhone could grab the connection and hold on to it.

Now a Mac nearby does the work. Tap a color in the browser. Turn on the fan in Apple Home. Set a timer with a shortcut. Ask an agent to run the fan for 20 minutes. If you forget, the bridge has a backup timer for the fan and the lights.

<img src="assets/surfaces/phone.webp" width="270" alt="Phone controller concept"> <img src="assets/surfaces/home.webp" width="270" alt="Apple Home tiles concept"> <img src="assets/surfaces/siri.webp" width="270" alt="Siri timer request concept">

*Concept art for the phone, Apple Home and a Siri shortcut. The animation above is the working controller in demo mode.*

## Limits

- **One fan per Mac daemon.** Keep the Mac awake, in Bluetooth range and signed in. The max-run guard needs a working connection. The defaults are 60 minutes for the fan and 120 for the lights.
- **Color is last-commanded.** The fan reports brightness and mode. It cannot report its color. After a restart, color is unknown until you set it.
- **Setting a color overwrites Favorite 1.** That’s the only slot this fan has for a saved color.
- **The wall control and the bridge take turns.** A command can wait while the wall control or phone app holds the connection.
- **The fan has one speed.** The bridge controls ventilation and lighting. Speaker audio stays with your usual Bluetooth player.

## Compatibility

| Model | Bridge support |
| --- | --- |
| SPKN110RGBL | Tested on a real unit |
| SPK110RGBL | Expected, same family |
| FG600RGB | Expected, same family |
| FG800RGB | Expected, same family |
| AER110RGBL, AERN110RGBL and other AER models | Unsupported |

If you have one of the expected models, [tell us what worked](https://github.com/danieloleary/chromacomfort-bridge/issues/new). Include the model and what the wizard showed. Leave out device IDs.

This bridge requires a Mac. For other setups, see the [Linux bridge](https://github.com/Relkci/ChromaComfort-HomeAssistant-Control), the [ESP32 BLE work](https://github.com/widowsson7/chromacomfort-ble-mqtt) and the [community Home Assistant project that lists AER models](https://github.com/seeloesix/chromacomfort_hass_int).

## Network security

ChromaComfort Bridge is built for a trusted home network. The phone GUI connects to the Mac over your home LAN. Anyone on that network can reach the API and control the fan and lights without a token. Do not expose the bridge beyond your home network.

## Setup

<img src="assets/icon.png" width="82" alt="ChromaComfort Bridge app icon">

**About five minutes, one click is yours.** Use a Mac running macOS 13 or later. Turn on the wall switch and Bluetooth. Close the official phone app.

Paste this into Terminal on the Mac. The installer checks the ports, installs the app and starts the two login agents. It uses Node 22 or newer and downloads a checked copy of Node 24 if needed.

```sh
dir=$(mktemp -d) && curl -fsSL https://github.com/danieloleary/chromacomfort-bridge/releases/download/v1.0.0/ChromaComfort-Bridge.tar.gz | tar -xz -C "$dir" && "$dir/install.sh"
```

The installer opens the controller in your browser. The home brain uses [http://127.0.0.1:8935/](http://127.0.0.1:8935/) on the Mac. Click **Allow** when macOS asks for Bluetooth access. The wizard shows the signal as soon as it finds the fan. If there’s more than one, pick yours. No address, PIN or config file to type.

**Test the fan** checks the link, reads status and briefly runs the fan. **Try green** is optional. It overwrites Favorite 1 and asks you to confirm the color by eye.

<img src="assets/setup.png" width="225" alt="The four setup checks with simulated signal strength"> <img src="assets/notice.png" width="225" alt="The Favorite 1 overwrite notice"> <img src="assets/green.png" width="225" alt="The color check asks Did it turn green?">

*Setup screens from the working demo.*

<img src="assets/live.png" width="310" alt="The live controller on a phone-sized screen, with the fan and lights off.">

*Live controller connected to the tested fan.*

### One controller, three places

- **On your Mac or phone** open the controller in a browser. On your phone, replace `127.0.0.1` with the Mac’s LAN address and keep the same port.
- **In a Muse Space** the same HTML can use a configured API base. It shows live controls when the Mac is reachable and demo mode when it’s away. The Space is a separate build.
- **On GitHub Pages** the [demo](https://danieloleary.github.io/chromacomfort-bridge/) runs entirely in your browser. Try **Simulate busy fan** and **Simulate restart** in Settings.

### Apple Home through Homebridge

On the same Mac, with Homebridge 2 and Node 24, run this from a terminal that uses Homebridge’s npm prefix.

```sh
dir=$(mktemp -d) && curl -fsSL https://github.com/danieloleary/chromacomfort-bridge/releases/download/v1.0.0/ChromaComfort-Bridge.tar.gz | tar -xz -C "$dir" && npm install -g "$dir/homebridge"
```

Add **ChromaComfort Bridge** in Homebridge and restart it. You get a fan, a white light and a color light. The defaults use the local bridge. [Plugin details](homebridge/README.md)

### Home Assistant

Use the [REST setup](docs/HOME-ASSISTANT.md) for fan and light switches, a color action and state polling. A native integration is on the roadmap.

### MCP (experimental)

From the extracted release folder, install the server and try it with a simulated fan.

```sh
npm ci --prefix mcp
node mcp/server.js --demo
```

Point your agent at the absolute path to `mcp/server.js` over stdio. Drop `--demo` and set `CHROMA_API` to the [brain’s base URL](docs/AGENTS.md#connection) to use the Mac’s fan. Try `chroma_run_fan_for` with `{"minutes":20}`. The timer stops the fan and both lights.

[Client setup](mcp/README.md) · [Live MCP session](docs/MCP-TEST.md) · [Agent and HTTP reference](docs/AGENTS.md)

<img src="assets/surfaces/agent.webp" width="350" alt="Agent calling the timed fan tool"> <img src="assets/surfaces/pages.webp" width="350" alt="Browser demo illustration">

*Concept art for the agent and the browser demo.*

## Troubleshooting

Open **Doctor** to check Bluetooth permission, fan reachability, the Mac bridge and the Homebridge link.

| What you see | What to try |
| --- | --- |
| Fan missing | Check the wall switch. Close the official app and wait for the next scan. |
| Commands take a while | Move the Mac closer. Give the wall control time to release Bluetooth. |
| Wrong color | Pick the color again. The bridge handles the three-step favorite save and waits at least five seconds between saves. |
| Bluetooth denied | Open **System Settings → Privacy & Security → Bluetooth**. Enable **ChromaComfort Bridge** and reload. |
| Homebridge unavailable | Check the platform and the Mac’s local bridge. The doctor uses recent Homebridge polls. |
| Timer missed | Wake the Mac, check the fan and tap **All off**. |

## What’s next

1. [Matter over Wi-Fi or Ethernet](https://github.com/danieloleary/chromacomfort-bridge/issues/30). The Mac will join the Matter fabric and bridge the fan over the home network. The fan has no Thread radio and cannot gain one.
2. [Native Home Assistant integration](https://github.com/danieloleary/chromacomfort-bridge/issues/31).

[Protocol reference](docs/PROTOCOL.md) · [MIT license](LICENSE)

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
