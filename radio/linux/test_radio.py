"""Exercise real loopback sockets with a simulated Bleak scanner and fan."""

import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from bleak.exc import BleakError

import bluez
import radio

MAC = bytes.fromhex("0123456789ab")
ID = "668d45c2906832461cce70aa2be9bc23"
SERVICE = "a08f7710-c37c-11e3-99cc-0228ac012a70"
ON = "3a1105004001000000001e0118000000000000"
OFF = "3a1105004002000000001e0118000000000000"
TAIL = bytes(range(11))


def advertisement(payload=MAC, company=10, name="Chroma-Comfort", rssi=-69):
    return SimpleNamespace(address=payload.hex(), name=name), SimpleNamespace(
        service_uuids=[bluez.SERVICE], local_name=name, rssi=rssi,
        manufacturer_data={company: payload},
    )


def report(mask=0, brightness=100, tail=TAIL):
    return bytes.fromhex("3a1105a041") + bytes([mask, 0, brightness]) + tail


class Scanner:
    def __init__(self, callback, service_uuids, bluez):
        assert service_uuids == [SERVICE] and bluez == {"adapter": "hci0"}
        self.callback = callback

    async def __aenter__(self):
        for device, ad in self.ads:
            self.callback(device, ad)

    async def __aexit__(self, *args):
        pass


class Fan:
    def __init__(self):
        self.input = SimpleNamespace(properties=["notify"])
        self.output = SimpleNamespace(properties=["write-without-response"],
                                      max_write_without_response_size=20)
        self.services = self
        self.links = []
        self.connected = False
        self.writes = []
        self.mask = 0
        self.respond = True
        self.initial = True
        self.drop = False
        self.writing = asyncio.Event()

    def client(self, device, disconnected_callback, timeout):
        self.lost = disconnected_callback
        self.links.append(device.address)
        return self

    async def connect(self):
        if self.connected:
            raise BleakError("busy")
        self.connected = True

    async def disconnect(self):
        self.connected = False
        self.links.append("disconnected")

    def get_service(self, uuid):
        return self if uuid == SERVICE else None

    def get_characteristic(self, uuid):
        return {
            "b34ae89e-c37c-11e3-940e-0228ac012a70": self.input,
            "bb8a27e0-c37c-11e3-b953-0228ac012a70": self.output,
        }.get(uuid)

    async def start_notify(self, channel, callback):
        assert channel is self.input
        self.notify = callback
        for invalid in (bytes.fromhex(ON), report()[:-1], report() + b"\0",
                        report()[:6] + b"\1" + report()[7:]):
            callback(channel, invalid)
        if self.initial:
            callback(channel, report(self.mask))

    async def read_gatt_char(self, channel):
        assert channel is self.input and "read" in channel.properties
        return report(self.mask)

    async def write_gatt_char(self, channel, frame, response):
        assert channel is self.output and response is False and self.connected
        self.writing.set()
        self.writes.append((asyncio.get_running_loop().time(), frame.hex()))
        if self.drop:
            self.lost(self)
            return
        self.mask = 128 if frame[5] == 1 else 0
        self.notify(self.input, report(self.mask))
        if self.respond:
            asyncio.get_running_loop().call_later(0.004, self.notify, self.input, report(self.mask))


