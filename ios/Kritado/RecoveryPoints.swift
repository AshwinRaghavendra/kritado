import CryptoKit
import Foundation

enum RecoveryPoints {
    private static let limit = 128 * 1024 * 1024
    private static let header = Data("{\"v\":3,\"".utf8)
    // An open descriptor remains stable even if the next capture rotates
    // this file while the user is reviewing the restore preview.
    struct Stream {
        let handle: FileHandle
        let size: Int
    }
    private static func valid(_ id: String) -> Bool {
        id.utf8.count == 78 && id.range(of: #"\A[0-9]{13}-[a-f0-9]{64}\z"#, options: .regularExpression) != nil
    }
    private static func digest(_ bytes: Data) -> String {
        SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    }
    private static func verified(_ file: URL, id: String) throws -> Stream {
        let (handle, size) = try ShareInbox.openRegularFile(file)
        do {
            var hash = SHA256()
            var remaining = size
            while remaining > 0 {
                guard let bytes = try handle.read(upToCount: min(Store.partBytes, remaining)), !bytes.isEmpty else {
                    throw HostError(message: "The recovery point is incomplete.")
                }
                hash.update(data: bytes)
                remaining -= bytes.count
            }
            let stored = hash.finalize().map { String(format: "%02x", $0) }.joined()
            guard stored == String(id.suffix(64)), (try handle.read(upToCount: 1))?.isEmpty != false else {
                throw HostError(message: "The recovery point failed verification.")
            }
            try handle.seek(toOffset: 0)
            return Stream(handle: handle, size: size)
        } catch {
            try? handle.close()
            throw error
        }
    }
    private static func intact(_ file: URL, id: String) -> Bool {
        guard let source = try? verified(file, id: id) else { return false }
        try? source.handle.close()
        return true
    }
    static func run(_ data: [String: Any], staged: (file: URL, hash: String)?) throws -> Any {
        let fm = FileManager.default
        var folder = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("KritadoRecovery", isDirectory: true)
        try fm.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.complete])
        var attributes = URLResourceValues()
        attributes.isExcludedFromBackup = true
        try folder.setResourceValues(attributes)
        var ids = try fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "point" }.map { $0.deletingPathExtension().lastPathComponent }.filter(valid).sorted(by: >)
        func file(_ id: String) -> URL { folder.appendingPathComponent(id + ".point") }
        func trim() throws {
            var hashes = Set<Substring>(), kept: [String] = []
            for id in ids {
                if hashes.count < 3 && hashes.insert(id.suffix(64)).inserted { kept.append(id) }
                else { try fm.removeItem(at: file(id)) }
            }
            ids = kept
        }
        let action = data["action"] as? String
        let stage = folder.appendingPathComponent("pending.tmp")
        if (action == "list" || action == "erase") && fm.fileExists(atPath: stage.path) { try fm.removeItem(at: stage) }
        switch action {
        case "list":
            if ids.count > 3, intact(file(ids[0]), id: ids[0]) { try trim() }
            return ids
        case "erase":
            guard data["expected"] as? String == ids.joined(separator: "|") else { throw HostError(message: "Recovery points changed. Review them again.") }
            for old in ids.reversed() { try fm.removeItem(at: file(old)) }
            return true
        case "read":
            guard let id = data["id"] as? String, valid(id) else { throw HostError(message: "Invalid recovery point.") }
            let source = try verified(file(id), id: id)
            let magic = try source.handle.read(upToCount: 8)
            try source.handle.seek(toOffset: 0)
            if magic == header { return source }
            defer { try? source.handle.close() }
            guard source.size <= limit, let bytes = try source.handle.read(upToCount: source.size), bytes.count == source.size else {
                throw HostError(message: "Invalid recovery point.")
            }
            return String(decoding: bytes, as: UTF8.self)
        case "save":
            let hash: String
            defer { try? fm.removeItem(at: stage) }
            if let staged {
                let (handle, _) = try ShareInbox.openRegularFile(staged.file)
                defer { try? handle.close() }
                guard try handle.read(upToCount: 8) == header else { throw HostError(message: "Invalid staged recovery point.") }
                hash = staged.hash
                if fm.fileExists(atPath: stage.path) { try fm.removeItem(at: stage) }
                try fm.moveItem(at: staged.file, to: stage)
            } else {
                guard let text = data["text"] as? String, !text.isEmpty && text.utf8.count <= limit else { throw HostError(message: "Invalid recovery point size.") }
                let bytes = Data(text.utf8)
                hash = digest(bytes)
                try bytes.write(to: stage, options: [.atomic, .completeFileProtection])
                let handle = try FileHandle(forWritingTo: stage)
                defer { try? handle.close() }
                try handle.synchronize()
            }
            var stamp = Int64(Date().timeIntervalSince1970 * 1000)
            if let latest = ids.first, let previous = Int64(latest.prefix(13)) {
                if latest.suffix(64) == hash, intact(file(latest), id: latest) { try trim(); return latest }
                stamp = max(stamp, previous + 1)
            }
            let id = String(format: "%013lld", stamp) + "-" + hash
            guard intact(stage, id: id) else { throw HostError(message: "The recovery point failed verification.") }
            try fm.moveItem(at: stage, to: file(id))
            ids.insert(id, at: 0)
            try trim()
            return id
        default: throw HostError(message: "Unknown recovery operation.")
        }
    }
}
