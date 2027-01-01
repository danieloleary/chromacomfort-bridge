# ChromaComfort Bridge phrases

Send a single sentence to `POST /phrase` as JSON with a `text` field.

```json
{"text": "Hey Siri, please run the fan for twenty minutes."}
```

The response includes a plain-language `action` and the verified `state` from
the controller. A question reads the fan state without sending a control
command. The run time starts when the brain first observes the fan running.

Use any capitalization. You can add “please,” “hey Siri,” or “um.” The room
can be guest bath, guest bathroom, kids bath, kids bathroom, or bathroom.

For a timed run, use 1 to 10,080 whole minutes in digits or words. The
timer turns off the fan and all lights at expiry. The continuous run limits
can stop a load sooner. A new timed run replaces the shared timer.

For a color, substitute any of these names for red, green, or blue.

red, green, blue, warm white, sea foam, lavender, grapefruit, sunflower,
cantaloupe, cucumber, orange, pink, purple.

Night light uses RGB `255, 180, 90` at 25% brightness.

An unknown sentence returns HTTP `400` with an `error` and three `suggestions`.
Suggestions never trigger a command. A controller failure returns HTTP `503`
with the error and the last available state.

## Auto-off

Use “fan for 30” in a phrase, a timer pill in the GUI, or `chroma_run_fan_for` with `{"minutes":30}` in MCP. The one-shot timer stops the fan and lights together. The standing max-run guard works even without a timer. Our house uses 30 minutes for the fan and 120 for the light. Change both in **Settings** with **Auto-off** enabled.

The GUI chips call the brain. Agents use the examples in [MCP tool descriptions](../mcp/README.md) to select a tool. To talk directly to the brain, use the address from your installer. Here is the house example.

```sh
curl -sS http://127.0.0.1:8935/phrases
curl -sS http://127.0.0.1:8935/phrase -H 'Content-Type: application/json' \
  -d '{"text":"fan for 30"}'
```

## Limitations

Allow about half a minute after the timer expires for the radio to connect, send a burst and verify that everything is off. Keep the Mac awake and within range.

**Party mode is not yet working.** The table describes what each phrase requests. Both “party mode” and “start the colors” request the same unavailable effect. On the tested unit the color sets, but the sweep bit stays off even with the vendor app’s own frame. The bridge reports the failure.

## Phrase table

Use `GET /phrases` to list these examples with their actions and usage counts.
The controller groups variants under their table entry. The GUI shows the
six most-used entries, with default shortcuts for ties.

| Phrase | Action |
| --- | --- |
| clear the air | Run the fan for 30 minutes |
| fan on | Turn on the fan |
| fan off | Turn off the fan |
| shower mode | Turn on the fan and set the white light to 100% |
| night light | Set the night light to warm white at 25% |
| all off | Turn everything off and clear the timer |
| I pooped | Run the fan for 30 minutes |
| Grandpa pooped | Run the fan for 30 minutes |
| someone pooped in the guest bath | Run the fan for 30 minutes |
| it stinks in the guest bathroom | Run the fan for 30 minutes |
| turn on the guest bathroom fan | Turn on the fan |
| turn the bathroom fan on | Turn on the fan |
| turn off the guest bathroom fan | Turn off the fan |
| turn the bathroom fan off | Turn off the fan |
| run the fan for 20 minutes | Run the fan for 20 minutes |
| fan for 20 | Run the fan for 20 minutes |
| fan for an hour | Run the fan for 60 minutes |
| turn on the guest bathroom light | Turn on the white light |
| bathroom light on | Turn on the white light |
| turn off the guest bathroom lights | Turn off the white light |
| turn off the light in the bathroom | Turn off the white light |
| bathroom light off | Turn off the white light |
| turn the guest bath light red | Set the light to red |
| make the bathroom green | Set the light to green |
| set the guest bathroom light to blue | Set the light to blue |
| party mode | Start the color sweep |
| start the colors | Start the color sweep |
| stop the colors | Stop the color sweep |
| back to white | Switch to white light |
| turn off everything in the guest bathroom | Turn everything off and clear the timer |
| reset the guest bath | Turn everything off and clear the timer |
| is the fan on | Check the fan |
| is anything on in the guest bathroom | Check the fan and lights |
| how long has the fan been on | Check the fan run time |
