import Cocoa
import CoreBluetooth
import Darwin
import Foundation

// One request and one response per loopback connection. All callbacks run on main.
private struct Packet: Decodable {
    let bytes: Data
    let repeatCount: Int

    private enum Keys: String, CodingKey { case hex, count = "repeat" }

    init(from decoder: Decoder) throws {
        let hex: String
        if let plain = try? decoder.singleValueContainer().decode(String.self) {
            hex = plain
            repeatCount = 14
        } else {
            let object = try decoder.container(keyedBy: Keys.self)
            hex = try object.decode(String.self, forKey: .hex)
            repeatCount = try object.decodeIfPresent(Int.self, forKey: .count) ?? 14
        }
        guard hex.utf8.count == 38, (1...32).contains(repeatCount) else { throw Invalid.input }
        var data = Data()
        let chars = Array(hex.utf8)
        for i in stride(from: 0, to: chars.count, by: 2) {
            let pair = chars[i...i+1]
            guard pair.allSatisfy({ (48...57).contains($0) || (65...70).contains($0) || (97...102).contains($0) }),
                  let byte = UInt8(String(decoding: pair, as: UTF8.self), radix: 16) else { throw Invalid.input }
            data.append(byte)
        }
        bytes = data
    }
}

private enum Invalid: Error { case input }
private struct Request: Decodable {
    let op: String
    let id: String?
    let details: Bool?
    let frames: [Packet]?
}

private struct Status: Encodable {
    let mask, brightness: UInt8
    let tail: String

    init?(_ data: Data) {
        guard data.count == 19, data.starts(with: [0x3A, 0x11, 0x05, 0xA0, 0x41]) else { return nil }
        let bytes = Array(data)
        guard bytes[6] == 0 else { return nil }
        mask = bytes[5]
        brightness = bytes[7]
        tail = bytes.dropFirst(8).map { String(format: "%02x", $0) }.joined()
    }
}

private struct Found: Encodable {
    let id: String
    let name: String
    let rssi: Int
    let compatible: Bool
    let selected: Bool
}
private struct Failure: Encodable { let error: String }
private struct BluetoothState: Encodable { let authorization: String; let powered: Bool }
private struct Diagnostic: Encodable {
    let authorization: String
    let powered: Bool
    let phase: String
    let connected: Bool
    let sent: Int
    let restored: Int
    let peers: Int
}
private struct Result: Encodable {
    let mask, brightness: UInt8
    let tail: String
    let statuses: [Status]
}

private func configure(_ fd: Int32) -> Bool {
    var one: Int32 = 1
    return fcntl(fd, F_SETFL, O_NONBLOCK) == 0 &&
        fcntl(fd, F_SETFD, FD_CLOEXEC) == 0 &&
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size)) == 0
}

private final class Peer {
    let fd: Int32
    private let reader: DispatchSourceRead
    private var writer: DispatchSourceWrite?
    private let sources = DispatchGroup()
    private weak var radio: Radio?
    private var buffer = Data()
    private var response = Data()
    private var offset = 0
    private var submitted = false
    private var readClosed = false
    private var closed = false
    private var timeout: DispatchWorkItem?
    private let expires = DispatchTime.now() + 3
    private var drainDeadline = DispatchTime.distantFuture

