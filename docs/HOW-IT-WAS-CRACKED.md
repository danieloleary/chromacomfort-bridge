# The twentieth byte

The fan worked. The light worked. The app had stopped talking to either one.

That’s a lousy reason to replace a bathroom fan. So we put a Mac close enough to hear it and started listening.

## One zero too many

Bluetooth showed us a service with two useful channels. The fan sent status on one. We could write to the other.

We sent a command. Nothing.

We’d sent 20 bytes. The fan wanted 19. We’d put an extra zero at the end.

Even with the length right, we had to send the same command 14 times, 120 milliseconds apart. When the fan bit finally changed, we could tell from the Mac that the fan had turned on.

## The light had a memory

We could switch the fan and the white light on and off. We could tell the light to save a color. It kept coming back in the old color.

It turns out you have to open Favorite 1 first. Save the RGB values, then open Favorite 1 again at the brightness you want. Keep the same Bluetooth connection for all three steps.

The fan has room for one favorite. Every new color replaces it. The controller warns you before the first save.

The fan tells us when it’s using the favorite and how bright it is. It leaves out the color. When the setup screen asks “Did it turn green?” it means it.

## The iPhone got there first

One minute the fan was there. The next minute it had disappeared. The iPhone app had grabbed the connection.

We closed it. The fan came back.

Now the Mac connects, listens for status, sends the burst, checks what the fan reports and lets go. The wall control gets a turn. If the fan is busy, the bridge can try again. If a reply goes missing during a save, the bridge waits for a fresh reading before it tries another color.

The best part of reverse engineering a bathroom fan is getting to stop thinking about the bathroom fan.

[The bytes and timing](PROTOCOL.md) · [Try the controller](https://danieloleary.github.io/chromacomfort-bridge/)
