"""One JSON request per loopback connection, with one active BLE operation."""

import asyncio
import json
import logging
import os
import re
import signal
from pathlib import Path

from bleak.exc import BleakError
from dbus_fast.errors import DBusFastError

import bluez
from bluez import RadioError

INVALID = "Use status, discover, btstate or send with 19-byte hex frames."
UNAVAILABLE = "Bluetooth unavailable or recovering. Retry shortly."
CHANGED = "Selected fan changed. Check setup before retrying."
MAX_REQUEST = 4096


def parse(data):
    request = json.loads(data.decode("utf-8"))
    if not isinstance(request, dict):
        raise ValueError
    op = request.get("op")
    identity = request.get("id")
    if identity is not None and not isinstance(identity, str):
        raise ValueError
    details = request.get("details")
    if details is not None and type(details) is not bool:
        raise ValueError
    frames = request.get("frames")
    if op != "send":
        if op not in ("status", "discover", "btstate", "select") or frames is not None:
            raise ValueError
        return op, identity, details, []

    if not isinstance(frames, list) or not 1 <= len(frames) <= 8:
        raise ValueError
    packets = []
    for frame in frames:
        if isinstance(frame, dict):
            value, count = frame.get("hex"), frame.get("repeat", 14)
        else:
            value, count = frame, 14
        if (not isinstance(value, str) or not re.fullmatch("[0-9a-fA-F]{38}", value)
                or type(count) is not int or not 1 <= count <= 32):
            raise ValueError
        packets.append((bytes.fromhex(value), count))
    if sum(count for _, count in packets) > 112:
        raise ValueError
    return op, identity, details, packets


async def read_request(reader):
    data = bytearray()
    async with asyncio.timeout(3):
        while len(data) < MAX_REQUEST:
            part = await reader.read(MAX_REQUEST - len(data))
            if not part:
                break
            data.extend(part)
            if b"\n" in part:
                if data.count(b"\n") != 1 or not data.endswith(b"\n"):
                    break
                return parse(data)
    raise ValueError


class Radio:
    def __init__(self, selection):
        self.selection = selection
        self.selected = selection.read_text().strip() if selection.exists() else None
        self.candidates = {}
        self.phase = "idle"
        self.connected = False
        self.sent = 0
        self.peers = set()

    def select(self, identity):
        if self.selected != identity:
            temporary = self.selection.with_suffix(".new")
            try:
                temporary.write_text(identity + "\n")
                temporary.replace(self.selection)
            except OSError as exc:
                raise RadioError("Could not save the selected fan.") from exc
            self.selected = identity
        return self.candidates[identity].found(self.selected)

    async def dispatch(self, op, identity, details, packets):
        if op == "btstate":
            authorization, adapter = await bluez.adapter_state()
            state = dict(authorization=authorization, powered=adapter is not None)
            if details:
                state.update(phase=self.phase, connected=self.connected, sent=self.sent,
                             restored=0, peers=len(self.peers))
            return state

        if self.phase != "idle":
            raise RadioError("Radio busy. Retry shortly.")
        self.phase = "discovering" if op == "discover" else "scanning"
        try:
            if op == "select":
                found = self.candidates.get(identity)
                if not found or not found.compatible:
                    raise RadioError("Choose a compatible fan from the scan.")
                return self.select(identity)
            if identity is not None and identity != self.selected:
                raise RadioError(CHANGED)
            _, adapter = await bluez.adapter_state()
            if adapter is None:
                raise RadioError(UNAVAILABLE)
            self.candidates = {}
            target = None if op == "discover" else self.selected
            self.candidates = await bluez.scan(adapter, target)
            if op == "discover":
                fans = sorted(self.candidates.values(), key=lambda fan: fan.rssi, reverse=True)
                return [fan.found(self.selected) for fan in fans]

            matches = [fan for fan in self.candidates.values()
                       if fan.compatible and (target is None or fan.id == target)]
            if not matches:
                raise RadioError("Fan not found. Turn on the wall switch and close the phone app.")
            if len(matches) > 1:
                raise RadioError("Choose a fan in setup.")
            fan = matches[0]
            self.select(fan.id)
            return await bluez.transact(self, fan, packets)
        except TimeoutError as exc:
            raise RadioError(f"Bluetooth {self.phase} timed out. Close the phone app and retry.") from exc
        except (BleakError, DBusFastError, OSError, EOFError) as exc:
            if self.phase in ("scanning", "discovering"):
                raise RadioError(UNAVAILABLE) from exc
            raise RadioError("Fan disconnected. Check wall power and close the phone app.") from exc
        finally:
            self.phase = "idle"
            self.connected = False
            self.sent = 0

    async def handle(self, reader, writer):
        task = asyncio.current_task()
        if len(self.peers) >= 16:
            writer.close()
            return
        self.peers.add(task)
        try:
            try:
                request = await read_request(reader)
            except (ValueError, RecursionError, TimeoutError):
                reply = {"error": INVALID}
            else:
                try:
                    async with asyncio.timeout(155):
                        reply = await self.dispatch(*request)
                except RadioError as exc:
                    reply = {"error": str(exc)}
                except Exception as exc:
                    logging.error("Radio operation failed (%s)", type(exc).__name__)
                    reply = {"error": "Radio operation failed. Check Bluetooth and retry."}
            writer.write(json.dumps(reply, separators=(",", ":")).encode() + b"\n")
            await asyncio.wait_for(writer.drain(), 2)
        except (OSError, TimeoutError):
            pass
        finally:
            writer.close()
            self.peers.remove(task)


async def main():
    directory = Path(os.environ.get("STATE_DIRECTORY", Path.home() / ".local/state/chroma-radio"))
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    radio = Radio(directory / "fan")
    server = await asyncio.start_server(radio.handle, "127.0.0.1", 8934, limit=MAX_REQUEST)
    stop = asyncio.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        asyncio.get_running_loop().add_signal_handler(sig, stop.set)
    async with server:
        await stop.wait()
    for peer in radio.peers:
        peer.cancel()
    await asyncio.gather(*radio.peers, return_exceptions=True)


if __name__ == "__main__":
    asyncio.run(main())