    init(_ fd: Int32, _ radio: Radio) {
        self.fd = fd
        self.radio = radio
        reader = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main)
        sources.enter()
        reader.setCancelHandler { [sources] in sources.leave() }
        reader.setEventHandler { [weak self] in self?.receive() }
        reader.resume()
        let task = DispatchWorkItem { [weak self] in
            if let self, !self.submitted { self.close() }
        }
        timeout = task
        DispatchQueue.main.asyncAfter(deadline: expires, execute: task)
    }

    private func receive() {
        guard !closed, !readClosed else { return }
        var bytes = [UInt8](repeating: 0, count: 4096)
        let n = recv(fd, &bytes, bytes.count, 0)
        if n < 0 && (errno == EINTR || errno == EAGAIN || errno == EWOULDBLOCK) { return }
        if n == 0 && submitted {
            // FIN only closes the client's sending half. It can still read the reply.
            readClosed = true
            reader.cancel()
            return
        }
        guard n > 0, !submitted, DispatchTime.now() < expires, buffer.count + n <= 4096 else {
            close()
            return
        }
        buffer.append(contentsOf: bytes.prefix(n))
        guard let newline = buffer.firstIndex(of: 10) else { return }
        submitted = true
        timeout?.cancel()
        guard newline == buffer.count - 1,
              let request = try? JSONDecoder().decode(Request.self, from: buffer) else {
            reply(Failure(error: "Send one JSON request per connection."))
            return
        }
        buffer.removeAll()
        radio?.submit(request, self)
    }

    func reply<T: Encodable>(_ value: T) {
        guard !closed, response.isEmpty else { return }
        guard let data = try? JSONEncoder().encode(value) else { close(); return }
        response = data
        response.append(10)
        drainDeadline = .now() + 3
        let task = DispatchWorkItem { [weak self] in self?.close() }
        timeout = task
        DispatchQueue.main.asyncAfter(deadline: drainDeadline, execute: task)
        drain()
    }

    private func drain() {
        guard !closed else { return }
        while offset < response.count {
            guard DispatchTime.now() < drainDeadline else { close(); return }
            let n = response.withUnsafeBytes { bytes in
                send(fd, bytes.baseAddress!.advanced(by: offset), bytes.count - offset, 0)
            }
            if n > 0 { offset += n; continue }
            if n < 0 && errno == EINTR { continue }
            if n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK) {
                if writer == nil {
                    let source = DispatchSource.makeWriteSource(fileDescriptor: fd, queue: .main)
                    sources.enter()
                    source.setCancelHandler { [sources] in sources.leave() }
                    source.setEventHandler { [weak self] in self?.drain() }
                    writer = source
                    source.resume()
                }
                return
            }
            close()
            return
        }
        _ = shutdown(fd, SHUT_WR)
        close()
    }

    private func close() {
        guard !closed else { return }
        closed = true
        timeout?.cancel()
        reader.cancel()
        writer?.cancel()
        // Release the descriptor only after both sources have stopped using it.
        sources.notify(queue: .main) { [fd] in Darwin.close(fd) }
        radio?.removed(self)
    }
}

private final class Radio: NSObject, NSApplicationDelegate, CBCentralManagerDelegate, CBPeripheralDelegate {
    // The service, manufacturer header and family name are shared across units.
    // Keep the per-Mac peripheral identifier local and separate from the signature.
    private let selectionFile = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/ChromaComfort Bridge/fan")
    private var selected: UUID?
    private var candidates = [UUID: Found]()
    private var devices = [UUID: CBPeripheral]()
    private let service = CBUUID(string: "A08F7710-C37C-11E3-99CC-0228AC012A70")
    private let inputID = CBUUID(string: "B34AE89E-C37C-11E3-940E-0228AC012A70")
    private let outputID = CBUUID(string: "BB8A27E0-C37C-11E3-B953-0228AC012A70")
    private var listener: DispatchSourceRead?
    private var peers = [Int32: Peer]()
    private var central: CBCentralManager?
    private var restored = [UUID: CBPeripheral]()
    private var restoredCount = 0
    private var ready = false
    private var pendingReply: (() -> Void)?
    private var recovery: DispatchWorkItem?
    private var sleepObserver, wakeObserver: NSObjectProtocol?
    private var sleeping = false
    private var epoch = 0
    private var activity: NSObjectProtocol?
    // A verified peripheral lets short, consecutive transactions skip a second
    // advertisement wait. Never keep the connection open between requests.
    private var knownFan: CBPeripheral?
    private var peripheral: CBPeripheral?
    private var input, output: CBCharacteristic?
    private var client: Peer?
    private var frames = [Packet]()
    private var readings = [Status]()
    private var sent = 0
    private var latest: Status?
    private var settleTask: DispatchWorkItem?
    private var cadence: DispatchSourceTimer?
    private var deadline = DispatchTime.distantFuture
    private var transactionEnd = DispatchTime.distantFuture
    private var generation = 0
    private var timeout: DispatchWorkItem?
    private var sessionTimeout: DispatchWorkItem?
    private enum Phase { case idle, scanning, discovering, connecting, services, characteristics, subscribing, reading, writing, waiting, disconnecting }
    private var phase = Phase.idle

