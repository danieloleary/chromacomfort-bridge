# How we cracked ChromaComfort

I wanted the bathroom fan to run for half an hour after a shower. I already
knew how to make it run all night. I’d done that.

It was a perfectly good fan. The white light worked, the color light worked
and the app had stopped talking to either one. I was going to have to do
an awful lot of work to get out of walking back to the bathroom.

We put a Mac close enough to hear the fan and started listening.

## The twentieth byte

Our SPKN110RGBL showed up over Bluetooth as `Chroma-Comfort`. We found a
service with two useful channels. One took commands. The other sent us
status as soon as we subscribed, which gave us a way to ask the fan a
question before we knew how to tell it to do anything.

We sent a command once. Nothing.

The first problem was a zero. Here’s the [fan-on command](PROTOCOL.md)
that worked.

```text
3a 11 05 00 40 01 00 00 00 00 1e 01 18 00 00 00 00 00 00
```

Count the zeroes after `18`. We had seven. The fan wanted six. We’d built
a 20-byte packet for a fan that wanted 19.

We took the extra byte off and tried a single write again. The fan
still sat there.

The fan listened when we sent the same 19 bytes in a burst. Our
[radio](../daemon/chromad.swift) sends 14 copies of a normal command,
120 milliseconds apart. The write channel takes writes without a
reply, so we kept listening on the other one. When the `0x80` bit
in byte 5 of the status message came on, the fan was on.

It mattered that we were reading a bit. A mask of `0x88` means the
fan is on and so is Favorite 1. If you’re waiting for the whole
byte to equal `0x80`, you can stand there listening to the fan run
while your program tells you it’s off.

The fan repeats its status about once a second. We wait for a fresh
reading after each burst and give the mask and brightness a second
and a half to settle. An identical reading leaves the clock running.
Otherwise we’d spend the rest of the night waiting for a bathroom
fan to shut up.

There was one more trick. Sometimes the fan disappeared altogether. The
iPhone app had the connection. We closed it and the fan came back. Our
fan takes one Bluetooth connection at a time, so the Mac connects,
subscribes, sends the burst, checks the reply and lets go. The wall
control gets a turn.

## The light kept coming back in the old color

We could turn the fan on and off. We could dim the white light. We
could even get the color light to come on. Then we’d save a new color
and get the old one back.

The fan has one place to save a color, Favorite 1. On ours, a save
outside that favorite left the old color in there. We had to turn on
the very thing we were trying to change.

**Activate, save, activate.** The [brain](../daemon/protocol.js) sends
`0b` to open Favorite 1, `0d` to save the red, green and blue values,
then `0b` again at the brightness we want. That’s three bursts on one
connection. We get a status reading after each one.

The little catch is that the favorite bit is already on when we save.
It stays on. The fan can tell us we’re looking at Favorite 1 and how
bright it is. It leaves out the one thing we came to see.

So we picked pure green, `[0, 255, 0]`, and looked up. It was green.
That’s why the setup screen asks “Did it turn green?” I’m the part of
the test that can see the ceiling.

Green proved we could get a new color into the slot. It also let us
get away with a mistake that showed up in mixed colors. We had to
read the app to find out why.

## The Mac kept asking me the same question

Every time we rebuilt the radio, macOS wanted me to allow Bluetooth
again. On this Mac the permission followed the signed binary. I was
getting pretty good at clicking **Allow**.

We split the bridge in two. The tiny Swift app, `chromad`, owns the
Bluetooth connection and the permission. We freeze that executable.
The brain is a handful of JavaScript files. It decides what bytes to
send, what counts as a good answer and when to turn the fan off.

They talk over a [local socket](../daemon/radio.js) on port 8934.
For a color, the brain sends one line of JSON with all three frames.
The radio sends back three readings. It can do that all day without
knowing what a favorite is or why I’m in such a hurry to get the fan
off.

