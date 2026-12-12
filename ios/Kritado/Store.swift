import Foundation
import SQLite3
import WidgetKit

struct HostError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

// A single owner keeps SQLite statements and transactions ordered, including
// widget writes and reminder reads. Large imports and decoding run off UIKit.
actor Workspace {
    private var store: Store?
    func perform<T>(_ operation: (Store) throws -> T) throws -> T {
        if let store { return try operation(store) }
        let opened = try Store()
        store = opened
        return try operation(opened)
    }
}

final class Store {
    private var db: OpaquePointer?
    private let kinds: Set<String> = ["task", "list", "template", "attachment", "settings", "journal", "book"]
    private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    private static let activeReminder = """
        kind='task' AND coalesce(json_extract(payload,'$.completed'),0)=0
        AND coalesce(json_extract(payload,'$.deleted'),0)=0 AND coalesce(json_extract(payload,'$.skipped'),0)=0
        AND (coalesce(json_extract(payload,'$.reminder'),'')<>'' OR json_array_length(payload,'$.extraReminders')>0)
        """

    init() throws {
        var folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("Kritado", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        var values = URLResourceValues()
        // Clear the exclusion on existing workspaces as well as new installations.
        values.isExcludedFromBackup = false
        try folder.setResourceValues(values)
        guard sqlite3_open(folder.appendingPathComponent("kritado.sqlite3").path, &db) == SQLITE_OK else { throw HostError(message: "Could not open the workspace.") }
        sqlite3_busy_timeout(db, 1500)
        guard sqlite3_exec(db, "PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY", nil, nil, nil) == SQLITE_OK else {
            throw HostError(message: "Could not configure private workspace storage.")
        }
        try execute("PRAGMA synchronous=FULL")
        try execute("CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(kind,id))")
        try execute("CREATE INDEX IF NOT EXISTS task_reminders ON records(kind) WHERE " + Self.activeReminder)
        try execute("CREATE TABLE IF NOT EXISTS drafts(id INTEGER PRIMARY KEY CHECK(id=1),payload TEXT NOT NULL)")
        try execute("CREATE TABLE IF NOT EXISTS draft_files(id TEXT PRIMARY KEY,content TEXT NOT NULL,size INTEGER NOT NULL,touched INTEGER NOT NULL)")
        try execute("CREATE TABLE IF NOT EXISTS tag_widget_entries(id TEXT PRIMARY KEY,day TEXT NOT NULL,created INTEGER NOT NULL)")
        try execute("CREATE INDEX IF NOT EXISTS tag_widget_order ON tag_widget_entries(day,created,id)")
        try prepareSync()
        try prepareLocalSyncIdentity(beside: folder)
    }
    deinit { sqlite3_close(db) }

    func statement(_ sql: String, _ args: [String]) throws -> OpaquePointer {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else { throw HostError(message: "Could not prepare workspace operation.") }
        for (index, value) in args.enumerated() {
            guard sqlite3_bind_text(stmt, Int32(index + 1), value, -1, transient) == SQLITE_OK else {
                sqlite3_finalize(stmt)
                throw HostError(message: "Could not bind workspace operation.")
            }
        }
        return stmt
    }
    func execute(_ sql: String, _ args: [String] = []) throws {
        let stmt = try statement(sql, args)
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_step(stmt) == SQLITE_DONE else { throw HostError(message: "Could not save workspace changes.") }
    }
    func records(content: Bool) throws -> [[String: Any]] {
        let payload = content ? "payload" : "CASE WHEN kind='attachment' THEN json_remove(payload,'$.content') ELSE payload END"
        return try readRecords("SELECT kind," + payload + " FROM records")
    }
    func reminderRecords() throws -> [[String: Any]] {
        try readRecords("""
            SELECT kind,payload FROM records WHERE kind='settings'
            UNION ALL SELECT kind,json_object('id',id,'title',json_extract(payload,'$.title'),
                'reminder',json_extract(payload,'$.reminder'),'extraReminders',json_extract(payload,'$.extraReminders'),
                'calendarAlarms',json_extract(payload,'$.calendarAlarms'))
            FROM records WHERE \(Self.activeReminder)
            """)
    }
    private func readRecords(_ sql: String) throws -> [[String: Any]] {
        let stmt = try statement(sql, [])
        defer { sqlite3_finalize(stmt) }
        var result: [[String: Any]] = []
        var status = sqlite3_step(stmt)
        while status == SQLITE_ROW {
            let kind = String(cString: sqlite3_column_text(stmt, 0))
            let value = try recordValue(stmt, column: 1)
            result.append(["kind": kind, "value": value])
            status = sqlite3_step(stmt)
        }
        guard status == SQLITE_DONE else { throw HostError(message: "Could not read workspace.") }
        return result
    }
    private func recordValue(_ statement: OpaquePointer, column: Int32) throws -> [String: Any] {
        guard let text = sqlite3_column_text(statement, column),
              let result = try JSONSerialization.jsonObject(with: Data(String(cString: text).utf8)) as? [String: Any] else {
            throw HostError(message: "Could not read a saved record.")
        }
        return result
    }

    func asset(id: String) throws -> [String: Any]? {
        let stmt = try statement("SELECT payload FROM records WHERE kind='attachment' AND id=?", [id])
        defer { sqlite3_finalize(stmt) }
        switch sqlite3_step(stmt) {
        case SQLITE_ROW: return try recordValue(stmt, column: 0)
        case SQLITE_DONE: return nil
        default: throw HostError(message: "Could not read the attachment.")
        }
    }

    func attachmentSize() throws -> Int {
        let stmt = try statement("SELECT coalesce(sum(length(json_extract(payload,'$.content'))),0) FROM records WHERE kind='attachment'", [])
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_step(stmt) == SQLITE_ROW else { throw HostError(message: "Could not check attachment storage.") }
        return Int(sqlite3_column_int64(stmt, 0))
    }

    static func affectsReminders(_ data: [String: Any]) -> Bool {
        if data["replace"] as? Bool == true { return true }
        return ["upsert", "drop"].contains { key in
            (data[key] as? [[String: Any]] ?? []).contains { $0["kind"] as? String == "task" || $0["kind"] as? String == "settings" }
        }
    }

    // Attaching the opt-in previews gives journal edits and widget revocations
    // one rollback-journal transaction. Task list previews share that transaction.
    private func attachSticky(create: Bool = false) throws -> Bool {
        guard let file = try StickyPreview.file(create: create) else { return false }
        try execute("ATTACH DATABASE ? AS sticky", [file.path])
        do {
            guard sqlite3_exec(db, "PRAGMA sticky.secure_delete=ON", nil, nil, nil) == SQLITE_OK else {
                throw HostError(message: "Could not protect widget previews.")
            }
            try execute("CREATE TABLE IF NOT EXISTS sticky.notes(id TEXT PRIMARY KEY NOT NULL,title TEXT NOT NULL,excerpt TEXT NOT NULL,day TEXT NOT NULL)")
            try execute("CREATE TABLE IF NOT EXISTS sticky.task_lists(id TEXT PRIMARY KEY NOT NULL,title TEXT NOT NULL,lines TEXT NOT NULL)")
            try execute("CREATE TABLE IF NOT EXISTS sticky.tag(id INTEGER PRIMARY KEY CHECK(id=1),label TEXT NOT NULL,lines TEXT NOT NULL)")
        } catch {
            try? execute("DETACH DATABASE sticky")
            throw error
        }
        return true
    }

    // Only lists explicitly selected in Kritado can expose task titles to WidgetKit.
    private func refreshListWidgets() throws -> Bool {
        var changed = false
        for row in try syncRows("SELECT id,title,lines FROM sticky.task_lists") {
            let id = row[0]
            guard let title = try syncRows("SELECT json_extract(payload,'$.name') FROM records WHERE kind='list' AND id=?", [id]).first?.first else {
                try execute("DELETE FROM sticky.task_lists WHERE id=?", [id])
                changed = true
                continue
            }
            let titles = try syncRows("""
                SELECT substr(replace(replace(json_extract(payload,'$.title'),char(10),' '),char(13),' '),1,120)
                FROM records WHERE kind='task' AND json_extract(payload,'$.listId')=?
                AND coalesce(json_extract(payload,'$.completed'),0)=0 AND coalesce(json_extract(payload,'$.deleted'),0)=0
                AND coalesce(json_extract(payload,'$.skipped'),0)=0
                ORDER BY json_extract(payload,'$.priority') DESC,json_extract(payload,'$.created'),id LIMIT 5
                """, [id]).compactMap { $0.first }.joined(separator: "\n")
            if row[1] != title || row[2] != titles {
                try execute("UPDATE sticky.task_lists SET title=?,lines=? WHERE id=?", [title, titles, id])
                changed = true
            }
        }
        return changed
    }

    func setListWidget(id: String, enabled: Bool) throws {
        guard try attachSticky(create: enabled) else { return }
        defer { try? execute("DETACH DATABASE sticky") }
        try execute("BEGIN IMMEDIATE")
        do {
            if enabled {
                guard try !syncRows("SELECT 1 FROM records WHERE kind='list' AND id=?", [id]).isEmpty else {
                    throw HostError(message: "Choose an existing list.")
                }
                try execute("INSERT OR IGNORE INTO sticky.task_lists VALUES(?,'','')", [id])
                _ = try refreshListWidgets()
            } else {
                try execute("DELETE FROM sticky.task_lists WHERE id=?", [id])
            }
            try execute("COMMIT")
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
        WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.listKind)
    }

    private func activeWidgetTag() throws -> String {
        let stmt = try statement("SELECT label FROM sticky.tag WHERE id=1", [])
        defer { sqlite3_finalize(stmt) }
        switch sqlite3_step(stmt) {
        case SQLITE_ROW: return String(cString: sqlite3_column_text(stmt, 0))
        case SQLITE_DONE: return ""
        default: throw HostError(message: "Could not read the journal tag.")
        }
    }
    @discardableResult
    private func indexTagEntry(_ entry: [String: Any], tag: String) throws -> Bool {
        guard let id = entry["id"] as? String else { return false }
        let key = tag.precomposedStringWithCompatibilityMapping.lowercased()
        let matches = (entry["tags"] as? [String] ?? []).contains { $0.precomposedStringWithCompatibilityMapping.lowercased() == key }
        if matches && ((entry["deleted"] as? NSNumber)?.int64Value ?? 0) == 0 {
            let stamp = (entry["created"] as? NSNumber)?.int64Value ?? 0
            try execute("INSERT OR REPLACE INTO tag_widget_entries VALUES(?,?,?)", [id, entry["day"] as? String ?? "", String(stamp)])
            return true
        }
        try execute("DELETE FROM tag_widget_entries WHERE id=?", [id])
        return false
    }
    @discardableResult
    private func refreshTagPreview() throws -> Bool {
        let sql = "SELECT e.day,coalesce(json_extract(r.payload,'$.title'),'') FROM tag_widget_entries e JOIN records r ON r.kind='journal' AND r.id=e.id ORDER BY e.day DESC,e.created DESC,e.id DESC LIMIT 3"
        let stmt = try statement(sql, [])
        defer { sqlite3_finalize(stmt) }
        var rows: [String] = []
        var status = sqlite3_step(stmt)
        while status == SQLITE_ROW {
            let day = String(cString: sqlite3_column_text(stmt, 0))
            let title = String(cString: sqlite3_column_text(stmt, 1)).trimmingCharacters(in: .whitespacesAndNewlines)
            rows.append(day + (title.isEmpty ? "" : " · " + String(title.unicodeScalars.prefix(64))))
            status = sqlite3_step(stmt)
        }
        guard status == SQLITE_DONE else { throw HostError(message: "Could not update the tag widget.") }
        let lines = rows.joined(separator: "\n")
        try execute("UPDATE sticky.tag SET lines=? WHERE id=1 AND lines<>?", [lines, lines])
        return sqlite3_changes(db) > 0
    }
    func setJournalWidgetTag(_ tag: String) throws {
        guard tag.utf16.count <= 32, tag.trimmingCharacters(in: .whitespacesAndNewlines) == tag,
              tag.rangeOfCharacter(from: .controlCharacters) == nil else { throw HostError(message: "Invalid journal tag.") }
        guard try attachSticky(create: !tag.isEmpty) else { return }
        defer { try? execute("DETACH DATABASE sticky") }
        try execute("BEGIN IMMEDIATE")
        do {
            try execute("DELETE FROM sticky.tag")
            try execute("DELETE FROM tag_widget_entries")
            if !tag.isEmpty {
                let stmt = try statement("SELECT payload FROM records WHERE kind='journal'", [])
                defer { sqlite3_finalize(stmt) }
                var found = false
                var status = sqlite3_step(stmt)
                while status == SQLITE_ROW {
                    if try indexTagEntry(recordValue(stmt, column: 0), tag: tag) { found = true }
                    status = sqlite3_step(stmt)
                }
                guard status == SQLITE_DONE, found else { throw HostError(message: "Choose a tag on a saved journal entry.") }
                try execute("INSERT INTO sticky.tag VALUES(1,?,'')", [tag])
                try refreshTagPreview()
            }
            try execute("COMMIT")
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
        WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.tagKind)
    }

    func setStickyNote(id: String, enabled: Bool) throws -> Bool {
        guard StickyPreview.validID(id) else { throw HostError(message: "Invalid journal entry.") }
        var preview: StickyPreview?
        if enabled {
            let stmt = try statement("SELECT payload FROM records WHERE kind='journal' AND id=?", [id])
            defer { sqlite3_finalize(stmt) }
            guard sqlite3_step(stmt) == SQLITE_ROW, let saved = StickyPreview(record: try recordValue(stmt, column: 0)) else {
                throw HostError(message: "Choose an existing journal entry.")
            }
            preview = saved
        }
        guard try attachSticky(create: enabled) else { return false }
        defer { try? execute("DETACH DATABASE sticky") }
        if let preview {
            try execute("INSERT OR REPLACE INTO sticky.notes(id,title,excerpt,day) VALUES(?,?,?,?)",
                        [id, preview.title, preview.excerpt, preview.day])
        } else {
            try execute("DELETE FROM sticky.notes WHERE id=?", [id])
        }
        WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.kind)
        return enabled
    }

