import Foundation
import SQLite3

private let recordKey = #"^(task|list|template|attachment|journal|book|settings)/[A-Za-z0-9:_-]{1,100}\z"#
private let chunkFile = #"^file3-[a-f0-9]{64}\.bin\z"#
private let batchFile = #"^k[23]-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-[1-9][0-9]{0,14}\.bin\z"#
private func valid(_ text: String, _ expression: String) -> Bool {
    text.range(of: expression, options: .regularExpression) != nil
}

extension Store {
    // A restored database may coexist with the original device. Give future
    // sync batches a new author without discarding queued edits or receipts.
    func prepareLocalSyncIdentity(beside workspace: URL) throws {
        var folder = workspace.deletingLastPathComponent().appendingPathComponent("KritadoSyncLocal", isDirectory: true)
        let fm = FileManager.default
        try fm.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
        let marker = folder.appendingPathComponent("installation")
        guard !fm.fileExists(atPath: marker.path) else { return }
        if try !legacySync() {
            try execute("UPDATE sync_control SET actor=?,rev=rev+1", [UUID().uuidString.lowercased()])
        }
        try Data().write(to: marker, options: .atomic)
    }

    func prepareSync() throws {
        try syncTransaction {
            try execute("CREATE TABLE IF NOT EXISTS sync_control(singleton INTEGER PRIMARY KEY CHECK(singleton=1),workspace TEXT NOT NULL,actor TEXT NOT NULL,rev INTEGER NOT NULL DEFAULT 0,clock INTEGER NOT NULL DEFAULT 0,pending TEXT NOT NULL DEFAULT '')")
            try execute("CREATE TABLE IF NOT EXISTS cloud_cursor(workspace TEXT PRIMARY KEY, token TEXT NOT NULL)")
            try execute("CREATE TABLE IF NOT EXISTS sync_seen(name TEXT PRIMARY KEY)")
            try execute("CREATE TABLE IF NOT EXISTS sync_excluded(id TEXT PRIMARY KEY)")
            try execute("CREATE TABLE IF NOT EXISTS sync_chunks(name TEXT PRIMARY KEY,body TEXT NOT NULL)")
            // Continue tracking edits with the old triggers until the user
            // confirms the protected backup and disconnects the old queue.
            if try legacySync(), try !syncRows("SELECT 1 FROM sync_control").isEmpty { return }
            try prepareSyncRows()
        }
    }

    private func legacySync() throws -> Bool {
        try !syncRows("SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('sync_dirty','sync_shadow') LIMIT 1").isEmpty
    }

    private func requireCurrentSync() throws {
        if try legacySync() { throw HostError(message: "Save a protected backup and update this device’s sync storage first.") }
    }

    // Called inside a write transaction. Only a disconnected database may
    // replace legacy triggers or retire a stored sync base.
    private func prepareSyncRows() throws {
        if try legacySync() {
            guard try syncRows("SELECT 1 FROM sync_control").isEmpty else { throw HostError(message: "Sync is still connected.") }
            try execute("DROP TRIGGER IF EXISTS sync_INSERT")
            try execute("DROP TRIGGER IF EXISTS sync_DELETE")
            try execute("DROP TRIGGER IF EXISTS sync_recheck_INSERT")
            try execute("DROP TRIGGER IF EXISTS sync_recheck_DELETE")
            try execute("DROP TABLE IF EXISTS sync_dirty")
            try execute("DROP TABLE IF EXISTS sync_shadow")
        }
        try execute("CREATE TABLE IF NOT EXISTS sync_rows(k TEXT PRIMARY KEY,value TEXT,dirty INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID")
        try execute("CREATE INDEX IF NOT EXISTS sync_unsent ON sync_rows(k) WHERE dirty=1")
        // The outer INSERT OR REPLACE also affects INSERT OR IGNORE inside
        // its trigger. Insert missing keys only so the saved base survives.
        for (operation, row) in [("INSERT", "NEW"), ("DELETE", "OLD")] {
            try execute("""
                CREATE TRIGGER IF NOT EXISTS sync_\(operation) AFTER \(operation) ON records
                WHEN EXISTS(SELECT 1 FROM sync_control) BEGIN
                    INSERT INTO sync_rows(k) SELECT \(row).kind||'/'||\(row).id
                        WHERE NOT EXISTS(SELECT 1 FROM sync_rows WHERE k=\(row).kind||'/'||\(row).id);
                    UPDATE sync_rows SET dirty=1 WHERE k=\(row).kind||'/'||\(row).id AND dirty=0;
                    INSERT INTO sync_rows(k) SELECT kind||'/'||id FROM records
                        WHERE \(row).kind='attachment' AND EXISTS(SELECT 1 FROM sync_excluded WHERE id=\(row).id)
                        AND kind IN ('task','journal') AND NOT EXISTS(SELECT 1 FROM sync_rows WHERE k=records.kind||'/'||records.id);
                    UPDATE sync_rows SET dirty=1 WHERE k IN (
                        SELECT kind||'/'||id FROM records WHERE \(row).kind='attachment'
                        AND EXISTS(SELECT 1 FROM sync_excluded WHERE id=\(row).id) AND kind IN ('task','journal')
                    ) AND dirty=0;
                    DELETE FROM sync_excluded WHERE \(row).kind='attachment' AND id=\(row).id;
                    UPDATE sync_control SET rev=rev+1;
                END
                """)
        }
    }

