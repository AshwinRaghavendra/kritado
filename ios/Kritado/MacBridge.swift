#if targetEnvironment(macCatalyst)
import CryptoKit
import Darwin
import Foundation
import Security
import UIKit

private enum BridgeFailure: Error { case unavailable, invalid, expired, pathTooLong }

// The IPC group contains only the socket and a lock file. Neither peer uses
// the other app's private Keychain group or reads the other's data container.
private struct BridgeKey {
    let group: String

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "Kritado.MacBridge",
         kSecAttrAccount as String: "v1",
         kSecAttrAccessGroup as String: group,
         kSecUseDataProtectionKeychain as String: true]
    }

    func read(create: Bool = false) throws -> SymmetricKey {
        var search = query
        search[kSecReturnData as String] = true
        var value: CFTypeRef?
        let status = SecItemCopyMatching(search as CFDictionary, &value)
        if status == errSecSuccess, let bytes = value as? Data, bytes.count == 32 {
            return SymmetricKey(data: bytes)
        }
        guard create, status == errSecItemNotFound else { throw BridgeFailure.unavailable }
        let key = SymmetricKey(size: .bits256)
        var item = query
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        item[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw BridgeFailure.unavailable }
        return key
    }

    func remove() { SecItemDelete(query as CFDictionary) }
}

// One bounded exchange per connection. A relayed transcript cannot authorize
// another request. The helper authenticates the host before sending user text.
private struct MacRequest {
    let id: String
    let client: String
    let binding: String
    let tool: String
    let args: [String: Any]
    let session: SymmetricKey

    private static func mac(_ key: SymmetricKey, _ message: String) -> Data {
        Data(HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: key))
    }

    static func receive(_ peer: MacPeer, key: BridgeKey) throws -> MacRequest {
        let secret = try key.read()
        let hello = try peer.readLine(limit: 128)
        let c = String(hello.dropFirst(3))
        guard hello.hasPrefix("C1:"), let raw = Data(base64Encoded: c),
              raw.count == 32, raw.base64EncodedString() == c else { throw BridgeFailure.invalid }
        let s = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0).base64EncodedString() }
        let context = c + ":" + s
        try peer.writeLine("S1:" + s + ":" + mac(secret, "S1:" + context).base64EncodedString())
        let session = SymmetricKey(data: mac(secret, "K1:" + context))
        let line = try peer.readLine(limit: 100 * 1024)
        guard line.hasPrefix("Q1:"), let box = Data(base64Encoded: String(line.dropFirst(3))) else {
            throw BridgeFailure.invalid
        }
        let payload = try AES.GCM.open(AES.GCM.SealedBox(combined: box), using: session, authenticating: Data("Q1".utf8))
        guard let envelope = try JSONSerialization.jsonObject(with: payload) as? [String: Any],
              envelope.count == 3, let id = envelope["connectionId"] as? String,
              UUID(uuidString: id)?.uuidString.lowercased() == id,
              let client = envelope["client"] as? String, client.hasPrefix("/"), client.utf8.count < 4096,
              client.rangeOfCharacter(from: CharacterSet.controlCharacters.union(.newlines)) == nil,
              let request = envelope["request"] as? [String: Any], request.count == 2,
              let tool = request["tool"] as? String, tool.utf8.count <= 64,
              let args = request["args"] as? [String: Any],
              try JSONSerialization.data(withJSONObject: request, options: [.withoutEscapingSlashes]).count <= 65536
        else { throw BridgeFailure.invalid }
        let binding = mac(secret, "P1:" + id + ":" + client).base64EncodedString()
        return MacRequest(id: id, client: client, binding: binding, tool: tool, args: args, session: session)
    }

    func respond(_ result: String, to peer: MacPeer) throws {
        let data = result.utf8.count <= 262144 ? Data(result.utf8) : Data(#"{"ok":false,"error":"too_large"}"#.utf8)
        let box = try AES.GCM.seal(data, using: session, authenticating: Data("R1".utf8))
        guard let bytes = box.combined else { throw BridgeFailure.unavailable }
        try peer.writeLine("R1:" + bytes.base64EncodedString())
    }
}

