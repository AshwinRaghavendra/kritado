import Foundation
import Darwin

struct ShareInboxError: LocalizedError {
    let message: String
    var retryable = false
    var errorDescription: String? { message }
}

enum ShareInbox {
    static let fileLimit = 5 * 1024 * 1024
    private static let metadataLimit = 4 * 1024 * 1024
    static func readFile(_ url: URL, limit: Int, requireScope: Bool = false) throws -> Data {
        try withFile(url, requireScope: requireScope) { try readRegularFile($0, limit: limit) }
    }
    private static func withFile<T>(_ url: URL, requireScope: Bool, read: (URL) throws -> T) throws -> T {
        guard url.isFileURL, !url.path.utf8.contains(0) else { throw ShareInboxError(message: "Choose a local file.") }
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        if requireScope {
            guard access else { throw ShareInboxError(message: "The source did not grant access to this file. Choose it in Files.") }
            var coordinationError: NSError?
            var result: Result<T, Error>?
            NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: .withoutChanges, error: &coordinationError) { coordinated in
                result = Result { try read(coordinated) }
            }
            if let coordinationError { throw coordinationError }
            guard let result else { throw ShareInboxError(message: "The selected file is unavailable.") }
            return try result.get()
        }
        return try read(url)
    }
    static func openRegularFile(_ url: URL) throws -> (handle: FileHandle, size: Int) {
        guard url.isFileURL, !url.path.utf8.contains(0) else { throw ShareInboxError(message: "Choose a local file.") }
        let descriptor = Darwin.open(url.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
        guard descriptor >= 0 else {
            throw ShareInboxError(message: "Could not open the selected file.", retryable: errno != ENOENT && errno != ELOOP)
        }
        var info = stat()
        let status = fstat(descriptor, &info)
        guard status == 0, info.st_mode & mode_t(S_IFMT) == mode_t(S_IFREG), info.st_size > 0 else {
            Darwin.close(descriptor)
            throw ShareInboxError(message: "Choose a regular file that isn’t empty.", retryable: status != 0)
        }
        return (FileHandle(fileDescriptor: descriptor, closeOnDealloc: true), Int(info.st_size))
    }
    private static func readRegularFile(_ url: URL, limit: Int) throws -> Data {
        let (handle, size) = try openRegularFile(url)
        defer { try? handle.close() }
        guard size <= limit else {
            throw ShareInboxError(message: "Choose a file up to \(limit / 1024 / 1024) MiB.")
        }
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
    static func save(_ fields: [String: Any], id: String, source: URL? = nil, requireScope: Bool = false) throws {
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
        guard meta.count <= metadataLimit else { throw ShareInboxError(message: "The shared text is too large.") }
        try meta.write(to: temporary.appendingPathComponent("metadata.json"), options: .completeFileProtection)
        if let source {
            let mime = (fields["file"] as? [String: String])?["mime"] ?? ""
            try withFile(source, requireScope: requireScope) {
                try copyMedia($0, mime: mime, to: temporary.appendingPathComponent("attachment"))
            }
        }
        try FileManager.default.moveItem(at: temporary, to: target)
    }
    private static func copyMedia(_ url: URL, mime: String, to destination: URL) throws {
        let (input, size) = try openRegularFile(url)
        defer { try? input.close() }
        let header = try input.read(upToCount: 12) ?? Data()
        let valid: Bool
        switch mime {
        case "image/png": valid = header.starts(with: [137,80,78,71,13,10,26,10])
        case "image/jpeg": valid = header.starts(with: [255,216,255])
        case "image/webp": valid = header.starts(with: "RIFF".utf8) && header.dropFirst(8).starts(with: "WEBP".utf8)
        case "application/pdf": valid = header.starts(with: "%PDF-".utf8)
        default: valid = false
        }
        guard valid else { throw ShareInboxError(message: "The file contents do not match its type.") }
        try header.write(to: destination, options: [.withoutOverwriting, .completeFileProtection])
        let output = try FileHandle(forWritingTo: destination)
        defer { try? output.close() }
        try output.seekToEnd()
        var remaining = size - header.count
        while remaining > 0 {
            guard let block = try input.read(upToCount: min(384 * 1024, remaining)), !block.isEmpty else {
                throw ShareInboxError(message: "Could not copy the complete file.")
            }
            try output.write(contentsOf: block)
            remaining -= block.count
        }
        guard (try input.read(upToCount: 1))?.isEmpty != false else { throw ShareInboxError(message: "The shared file changed. Try again.") }
        try output.synchronize()
    }
    static func pending() throws -> [[String: Any]] {
        let urls = try FileManager.default.contentsOfDirectory(at: directory(), includingPropertiesForKeys: [.creationDateKey], options: [.skipsHiddenFiles])
        let receipts = urls.filter { UUID(uuidString: $0.lastPathComponent)?.uuidString.lowercased() == $0.lastPathComponent }
            .map { (url: $0, created: (try? $0.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast) }
            .sorted { ($0.created, $0.url.lastPathComponent) < ($1.created, $1.url.lastPathComponent) }
        return receipts.prefix(16).compactMap { recover(at: $0.url) }
    }
    static func recover(_ id: String) throws -> [String: Any]? {
        recover(at: try path(id))
    }
    private static func recover(at url: URL) -> [String: Any]? {
        let id = url.lastPathComponent
        do {
            let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
            guard attributes[.type] as? FileAttributeType == .typeDirectory else {
                throw ShareInboxError(message: "Invalid shared item.")
            }
            let bytes = try readFile(url.appendingPathComponent("metadata.json"), limit: metadataLimit)
            guard let fields = try? JSONSerialization.jsonObject(with: bytes) as? [String: Any],
                  fields["id"] as? String == id, fields["event"] as? String == "sharedContent",
                  fields["file"] == nil || (fields["file"] as? [String: Any])?["id"] as? String == id else {
                throw ShareInboxError(message: "Invalid shared item.")
            }
            return fields
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile { return nil }
        catch {
            let locked = (error as? ShareInboxError)?.retryable ?? true
            return ["event": "shareError", "id": id, "locked": locked,
                    "message": locked ? "Unlock this device and retry the shared item." : "Could not recover this shared item."]
        }
    }
    static func discardUnreadable(_ id: String) throws {
        guard let item = try recover(id) else { return }
        guard item["event"] as? String == "shareError", item["locked"] as? Bool == false else {
            throw ShareInboxError(message: "Retry the shared item before discarding it.")
        }
        try discard(id)
    }
    static func attachmentURL(_ id: String) throws -> URL {
        try path(id).appendingPathComponent("attachment")
    }
    static func discard(_ id: String) throws {
        let url = try path(id)
        do { try FileManager.default.removeItem(at: url) }
        catch let error as CocoaError where error.code == .fileNoSuchFile { return }
    }
}
