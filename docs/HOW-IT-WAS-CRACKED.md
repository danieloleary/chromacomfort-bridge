# The twentieth byte

The fan worked. The light worked. The app had stopped talking to either one.

That’s a lousy reason to replace a bathroom fan. So we put a Mac close enough to hear it and started listening.

## The first dead end

Bluetooth showed us a service and two useful channels. One sent status. The other took writes. We could see the fan answering, so we tried sending a command.

Nothing.

We had built a 20-byte packet. The fan wanted 19. One extra zero at the end was enough to make the whole thing useless. And even with the length right, the fan expected a burst. A normal command takes 14 copies, spaced 120 milliseconds apart.

The first time the fan bit changed in the status stream, we finally had a way to tell whether a command worked.

## The light had a memory

We could turn the fan on and off. We could turn on the white light. We could even tell the fan to save a color. It kept coming back in the old color.

The missing step was context. Open Favorite 1. Save the RGB values. Activate the favorite again at the brightness you want. Do it all on the same connection.

That works because the fan has a place to store a color. It also means your old favorite gets overwritten. The controller tells you before you do it.

The status frame reports the favorite bit and the brightness. It has no trustworthy RGB value. So when the setup screen asks “Did it turn green?” it means it.

## The iPhone got there first

One minute the fan was there. The next minute it had disappeared. The iPhone app had grabbed the connection.

We closed it. The fan came back.

The bridge now connects, subscribes, sends the burst, waits for a real status and lets go. The wall control gets a turn. A busy fan gets a retry. An uncertain save gets a pause.

The best part of reverse engineering a bathroom fan is getting to stop thinking about the bathroom fan.

[The bytes and timing](PROTOCOL.md) · [Try the controller](https://danieloleary.github.io/chromacomfort-bridge/)
