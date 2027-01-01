# What the fan says over Bluetooth

We tested one SPKN110RGBL. It takes one Bluetooth Low Energy (BLE) connection at a time. If the phone app has it, the Mac has to wait.

The radio looks for the service below, a manufacturer header of `0a 00` and a known family name. Ours advertised `Chroma-Comfort`. The rest of the manufacturer data can identify your unit. Keep it private.

An advertisement gives you a candidate. Check the characteristics and wait for a valid status frame to confirm the link.

| Role | UUID |
| --- | --- |
| Service | `A08F7710-C37C-11E3-99CC-0228AC012A70` |
| Status, subscribe to notifications | `B34AE89E-C37C-11E3-940E-0228AC012A70` |
| Command, write without response | `BB8A27E0-C37C-11E3-B953-0228AC012A70` |

## Command frame

A command takes exactly 19 bytes. Here’s fan on.

```text
3a 11 05 00 40 01 00 00 00 00 1e 01 18 00 00 00 00 00 00
```

| Offset, zero based | Bytes | Meaning |
| --- | --- | --- |
| 0–4 | `3a 11 05 00 40` | Command header |
| 5 | Opcode | See below |
| 6–8 | R G B | Three unsigned bytes |
| 9 | Dim | 1–100 for brightness, otherwise 0 |
| 10 | `1e` | Default. Use `00` for sweep start |
| 11–12 | `01 18` | Fixed in bridge commands |
| 13–18 | Six zeroes | Padding |

| Hex | Action | Readback |
| --- | --- | --- |
| 01 / 02 | Fan on / off | Fan bit |
| 03 / 04 | White on / off | White bit. On uses dim 100 or requested brightness |
| 05 / 06 | Wall color on / off | The sweep request uses 32 writes. Stop requires sweep and RGB clear |
| 0b / 0c | Activate / deactivate Favorite 1 | Favorite bit |
| 0d | Save Favorite 1 | The favorite bit stays set. It tells you nothing about hue |

## Status frame

Accept exactly 19 bytes. Reject command echoes, malformed frames and any frame with a nonzero byte 6.

| Offset | Content |
| --- | --- |
| 0–4 | `3a 11 05 a0 41` |
| 5 | Bit mask |
| 6 | `00` |
| 7 | Brightness byte |
| 8–18 | Opaque tail. Do not infer RGB from it |

| Mask | Meaning |
| --- | --- |
| `80` | Fan |
| `40` | White |
| `20` | RGB |
| `10` | Sweep |
| `08` | Favorite |
| `04`, `02`, `01` | Uninterpreted |

Check each bit on its own. `88` means the fan and Favorite 1 are on. A zero mask means all five flags are clear. If you get no status, the state is unknown.

## A color takes three bursts

Keep the same connection for all three steps.

1. Activate Favorite 1 with `0b`, RGB zero and dim 100. Wait for the favorite bit.
2. Save the requested RGB with `0d` and dim 100. Wait for status.
3. Activate Favorite 1 with `0b`, the same RGB and the requested dim. Check the favorite bit and brightness.

The fan saves one color. A new one overwrites Favorite 1. If you skip the first step, the old color can come back.

The bridge records the RGB after the sequence succeeds. A restart clears that reading. The fan can still hold its favorite. Changing brightness uses the active mode and skips the save.

To turn off color, try `0c`, then `06` if needed. For all off, try `02`, `04`, `0c` and `06` in order. Stop as soon as the mask shows the fan and all the lights are off.

On our fan, the [party mode request](https://github.com/danieloleary/chromacomfort-bridge/issues/51) leaves the sweep bit off. The bridge reports a failure. The app uses scenes to cycle colors.

## How long to wait

Subscribe before writing. A read can use the first notification. For a normal burst, send the same frame 14 times at 120 ms intervals. If CoreBluetooth blocks writes, wait 25 ms and try again.

After each burst, allow eight seconds for a new status. The mask and brightness must hold steady for 1.5 seconds. Identical notifications leave the clock running.

| Step | Time allowed |
| --- | --- |
| Discover candidates | 4 seconds |
| Find the selected fan | 12 seconds |
| Connect | 10 seconds |
| Find the service, find the characteristics, subscribe | 6 seconds each |

The radio lets go after each transaction. The bridge handles one request at a time. It polls about once a minute and checks timers twice a second.

## When the fan goes quiet

Close the phone app and give the wall control time to finish. The bridge starts retries at 500 ms and backs off to five seconds. The v1.0.0 bridge gives ordinary commands about 30 seconds to retry. The live brain allows up to 60 seconds for switch commands. A transaction already underway can run longer.

A lost reply can mean the fan already saved the color. Wait for a fresh status. The bridge applies the interval between saves again, even after a restart. It keeps the same color throughout the transaction.

Bluetooth stops when the Mac sleeps. Wake it and read the fan again. If the read fails, you still need to check whether the timer turned anything off.
