import Foundation

struct ShareInboxError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

enum ShareInbox {
    static let fileLimit = 5 * 1024 * 1024
    static func directory() throws -> URL {
        guard let group = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.com.ashwinraghavendra.kritado.share") else {
            throw ShareInboxError(message: "Kritado’s shared storage is unavailable.")
        }
        var inbox = group.appendingPathComponent("Incoming", isDirectory: true)
        try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.complete])
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try inbox.setResourceValues(values)
        return inbox
    }
    private static func path(_ id: String) throws -> URL {
        guard let uuid = UUID(uuidString: id), uuid.uuidString.lowercased() == id else { throw ShareInboxError(message: "Invalid shared item.") }
        return try directory().appendingPathComponent(id, isDirectory: true)
    }
    static func save(_ fields: [String: Any], id: String, bytes: Data?) throws {
        let target = try path(id), inbox = target.deletingLastPathComponent()
        let entries = try FileManager.default.contentsOfDirectory(at: inbox, includingPropertiesForKeys: [.creationDateKey])
        guard entries.filter({UUID(uuidString: $0.lastPathComponent) != nil}).count < 16 else {
            throw ShareInboxError(message: "Open Kritado to review or discard your existing shared drafts.")
        }
        for entry in entries where entry.lastPathComponent.hasPrefix(".writing-") {
            if let date = try? entry.resourceValues(forKeys: [.creationDateKey]).creationDate, date < Date().addingTimeInterval(-86400) {
                try? FileManager.default.removeItem(at: entry)
            }
        }
        let temporary = inbox.appendingPathComponent(".writing-" + id, isDirectory: true)
        try FileManager.default.createDirectory(at: temporary, withIntermediateDirectories: false, attributes: [.protectionKey: FileProtectionType.complete])
        defer { try? FileManager.default.removeItem(at: temporary) }
        let meta = try JSONSerialization.data(withJSONObject: fields)
        guard meta.count <= 4 * 1024 * 1024, (bytes?.count ?? 0) <= fileLimit else { throw ShareInboxError(message: "The shared content is too large.") }
        try meta.write(to: temporary.appendingPathComponent("metadata.json"), options: .completeFileProtection)
        try bytes?.write(to: temporary.appendingPathComponent("attachment"), options: .completeFileProtection)
        try FileManager.default.moveItem(at: temporary, to: target)
    }
    static func pending() throws -> [[String: Any]] {
        let urls = try FileManager.default.contentsOfDirectory(at: directory(), includingPropertiesForKeys: [.creationDateKey], options: [.skipsHiddenFiles])
        return try urls.sorted { ($0.lastPathComponent < $1.lastPathComponent) }.prefix(16).compactMap { url in
            guard UUID(uuidString: url.lastPathComponent) != nil else { return nil }
            return try JSONSerialization.jsonObject(with: Data(contentsOf: url.appendingPathComponent("metadata.json"))) as? [String:Any]
        }
    }
    static func content(_ id: String) throws -> String {
        try Data(contentsOf: path(id).appendingPathComponent("attachment")).base64EncodedString()
    }
    static func discard(_ id: String) throws {
        let url = try path(id)
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
    }
}
