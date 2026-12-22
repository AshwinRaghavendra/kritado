import AppIntents
import CryptoKit
import Security
import UIKit

// Only sealed state is stored beside the records. A device backup restored on
// another device cannot decrypt it. Kritado exports never read this table.
extension Store {
    private func assistantKey(create: Bool) throws -> SymmetricKey {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "Kritado") + ".assistant",
            kSecAttrAccount as String: "access.v1"
        ]
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query.merging([kSecReturnData as String: true]) { _, new in new } as CFDictionary, &result)
        if status == errSecSuccess, let bytes = result as? Data, bytes.count == 32 {
            return SymmetricKey(data: bytes)
        }
        if status == errSecSuccess || (status == errSecItemNotFound && !create) {
            throw HostError(message: "This device cannot verify the saved assistant settings.")
        }
        if status == errSecItemNotFound && create {
            let key = SymmetricKey(size: .bits256)
            var item = query
            item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            item[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
            if SecItemAdd(item as CFDictionary, nil) == errSecSuccess { return key }
        }
        throw HostError(message: "Unlock this device to use assistant access.")
    }

    private func ensureAssistantTable() throws {
        try execute("CREATE TABLE IF NOT EXISTS assistant_local(id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)")
    }

    func readAssistantState() throws -> String? {
        try ensureAssistantTable()
        // Only an absent row confirms removal. A Keychain or decoding failure
        // must suspend the bridge without revoking any paired programs.
        guard let blob = try syncRows("SELECT state FROM assistant_local WHERE id=1").first?.first else { return nil }
        let key = try assistantKey(create: false)
        guard let data = Data(base64Encoded: blob), let box = try? AES.GCM.SealedBox(combined: data),
              let bytes = try? AES.GCM.open(box, using: key), let state = String(data: bytes, encoding: .utf8),
              let config = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any],
              let enabled = config["enabled"] as? Bool, let connections = config["connections"] as? [[String: Any]],
              enabled == !connections.isEmpty else { throw HostError(message: "The saved assistant settings are invalid.") }
        return state
    }

    func saveAssistantState(_ state: String?) throws {
        try ensureAssistantTable()
        guard let state else { try execute("DELETE FROM assistant_local"); return }
        guard state.utf16.count <= 1_048_576,
              try JSONSerialization.jsonObject(with: Data(state.utf8)) is [String: Any],
              let sealed = try AES.GCM.seal(Data(state.utf8), using: assistantKey(create: true)).combined else {
            throw HostError(message: "Could not protect assistant settings.")
        }
        try execute("INSERT OR REPLACE INTO assistant_local(id,state) VALUES(1,?)", [sealed.base64EncodedString()])
    }
}

// The database actor rechecks cancellation immediately before COMMIT.
final class AssistantTicket: @unchecked Sendable {
    let id = UUID().uuidString
    private let lock = NSLock()
    private var cancelled = false
    func cancel() { lock.withLock { cancelled = true } }
    func valid(_ value: String) -> Bool { lock.withLock { !cancelled && id == value } }
}

@MainActor final class AssistantBridge {
    static let shared = AssistantBridge()
    private var ticket: AssistantTicket?
    private var pending: CheckedContinuation<String, Error>?
    private var enabled = false
    private(set) var suspended = false
    var needsRefresh: Bool {
        #if targetEnvironment(macCatalyst)
        return suspended || MacBridge.shared.offline
        #else
        return suspended
        #endif
    }

    var host: HostController? {
        guard UIApplication.shared.isProtectedDataAvailable else { return nil }
        return UIApplication.shared.connectedScenes.compactMap { scene -> HostController? in
            #if targetEnvironment(macCatalyst)
            // Codex can have keyboard focus while the Mac window is visible.
            guard scene.activationState == .foregroundActive || scene.activationState == .foregroundInactive else { return nil }
            #else
            guard scene.activationState == .foregroundActive else { return nil }
            #endif
            guard let window = (scene.delegate as? SceneDelegate)?.window, !window.isHidden,
                  let host = window.rootViewController as? HostController,
                  host.webReady else { return nil }
            return host
        }.first
    }

    func activate(_ state: String?) {
        if state != nil, !UIApplication.shared.isProtectedDataAvailable { suspend(); return }
        suspended = false
        #if targetEnvironment(macCatalyst)
        guard let active = MacBridge.shared.activate(state) else { suspend(); return }
        enabled = active
        if !enabled { cancel() }
        #else
        enabled = false
        defer { if !enabled { cancel() } }
        guard let state, let config = try? JSONSerialization.jsonObject(with: Data(state.utf8)) as? [String: Any],
              config["enabled"] as? Bool == true, let connections = config["connections"] as? [[String: Any]] else { return }
        enabled = connections.contains { $0["id"] as? String == "ios-system" }
        #endif
    }

    func suspend() {
        enabled = false
        suspended = true
        #if targetEnvironment(macCatalyst)
        MacBridge.shared.suspend()
        #else
        cancel()
        #endif
    }

