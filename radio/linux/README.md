# ChromaComfort radio for Linux

> **Beta.** This Linux radio is proven against the radio socket contract
> and its own test suite. It has not yet been proven against a live fan.
> The Mac radio is the supported path today. Run this only to test it.

Run the radio on the same host as the Node controller. It listens on
`127.0.0.1:8934` and opens a Bluetooth Low Energy connection for each read or
command. The fan accepts one connection at a time. Close the phone app and
use one bridge per fan.

Use Python 3.11 or later, BlueZ 5.55 or later, and a powered Bluetooth adapter
within range of the fan. The service account needs access to BlueZ on the
system D-Bus. Bleak handles discovery and GATT. The radio reads
`org.bluez.Adapter1.Powered` through D-Bus for `btstate`, so checking the
controller's state never starts a scan.

## Install on Raspberry Pi OS or Debian

Run these commands from `radio/linux` in the repository. On other Linux
distributions, install the equivalent BlueZ and Python packages.

```sh
sudo apt-get install bluez python3-venv
sudo useradd --system --no-create-home --shell /usr/sbin/nologin chroma-radio
sudo install -d -m 755 /opt/chroma-radio
sudo install -m 644 bluez.py radio.py requirements.txt /opt/chroma-radio/
sudo python3 -m venv /opt/chroma-radio/venv
sudo /opt/chroma-radio/venv/bin/pip install -r /opt/chroma-radio/requirements.txt
sudo install -m 644 chroma-radio.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now bluetooth.service chroma-radio.service
```

The service stores the selected fan ID in `/var/lib/chroma-radio/fan`. If
you move an existing controller with a saved `fanId`, copy its matching
radio selection file before starting the service. Use the 32-character ID
from the fan fingerprint. The radio rejects a request for a different ID.

## Check the radio

Run this check before starting the controller. Each request uses a new socket.

```sh
python3 - <<'PY'
import json
import socket

for op in ("btstate", "discover"):
    with socket.create_connection(("127.0.0.1", 8934), timeout=12) as conn:
        conn.sendall(json.dumps({"op": op}).encode() + b"\n")
        print(json.loads(conn.makefile().readline()))
PY
```

Expect `powered: true` and a list of fans. If power is off, check
`bluetoothctl show` and the service log with
`journalctl -u chroma-radio.service -n 30`. If the list is empty, check
wall power, range, and whether another device holds the fan's connection.

The radio filters for the control service and manufacturer `0x000A`. It
hashes the six advertised MAC bytes into the same ID as the Mac radio.
The first read selects a single compatible fan. With multiple candidates,
choose one in setup. Confirm the model on the label before using the controls.

## Use a Homebridge host

Start the existing controller on the same host after the radio. For the
controller in this checkout, run `node daemon/server.js` from the repository
root. Check `http://127.0.0.1:8931/state`.

**Plugin installation requires macOS in this checkout.** The
[package manifest](../../homebridge/package.json) and
[preinstall check](../../homebridge/preinstall.js) both restrict the
Homebridge plugin to Darwin. A Linux installation of the plugin needs a
separate packaging change.

The plugin uses port 8931 by default. If your controller uses 8935, set
`stateUrl` and `cmdUrl` to
`http://127.0.0.1:8935/state` and `http://127.0.0.1:8935/cmd`.

For containers, the controller and radio must share a network namespace for
loopback to work. Run the radio on the host with access to its system bus.
Homebridge talks to the controller over HTTP.

## Test without a fan

From `radio/linux`, run the socket tests with the installed dependencies.

```sh
/opt/chroma-radio/venv/bin/python -B -m unittest -v
```

The tests use a simulated scanner and GATT client on an ephemeral loopback
port. For a hardware check, confirm discovery, turn the fan on through the
controller, then send all off. Read `/state` after each command. A successful
read has `reached: true`. All off requires `fan`, `white`, `rgb_on`, `sweep`,
and `favorite` to be false.

[BLE frames and characteristic UUIDs](../../docs/PROTOCOL.md)
