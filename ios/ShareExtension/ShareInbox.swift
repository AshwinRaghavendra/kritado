import Foundation
import Darwin

struct ShareInboxError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

enum ShareInbox {
    static let fileLimit = 5 * 1024 * 1024
    private static let metadataLimit = 4 * 1024 * 1024
    static func readFile(_ url: URL, limit: Int, requireScope: Bool = false) throws -> Data {
        guard url.isFileURL, !url.path.utf8.contains(0) else { throw ShareInboxError(message: "Choose a local file.") }
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        if requireScope {
            guard access else { throw ShareInboxError(message: "The source did not grant access to this file. Choose it in Files.") }
            var coordinationError: NSError?
            var result: Result<Data, Error>?
            NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: .withoutChanges, error: &coordinationError) { coordinated in
                result = Result { try readRegularFile(coordinated, limit: limit) }
            }
            if let coordinationError { throw coordinationError }
            guard let result else { throw ShareInboxError(message: "The selected file is unavailable.") }
            return try result.get()
        }
        return try readRegularFile(url, limit: limit)
    }
    private static func readRegularFile(_ url: URL, limit: Int) throws -> Data {
        let descriptor = Darwin.open(url.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
        guard descriptor >= 0 else { throw ShareInboxError(message: "Could not open the selected file.") }
        let handle = FileHandle(fileDescriptor: descriptor, closeOnDealloc: true)
        defer { try? handle.close() }
        var info = stat()
        guard fstat(descriptor, &info) == 0, info.st_mode & mode_t(S_IFMT) == mode_t(S_IFREG) else {
            throw ShareInboxError(message: "Choose a regular file.")
        }
        guard info.st_size > 0, info.st_size <= limit else {
            throw ShareInboxError(message: "Choose a nonempty file within the size limit.")
        }
        let size = Int(info.st_size)
        guard let bytes = try handle.read(upToCount: size + 1), bytes.count == size else {
            throw ShareInboxError(message: "The file changed while Kritado was reading it. Try again.")
        }
        return bytes
    }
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
        guard meta.count <= metadataLimit, (bytes?.count ?? 0) <= fileLimit else { throw ShareInboxError(message: "The shared content is too large.") }
        try meta.write(to: temporary.appendingPathComponent("metadata.json"), options: .completeFileProtection)
        try bytes?.write(to: temporary.appendingPathComponent("attachment"), options: .completeFileProtection)
        try FileManager.default.moveItem(at: temporary, to: target)
    }
    static func pending() throws -> [[String: Any]] {
        let urls = try FileManager.default.contentsOfDirectory(at: directory(), includingPropertiesForKeys: [.creationDateKey], options: [.skipsHiddenFiles])
        let receipts = urls.filter { UUID(uuidString: $0.lastPathComponent)?.uuidString.lowercased() == $0.lastPathComponent }
            .map { (url: $0, created: (try? $0.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast) }
            .sorted { ($0.created, $0.url.lastPathComponent) < ($1.created, $1.url.lastPathComponent) }
        return receipts.prefix(16).map { receipt in
            do {
                let bytes = try readFile(receipt.url.appendingPathComponent("metadata.json"), limit: metadataLimit)
                guard let fields = try JSONSerialization.jsonObject(with: bytes) as? [String: Any],
                      fields["id"] as? String == receipt.url.lastPathComponent, fields["event"] as? String == "sharedContent" else {
                    throw ShareInboxError(message: "The shared draft could not be read.")
                }
                return fields
            } catch {
                return ["event": "shareError", "message": error.localizedDescription]
            }
        }
    }
    static func content(_ id: String) throws -> String {
        try readFile(path(id).appendingPathComponent("attachment"), limit: fileLimit).base64EncodedString()
    }
    static func discard(_ id: String) throws {
        let url = try path(id)
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
    }
}
