"""BlueZ adapter state, ChromaComfort discovery and one GATT transaction."""

import asyncio
import hashlib
import re
from dataclasses import dataclass

from bleak import BleakClient, BleakScanner
from bleak.backends.device import BLEDevice
from bleak.exc import BleakError
from dbus_fast import BusType, Message, MessageType
from dbus_fast.aio import MessageBus
from dbus_fast.errors import AuthError, DBusFastError

SERVICE = "a08f7710-c37c-11e3-99cc-0228ac012a70"
WRITE = "bb8a27e0-c37c-11e3-b953-0228ac012a70"
NOTIFY = "b34ae89e-c37c-11e3-940e-0228ac012a70"
STATUS_HEADER = bytes.fromhex("3a1105a041")
INTERVAL = 0.120
SETTLE = 1.5
STATUS_TIMEOUT = 8
DISCOVERY_SECONDS = 4
TARGET_SECONDS = 12


class RadioError(Exception):
    pass


async def adapter_state():
    # Bleak exposes discovery and GATT, but no public adapter power query.
    # Read the same system bus without starting a scan on every /state poll.
    try:
        async with asyncio.timeout(1.5):
            bus = await MessageBus(bus_type=BusType.SYSTEM).connect()
            try:
                reply = await bus.call(Message(
                    destination="org.bluez", path="/",
                    interface="org.freedesktop.DBus.ObjectManager",
                    member="GetManagedObjects",
                ))
            finally:
                bus.disconnect()
    except (PermissionError, AuthError):
        return "denied", None
    except (OSError, EOFError, RuntimeError, DBusFastError):
        return "unavailable", None
    if reply.message_type == MessageType.ERROR:
        denied = reply.error_name in (
            "org.freedesktop.DBus.Error.AccessDenied", "org.bluez.Error.NotAuthorized"
        )
        return ("denied" if denied else "unavailable"), None
    adapters = {
        path.rsplit("/", 1)[-1]: interfaces["org.bluez.Adapter1"]["Powered"].value
        for path, interfaces in reply.body[0].items()
        if "org.bluez.Adapter1" in interfaces
    }
    if not adapters:
        return "unavailable", None
    return "allowedAlways", next((name for name in sorted(adapters) if adapters[name]), None)


def fingerprint(payload):
    # Bleak has already separated the little-endian company ID from the data.
    if re.fullmatch(rb"[0-9a-fA-F]{12}", payload):
        payload = bytes.fromhex(payload.decode("ascii"))
    if len(payload) != 6 or payload in (bytes(6), b"\xff" * 6):
        return None
    return hashlib.sha256(payload).hexdigest()[:32]


@dataclass
class Fan:
    id: str
    name: str
    rssi: int
    device: BLEDevice
    compatible: bool

    def found(self, selected):
        return dict(id=self.id, name=self.name, rssi=self.rssi,
                    compatible=self.compatible, selected=self.id == selected)


async def scan(adapter, target):
    fans = {}
    matched = asyncio.Event()

    def detected(device, ad):
        if SERVICE not in ad.service_uuids:
            return
        identity = fingerprint(ad.manufacturer_data.get(0x000A, b""))
        if not identity:
            return
        name = ad.local_name or device.name or "Unknown fan"
        family = re.sub(r"[^a-z0-9]", "", name.lower())
        compatible = "aer" not in family and "speaker" not in family
        previous = fans.get(identity)
        if previous and (previous.device.address != device.address or not previous.compatible):
            compatible = False
        fans[identity] = Fan(identity, name, ad.rssi, device, compatible)
        if identity == target and compatible:
            matched.set()

    scanner = BleakScanner(detected, service_uuids=[SERVICE], bluez={"adapter": adapter})
    async with asyncio.timeout(16):
        async with scanner:
            # Collect every candidate for discovery and first-time pairing.
            # A pinned fan can be used as soon as its fingerprint reappears.
            try:
                await asyncio.wait_for(matched.wait(), TARGET_SECONDS if target else DISCOVERY_SECONDS)
            except TimeoutError:
                pass
    return fans


class Status:
    def __init__(self, fan):
        self.fan = fan
        self.changed = asyncio.Event()
        self.latest = None
        self.stable_since = None
        self.disconnected = False

    def lost(self, client):
        self.disconnected = True
        self.changed.set()

    def check_link(self):
        if self.disconnected:
            raise RadioError("Fan disconnected. Check wall power and close the phone app.")

    def notify(self, characteristic, data):
        if len(data) != 19 or not data.startswith(STATUS_HEADER) or data[6] != 0:
            return
        controls = (data[5], data[7])
        if self.latest is None or controls != (self.latest["mask"], self.latest["brightness"]):
            self.stable_since = asyncio.get_running_loop().time()
            self.changed.set()
        self.latest = dict(id=self.fan.id, name=self.fan.name, mask=data[5],
                           brightness=data[7], tail=data[8:].hex())

    async def wait(self, client, channel, settle):
        async with asyncio.timeout(STATUS_TIMEOUT):
            if self.latest is None and "read" in channel.properties:
                self.notify(channel, await client.read_gatt_char(channel))
            while True:
                self.check_link()
                if self.latest is not None:
                    if not settle:
                        return self.latest
                    remaining = self.stable_since + SETTLE - asyncio.get_running_loop().time()
                    if remaining <= 0:
                        return self.latest
                else:
                    remaining = None
                self.changed.clear()
                try:
                    await asyncio.wait_for(self.changed.wait(), remaining)
                except TimeoutError:
                    pass


async def transact(radio, fan, packets):
    status = Status(fan)
    radio.phase = "connecting"
    client = BleakClient(fan.device, disconnected_callback=status.lost, timeout=10)
    await client.connect()
    radio.connected = True
    try:
        radio.phase = "services"
        service = client.services.get_service(SERVICE)
        if service is None:
            raise RadioError("Fan service missing. Cycle wall power and retry.")
        radio.phase = "characteristics"
        channel = service.get_characteristic(NOTIFY)
        output = service.get_characteristic(WRITE)
        if (channel is None or "notify" not in channel.properties or
                output is None or "write-without-response" not in output.properties or
                output.max_write_without_response_size < 19):
            raise RadioError("Fan channels unavailable. Cycle wall power and retry.")
        radio.phase = "subscribing"
        try:
            async with asyncio.timeout(6):
                await client.start_notify(channel, status.notify)
        except (BleakError, DBusFastError, OSError) as exc:
            raise RadioError("Subscription failed. Retry shortly.") from exc

        if not packets:
            radio.phase = "reading"
            return await status.wait(client, channel, settle=False)

        readings = []
        for frame, count in packets:
            radio.phase = "writing"
            radio.sent = 0
            async with asyncio.timeout(count * INTERVAL + 4):
                for index in range(count):
                    if index:
                        await asyncio.sleep(INTERVAL)
                    status.check_link()
                    await client.write_gatt_char(output, frame, response=False)
                    radio.sent += 1
            # An initial notification or a report during the burst cannot
            # confirm this command. Require a fresh report for every frame.
            status.latest = None
            radio.phase = "waiting"
            readings.append(await status.wait(client, channel, settle=True))
        return readings[0] if len(readings) == 1 else dict(readings[-1], statuses=readings)
    except TimeoutError as exc:
        raise RadioError(f"Bluetooth {radio.phase} timed out. Close the phone app and retry.") from exc
    finally:
        radio.phase = "disconnecting"
        async with asyncio.timeout(3):
            await client.disconnect()