class Contract(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.selection = Path(directory.name) / "fan"
        self.radio = radio.Radio(self.selection)
        self.server = await asyncio.start_server(self.radio.handle, "127.0.0.1", 0)
        self.addAsyncCleanup(self.server.wait_closed)
        self.addCleanup(self.server.close)
        self.port = self.server.sockets[0].getsockname()[1]
        self.fan = Fan()
        Scanner.ads = [advertisement()]
        self.adapter = AsyncMock(return_value=("allowedAlways", "hci0"))
        patches = patch.multiple(bluez, BleakScanner=Scanner, BleakClient=self.fan.client,
                                 adapter_state=self.adapter, INTERVAL=0.015, SETTLE=0.025,
                                 STATUS_TIMEOUT=0.16, DISCOVERY_SECONDS=0.01, TARGET_SECONDS=0.01)
        patches.start()
        self.addCleanup(patches.stop)

    async def request(self, data):
        reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
        try:
            writer.write(data if isinstance(data, bytes) else json.dumps(data).encode() + b"\n")
            await writer.drain()
            writer.write_eof()
            reply = await reader.readline()
            self.assertTrue(reply.endswith(b"\n"))
            self.assertEqual(await reader.read(), b"")
            return json.loads(reply)
        finally:
            writer.close()
            await writer.wait_closed()

    async def test_discover_and_status(self):
        self.assertEqual(await self.request({"op": "btstate"}),
                         {"authorization": "allowedAlways", "powered": True})
        self.assertEqual(await self.request({"op": "discover"}), [
            dict(id=ID, name="Chroma-Comfort", rssi=-69, compatible=True, selected=False)
        ])
        self.assertEqual(self.fan.links, [])
        expected = dict(id=ID, name="Chroma-Comfort", mask=0, brightness=100, tail=TAIL.hex())
        self.assertEqual(await self.request({"op": "status"}), expected)
        self.assertEqual(self.selection.read_text().strip(), ID)
        self.assertEqual(await self.request({"op": "status", "id": ID}), expected)
        self.assertEqual(self.fan.links, [MAC.hex(), "disconnected"] * 2)
        self.assertEqual(self.fan.writes, [])

    async def test_fingerprint_and_selection(self):
        Scanner.ads = [
            advertisement(MAC.hex().upper().encode()), advertisement(b"123456", rssi=-32),
            advertisement(company=9), advertisement(b"not-a-mac"), advertisement(bytes(6)),
            advertisement(b"\xff" * 6), advertisement(b"abcdef", name="AER speaker"),
        ]
        found = await self.request({"op": "discover"})
        self.assertEqual(len(found), 3)
        self.assertEqual(found[0]["rssi"], -32)
        self.assertFalse(found[2]["compatible"])
        self.assertIn("error", await self.request({"op": "send", "frames": [ON]}))
        self.assertIn("error", await self.request({"op": "select", "id": found[2]["id"]}))
        self.assertTrue((await self.request({"op": "select", "id": ID}))["selected"])
        self.assertEqual(radio.Radio(self.selection).selected, ID)
        Scanner.ads = [advertisement(b"123456")]
        self.assertIn("error", await self.request({"op": "status", "id": ID}))
        self.assertIn("error", await self.request({"op": "status", "id": found[0]["id"]}))
        self.assertEqual(self.fan.links, [])

    async def test_invalid_status_and_readable_channel(self):
        self.fan.initial = False
        reply = await self.request({"op": "status"})
        self.assertIn("reading timed out", reply["error"])
        self.assertFalse(self.fan.connected)
        self.fan.input.properties.append("read")
        self.assertEqual((await self.request({"op": "status"}))["mask"], 0)
        self.assertFalse(self.fan.connected)

    async def test_settle_tracks_controls_and_keeps_latest_tail(self):
        status = bluez.Status(SimpleNamespace(id=ID, name="Chroma-Comfort"))
        status.notify(None, report())
        start = status.stable_since
        status.notify(None, report(tail=b"\xff" * 11))
        self.assertEqual(status.stable_since, start)
        self.assertEqual(status.latest["tail"], "ff" * 11)
        status.notify(None, report(brightness=42))
        self.assertGreater(status.stable_since, start)
        start = status.stable_since
        status.notify(None, report(mask=128, brightness=42))
        self.assertGreater(status.stable_since, start)

    async def test_duplicate_fingerprint_fails_closed(self):
        other, ad = advertisement()
        other.address = "different-device"
        Scanner.ads.append((other, ad))
        self.assertFalse((await self.request({"op": "discover"}))[0]["compatible"])
        self.assertIn("error", await self.request({"op": "send", "frames": [ON]}))
        self.assertEqual(self.fan.links, [])

    async def test_burst_and_busy(self):
        with patch.object(bluez, "INTERVAL", 0.120):
            task = asyncio.create_task(self.request({"op": "send", "frames": [ON]}))
            await self.fan.writing.wait()
            state = await self.request({"op": "btstate", "details": True})
            self.assertTrue(state["connected"])
            self.assertEqual(state["phase"], "writing")
            self.assertEqual(state["sent"], 1)
            self.assertIn("Radio busy.", (await self.request({"op": "status"}))["error"])
            reply = await task
        self.assertEqual(reply["mask"], 128)
        self.assertNotIn("statuses", reply)
        self.assertEqual([frame for _, frame in self.fan.writes], [ON] * 14)
        times = [at for at, _ in self.fan.writes]
        self.assertTrue(all(b - a >= 0.118 for a, b in zip(times, times[1:])))
        self.assertFalse(self.fan.connected)

    async def test_multiple_frames(self):
        frames = [ON, {"hex": OFF, "repeat": 32}, {"hex": ON, "repeat": 1}]
        reply = await self.request({"op": "send", "frames": frames})
        readings = reply.pop("statuses")
        self.assertEqual([s["mask"] for s in readings], [128, 0, 128])
        self.assertEqual(reply, readings[-1])
        self.assertEqual([frame for _, frame in self.fan.writes], [ON] * 14 + [OFF] * 32 + [ON])
        self.assertEqual(self.fan.links, [MAC.hex(), "disconnected"])

    async def test_missing_post_burst_status_stops_next_frame(self):
        self.fan.respond = False
        frames = [{"hex": ON, "repeat": 1}, OFF]
        reply = await self.request({"op": "send", "frames": frames})
        self.assertIn("waiting timed out", reply["error"])
        self.assertEqual(len(self.fan.writes), 1)
        self.assertFalse(self.fan.connected)

    async def test_disconnect_and_retry(self):
        self.fan.drop = True
        self.assertIn("disconnected", (await self.request({"op": "send", "frames": [ON]}))["error"])
        self.assertEqual(len(self.fan.writes), 1)
        self.assertFalse(self.fan.connected)
        self.fan.drop = False
        self.assertEqual((await self.request({"op": "status", "id": ID}))["mask"], 0)

    async def test_offline_and_missing_channels(self):
        self.adapter.return_value = ("allowedAlways", None)
        self.assertFalse((await self.request({"op": "btstate"}))["powered"])
        self.assertIn("Bluetooth unavailable", (await self.request({"op": "status"}))["error"])
        self.adapter.return_value = ("allowedAlways", "hci0")
        Scanner.ads = []
        self.assertEqual(await self.request({"op": "discover"}), [])
        self.assertIn("Fan not found.", (await self.request({"op": "status"}))["error"])
        Scanner.ads = [advertisement()]
        self.fan.output.properties = ["write"]
        self.assertIn("channels unavailable", (await self.request({"op": "send", "frames": [ON]}))["error"])
        self.assertFalse(self.fan.connected)
        self.assertEqual(self.fan.writes, [])

    async def test_malformed_requests(self):
        bad = [b"null\n", b"{\n", b"\xff\n", b"{}\n{}\n", b"x" * 4096 + b"\n", b"{}",
               {"op": []}, {"op": "unknown"}, {"op": "status", "frames": [ON]},
               {"op": "status", "id": 1}, {"op": "btstate", "details": 1},
               {"op": "send"}, {"op": "send", "frames": [ON] * 9}]
        for frame in (ON[:-1], "z" * 38, " " * 38, None, {"hex": ON, "repeat": True},
                      {"hex": ON, "repeat": 0}, {"hex": ON, "repeat": 33}):
            bad.append({"op": "send", "frames": [ON, frame]})
        bad.append({"op": "send", "frames": [{"hex": ON, "repeat": 32}] * 4})
        for data in bad:
            with self.subTest(data=str(data)[:60]):
                self.assertIn("error", await self.request(data))
        self.adapter.assert_not_called()
        self.assertEqual(self.fan.writes, [])
        self.assertTrue((await self.request({"op": "btstate"}))["powered"])


if __name__ == "__main__":
    unittest.main()