    func commit(_ data: [String: Any]) throws {
        guard let upsert = data["upsert"] as? [[String: Any]], let drop = data["drop"] as? [[String: Any]], upsert.count <= 100000, drop.count <= 100000 else { throw HostError(message: "Invalid workspace commit.") }
        let replace = data["replace"] as? Bool == true
        let journalsChanged = replace || upsert.contains { $0["kind"] as? String == "journal" } || drop.contains { $0["kind"] as? String == "journal" }
        let listsChanged = replace || (upsert + drop).contains { ["task", "list"].contains($0["kind"] as? String ?? "") }
        let hasSticky = try (journalsChanged || listsChanged) && attachSticky()
        var reloadLists = false
        defer { if hasSticky { try? execute("DETACH DATABASE sticky") } }
        var reloadSticky = false
        let tag = hasSticky && journalsChanged ? try activeWidgetTag() : ""
        var reloadTag = false
        try execute("BEGIN IMMEDIATE")
        do {
            let sync = data["syncTxn"] as? [String: Any]
            if let sync { try requireSyncRevision(sync) }
            if replace, try !syncRows("SELECT 1 FROM sync_control").isEmpty {
                throw HostError(message: "Disconnect cloud sync before replacing this workspace.")
            }
            if replace {
                try writeDrafts(data["drafts"] as? String ?? "[]")
                try execute("DELETE FROM draft_files")
                try execute("DELETE FROM records")
                if hasSticky {
                    try execute("DELETE FROM sticky.task_lists")
                    reloadLists = sqlite3_changes(db) > 0
                    try execute("DELETE FROM sticky.notes")
                    reloadSticky = sqlite3_changes(db) > 0
                    try execute("DELETE FROM sticky.tag")
                    reloadTag = sqlite3_changes(db) > 0
                }
                try execute("DELETE FROM tag_widget_entries")
            }
            for row in drop {
                let (kind, id) = try identity(row, row)
                try execute("DELETE FROM records WHERE kind=? AND id=?", [kind, id])
                if hasSticky && kind == "journal" {
                    try execute("DELETE FROM sticky.notes WHERE id=?", [id])
                    reloadSticky = sqlite3_changes(db) > 0 || reloadSticky
                    if !tag.isEmpty { try execute("DELETE FROM tag_widget_entries WHERE id=?", [id]) }
                }
            }
            var hasAttachments = false
            for row in upsert {
                guard var value = row["value"] as? [String: Any] else { throw HostError(message: "Invalid record.") }
                let (kind, id) = try identity(row, value)
                if kind == "attachment" {
                    if value["draftFile"] != nil {
                        guard !replace, sync == nil, value["content"] == nil, value["draftFile"] as? String == id else { throw HostError(message: "Invalid draft attachment.") }
                        value["content"] = try readDraftFile(id)
                        value.removeValue(forKey: "draftFile")
                    }
                    guard let base64 = value["content"] as? String, Self.validAttachment(base64) else {
                        throw HostError(message: "Choose a valid attachment under 5 MB.")
                    }
                    hasAttachments = true
                }
                let bytes = try JSONSerialization.data(withJSONObject: value, options: [.withoutEscapingSlashes])
                let payload = String(decoding: bytes, as: UTF8.self)
                // Match JS, Android and Windows for multilingual text. Encoded file limits remain byte based.
                let fits = kind == "attachment" ? bytes.count <= 7_100_000 : payload.utf16.count <= (kind == "journal" ? 760_000 : 240_000)
                guard fits else { throw HostError(message: "Record exceeds the size limit.") }
                try execute("INSERT OR REPLACE INTO records VALUES(?,?,?)", [kind, id, payload])
                if hasSticky && kind == "journal" && !replace {
                    if !tag.isEmpty { try indexTagEntry(value, tag: tag) }
                    if let note = StickyPreview(record: value) {
                        try execute("UPDATE sticky.notes SET title=?,excerpt=?,day=? WHERE id=? AND (title<>? OR excerpt<>? OR day<>?)",
                                    [note.title, note.excerpt, note.day, id, note.title, note.excerpt, note.day])
                    } else {
                        try execute("DELETE FROM sticky.notes WHERE id=?", [id])
                    }
                    reloadSticky = sqlite3_changes(db) > 0 || reloadSticky
                }
            }
            if hasAttachments, try attachmentSize() > 96 * 1024 * 1024 {
                throw HostError(message: "Workspace attachment storage is full. Export a backup, then remove unused files.")
            }
            if !tag.isEmpty && !replace { reloadTag = try refreshTagPreview() }
            if listsChanged && hasSticky && !replace { reloadLists = try refreshListWidgets() }
            if let sync { try updateSync(sync) }
            try execute("COMMIT")
            if reloadLists { WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.listKind) }
            if reloadSticky { WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.kind) }
            if reloadTag { WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.tagKind) }
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
    }
    private func identity(_ row: [String: Any], _ value: [String: Any]) throws -> (String, String) {
        guard let kind = row["kind"] as? String, kinds.contains(kind), let id = value["id"] as? String,
              id.utf8.count <= 100, id.range(of: #"\A[A-Za-z0-9:_-]{1,100}\z"#, options: .regularExpression) != nil else {
            throw HostError(message: "Invalid record identity.")
        }
        return (kind, id)
    }
    func readDrafts() throws -> Any {
        let stmt = try statement("SELECT payload FROM drafts WHERE id=1", [])
        defer { sqlite3_finalize(stmt) }
        let status = sqlite3_step(stmt)
        if status == SQLITE_DONE { return NSNull() }
        guard status == SQLITE_ROW else { throw HostError(message: "Could not read drafts.") }
        return String(cString: sqlite3_column_text(stmt, 0))
    }
    func writeDrafts(_ value: String) throws {
        guard value.utf16.count <= 900_000 else { throw HostError(message: "The saved drafts exceed the storage limit.") }
        try execute("INSERT OR REPLACE INTO drafts VALUES(1,?)", [value])
        try execute("DELETE FROM draft_files WHERE touched<strftime('%s','now')-86400 AND instr(?,id)=0", [value])
    }
    private static func validAttachment(_ text: String) -> Bool {
        guard !text.isEmpty, text.utf8.count <= 6_990_508, let decoded = Data(base64Encoded: text) else { return false }
        return !decoded.isEmpty && decoded.count <= 5 * 1024 * 1024
    }
    private func draftFileId(_ id: String) throws -> String {
        guard UUID(uuidString: id)?.uuidString.lowercased() == id else { throw HostError(message: "Invalid draft attachment.") }
        return id
    }
    func putDraftFile(_ id: String, _ content: String) throws {
        let key = try draftFileId(id)
        guard Self.validAttachment(content) else { throw HostError(message: "Choose an attachment under 5 MB.") }
        let size = String(content.utf8.count)
        try execute("INSERT OR REPLACE INTO draft_files SELECT ?,?,?,strftime('%s','now') WHERE (SELECT coalesce(sum(size),0)+?<=41943040 AND count(*)<250 FROM draft_files WHERE id<>?)", [key,content,size,size,key])
        guard sqlite3_changes(db) == 1 else { throw HostError(message: "Saved draft attachments are full.") }
    }
    func readDraftFile(_ id: String) throws -> String {
        guard let text = try syncRows("SELECT content FROM draft_files WHERE id=?", [draftFileId(id)]).first?.first else { throw HostError(message: "Draft attachment is unavailable.") }
        return text
    }
    func removeDraftFile(_ id: String) throws {
        try execute("DELETE FROM draft_files WHERE id=?", [draftFileId(id)])
    }
}