    func syncRows(_ sql: String, _ args: [String] = []) throws -> [[String]] {
        let stmt = try statement(sql, args)
        defer { sqlite3_finalize(stmt) }
        var rows: [[String]] = []
        var status = sqlite3_step(stmt)
        while status == SQLITE_ROW {
            rows.append((0..<sqlite3_column_count(stmt)).map { column in
                sqlite3_column_text(stmt, column).map { String(cString: $0) } ?? ""
            })
            status = sqlite3_step(stmt)
        }
        guard status == SQLITE_DONE else { throw HostError(message: "Could not read sync state.") }
        return rows
    }

    private func syncTransaction<T>(_ work: () throws -> T) throws -> T {
        try execute("BEGIN IMMEDIATE")
        do {
            let result = try work()
            try execute("COMMIT")
            return result
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
    }

    func readSync(_ request: [String: Any]) throws -> [String: Any] {
        guard let space = request["workspace"] as? String, !space.isEmpty, space.utf8.count <= 512,
              let keys = request["keys"] as? [String], keys.count <= 20,
              let names = request["names"] as? [String], names.count <= 200,
              names.allSatisfy({ valid($0, batchFile) }) else { throw HostError(message: "Invalid sync page.") }
        return try syncTransaction {
            try requireCurrentSync()
            if try syncRows("SELECT 1 FROM sync_control").isEmpty {
                guard request["cleanupAfter"] == nil else { throw HostError(message: "Sync connection changed.") }
                try execute("INSERT INTO sync_control(singleton,workspace,actor) VALUES(1,?,?)", [space, UUID().uuidString.lowercased()])
                try execute("INSERT INTO sync_rows(k) SELECT kind||'/'||id FROM records")
            }
            let control = try syncRows("SELECT workspace,actor,rev,clock,pending FROM sync_control")[0]
            guard control[0] == space, var revision = Int64(control[2]), let clock = Int64(control[3]) else {
                throw HostError(message: "This device is linked to another cloud workspace.")
            }
            if let after = request["cleanupAfter"] as? String {
                return ["actor": control[1], "rev": revision, "clock": clock, "pending": control[4], "cleanup": try readOrphans(after)]
            }
            // Until the first clock commits, comparison shadows are provisional.
            // Undo incomplete pages before returning the first dirty page.
            if request["beginSync"] as? Bool == true, clock == 0, control[4].isEmpty, revision > 0,
               try !syncRows("SELECT 1 FROM sync_rows WHERE value IS NOT NULL AND EXISTS(SELECT 1 FROM sync_rows WHERE dirty=1) LIMIT 1").isEmpty {
                try execute("UPDATE sync_rows SET value=NULL,dirty=1 WHERE value IS NOT NULL")
                try execute("UPDATE sync_control SET rev=rev+1")
                revision += 1
            }
            let after = request["dirtyAfter"] as? String ?? ""
            guard after.isEmpty || valid(after, recordKey) else { throw HostError(message: "Invalid sync cursor.") }
            let dirty = try syncRows("SELECT k FROM sync_rows WHERE dirty=1 AND k>? AND NOT EXISTS(SELECT 1 FROM sync_excluded WHERE substr(k,1,11)='attachment/' AND id=substr(k,12)) ORDER BY k LIMIT 20", [after]).map { $0[0] }
            var records: [[String: Any]] = []
            for key in Set(keys + dirty).sorted() {
                guard valid(key, recordKey) else { throw HostError(message: "Invalid sync record.") }
                let parts = key.components(separatedBy: "/")
                // The engine loads at most one attachment body at a time via asset(id:).
                let value = try syncRows("SELECT CASE WHEN kind='attachment' THEN json_remove(payload,'$.content') ELSE payload END FROM records WHERE kind=? AND id=?", parts).first
                var record: Any = NSNull()
                if let value { record = try JSONSerialization.jsonObject(with: Data(value[0].utf8)) }
                let shadow = try syncRows("SELECT value FROM sync_rows WHERE k=? AND value IS NOT NULL", [key]).first?.first
                let blocked = try syncRows("""
                    SELECT j.value FROM records r,json_each(r.payload,'$.attachments') j JOIN sync_excluded x ON x.id=j.value
                    WHERE r.kind=? AND r.id=?
                    UNION
                    SELECT j.value FROM records r,json_each(r.payload,'$.history') h,json_each(CASE WHEN h.type='object' THEN h.value ELSE '{}' END,'$.attachments') j
                    JOIN sync_excluded x ON x.id=j.value WHERE r.kind='journal' AND r.kind=? AND r.id=?
                    """, parts + parts).map { $0[0] }
                records.append(["key": key, "value": record, "shadow": shadow as Any? ?? NSNull(), "blockedLinks": blocked])
            }
            let seen = try names.filter { try !syncRows("SELECT 1 FROM sync_seen WHERE name=?", [$0]).isEmpty }
            let excluded = try syncRows("SELECT coalesce(nullif(json_extract(payload,'$.name'),''),'Unnamed attachment') FROM records WHERE kind='attachment' AND id=(SELECT id FROM sync_excluded LIMIT 1)").first?.first ?? ""
            return ["actor": control[1], "rev": revision, "clock": clock, "pending": control[4],
                    "dirty": dirty, "rows": records, "seen": seen, "excludedFile": excluded]
        }
    }

    private func readOrphans(_ after: String) throws -> [String: Any] {
        guard after.isEmpty || valid(after, recordKey) else { throw HostError(message: "Invalid sync cursor.") }
        let page = try syncRows("""
            SELECT s.k, CASE WHEN NOT EXISTS(SELECT 1 FROM records r
                WHERE r.kind=substr(s.k,1,instr(s.k,'/')-1) AND r.id=substr(s.k,instr(s.k,'/')+1))
            THEN s.value END FROM sync_rows s WHERE s.dirty=0 AND s.value IS NOT NULL AND s.k>? ORDER BY s.k LIMIT 20
            """, [after])
        let rows = page.filter { !$0[1].isEmpty }.map { ["key": $0[0], "shadow": $0[1]] }
        let next: Any = page.count == 20 ? page[19][0] as Any : NSNull()
        return ["rows": rows, "after": next]
    }

    func requireSyncRevision(_ txn: [String: Any]) throws {
        try requireCurrentSync()
        guard let rev = txn["rev"] as? Int64, let space = txn["workspace"] as? String,
              let actor = try syncRows("SELECT actor FROM sync_control WHERE rev=? AND workspace=?", [String(rev), space]).first?.first,
              txn["cleanupActor"] == nil || txn["cleanupActor"] as? String == actor else {
            throw HostError(message: "Workspace changed during sync. Try again.")
        }
    }

    func updateSync(_ txn: [String: Any]) throws {
        let receipts: [String]
        if let name = txn["seen"] as? String { receipts = name.isEmpty ? [] : [name] }
        else if let names = txn["seen"] as? [String] { receipts = names }
        else { throw HostError(message: "Invalid sync receipt.") }
        guard let clock = txn["clock"] as? Int64, (0...9_007_199_254_740_991).contains(clock),
              let shadows = txn["shadows"] as? [[String: String]], shadows.count <= 20,
              let pending = txn["pending"] as? String, pending.utf8.count <= 1_700_256,
              receipts.count <= 20, receipts.allSatisfy({ valid($0, batchFile) }) else { throw HostError(message: "Invalid sync transaction.") }
        if let blocked = txn["blocked"] as? String {
            guard blocked.hasPrefix("attachment/"), valid(blocked, recordKey) else { throw HostError(message: "Invalid excluded attachment.") }
            try execute("INSERT OR IGNORE INTO sync_excluded VALUES(?)", [String(blocked.dropFirst(11))])
        }
        for row in shadows {
            guard let key = row["key"], valid(key, recordKey), let shadow = row["shadow"], shadow.utf8.count <= 6_000_000 else {
                throw HostError(message: "Invalid sync metadata.")
            }
            try execute("""
                INSERT INTO sync_rows(k,value,dirty) VALUES(?,?,0)
                ON CONFLICT(k) DO UPDATE SET value=excluded.value,dirty=CASE WHEN ?='1' THEN sync_rows.dirty ELSE 0 END
                """, [key, shadow, txn["keepDirty"] as? Bool == true ? "1" : "0"])
        }
        if !receipts.isEmpty {
            for name in receipts { try execute("INSERT OR IGNORE INTO sync_seen VALUES(?)", [name]) }
            if txn["keepSent"] as? Bool != true { try execute("DELETE FROM sync_chunks WHERE name LIKE 'sent%'") }
        }
        if let receipts = txn["received"] {
            guard let names = receipts as? [String], names.count <= 14 else { throw HostError(message: "Invalid received chunks.") }
            for name in names {
                guard valid(name, chunkFile) else { throw HostError(message: "Invalid received chunk.") }
                try execute("DELETE FROM sync_chunks WHERE name=?", ["received" + name])
            }
        }
        try execute("UPDATE sync_control SET clock=?,pending=?,rev=rev+1", [String(clock), pending])
    }

    func syncChunk(_ data: [String: Any]) throws -> Any {
        try requireCurrentSync()
        guard let name = data["name"] as? String, valid(name, chunkFile), let direction = data["direction"] as? String,
              ["sent", "received"].contains(direction) else { throw HostError(message: "Invalid sync chunk.") }
        let key = direction + name
        if data["body"] == nil { return try syncRows("SELECT body FROM sync_chunks WHERE name=?", [key]).first?.first as Any? ?? NSNull() }
        guard let body = data["body"] as? String, body.utf8.count <= 750_000, direction != "sent" || body == "sent" else {
            throw HostError(message: "Invalid sync checkpoint.")
        }
        try syncTransaction {
            try execute("INSERT OR REPLACE INTO sync_chunks VALUES(?,?)", [key, body])
            try execute("DELETE FROM sync_chunks WHERE rowid IN (SELECT rowid FROM sync_chunks WHERE name LIKE 'received%' ORDER BY rowid DESC LIMIT -1 OFFSET 16)")
        }
        return NSNull()
    }

    func cloudCursor(_ data: [String: Any]) throws -> Any {
        try requireCurrentSync()
        guard let workspace = data["workspace"] as? String,
              try !syncRows("SELECT 1 FROM sync_control WHERE workspace=?", [workspace]).isEmpty else {
            throw HostError(message: "The sync connection changed.")
        }
        if let token = data["token"] as? String {
            guard token.utf8.count < 32768 else { throw HostError(message: "Invalid iCloud change token.") }
            try execute("INSERT OR REPLACE INTO cloud_cursor VALUES(?,?)", [workspace,token])
            return true
        }
        return try syncRows("SELECT token FROM cloud_cursor WHERE workspace=?", [workspace]).first?.first as Any? ?? NSNull()
    }

    func disconnectSync(keepPending: Bool) throws -> Bool {
        try syncTransaction {
            if keepPending {
                let pending = try legacySync() ? "sync_dirty WHERE" : "sync_rows WHERE dirty=1 AND"
                if try !syncRows("""
                    SELECT 1 FROM sync_control WHERE pending<>'' OR EXISTS(
                        SELECT 1 FROM \(pending) k NOT IN (SELECT 'attachment/'||id FROM sync_excluded))
                    """).isEmpty { return false }
            }
            for table in ["cloud_cursor", "sync_control", "sync_seen", "sync_excluded", "sync_chunks"] {
                try execute("DELETE FROM " + table)
            }
            if try legacySync() { try prepareSyncRows() }
            try execute("DELETE FROM sync_rows")
            return true
        }
    }
}
