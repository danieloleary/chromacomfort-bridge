# ChromaComfort Bridge BLE reference

The SPKN110RGBL uses one BLE connection at a time. The bridge scans for the service below, checks the manufacturer header `0a 00` and the normalized family name, then confirms the characteristics. The observed name is `Chroma-Comfort`. The rest of the manufacturer payload can identify a particular unit. Keep it private. A matching advertisement is a candidate, and only a valid status confirms a working link.

| Role | UUID |
| --- | --- |
| Service | `A08F7710-C37C-11E3-99CC-0228AC012A70` |
| Status, subscribe to notifications | `B34AE89E-C37C-11E3-940E-0228AC012A70` |
| Command, write without response | `BB8A27E0-C37C-11E3-B953-0228AC012A70` |

## Command frame

Exactly 19 bytes. The following example requests fan on.

```text
3a 11 05 00 40 01 00 00 00 00 1e 01 18 00 00 00 00 00 00
```

| Offset, zero based | Bytes | Meaning |
| --- | --- | --- |
| 0–4 | `3a 11 05 00 40` | Command header |
| 5 | Opcode | See below |
| 6–8 | R G B | Three unsigned bytes |
| 9 | Dim | 1–100 for brightness, otherwise 0 |
| 10 | `1e` | Default. The attempted color sequence uses `00` |
| 11–12 | `01 18` | Fixed in bridge commands |
| 13–18 | Six zeroes | Padding |

| Hex | Action | Readback |
| --- | --- | --- |
| 01 / 02 | Fan on / off | Fan bit |
| 03 / 04 | White on / off | White bit. On uses dim 100 or requested brightness |
| 05 / 06 | Wall color on / off | Start attempts 32 writes. Stop requires bits `10` and `20` clear |
| 0b / 0c | Activate / deactivate Favorite 1 | Favorite bit |
| 0d | Save Favorite 1 | Favorite bit remains set. This cannot establish the hue |

## Status frame

Require exactly 19 bytes. Reject command echoes, malformed frames and frames with a nonzero byte 6.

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
| `10` | Color sequence flag (see [limitations](#limitations)) |
| `08` | Favorite |
| `04`, `02`, `01` | Uninterpreted |

Test bits independently. `88` means fan and favorite. A missing status means unknown. A known zero mask means all five flags are clear.

## A color takes three bursts

1. Activate Favorite 1 with `0b`, RGB zero, dim 100. Wait for the favorite bit.
2. Save the requested RGB with `0d`, dim 100. Keep the same connection and wait for status.
3. Activate with `0b`, the same RGB and the requested dim. Check favorite and brightness.

Changing color overwrites Favorite 1. A direct save outside that context can leave the previous color in place. The bridge records RGB only after the sequence succeeds. A restart clears the reported RGB. The fan can still hold its saved color. Brightness changes use the active mode without a save. Color off tries `0c` then `06` if needed. All off tries `02`, `04`, `0c`, `06`, stopping once the mask confirms darkness and fan off.

## Limitations

**Party mode is not yet working.** On the tested unit the color sets, but the sweep bit stays off over this control path, even with the vendor app’s own frame. The bridge reports the failure.

**Auto-off.** A one-shot timer shuts off the fan and lights together. The standing max-run guard stops each load at its own limit even without a timer. Allow about half a minute after expiry for the radio to connect, send a burst and verify the result.

### Timing and failures

Subscribe before writing. A normal burst repeats the same 19 bytes 14 times at 120 ms intervals. The radio waits 25 ms for flow control when CoreBluetooth blocks writes. After each burst, require a new status and 1.5 seconds of stable mask and brightness. Identical periodic notifications do not restart that interval. The status deadline is eight seconds. A read can use the initial subscription notification.

Discovery collects candidates for four seconds. A selected fan gets up to 12 seconds to advertise. Connection gets ten seconds. Service, characteristic and notification setup each get six seconds. The radio releases the connection after each transaction. The brain serializes callers, polls roughly once a minute and checks timers twice a second.

A phone or wall control can hold the link. Close the app, wait for the wall control to release it and retry. Non-color commands back off from 500 ms to five seconds within a roughly 30-second retry window. A transaction already underway can take longer. A lost reply during a save is ambiguous. The brain waits for a later status before another save and applies the cooldown again. It never substitutes another color inside the transaction.

If the Mac sleeps, Bluetooth stops. Wake it and check status. A failed or unavailable read does not establish that a timer turned anything off.