Now we can change the way we encode a color, add a phrase or redo
the whole controller and leave the radio alone. We [reinstalled the
bridge](https://github.com/danieloleary/chromacomfort-bridge/pull/35)
and checked the radio’s checksum before and after. Same binary.

“Set it once. Forget it forever.” was a design decision before it
was a tagline.

## The app had the answers

We decompiled the shipped Android app. We followed the code from
the button you tap to the function that builds the 19 bytes the fan
gets. That last part matters. A button can say “save” and leave out
what happens to the color on the way there.

The maker’s app repeated writes too. We’d figured out the burst
by listening to the fan. Now we could see the same idea in the
code. Three other things fell into place.

[**Green got a free pass.**](https://github.com/danieloleary/chromacomfort-bridge/issues/50)
We’d been sending the RGB numbers straight through. The app runs them
through a gamma curve before it saves them. The curve leaves 0 at 0
and 255 at 255. Those are its fixed points. Pure green uses nothing
else. We’d picked a test color that gave the same answer either way.

The app puts the corrected values in the save frame with dim set to
zero. To bring the favorite back it sends the activation twice with
zeroes for RGB and the chosen brightness in the dim byte. The color
is already in the slot.

[**Party mode was a scene.**](https://github.com/danieloleary/chromacomfort-bridge/issues/51)
We’d seen a sweep bit in the status and tried to turn it on. We even
sent 32 copies of the wall color command. The light came on in one
color and the sweep bit stayed off. The bridge called that a failure.

The app reads that bit and drops it. There’s no sweep command. It
starts a scene with `0x21`, sends the palette in `0x2a` frames and
runs it with `0x20`. You can give it up to eight colors and tell it
how long to take getting through them. A different bit, `0x02`,
says the scene is active.

[**The fan had its own timer.**](https://github.com/danieloleary/chromacomfort-bridge/issues/52)
The app sends `0x11` and `0x12` timer frames with the minutes in byte
13. The fan does the counting. I’d built a clock on the Mac to get
a bathroom fan to do something it already knew how to do.

The shipped app became our spec. You can still see the raw RGB in
the [color code](../daemon/protocol.js) and the clock on the Mac in
the [controller](../daemon/controller.js). We’d found three things
to change and we could do all three without asking for Bluetooth
permission again.

## A stranger got five out of five and found six problems

We’d already tried handing the [agent guide](https://github.com/danieloleary/chromacomfort-bridge/issues/47)
to Gemini. It got two out of four steps. Every place it got stuck
was a place where we knew something we’d left out of the guide.

We gave a fresh agent [one page of instructions](AGENTS.md) and a
real fan. It read the state, turned the fan on, set the light to
sea foam, set a one-minute timer and verified that everything was
off. [Five for five.](https://github.com/danieloleary/chromacomfort-bridge/issues/54)

It got sea foam because we’d happened to use sea foam in the example.
If I’d asked for grapefruit, it would have needed the rest of the
palette. It had to pick between two ports, guess whether there were
other timer targets, work out which limits we’d actually set and
figure out what to do about the warning that a new color replaces
Favorite 1.

The sixth problem was time. The read took four seconds. Fan on took
five. Sea foam took 13 and all off took 17. Give that agent a
ten-second timeout and it would have called the last two successes
failures. It might even have tried to save the color again.

[We fixed the page](https://github.com/danieloleary/chromacomfort-bridge/pull/55).
The first thing it does now is show you how to ask `/state` whether
you’ve got the right bridge. The answer also tells you the limits
we’re actually using.

I also wanted to know how long the radio could keep this up. We
ran a soak, checking the results as we went. I called it at 460
verified operations because my kid needed to pee.

The [soak went straight to the radio socket](https://github.com/danieloleary/chromacomfort-bridge/issues/40).
That’s a good way to find out whether the radio can keep talking
to the fan. It skips the brain that decides what to do when a
connection drops halfway through saving a color.

Say the fan saves the color and the reply gets lost. The brain has
to live with the possibility that the write worked. It waits for a
fresh status before it tries another save. To test that we wanted a
[fake radio](https://github.com/danieloleary/chromacomfort-bridge/issues/39)
that could drop the connection on cue while the real brain built
the frames.

## Halfway through pairing

I kept asking Siri for the bathroom fan. Siri couldn’t see the
tiles. I’d put the bridge in the wrong Apple Home.

Then I could watch pairing start on my phone and die halfway
through. That gave us a pretty good question. What had worked
by the time it quit?

The [handshake finished](https://github.com/danieloleary/chromacomfort-bridge/issues/53).
Apple Home asked for the list of accessories and then walked away.

I had other bridges in the house that paired just fine. What were
they handing Apple Home at that exact moment?

Our plugin published three accessories, one for the fan, one for
the white light and one for the color light. We’d never set
`AccessoryInformation`. All three came from `Default-Manufacturer`,
all three were `Default-Model` and all three had the same serial
number, `Default-SerialNumber`. The firmware version was `0.0.0`.

The working bridges had a real manufacturer, a model and a
different serial number for each accessory. We made the plugin fill
those in and take the version from the package. After the restart
we checked the child bridge’s cache. There was Broan-NuTone, the
model from our fan and three distinct serial numbers.

The [plugin tests](https://github.com/danieloleary/chromacomfort-bridge/pull/58)
check those fields on fresh accessories and on the ones Homebridge
restores from its cache. I’d like to find out about a duplicate
serial number before I’m standing there with my phone again.

## What I can forget

I can say “fan for 30” and go to bed. The brain turns the fan on
and sets a deadline to shut off the fan and both lights. If I forget
to set a timer altogether, the guard watches how long the fan’s
been on. We set it to 30 minutes at our house. The Mac has to be
awake, signed in and close enough to send the off command.

The color on the screen is the last one we sent. The fan never
reports the hue. Restart the brain and it forgets the color even
though the fan still has its favorite. If you want to know what
color the light is right now, look up.

The fan has no Thread radio. The [plan for Matter](https://github.com/danieloleary/chromacomfort-bridge/issues/30)
puts the bridge on the network over Wi-Fi or Ethernet. The fan
still talks to the bridge over Bluetooth.

## What I’d steal for the next one

- **Freeze the part that holds the permission.** Give it a small
  interface and keep the decisions in files you can change.
- **Send a burst like the vendor does.** Listen first. Pick a bit
  you can watch change and check it after the burst.
- **Use the shipped app as the spec.** Follow the button to the
  bytes. Test a mixed color when the endpoints agree.
- **Give a stranger the docs.** Watch what they had to guess even
  when they got every answer right.
- **Treat defaults as a class of bugs.** Read what the library
  actually publishes. Check it against something that works.

[The bytes and timing](PROTOCOL.md) · [The agent guide](AGENTS.md) · [Try the controller](https://danieloleary.github.io/chromacomfort-bridge/)