    func cancel() {
        ticket?.cancel()
        ticket = nil
        pending?.resume(throwing: HostError(message: "Assistant request cancelled. Check Kritado before retrying."))
        pending = nil
    }

    func authorize(_ data: [String: Any]) throws -> AssistantTicket? {
        guard let id = data["assistantTicket"] as? String else { return nil }
        guard enabled, host != nil, let ticket, ticket.valid(id) else { throw HostError(message: "Request expired.") }
        return ticket
    }

    func reply(_ data: [String: Any]) throws {
        guard let id = data["ticket"] as? String, ticket?.valid(id) == true else { return }
        guard host != nil, enabled, let value = data["result"] as? [String: Any] else { cancel(); return }
        let bytes = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
        ticket?.cancel()
        ticket = nil
        pending?.resume(returning: String(decoding: bytes, as: UTF8.self))
        pending = nil
    }

    func run(_ tool: String, _ args: [String: Any] = [:], connection: String = "ios-system") async throws -> String {
        for _ in 0..<80 {
            if self.host != nil { break }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        try Task.checkCancellation()
        guard let host, enabled else { throw HostError(message: "Open Kritado and enable Assistant access in Settings.") }
        guard pending == nil else { throw HostError(message: "Finish the current Kritado request first.") }
        let token = AssistantTicket()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                ticket = token
                pending = continuation
                host.deliverLaunch(["event": "assistant", "connectionId": connection, "ticket": token.id,
                                    "request": ["tool": tool, "args": args] as [String: Any]])
                Task { @MainActor in
                    try? await Task.sleep(nanoseconds: 30_000_000_000)
                    if self.ticket === token { self.cancel() }
                }
            }
        } onCancel: {
            token.cancel()
            Task { @MainActor in if self.ticket === token { self.cancel() } }
        }
    }
}

#if !targetEnvironment(macCatalyst)
struct KritadoTodayIntent: AppIntent {
    static var title: LocalizedStringResource = "Show today’s tasks"
    static var openAppWhenRun: Bool { true }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        let value = try await AssistantBridge.shared.run("list_today")
        guard let response = try JSONSerialization.jsonObject(with: Data(value.utf8)) as? [String: Any],
              let items = response["items"] as? [[String: Any]] else { throw HostError(message: "Check task access in Kritado.") }
        var titles = items.compactMap { $0["title"] as? String }
        if response["nextCursor"] is String { titles.append("Open Today in Kritado for more tasks.") }
        return .result(value: titles.isEmpty ? "No tasks for today." : titles.joined(separator: "\n"))
    }
}

struct KritadoTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Add a task"
    static var openAppWhenRun: Bool { true }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    @Parameter(title: "Task") var taskTitle: String
    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        let value = try await AssistantBridge.shared.run("add_task", ["title": taskTitle, "requestId": UUID().uuidString.lowercased()])
        return .result(value: try saved(value, "Task added."))
    }
}

struct KritadoJournalIntent: AppIntent {
    static var title: LocalizedStringResource = "Write a journal entry"
    static var openAppWhenRun: Bool { true }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    @Parameter(title: "Entry") var body: String
    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        let value = try await AssistantBridge.shared.run("create_journal_entry", ["body": body, "requestId": UUID().uuidString.lowercased()])
        return .result(value: try saved(value, "Entry saved."))
    }
}

private func saved(_ value: String, _ message: String) throws -> String {
    guard let response = try JSONSerialization.jsonObject(with: Data(value.utf8)) as? [String: Any],
          response["ok"] as? Bool == true else { throw HostError(message: "Couldn’t save. Check assistant access in Kritado.") }
    return message
}

// The advanced Shortcuts action also supports paging, revision checks and
// stable retry IDs. The shared broker validates all operations and arguments.
struct KritadoActionIntent: AppIntent {
    static var title: LocalizedStringResource = "Run a Kritado action"
    static var openAppWhenRun: Bool { true }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }
    @Parameter(title: "Action name") var action: String
    @Parameter(title: "Arguments as JSON", default: "{}") var arguments: String
    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        guard action.utf8.count <= 64, arguments.utf8.count <= 262_144,
              let args = try JSONSerialization.jsonObject(with: Data(arguments.utf8)) as? [String: Any] else {
            throw HostError(message: "Use an action name and a JSON object.")
        }
        let value = try await AssistantBridge.shared.run(action, args)
        return .result(value: value)
    }
}

struct KritadoShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: KritadoTodayIntent(), phrases: ["Show today’s tasks in \(.applicationName)"],
                    shortTitle: "Today’s tasks", systemImageName: "checklist")
        AppShortcut(intent: KritadoTaskIntent(), phrases: ["Add a task in \(.applicationName)"],
                    shortTitle: "Add a task", systemImageName: "plus.circle")
        AppShortcut(intent: KritadoJournalIntent(), phrases: ["Write an entry in \(.applicationName)"],
                    shortTitle: "Write an entry", systemImageName: "book.closed")
    }
}
#endif
