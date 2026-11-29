import CryptoKit
import Foundation

enum RecoveryPoints {
    private static let limit = 48 * 1024 * 1024
    private static func valid(_ id: String) -> Bool {
        id.utf8.count == 78 && id.range(of: #"\A[0-9]{13}-[a-f0-9]{64}\z"#, options: .regularExpression) != nil
    }
    private static func digest(_ bytes: Data) -> String {
        SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    }
    private static func read(_ file: URL, id: String) throws -> Data {
        guard let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size > 0 && size <= limit else {
            throw HostError(message: "The recovery point is missing or too large.")
        }
        let bytes = try Data(contentsOf: file)
        guard digest(bytes) == String(id.suffix(64)) else { throw HostError(message: "The recovery point failed verification.") }
        return bytes
    }
    static func run(_ data: [String: Any]) throws -> Any {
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
            if ids.count > 3, (try? read(file(ids[0]), id: ids[0])) != nil { try trim() }
            return ids
        case "erase":
            guard data["expected"] as? String == ids.joined(separator: "|") else { throw HostError(message: "Recovery points changed. Review them again.") }
            for old in ids.reversed() { try fm.removeItem(at: file(old)) }
            return true
        case "read":
            guard let id = data["id"] as? String, valid(id) else { throw HostError(message: "Invalid recovery point.") }
            return String(decoding: try read(file(id), id: id), as: UTF8.self)
        case "save":
            guard let text = data["text"] as? String, !text.isEmpty && text.utf8.count <= limit else { throw HostError(message: "Invalid recovery point size.") }
            let bytes = Data(text.utf8), hash = digest(bytes)
            var stamp = Int64(Date().timeIntervalSince1970 * 1000)
            if let latest = ids.first, let previous = Int64(latest.prefix(13)) {
                if latest.suffix(64) == hash, (try? read(file(latest), id: latest)) != nil { try trim(); return latest }
                stamp = max(stamp, previous + 1)
            }
            let id = String(format: "%013lld", stamp) + "-" + hash
            defer { try? fm.removeItem(at: stage) }
            try bytes.write(to: stage, options: [.atomic, .completeFileProtection])
            let handle = try FileHandle(forWritingTo: stage)
            try handle.synchronize()
            try handle.close()
            _ = try read(stage, id: id)
            try fm.moveItem(at: stage, to: file(id))
            ids.insert(id, at: 0)
            try trim()
            return id
        default: throw HostError(message: "Unknown recovery operation.")
        }
    }
}
