# ChromaComfort Bridge

![ChromaComfort Bridge. Set it once. Forget it forever.](assets/hero.webp)

**Leave the bathroom. Let the fan turn itself off.**

[Try the live demo](https://danieloleary.github.io/chromacomfort-bridge/) · [Set up the Mac](#setup) · [Phrases](docs/PHRASES.md#phrase-table) · [How we cracked it](docs/HOW-IT-WAS-CRACKED.md)

<img src="assets/demo.gif" alt="The controller turns the fan on and cycles through five colors in demo mode." width="310">

We had a perfectly good bathroom fan and a dead app. We’d leave the fan on after a shower and hear it still running the next morning. We wanted to say “fan for 30” and go to bed.

So we listened to what it said over Bluetooth. We got the packet length wrong. We figured out how to save a color. We learned that the iPhone could grab the connection and hold on to it.

Now a nearby Mac runs the fan, dims the white light and sets colors. Use the browser, Apple Home through Homebridge, Home Assistant or an agent over MCP.

## Auto-off

- **One-shot timer.** Say “fan for 30” to an agent, send the phrase to the brain, or call `chroma_run_fan_for` with `{"minutes":30}`. Use any whole number from 1 to 10,080. In the GUI, turn on the fan and tap a timer pill. The shared timer shuts off the fan and all lights together. A new timer replaces the previous one.
- **Standing max-run guard.** Even if nobody sets a timer, the bridge turns off the fan and light after their own continuous run limits. At our house the fan gets **30 minutes** and the light gets **120 minutes**. A fresh install starts at 60 and 120. The guard can stop a load before a longer timer expires.

Open **Settings**, enable **Auto-off** and change **Fan limit in minutes** and **Light limit in minutes**. Zero disables that limit. You can also set both with `POST /settings` using `{"maxRunFanMinutes":30,"maxRunLightMinutes":120,"maxRunEnabled":true}`.

## Phrases

“I pooped,” “Grandpa pooped” and “someone pooped in the guest bath” each run the fan for 30 minutes. Try them in the [browser demo](https://danieloleary.github.io/chromacomfort-bridge/). The simulated fan answers and starts the countdown.

The brain resolves text sent to `POST /phrase` and lists examples and usage counts at `GET /phrases`. The GUI shows six phrase chips under **Settings**. Agents use the examples in MCP tool descriptions to choose a tool and its arguments. See the [full phrase table](docs/PHRASES.md#phrase-table) and [HTTP examples](docs/PHRASES.md).

<img src="assets/surfaces/phone.webp" width="270" alt="Phone controller concept"> <img src="assets/surfaces/home.webp" width="270" alt="Apple Home tiles concept"> <img src="assets/surfaces/siri.webp" width="270" alt="Siri timer request concept">

*Concept art for the phone, Apple Home and a Siri shortcut. The animation above is the working controller in demo mode.*

## Limitations

- **One fan per Mac daemon.** Keep the Mac awake, signed in and within Bluetooth range. Auto-off needs a working connection.
- **Timing.** The fan and lights usually turn off within about half a minute after the timer expires. The radio connects, sends a burst of commands and verifies the result.
- **Party mode is not yet working.** On the tested unit the color sets, but the sweep bit stays off over this control path, even with the vendor app’s own frame. The bridge reports the failure.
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

If you have one of the expected models, [tell us what worked](https://github.com/danieloleary/chromacomfort-bridge/issues/new). Include the model and what the wizard showed. Leave out device IDs and tokens.

This bridge requires a Mac. For other setups, see the [Linux bridge](https://github.com/Relkci/ChromaComfort-HomeAssistant-Control), the [ESP32 BLE work](https://github.com/widowsson7/chromacomfort-ble-mqtt) and the [community Home Assistant project that lists AER models](https://github.com/seeloesix/chromacomfort_hass_int).

## Setup

<img src="assets/icon.png" width="82" alt="ChromaComfort Bridge app icon">

**About five minutes, one click is yours.** Use a Mac running macOS 13 or later. Turn on the wall switch and Bluetooth. Close the official phone app.

Paste this into Terminal on the Mac. The installer checks the ports, installs the app and starts the two login agents. It uses Node 22 or newer and downloads a checked copy of Node 24 if needed.

```sh
dir=$(mktemp -d) && curl -fsSL https://github.com/danieloleary/chromacomfort-bridge/releases/download/v1.0.0/ChromaComfort-Bridge.tar.gz | tar -xz -C "$dir" && "$dir/install.sh"
```

The installer opens the local controller in your browser. Use the address it opens for your installation. Our house brain listens at [http://127.0.0.1:8935/](http://127.0.0.1:8935/). Click **Allow** when macOS asks for Bluetooth access. The wizard shows the signal as soon as it finds the fan. If there’s more than one, pick yours. No address, PIN or config file to type.

**Test the fan** checks the link, reads status and briefly runs the fan. **Try green** is optional. It overwrites Favorite 1 and asks you to confirm the color by eye.

<img src="assets/setup.png" width="225" alt="The four setup checks with simulated signal strength"> <img src="assets/notice.png" width="225" alt="The Favorite 1 overwrite notice"> <img src="assets/green.png" width="225" alt="The color check asks Did it turn green?">

*Setup screens from the working demo.*

<img src="assets/live.png" width="310" alt="The live controller on a phone-sized screen, with the fan and lights off.">

*Live controller connected to the tested fan.*

### One controller, three places

- **On your Mac** the brain serves the real controls. Under **Settings**, enable local network access to use them from another device. The Mac generates a bearer token. Keep it on your trusted network.
- **In a Muse Space** the same HTML can use a configured API base. It shows live controls when the Mac is reachable and demo mode when it’s away. The Space is a separate build.
- **On GitHub Pages** the [demo](https://danieloleary.github.io/chromacomfort-bridge/) runs entirely in your browser. Try **Simulate busy fan** and **Simulate restart** in Settings.

### Apple Home through Homebridge

On the same Mac, with Homebridge 2 and Node 24, run this from a terminal that uses Homebridge’s npm prefix.

```sh
dir=$(mktemp -d) && curl -fsSL https://github.com/danieloleary/chromacomfort-bridge/releases/download/v1.0.0/ChromaComfort-Bridge.tar.gz | tar -xz -C "$dir" && npm install -g "$dir/homebridge"
```

Add **ChromaComfort Bridge** in Homebridge and restart it. You get a fan, a white light and a color light. The brain handles the shared timer and standing auto-off limits for all three. For a bridge on port 8935, set both URLs in the [plugin configuration](homebridge/README.md#configuration).

In Apple Home, name the tiles **Guest Bath Fan**, **Guest Bath Light** and **Guest Bath Color**. Assign them to **Guest Bathroom** in the Home app. The plugin cannot assign rooms. Now “Hey Siri, guest bathroom light off” turns off the white light. [Voice setup](homebridge/README.md#voice)

### Home Assistant

Use the [REST setup](docs/HOME-ASSISTANT.md) for fan and light switches, a color action and state polling. The guide shows where to put the token. A native integration is on the roadmap.

### MCP (experimental)

From the extracted release folder, install the server and try it with a simulated fan.

```sh
npm ci --prefix mcp
node mcp/server.js --demo
```

Point your agent at the absolute path to `mcp/server.js` over stdio. Drop `--demo` to use the Mac’s fan. Try `chroma_run_fan_for` with `{"minutes":30}`. The timer stops the fan and both lights. Set the standing auto-off limits with `chroma_set_max_run`.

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

### Port collision

Verify a new install from a second device on the network as well as from localhost. Enable LAN access first. If the page shows another service’s error, something else owns that port on that interface. Check the listening addresses with `lsof -nP -iTCP -sTCP:LISTEN`.

Our house stack uses **8935** because another local service owned **8931** on the Mac’s LAN addresses while localhost looked fine. The v1.0.0 installer still opens its original port. Use the port shown by your installation for the controller, Homebridge URLs, MCP and Home Assistant.

## What’s next

1. [Matter over Wi-Fi or Ethernet](https://github.com/danieloleary/chromacomfort-bridge/issues/30). The Mac will join the Matter fabric and bridge the fan over the home network. The fan has no Thread radio and cannot gain one.
2. [Native Home Assistant integration](https://github.com/danieloleary/chromacomfort-bridge/issues/31).

[Protocol reference](docs/PROTOCOL.md) · [MIT license](LICENSE)

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