// File descriptors are nonblocking. Each transfer has a fixed deadline,
// independent of how slowly the other side supplies individual bytes.
private final class MacPeer: @unchecked Sendable {
    let fd: Int32
    init(_ fd: Int32) throws {
        var uid: uid_t = 0, gid: gid_t = 0, yes: Int32 = 1
        guard getpeereid(fd, &uid, &gid) == 0, uid == geteuid(),
              fcntl(fd, F_SETFL, O_NONBLOCK) == 0,
              fcntl(fd, F_SETFD, FD_CLOEXEC) == 0,
              setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size)) == 0
        else { throw BridgeFailure.invalid }
        self.fd = fd
    }
    deinit { Darwin.close(fd) }

    func stop() { Darwin.shutdown(fd, SHUT_RDWR) }

    private func wait(_ events: Int16, until end: UInt64) throws {
        var p = pollfd(fd: fd, events: events, revents: 0)
        let now = DispatchTime.now().uptimeNanoseconds
        guard now < end, poll(&p, 1, Int32((end - now) / 1_000_000)) == 1,
              p.revents & events != 0 else { throw BridgeFailure.expired }
    }

    func readLine(limit: Int) throws -> String {
        var bytes = Data(), chunk = [UInt8](repeating: 0, count: 8192)
        let end = DispatchTime.now().uptimeNanoseconds + 3_000_000_000
        while bytes.count < limit {
            try wait(Int16(POLLIN), until: end)
            let count = chunk.withUnsafeMutableBytes { Darwin.read(fd, $0.baseAddress, $0.count) }
            guard count > 0, bytes.count + count <= limit else { throw BridgeFailure.invalid }
            bytes.append(contentsOf: chunk.prefix(count))
            if bytes.last == 10 {
                guard let text = String(data: bytes.dropLast(), encoding: .ascii) else { throw BridgeFailure.invalid }
                return text
            }
        }
        throw BridgeFailure.invalid
    }

    func writeLine(_ value: String) throws {
        let end = DispatchTime.now().uptimeNanoseconds + 3_000_000_000
        try Data((value + "\n").utf8).withUnsafeBytes { buffer in
            var sent = 0
            while sent < buffer.count {
                try wait(Int16(POLLOUT), until: end)
                let count = Darwin.write(fd, buffer.baseAddress!.advanced(by: sent), buffer.count - sent)
                guard count > 0 else { throw BridgeFailure.unavailable }
                sent += count
            }
        }
    }
}

private final class MacListener {
    let source: DispatchSourceRead

    static func socketPath() throws -> String {
        let group = "group.com.ashwinraghavendra.kritado.assistant"
        guard let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            throw BridgeFailure.unavailable
        }
        // Keep the socket in the entitled group, even for long home paths.
        // Darwin's limit counts UTF-8 bytes including the trailing NUL.
        let path = directory.appendingPathComponent("k").path
        guard path.utf8.count < MemoryLayout.size(ofValue: sockaddr_un().sun_path) else {
            throw BridgeFailure.pathTooLong
        }
        return path
    }

    init(path: String, accept: @escaping (MacPeer) -> Void) throws {
        var address = sockaddr_un()
        let bytes = Array(path.utf8) + [UInt8(0)]
        address.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
        address.sun_family = sa_family_t(AF_UNIX)
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
        let lock = Darwin.open(path + ".lock", O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard lock >= 0 else { throw BridgeFailure.unavailable }
        var listener: Int32 = -1
        var installed = false
        defer {
            if !installed {
                if listener >= 0 { Darwin.close(listener) }
                Darwin.close(lock)
            }
        }
        guard flock(lock, LOCK_EX | LOCK_NB) == 0 else { throw BridgeFailure.unavailable }
        var old = stat()
        if lstat(path, &old) == 0 {
            guard old.st_uid == geteuid(), (old.st_mode & mode_t(S_IFMT)) == mode_t(S_IFSOCK), unlink(path) == 0 else {
                throw BridgeFailure.invalid
            }
        }
        listener = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
        let length = socklen_t(MemoryLayout<sockaddr_un>.size)
        guard listener >= 0, fcntl(listener, F_SETFD, FD_CLOEXEC) == 0, fcntl(listener, F_SETFL, O_NONBLOCK) == 0,
              withUnsafePointer(to: &address, { ptr in
                  ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(listener, $0, length) }
              }) == 0, chmod(path, 0o600) == 0, Darwin.listen(listener, 4) == 0 else {
            throw BridgeFailure.unavailable
        }
        let fd = listener
        source = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main)
        source.setEventHandler {
            let accepted = Darwin.accept(fd, nil, nil)
            guard accepted >= 0 else { return }
            guard let peer = try? MacPeer(accepted) else { Darwin.close(accepted); return }
            accept(peer)
        }
        source.setCancelHandler { Darwin.close(fd); unlink(path); Darwin.close(lock) }
        installed = true
        source.resume()
    }

    deinit { source.cancel() }
}

