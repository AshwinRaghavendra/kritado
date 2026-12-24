import CloudKit
import Compression
import CryptoKit
import Foundation

// The private zone is account-specific even if the system changes accounts
// between checking the account and issuing a CloudKit request.
enum ICloud {
    static let containerID = "iCloud.com.ashwinraghavendra.kritado"
    private static let recordType = "KritadoObject"
    private static let maxBytes = SyncObject.blobLimit

    private static func fail(_ text: String) -> HostError { HostError(message: text) }
    private static func validName(_ name: String) -> Bool {
        SyncObject.current(name) || SyncObject.legacy(name) ||
            name.range(of: #"\Asnapshot1-[a-f0-9]{64}\z"#, options: .regularExpression) != nil
    }

    static func perform(_ action: String, _ input: [String: Any]) async throws -> Any {
        let container = CKContainer(identifier: containerID)
        guard try await container.accountStatus() == .available else {
            throw fail("Sign in to iCloud in device Settings and allow Kritado to use iCloud. Local edits are saved.")
        }
        if action == "status" { return true }
        let user = try await container.userRecordID().recordName
        let account = SHA256.hash(data: Data(user.utf8)).map { String(format: "%02x", $0) }.joined()
        let expected = input["account"] as? String
        guard expected == account || (action == "identity" && expected == nil) else {
            throw fail("Sign in with the Apple Account originally connected to this workspace.")
        }
        let db = container.privateCloudDatabase
        let zone = CKRecordZone(zoneName: "Kritado-" + account)
        if action == "identity" {
            do { _ = try await db.recordZone(for: zone.zoneID) }
            catch let error as CKError where error.code == .zoneNotFound && expected == nil {
                _ = try await db.save(zone)
            }
            return account
        }
        if action == "page" {
            var token: CKServerChangeToken?
            if let encoded = input["token"] as? String {
                guard encoded.utf8.count < 32768, let bytes = Data(base64Encoded: encoded),
                      let decoded = try NSKeyedUnarchiver.unarchivedObject(ofClass: CKServerChangeToken.self, from: bytes)
                else { throw fail("Invalid iCloud change token.") }
                token = decoded
            }
            do {
                let page = try await db.recordZoneChanges(inZoneWith: zone.zoneID, since: token, desiredKeys: [], resultsLimit: 32)
                for result in page.modificationResultsByID.values { _ = try result.get() }
                let removed = page.deletions.map { $0.recordID.recordName }
                guard !removed.contains(where: SyncObject.current) else {
                    throw fail("iCloud sync data was removed. Keep a protected backup and recover the cloud workspace before continuing.")
                }
                let next = try NSKeyedArchiver.archivedData(withRootObject: page.changeToken, requiringSecureCoding: true)
                // Advance even an all-legacy page using the original CloudKit cursor.
                return ["names": page.modificationResultsByID.keys.map(\.recordName).filter(SyncObject.current),
                        "next": next.base64EncodedString(), "more": page.moreComing] as [String: Any]
            } catch let error as CKError where error.code == .changeTokenExpired { return ["expired": true] }
        }
        guard let name = input["name"] as? String, validName(name) else { throw fail("Invalid iCloud record name.") }
        let id = CKRecord.ID(recordName: name, zoneID: zone.zoneID)
        if action == "get" {
            let record: CKRecord
            do { record = try await db.record(for: id) }
            catch let error as CKError where error.code == .unknownItem { return NSNull() }
            guard record.recordType == recordType, let asset = record["payload"] as? CKAsset, let file = asset.fileURL,
                  let size = record["size"] as? NSNumber, (1...maxBytes).contains(size.intValue) else { throw ObjectError.invalid }
            if name.hasSuffix(".kblob"), input["stream"] as? Bool == true {
                return try SyncDiskFile.receive(file, size: size.intValue)
            }
            let packed = try ShareInbox.readFile(file, limit: maxBytes + 65536)
            guard !packed.isEmpty else { throw ObjectError.invalid }
            if name.hasSuffix(".kblob"), packed.starts(with: "K4.".utf8) {
                guard packed.count == size.intValue, let text = SyncObject.binaryText(packed) else { throw ObjectError.invalid }
                return text
            }
            var clear = [UInt8](repeating: 0, count: size.intValue + 1)
            let count = packed.withUnsafeBytes { src -> Int in
                guard let start = src.bindMemory(to: UInt8.self).baseAddress else { return 0 }
                return compression_decode_buffer(&clear, size.intValue + 1, start, packed.count, nil, COMPRESSION_ZLIB)
            }
            guard count == size.intValue else { throw ObjectError.invalid }
            if name.hasSuffix(".kblob") {
                guard let text = SyncObject.binaryText(Data(clear.prefix(count))) else { throw ObjectError.invalid }
                return text
            }
            guard !SyncObject.current(name) || count <= SyncObject.textLimit,
                  let text = String(bytes: clear.prefix(count), encoding: .utf8) else { throw ObjectError.invalid }
            return text
        }
        guard action == "create", let text = input["body"] as? String, !text.isEmpty, name != SyncObject.previousMarker else {
            throw fail("Invalid iCloud upload.")
        }
        if name.hasSuffix(".kblob"), text.hasPrefix("stream:") {
            let upload = try SyncDiskFile.find(text, upload: name)
            return try await save(db, id, upload.url, size: upload.size)
        }
        let bytes: Data
        if SyncObject.current(name) { bytes = try SyncObject.upload(text, name: name) }
        else {
            guard text.utf8.count <= maxBytes else { throw fail("Invalid iCloud upload.") }
            bytes = Data(text.utf8)
        }
        let payload: Data
        if name.hasSuffix(".kblob") {
            // K4 members already carry compressed and encrypted content.
            payload = bytes
        } else {
            let capacity = bytes.count + 65536
            var packed = [UInt8](repeating: 0, count: capacity)
            let count = bytes.withUnsafeBytes { src -> Int in
                guard let start = src.bindMemory(to: UInt8.self).baseAddress else { return 0 }
                return compression_encode_buffer(&packed, capacity, start, bytes.count, nil, COMPRESSION_ZLIB)
            }
            guard count > 0 else { throw fail("Could not compress the iCloud object.") }
            payload = Data(packed.prefix(count))
        }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        try payload.write(to: file, options: [.atomic, .completeFileProtection])
        return try await save(db, id, file, size: bytes.count)
    }
    private static func save(_ db: CKDatabase, _ id: CKRecord.ID, _ file: URL, size: Int) async throws -> Bool {
        let record = CKRecord(recordType: recordType, recordID: id)
        record["payload"] = CKAsset(fileURL: file)
        record["size"] = NSNumber(value: size)
        do {
            let result = try await db.modifyRecords(saving: [record], deleting: [], savePolicy: .ifServerRecordUnchanged)
            guard let saved = result.saveResults[id] else { throw fail("iCloud did not confirm the upload.") }
            _ = try saved.get()
            return true
        } catch let error as CKError {
            let cause = (error.partialErrorsByItemID?[id] as? CKError) ?? error
            if cause.code == .serverRecordChanged { return false }
            throw cause
        }
    }

    enum ObjectError: LocalizedError {
        case invalid
        var errorDescription: String? { "Damaged iCloud object." }
    }

    static func message(_ error: Error) -> String {
        guard let error = error as? CKError else { return error.localizedDescription }
        switch error.code {
        case .quotaExceeded: return "iCloud storage is full. Free up space and sync again. Your edits are saved on this device."
        case .notAuthenticated, .accountTemporarilyUnavailable: return "Your Apple Account is unavailable. Check iCloud in device Settings and retry."
        case .networkFailure, .networkUnavailable: return "iCloud is offline. Your edits are saved on this device."
        case .badContainer, .missingEntitlement, .permissionFailure: return "iCloud is unavailable for this installation. Check the iCloud account and this build’s CloudKit configuration."
        default: return error.localizedDescription
        }
    }
}