    func applicationDidFinishLaunching(_ note: Notification) {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        var one: Int32 = 1
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = UInt16(8934).bigEndian
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        guard fd >= 0, configure(fd),
              setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, socklen_t(MemoryLayout<Int32>.size)) == 0,
              withUnsafePointer(to: &address, { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                  Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
              } }) == 0, listen(fd, 16) == 0 else { exit(1) }
        let source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main)
        source.setEventHandler { [weak self] in self?.acceptClients(fd) }
        listener = source
        source.resume()
        let center = NSWorkspace.shared.notificationCenter
        sleepObserver = center.addObserver(forName: NSWorkspace.willSleepNotification,
                                           object: nil, queue: .main) { [weak self] _ in
            self?.willSleep()
        }
        wakeObserver = center.addObserver(forName: NSWorkspace.didWakeNotification,
                                          object: nil, queue: .main) { [weak self] _ in
            self?.didWake()
        }
        if let value = try? String(contentsOf: selectionFile, encoding: .utf8) {
            selected = UUID(uuidString: value)
        }
        if CBManager.authorization != .notDetermined { createCentral() }
    }

    private func acceptClients(_ fd: Int32) {
        for _ in 0..<16 {
            let peer = accept(fd, nil, nil)
            if peer < 0 {
                if errno == EINTR { continue }
                if errno == EAGAIN || errno == EWOULDBLOCK { return }
                guard let listener else { return }
                listener.suspend()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { listener.resume() }
                return
            }
            if peers.count >= 16 || !configure(peer) { Darwin.close(peer); continue }
            peers[peer] = Peer(peer, self)
        }
    }

    private func createCentral(restore: Bool = true) {
        // A recovery must not restore the same abandoned connection again.
        let options: [String: Any]? = restore ? [
            CBCentralManagerOptionRestoreIdentifierKey: "org.chromacomfort.bridge.radio.central"
        ] : nil
        central = CBCentralManager(delegate: self, queue: .main, options: options)
    }

    private func tearDownCentral() {
        ready = false
        knownFan = nil
        epoch += 1
        recovery?.cancel()
        recovery = nil
        central?.delegate = nil
        if central?.state == .poweredOn {
            central?.stopScan()
            if let peripheral { central?.cancelPeripheralConnection(peripheral) }
            for p in restored.values { central?.cancelPeripheralConnection(p) }
        }
        restored.removeAll()
        clear()
        central = nil
    }

    private func recreateCentral() {
        tearDownCentral()
        let id = epoch
        DispatchQueue.main.async { [weak self] in
            guard let self, id == self.epoch, !self.sleeping else { return }
            self.createCentral(restore: false)
        }
    }

    private func willSleep() {
        guard !sleeping else { return }
        sleeping = true
        let peer = client
        tearDownCentral()
        peer?.reply(Failure(error: "Mac sleep interrupted Bluetooth. Retry after wake."))
    }

    private func didWake() {
        guard sleeping else { return }
        sleeping = false
        recreateCentral()
    }

    func centralManager(_ manager: CBCentralManager, willRestoreState state: [String: Any]) {
        guard manager === central, !sleeping else { return }
        let peripherals = state[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral] ?? []
        for p in peripherals {
            p.delegate = nil
            restoredCount += 1
            restored[p.identifier] = p
        }
        if ready { cancelRestored(manager) }
    }

    private func cancelRestored(_ manager: CBCentralManager) {
        if phase == .idle && manager.isScanning { manager.stopScan() }
        guard !restored.isEmpty else { return }
        for p in restored.values { manager.cancelPeripheralConnection(p) }
        restored = restored.filter { $0.value.state != .disconnected }
        guard !restored.isEmpty else { return }
        recovery?.cancel()
        let id = epoch
        let task = DispatchWorkItem { [weak self] in
            guard let self, self.epoch == id, !self.restored.isEmpty else { return }
            self.recreateCentral()
        }
        recovery = task
        DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: task)
    }

    func removed(_ peer: Peer) {
        peers.removeValue(forKey: peer.fd)
        if client === peer { finish(Failure(error: "Client disconnected.")) }
    }

    private func resetSession() {
        let peer = client
        NSLog("ChromaRadio resetting stalled %@ session after %d writes", String(describing: phase), sent)
        recreateCentral()
        peer?.reply(Failure(error: "Radio session timed out. Retry shortly."))
    }

    func submit(_ request: Request, _ peer: Peer) {
        // Only a live client or a bounded disconnect can own a non-idle phase.
        // Check on diagnostics too, even if a phase timer never ran.
        if phase != .idle {
            let owned = phase == .disconnecting ? pendingReply != nil : client != nil
            if !owned || DispatchTime.now() > deadline + 1 { resetSession() }
        }
        if request.op == "btstate" {
            let authorization: String
            switch CBManager.authorization {
            case .allowedAlways: authorization = "allowedAlways"
            case .denied: authorization = "denied"
            case .restricted: authorization = "restricted"
            case .notDetermined: authorization = "notDetermined"
            @unknown default: authorization = "unknown"
            }
            let powered = central?.state == .poweredOn
            if request.details == true {
                peer.reply(Diagnostic(authorization: authorization, powered: powered,
                    phase: String(describing: phase), connected: peripheral?.state == .connected,
                    sent: sent, restored: restoredCount, peers: peers.count))
            } else {
                peer.reply(BluetoothState(authorization: authorization, powered: powered))
            }
            return
        }
        if request.op == "authorize" {
            if central == nil && !sleeping { createCentral() }
            peer.reply(BluetoothState(authorization: "waiting", powered: false))
            return
        }
        guard !sleeping, ready, let central, central.state == .poweredOn, restored.isEmpty else {
            peer.reply(Failure(error: "Bluetooth unavailable or recovering. Retry shortly."))
            return
        }
        guard phase == .idle else { peer.reply(Failure(error: "Radio busy. Retry shortly.")); return }
        if request.op == "select" {
            guard let value = request.id, let id = UUID(uuidString: value),
                  let found = candidates[id], found.compatible else {
                peer.reply(Failure(error: "Choose a compatible fan from the scan."))
                return
            }
            do {
                try id.uuidString.write(to: selectionFile, atomically: true, encoding: .utf8)
                selected = id
                knownFan = nil
                peer.reply(found)
            } catch { peer.reply(Failure(error: "Could not save the selected fan.")) }
            return
        }
        let packets = request.frames ?? []
        guard (request.op == "send" && (1...8).contains(packets.count) && packets.reduce(0, { $0 + $1.repeatCount }) <= 112)
              || (["status", "discover"].contains(request.op) && request.frames == nil) else {
            peer.reply(Failure(error: "Use status, discover, btstate or send with 19-byte hex frames.")); return
        }
        client = peer
        frames = packets
        readings.removeAll()
        activity = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "BLE transaction")
        // Independent of phase changes. Leave time for the final disconnect
        // before the brain's socket timeout, including on a cold start.
        let limit = request.op == "discover" ? 5 : (packets.count <= 1 ? 50 : 155)
        transactionEnd = .now() + .seconds(limit)
        let watchdog = DispatchWorkItem { [weak self] in
            guard let self, self.phase != .idle, DispatchTime.now() >= self.transactionEnd else { return }
            self.resetSession()
        }
        sessionTimeout = watchdog
        DispatchQueue.main.asyncAfter(deadline: transactionEnd + 1, execute: watchdog)
        if request.op != "discover", let fan = knownFan, fan.state == .disconnected {
            connect(fan, central)
        } else {
            scan(request.op == "discover", central)
        }
    }

    private func enter(_ next: Phase, _ seconds: Double) {
        timeout?.cancel()
        settleTask?.cancel()
        settleTask = nil
        cadence?.cancel()
        cadence = nil
        generation += 1
        phase = next
        deadline = min(.now() + seconds, transactionEnd)
        let id = generation
        let task = DispatchWorkItem { [weak self] in
            guard let self, self.generation == id else { return }
            self.expire()
        }
        timeout = task
        DispatchQueue.main.asyncAfter(deadline: deadline, execute: task)
    }

    private func expire() {
        switch phase {
        case .discovering:
            finish(candidates.values.sorted { $0.rssi > $1.rssi })
        case .disconnecting:
            recreateCentral()
        case .idle: break
        case .scanning:
            let matches = candidates.filter { $0.value.compatible }
            if selected == nil && matches.count == 1, let match = matches.first, let fan = devices[match.key], let central {
                do {
                    try match.key.uuidString.write(to: selectionFile, atomically: true, encoding: .utf8)
                    selected = match.key
                    central.stopScan()
                    connect(fan, central)
                } catch { finish(Failure(error: "Could not save the selected fan.")) }
            } else {
                let message = selected == nil && matches.count > 1 ? "Choose a fan in setup." :
                    "Fan not found. Turn on the wall switch and close the phone app."
                finish(Failure(error: message))
            }
        default: finish(Failure(error: "Bluetooth \(phase) timed out. Close the phone app and retry."))
        }
    }

    private func valid(_ p: CBPeripheral, _ expected: Phase) -> Bool {
        guard p === peripheral, phase == expected else { return false }
        if DispatchTime.now() >= deadline { expire(); return false }
        return true
    }

    private func scan(_ discovery: Bool, _ manager: CBCentralManager) {
        candidates.removeAll()
        devices.removeAll()
        enter(discovery ? .discovering : .scanning, discovery || selected == nil ? 4 : 12)
        manager.scanForPeripherals(withServices: [service], options: [
            CBCentralManagerScanOptionAllowDuplicatesKey: false
        ])
    }

    func centralManagerDidUpdateState(_ manager: CBCentralManager) {
        guard manager === central, !sleeping else { return }
        switch manager.state {
        case .poweredOn:
            ready = true
            cancelRestored(manager)
        case .resetting:
            invalidate("Bluetooth resetting. Retry after recovery.")
        case .unknown:
            // Restoration can arrive before the first state update.
            if ready { invalidate("Bluetooth state unknown. Retry shortly.") }
        default:
            invalidate("Bluetooth unavailable. Check permission and turn Bluetooth on.")
        }
    }

    private func invalidate(_ message: String) {
        ready = false
        knownFan = nil
        let peer = client
        restored.removeAll()
        recovery?.cancel()
        recovery = nil
        clear()
        peer?.reply(Failure(error: message))
    }

    func centralManager(_ manager: CBCentralManager, didDiscover p: CBPeripheral,
                        advertisementData: [String: Any], rssi: NSNumber) {
        guard manager === central, phase == .scanning || phase == .discovering else { return }
        guard DispatchTime.now() < deadline else { expire(); return }
        let data = advertisementData[CBAdvertisementDataManufacturerDataKey] as? Data
        let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? p.name ?? "Unknown fan"
        let family = name.lowercased().filter { $0.isLetter || $0.isNumber }
        let compatible = data?.starts(with: [10, 0]) == true && (data?.count ?? 0) >= 8 &&
            ["chromacomfort", "spk110rgbl", "spkn110rgbl", "fg600rgb", "fg800rgb"].contains(family)
        candidates[p.identifier] = Found(id: p.identifier.uuidString, name: name, rssi: rssi.intValue, compatible: compatible, selected: p.identifier == selected)
        devices[p.identifier] = p
        if phase == .scanning && compatible && selected == p.identifier {
            manager.stopScan()
            connect(p, manager)
        }
    }

    private func connect(_ p: CBPeripheral, _ manager: CBCentralManager) {
        // A failed connection falls back to a fresh fingerprint scan next time.
        knownFan = nil
        peripheral = p
        p.delegate = self
        enter(.connecting, 10)
        manager.connect(p, options: nil)
    }

    func centralManager(_ manager: CBCentralManager, didConnect p: CBPeripheral) {
        guard manager === central, valid(p, .connecting) else { return }
        enter(.services, 6)
        p.discoverServices([service])
    }

    func centralManager(_ manager: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) {
        disconnected(manager, p)
    }

    func centralManager(_ manager: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        disconnected(manager, p)
    }

    private func disconnected(_ manager: CBCentralManager, _ p: CBPeripheral) {
        guard manager === central else { return }
        if restored[p.identifier] === p {
            restored.removeValue(forKey: p.identifier)
            if restored.isEmpty {
                recovery?.cancel()
                recovery = nil
            }
            return
        }
        guard p === peripheral else { return }
        let peer = client
        if phase != .disconnecting {
            NSLog("ChromaRadio link dropped during %@ after %d writes", String(describing: phase), sent)
        }
        clear()
        peer?.reply(Failure(error: "Fan disconnected. Check wall power and close the phone app."))
    }

    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        guard valid(p, .services) else { return }
        guard error == nil, let target = p.services?.first(where: { $0.uuid == service }) else {
            finish(Failure(error: "Fan service missing. Cycle wall power and retry.")); return
        }
        enter(.characteristics, 6)
        p.discoverCharacteristics([inputID, outputID], for: target)
    }

    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard valid(p, .characteristics), service.uuid == self.service else { return }
        guard error == nil, let status = service.characteristics?.first(where: { $0.uuid == inputID }),
              let write = service.characteristics?.first(where: { $0.uuid == outputID }),
              status.properties.contains(.notify), write.properties.contains(.writeWithoutResponse),
              p.maximumWriteValueLength(for: .withoutResponse) >= 19 else {
            finish(Failure(error: "Fan channels unavailable. Cycle wall power and retry.")); return
        }
        input = status
        output = write
        enter(.subscribing, 6)
        p.setNotifyValue(true, for: status)
    }

    func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor ch: CBCharacteristic, error: Error?) {
        guard ch === input, valid(p, .subscribing) else { return }
        guard error == nil, ch.isNotifying else {
            finish(Failure(error: "Subscription failed. Close the phone app and retry.")); return
        }
        if frames.isEmpty {
            // This fan sends an initial status on subscribe, including on notify-only firmware.
            enter(.reading, 8)
            if let latest { finish(latest) }
            else if ch.properties.contains(.read) { p.readValue(for: ch) }
        } else { burst(p) }
    }

    private func burst(_ p: CBPeripheral) {
        sent = 0
        latest = nil
        enter(.writing, Double(frames[readings.count].repeatCount) * 0.12 + 4)
        write(p)
    }

    private func write(_ p: CBPeripheral) {
        guard valid(p, .writing), let output, let input else { return }
        guard p.state == .connected, input.isNotifying else {
            finish(Failure(error: "Fan link lost. Check power and retry.")); return
        }
        if !p.canSendWriteWithoutResponse {
            scheduleWrite(p, after: .milliseconds(25))
            return
        }
        let packet = frames[readings.count]
        p.writeValue(packet.bytes, for: output, type: .withoutResponse)
        sent += 1
        if sent < packet.repeatCount {
            scheduleWrite(p, after: .milliseconds(120))
            return
        }
        enter(.waiting, 8)
        if input.properties.contains(.read) { p.readValue(for: input) }
    }

    private func scheduleWrite(_ p: CBPeripheral, after delay: DispatchTimeInterval) {
        let id = generation
        let timer = DispatchSource.makeTimerSource(queue: .main)
        timer.schedule(deadline: .now() + delay, leeway: .milliseconds(2))
        timer.setEventHandler { [weak self, weak p] in
            guard let self, let p, self.generation == id else { return }
            self.cadence?.cancel()
            self.cadence = nil
            self.write(p)
        }
        cadence = timer
        timer.resume()
    }

    func peripheral(_ p: CBPeripheral, didUpdateValueFor ch: CBCharacteristic, error: Error?) {
        guard ch === input, p === peripheral,
              phase == .subscribing || phase == .reading || phase == .waiting else { return }
        guard DispatchTime.now() < deadline else { expire(); return }
        guard error == nil else { finish(Failure(error: "Status failed. Reconnect and retry.")); return }
        guard let data = ch.value, let status = Status(data) else { return }
        if phase == .reading { finish(status); return }
        let previous = latest
        latest = status
        guard phase == .waiting else { return }
        // The fan broadcasts the same state about once a second. Keep the
        // newest tail, but debounce changes in the reported controls only.
        // A first post-write response is still required for every frame.
        if previous?.mask == status.mask && previous?.brightness == status.brightness { return }
        settleTask?.cancel()
        let id = generation
        let task = DispatchWorkItem { [weak self, weak p] in
            guard let self, let p, self.generation == id else { return }
            self.check(p)
        }
        settleTask = task
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: task)
    }

    private func check(_ p: CBPeripheral) {
        guard valid(p, .waiting), let status = latest else { return }
        readings.append(status)
        if readings.count < frames.count { burst(p) }
        else if readings.count == 1 { finish(status) }
        else { finish(Result(mask: status.mask, brightness: status.brightness, tail: status.tail, statuses: readings)) }
    }

    private func finish<T: Encodable>(_ result: T) {
        guard phase != .idle, phase != .disconnecting else { return }
        let peer = client
        client = nil
        if let central, central.isScanning { central.stopScan() }
        // A follow-up on the next socket can start as soon as the reply arrives.
        pendingReply = { peer?.reply(result) }
        if result is Status || result is Result { knownFan = peripheral }
        if let central, let p = peripheral, central.state == .poweredOn,
           p.state != .disconnected || phase == .connecting {
            enter(.disconnecting, 2)
            central.cancelPeripheralConnection(p)
        } else { clear() }
    }

    private func clear() {
        generation += 1
        sessionTimeout?.cancel()
        sessionTimeout = nil
        timeout?.cancel()
        timeout = nil
        settleTask?.cancel()
        settleTask = nil
        cadence?.cancel()
        cadence = nil
        if let activity { ProcessInfo.processInfo.endActivity(activity) }
        activity = nil
        client = nil
        sent = 0
        peripheral?.delegate = nil
        peripheral = nil
        input = nil
        output = nil
        frames.removeAll()
        readings.removeAll()
        latest = nil
        phase = .idle
        let reply = pendingReply
        pendingReply = nil
        reply?()
    }
}

let application = NSApplication.shared
private let radio = Radio()
application.delegate = radio
application.setActivationPolicy(.accessory)
application.run()
