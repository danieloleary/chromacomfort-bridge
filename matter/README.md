<img src="../assets/icon.png" width="88" alt="The smiling ChromaComfort fan grille">

# ChromaComfort Bridge for Matter

The experimental standalone bridge exposes a one-speed fan, a white light and a color switch to a Matter controller. Bluetooth stays with [ChromaComfort Bridge](../README.md#setup) on the Mac.

## Try the simulator

Use Node 24 or later. From this folder, run

```sh
npm ci
npm test
```

The test uses the simulated fan and checks the three endpoints without commissioning a device.

## Connect a controller

Finish setup in the Mac app first. The bridge uses http://127.0.0.1:8931 by default. Set the `CHROMA_API` environment variable to the controller address if it uses a different port. Use a local controller that accepts requests without a bearer token.

Run `npm start` to start the Matter server on port 5591. Keep its pairing details private.

The color switch recalls the last color the bridge remembers. Choose a color in the Mac app first if the bridge has forgotten it. Selecting a color replaces Favorite 1.

Unofficial. Not affiliated with or endorsed by Broan-NuTone.