// Keep all consent and lifecycle decisions on the main actor. Only framing,
// authentication and bounded socket I/O run on the worker queue.
@MainActor final class MacBridge {
    static let shared = MacBridge()
    private let pairingKey = "Kritado.assistant.pairedPrograms"
    private let command = Bundle.main.bundleURL
        .appendingPathComponent("Contents/Helpers/KritadoBridge.app/Contents/MacOS/kritado").path
    private var key: BridgeKey? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "KritadoBridgeKeychainGroup") as? String,
              group.hasSuffix(".com.ashwinraghavendra.kritado.assistant"), !group.contains("$") else { return nil }
        return BridgeKey(group: group)
    }
    private var listener: MacListener?
    private var pathTooLong = false
    private var grants = [String: String]()
    private var peers = [ObjectIdentifier: MacPeer]()
    private var configuring = false
    private var current: MacPeer?
    private var prompt: UIAlertController?
    private var decision: CheckedContinuation<Bool, Never>?

    private func labels(_ state: String) -> [String: String]? {
        guard let config = try? JSONSerialization.jsonObject(with: Data(state.utf8)) as? [String: Any],
              let enabled = config["enabled"] as? Bool, let items = config["connections"] as? [[String: Any]],
              enabled == !items.isEmpty, items.count <= 12 else { return nil }
        var result = [String: String]()
        for item in items {
            guard let id = item["id"] as? String, UUID(uuidString: id)?.uuidString.lowercased() == id,
                  let label = item["label"] as? String, !label.isEmpty, label.utf16.count <= 48,
                  label.rangeOfCharacter(from: CharacterSet.controlCharacters.union(.newlines)) == nil,
                  result[id] == nil else { return nil }
            result[id] = label
        }
        return result
    }

    var offline: Bool { !grants.isEmpty && listener == nil }
    func info(_ state: String?) -> [String: Any] {
        let installed = key != nil && FileManager.default.isExecutableFile(atPath: command)
        return ["mac": true, "available": installed || !grants.isEmpty, "state": state as Any? ?? NSNull(),
                "command": command, "offline": offline, "pathTooLong": pathTooLong]
    }

    // Check resources before saving the first grant. The listener cannot
    // dispatch that grant until the app's protected settings commit succeeds.
    private func prepare() throws {
        guard listener == nil else { return }
        guard let key, FileManager.default.isExecutableFile(atPath: command) else { throw BridgeFailure.unavailable }
        pathTooLong = false
        let path: String
        do { path = try MacListener.socketPath() }
        catch BridgeFailure.pathTooLong {
            pathTooLong = true
            throw BridgeFailure.pathTooLong
        }
        _ = try key.read(create: true)
        listener = try MacListener(path: path) { [weak self] peer in self?.receive(peer, key: key) }
    }

    func configure(_ state: String, save: () async throws -> Void) async throws {
        guard !AssistantBridge.shared.suspended else { throw HostError(message: "Reopen assistant settings after unlocking this device.") }
        guard !configuring else { throw HostError(message: "Finish the current change first.") }
        guard let next = labels(state) else { throw HostError(message: "Check the connection names and try again.") }
        configuring = true
        defer { configuring = false }
        cancel()
        // Removing access must work even if the helper is unavailable.
        let adding = next.keys.contains { grants[$0] == nil }
        do {
            if adding { try prepare() }
            try await save()
            AssistantBridge.shared.activate(state)
        } catch BridgeFailure.pathTooLong {
            throw HostError(message: "The Mac home path is too long for assistant access. Use a Mac account with a shorter home path.")
        } catch {
            if grants.isEmpty { listener = nil; key?.remove() }
            throw HostError(message: "Could not save access. Check the signed Mac helper and App Group.")
        }
    }

    func activate(_ state: String?) -> Bool? {
        let next: [String: String]
        if let state {
            guard let valid = labels(state) else { return nil }
            next = valid
        } else { next = [:] }
        if next != grants {
            cancel()
            grants = next
            let kept = bindings.filter { next[$0.key] != nil }
            UserDefaults.standard.set(kept, forKey: pairingKey)
        }
        guard !grants.isEmpty else {
            if listener != nil || UserDefaults.standard.object(forKey: pairingKey) != nil {
                listener = nil
                key?.remove()
                UserDefaults.standard.removeObject(forKey: pairingKey)
            }
            return false
        }
        try? prepare()
        return listener != nil
    }

    func suspend() {
        listener = nil
        cancel()
    }

    private var bindings: [String: String] {
        UserDefaults.standard.dictionary(forKey: pairingKey) as? [String: String] ?? [:]
    }

    private func finishPrompt(_ allow: Bool) {
        let waiting = decision
        decision = nil
        prompt?.dismiss(animated: false)
        prompt = nil
        waiting?.resume(returning: allow)
    }

    func cancel() {
        for peer in peers.values { peer.stop() }
        peers.removeAll()
        current = nil
        finishPrompt(false)
        AssistantBridge.shared.cancel()
    }

    private func approve(_ request: MacRequest, label: String, host: HostController) async -> Bool {
        if let bound = bindings[request.id] { return bound == request.binding }
        guard host.presentedViewController == nil, host.view.window != nil else { return false }
        let message = request.client + "\n\nOnly allow this if you just connected this program. It can use the permissions you chose and send content to its provider. Other clients launched by this same executable can use this connection."
        let alert = UIAlertController(title: "Connect “" + label + "” to this program?", message: message, preferredStyle: .alert)
        return await withCheckedContinuation { continuation in
            decision = continuation
            prompt = alert
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { [weak self, weak alert] _ in
                if let self, let alert, self.prompt === alert { self.finishPrompt(false) }
            })
            alert.addAction(UIAlertAction(title: "Allow", style: .default) { [weak self, weak alert] _ in
                if let self, let alert, self.prompt === alert { self.finishPrompt(true) }
            })
            alert.preferredAction = alert.actions.first
            host.present(alert, animated: true)
        }
    }

    private func receive(_ peer: MacPeer, key: BridgeKey) {
        guard listener != nil, !configuring, !grants.isEmpty, peers.count < 4, AssistantBridge.shared.host != nil else { return }
        let id = ObjectIdentifier(peer)
        peers[id] = peer
        Task {
            defer { peers.removeValue(forKey: id) }
            let timer = Task { @MainActor in
                try? await Task.sleep(nanoseconds: 32_000_000_000)
                if !Task.isCancelled && self.current === peer { self.cancel() }
            }
            defer { timer.cancel() }
            do {
                let request = try await Task.detached { try MacRequest.receive(peer, key: key) }.value
                guard peers[id] === peer else { return }
                let result = await execute(request, peer: peer)
                guard peers[id] === peer, AssistantBridge.shared.host != nil else { return }
                try await Task.detached { try request.respond(result, to: peer) }.value
            } catch { peer.stop() } // Do not reflect invalid frames, paths or underlying errors.
        }
    }

    private func execute(_ request: MacRequest, peer: MacPeer) async -> String {
        let denied = #"{"ok":false,"error":"denied"}"#
        let bridge = AssistantBridge.shared
        guard let label = grants[request.id], let host = bridge.host, listener != nil else { return denied }
        guard current == nil else { return #"{"ok":false,"error":"busy"}"# }
        current = peer
        // After the complete request the client may only wait for its reply.
        // EOF, unexpected input and elapsed deadlines invalidate its ticket.
        let watch = DispatchSource.makeReadSource(fileDescriptor: peer.fd, queue: .main)
        watch.setEventHandler { [weak self] in
            if let self, self.current === peer { self.cancel() }
        }
        watch.setCancelHandler { withExtendedLifetime(peer) {} }
        watch.resume()
        defer {
            watch.cancel()
            if current === peer { current = nil }
        }
        guard await approve(request, label: label, host: host), current === peer,
              bridge.host === host, grants[request.id] == label, listener != nil else { return denied }
        var pinned = bindings
        if pinned[request.id] == nil {
            pinned[request.id] = request.binding
            UserDefaults.standard.set(pinned, forKey: pairingKey)
        }
        do {
            return try await bridge.run(request.tool, request.args, connection: request.id)
        } catch {
            return #"{"ok":false,"error":"unavailable"}"#
        }
    }
}
#endif
