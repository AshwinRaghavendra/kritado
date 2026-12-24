import CryptoKit
import Foundation
import SQLite3
import WidgetKit

struct HostError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

// The protected file stays available for PDFKit's lazy reads. The final
// renderer or cancelled load releases it even when a view disappears mid-page.
final class PDFSource: Sendable {
    let data: Data?
    let file: URL?
    init(data: Data) { self.data = data; file = nil }
    init(file: URL) { self.file = file; data = nil }
    deinit { if let file { try? FileManager.default.removeItem(at: file) } }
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

    // UIKit lends the provider's temporary URL only for its callback. Open
    // the descriptor there, then copy off the main thread one block at a time.
    func importFile(_ source: (handle: FileHandle, size: Int), purpose: String, limit: Int) async throws -> [String: Any] {
        let (handle, size) = source
        defer { try? handle.close() }
        let changed = HostError(message: "The file changed while being copied. Choose it again.")
        var streamed = (purpose == "attachment" || purpose == "photo" || purpose == "captureImage") && size > ShareInbox.fileLimit
        if purpose == "backup", size >= 8 {
            let magic = try handle.read(upToCount: 8)
            streamed = magic == Data("KRITADO\u{3}".utf8) || magic == Data("{\"v\":3,\"".utf8)
            try handle.seek(toOffset: 0)
        }
        if !streamed {
            guard size <= limit else { throw HostError(message: "The selected file is too large for this action.") }
            guard let bytes = try handle.read(upToCount: size + 1), bytes.count == size else { throw changed }
            return ["content": bytes.base64EncodedString()]
        }
        let id = UUID().uuidString.lowercased()
        do {
            var offset = 0
            while offset < size {
                try Task.checkCancellation()
                let count = min(Store.partBytes, size - offset)
                guard let block = try handle.read(upToCount: count), block.count == count else { throw changed }
                try perform { try $0.stagePart(id: id, index: offset / Store.partBytes, bytes: block) }
                offset += count
                await Task.yield()
            }
            guard (try handle.read(upToCount: 1))?.isEmpty != false else { throw changed }
            return ["id": id, "byteLength": size, "staged": true]
        } catch {
            try? perform { try $0.removeDraftFile(id) }
            throw error
        }
    }

    @discardableResult
    func exportFile(id: String, draft: Bool, to file: URL, verifying: Bool = false) async throws -> String? {
        let key = draft ? "draft" : "asset"
        guard let row = try perform({ try $0.syncRows("SELECT stream,size FROM file_streams WHERE \(key)=?", [id]).first }),
              let size = Int(row[1]), size > 0 else { throw HostError(message: "This file is unavailable.") }
        try Data().write(to: file, options: [.withoutOverwriting, .completeFileProtection])
        let handle = try FileHandle(forWritingTo: file)
        var hash = verifying ? SHA256() : nil
        do {
            var offset = 0
            while offset < size {
                try Task.checkCancellation()
                let bytes = try perform { try $0.filePart(stream: row[0], index: offset / Store.partBytes) }
                guard bytes.count == min(Store.partBytes, size - offset) else { throw HostError(message: "Incomplete attachment.") }
                hash?.update(data: bytes)
                try handle.write(contentsOf: bytes)
                offset += bytes.count
                await Task.yield()
            }
            try handle.synchronize()
            try handle.close()
            return hash?.finalize().map { String(format: "%02x", $0) }.joined()
        } catch {
            try? handle.close()
            throw error
        }
    }

    // ImageIO and PDFKit can sample from a URL without materializing an
    // entire original in WKWebView. The caller discards the protected copy.
    func previewFile(id: String, draft: Bool) async throws -> URL {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        do {
            try await exportFile(id: id, draft: draft, to: file)
            return file
        } catch {
            try? FileManager.default.removeItem(at: file)
            throw error
        }
    }

    func pdfSource(id: String) async throws -> PDFSource {
        let stream = try perform { try $0.syncRows("SELECT draft IS NOT NULL FROM file_streams WHERE asset=? OR draft=? ORDER BY draft IS NOT NULL LIMIT 1", [id, id]).first }
        if let stream {
            let draft = stream[0] == "1"
            let header = try perform { try $0.filePart(id: id, index: 0, draft: draft) }
            guard header.starts(with: "%PDF-".utf8) else { throw HostError(message: "Invalid PDF file.") }
            let source = PDFSource(file: try await previewFile(id: id, draft: draft))
            if let file = source.file {
                try FileManager.default.setAttributes([.posixPermissions: 0o400], ofItemAtPath: file.path)
            }
            return source
        }
        let text = try perform { store in
            let saved = try store.asset(id: id)
            return try (saved?["content"] as? String) ?? store.readDraftFile(id)
        }
        guard text.utf8.count <= 6_990_508, let bytes = Data(base64Encoded: text), bytes.starts(with: "%PDF-".utf8) else {
            throw HostError(message: "Invalid PDF file.")
        }
        return PDFSource(data: bytes)
    }
}

final class Store {
    private var db: OpaquePointer?
    private let originals: URL
    private var usingWAL = false
    private var cleanupCandidates = Set<String>()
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
        originals = folder.appendingPathComponent("Originals", isDirectory: true)
        try FileManager.default.createDirectory(at: originals, withIntermediateDirectories: true,
            attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        guard sqlite3_open(folder.appendingPathComponent("kritado.sqlite3").path, &db) == SQLITE_OK else { throw HostError(message: "Could not open the workspace.") }
        sqlite3_busy_timeout(db, 1500)
        guard sqlite3_exec(db, "PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY", nil, nil, nil) == SQLITE_OK else {
            throw HostError(message: "Could not configure private workspace storage.")
        }
        // Atomic multi-database commits require rollback journals. Once a
        // widget database exists, keep that mode across subsequent launches.
        let previews = try StickyPreview.file() != nil
        let mode = try syncRows(previews ? "PRAGMA main.journal_mode=DELETE" : "PRAGMA main.journal_mode=WAL").first?.first
        usingWAL = mode == "wal"
        guard usingWAL || mode == "delete" else { throw HostError(message: "Could not configure workspace journaling.") }
        try execute("PRAGMA synchronous=FULL")
        // Apple's default spill threshold can retain 20,000 dirty pages during
        // secure deletion of draft blocks. Let the normal page cache set the
        // threshold while keeping the entire save in one journaled transaction.
        try execute("PRAGMA main.cache_spill=1")
        try execute("CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(kind,id))")
        try execute("CREATE INDEX IF NOT EXISTS task_reminders ON records(kind) WHERE " + Self.activeReminder)
        try execute("CREATE TABLE IF NOT EXISTS drafts(id INTEGER PRIMARY KEY CHECK(id=1),payload TEXT NOT NULL)")
        try execute("CREATE TABLE IF NOT EXISTS draft_files(id TEXT PRIMARY KEY,content TEXT NOT NULL,size INTEGER NOT NULL,touched INTEGER NOT NULL)")
        // Only drafts and pre-upgrade streams need embedded blocks. Saved
        // streams, including small inline assets, share immutable originals.
        try execute("CREATE TABLE IF NOT EXISTS file_streams(stream INTEGER PRIMARY KEY AUTOINCREMENT,draft TEXT UNIQUE,asset TEXT UNIQUE,size INTEGER NOT NULL,touched INTEGER NOT NULL,CHECK((draft IS NULL)<>(asset IS NULL)))")
        try execute("CREATE TABLE IF NOT EXISTS file_parts(stream INTEGER NOT NULL,seq INTEGER NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(stream,seq))")
        try execute("CREATE TRIGGER IF NOT EXISTS retire_parts AFTER DELETE ON file_streams BEGIN DELETE FROM file_parts WHERE stream=OLD.stream; END")
        try execute("CREATE TABLE IF NOT EXISTS file_objects(stream INTEGER PRIMARY KEY,digest TEXT NOT NULL)")
        try execute("CREATE INDEX IF NOT EXISTS file_digest ON file_objects(digest)")
        try execute("CREATE TABLE IF NOT EXISTS file_checks(stream INTEGER NOT NULL,seq INTEGER NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(stream,seq)) WITHOUT ROWID")
        try execute("CREATE TRIGGER IF NOT EXISTS retire_objects AFTER DELETE ON file_streams BEGIN DELETE FROM file_objects WHERE stream=OLD.stream; DELETE FROM file_checks WHERE stream=OLD.stream; END")
        try execute("CREATE TABLE IF NOT EXISTS tag_widget_entries(id TEXT PRIMARY KEY,day TEXT NOT NULL,created INTEGER NOT NULL)")
        try execute("CREATE INDEX IF NOT EXISTS tag_widget_order ON tag_widget_entries(day,created,id)")
        try prepareSync()
        try prepareLocalSyncIdentity(beside: folder)
        try? cleanOriginals(afterRestart: true)
        // Protected previews may be unavailable at launch. A later list write retries migration.
        try? migrateListWidgets()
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
        return try readRecords("SELECT kind," + payload + " FROM records", hydrate: content)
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
    private func readRecords(_ sql: String, hydrate: Bool = false) throws -> [[String: Any]] {
        let stmt = try statement(sql, [])
        defer { sqlite3_finalize(stmt) }
        var result: [[String: Any]] = []
        var status = sqlite3_step(stmt)
        while status == SQLITE_ROW {
            let kind = String(cString: sqlite3_column_text(stmt, 0))
            var value = try recordValue(stmt, column: 1)
            if hydrate && kind == "attachment" { try hydrateInline(&value) }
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

    func asset(id: String, stream: Bool = false) throws -> [String: Any]? {
        let stmt = try statement("SELECT payload FROM records WHERE kind='attachment' AND id=?", [id])
        defer { sqlite3_finalize(stmt) }
        switch sqlite3_step(stmt) {
        case SQLITE_ROW:
            var value = try recordValue(stmt, column: 0)
            if stream {
                guard let count = try syncRows("SELECT size FROM file_streams WHERE asset=?", [id]).first?.first,
                      let length = Int(count), length > 0 else { throw Self.incomplete }
                value["byteLength"] = length
            } else { try hydrateInline(&value) }
            return value
        case SQLITE_DONE: return nil
        default: throw HostError(message: "Could not read the attachment.")
        }
    }

    func attachmentSize() throws -> Int {
        let stmt = try statement("""
            SELECT coalesce(sum(length(json_extract(payload,'$.content'))),0)
                + (SELECT coalesce(sum(((size+2)/3)*4),0) FROM file_streams WHERE asset IS NOT NULL)
            FROM records WHERE kind='attachment'
            """, [])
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
        if usingWAL {
            // First opt-in only. If another connection is busy, refuse this
            // operation instead of splitting the preview and workspace commit.
            guard try syncRows("PRAGMA main.journal_mode=DELETE").first?.first == "delete" else {
                throw HostError(message: "The workspace is busy. Retry the widget change.")
            }
            usingWAL = false
        }
        try execute("ATTACH DATABASE ? AS sticky", [file.path])
        do {
            guard sqlite3_exec(db, "PRAGMA sticky.secure_delete=ON", nil, nil, nil) == SQLITE_OK else {
                throw HostError(message: "Could not protect widget previews.")
            }
            try execute("CREATE TABLE IF NOT EXISTS sticky.notes(id TEXT PRIMARY KEY NOT NULL,title TEXT NOT NULL,excerpt TEXT NOT NULL,day TEXT NOT NULL)")
            try execute("CREATE TABLE IF NOT EXISTS sticky.style(id INTEGER PRIMARY KEY CHECK(id=1),paper TEXT NOT NULL,title_only INTEGER NOT NULL CHECK(title_only IN (0,1)))")
            try execute("CREATE TABLE IF NOT EXISTS sticky.task_lists(id TEXT PRIMARY KEY NOT NULL,title TEXT NOT NULL,lines TEXT NOT NULL,first_token TEXT NOT NULL DEFAULT '')")
            if try !syncRows("PRAGMA sticky.table_info(task_lists)").contains(where: { $0[1] == "first_token" }) {
                try execute("ALTER TABLE sticky.task_lists ADD COLUMN first_token TEXT NOT NULL DEFAULT ''")
            }
            try execute("CREATE TABLE IF NOT EXISTS sticky.tag(id INTEGER PRIMARY KEY CHECK(id=1),label TEXT NOT NULL,lines TEXT NOT NULL)")
        } catch {
            try? execute("DETACH DATABASE sticky")
            throw error
        }
        return true
    }

    // Android and iOS both use manual list order, then oldest first. Keep the
    // index private to the app, and only while list previews are enabled.
    private static let widgetOpen = """
        kind='task' AND coalesce(json_extract(payload,'$.completed'),0)=0
        AND coalesce(json_extract(payload,'$.deleted'),0)=0 AND coalesce(json_extract(payload,'$.skipped'),0)=0
        """
    private static let widgetOrder = "coalesce(nullif(json_extract(payload,'$.rank'),0),2147483647),coalesce(json_extract(payload,'$.created'),0),id"
    private func migrateListWidgets() throws {
        guard try !syncRows("SELECT 1 FROM sqlite_master WHERE name='widget_order'").isEmpty,
              try attachSticky() else { return }
        defer { try? execute("DETACH DATABASE sticky") }
        try execute("BEGIN IMMEDIATE")
        do {
            let changes = try prepareListWidgets()
            if changes.permitted.isEmpty { try dropWidgetIndexes() }
            let changed = try refreshListWidgets(changes.touched)
            try execute("COMMIT")
            if changed { reloadListWidgets() }
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
    }
    private func prepareListWidgets(touched: Set<String> = []) throws -> (permitted: Set<String>, touched: Set<String>) {
        var permitted = Set<String>()
        var refresh = touched
        // An older grant could create the index without updating existing previews.
        // Empty lists intentionally have no token.
        for row in try syncRows("SELECT id,first_token='' AND lines<>'' FROM sticky.task_lists") {
            permitted.insert(row[0])
            if row[1] == "1" { refresh.insert(row[0]) }
        }
        guard !permitted.isEmpty, try syncRows("SELECT 1 FROM sqlite_master WHERE name='widget_tree_order'").isEmpty else {
            return (permitted, refresh)
        }
        // Recompute every legacy preview in the same transaction that replaces the flat index.
        try execute("DROP INDEX IF EXISTS widget_order")
        try execute("""
            CREATE INDEX IF NOT EXISTS widget_tree_order ON records(json_extract(payload,'$.listId'),\(Self.widgetOrder),
                json_extract(payload,'$.section'),json_extract(payload,'$.parentId')) WHERE \(Self.widgetOpen)
            """)
        return (permitted, permitted)
    }
    private func dropWidgetIndexes() throws {
        try execute("DROP INDEX IF EXISTS widget_order")
        try execute("DROP INDEX IF EXISTS widget_tree_order")
    }
    private func retireWidgetIndexIfUnused() throws {
        if try syncRows("SELECT 1 FROM sticky.task_lists LIMIT 1").isEmpty {
            try dropWidgetIndexes()
        }
    }
    private func widgetTasks(_ listID: String, limit: Int = 5) throws -> [[String]] {
        // Older lists store each label directly and use it as the section ID.
        let sections = try syncRows("""
            SELECT CASE s.type WHEN 'text' THEN s.value WHEN 'object' THEN json_extract(s.value,'$.id') END
            FROM records AS r, json_each(r.payload,'$.sections') AS s
            WHERE r.kind='list' AND r.id=? ORDER BY s.key
            """, [listID]).map { $0[0].trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        // The index supplies sibling order. A rank only has meaning within a section or parent.
        let rows = try syncRows("""
            SELECT id, json_extract(payload,'$.section'), json_extract(payload,'$.parentId')
            FROM records WHERE \(Self.widgetOpen) AND json_extract(payload,'$.listId')=?
            ORDER BY \(Self.widgetOrder)
            """, [listID])
        let ids = Set(rows.map { $0[0] })
        var parents = [String: String]()
        for row in rows where ids.contains(row[2]) { parents[row[0]] = row[2] }
        // Detach one row from each cycle, using the same traversal as listHierarchy.
        var checked = Set<String>()
        for start in parents.keys.sorted() where !checked.contains(start) {
            var current = start, path = Set<String>()
            while let parent = parents[current], !checked.contains(current) {
                guard path.insert(current).inserted else { parents[current] = nil; break }
                current = parent
            }
            checked.formUnion(path)
        }
        let known = Set(sections)
        var roots = [String: [String]](), children = [String: [String]]()
        for row in rows {
            let id = row[0], section = row[1]
            if let parent = parents[id] { children[parent, default: []].append(id) }
            else { roots[known.contains(section) ? section : "", default: []].append(id) }
        }
        // Open children inherit their parent's visible section. Only read titles for the preview.
        var result = [[String]]()
        for section in [""] + sections {
            var pending = Array((roots[section] ?? []).reversed())
            while let id = pending.popLast() {
                result.append(contentsOf: try syncRows("""
                    SELECT id, substr(replace(replace(json_extract(payload,'$.title'),char(10),' '),char(13),' '),1,120),
                           coalesce(json_extract(payload,'$.created'),0)
                    FROM records WHERE kind='task' AND id=?
                    """, [id]))
                if result.count == limit { return result }
                if let branch = children[id] { pending.append(contentsOf: branch.reversed()) }
            }
        }
        return result
    }

    // The token identifies the pictured row even when two titles are identical.
    // It is not a grant. Neither the snapshot nor the URL needs a task id.
    private func widgetToken(_ listID: String, _ task: [String]) -> String {
        let identity = [listID, task[0], task[2]].joined(separator: "|")
        return SHA256.hash(data: Data(identity.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
    }
    func nextWidgetTask(_ listID: String, token: String) throws -> String? {
        guard !token.isEmpty, let list = StickyPreview.taskLists(id: listID).first, list.token == token,
              let task = try widgetTasks(listID, limit: 1).first, task[1] == list.firstTitle,
              widgetToken(listID, task) == token else { return nil }
        return task[0]
    }

    private func reloadListWidgets() {
        WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.listKind)
        WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.nextKind)
    }

    // Only lists explicitly selected in Kritado can expose task titles to WidgetKit.
    private func refreshListWidgets(_ touched: Set<String>) throws -> Bool {
        guard !touched.isEmpty else { return false }
        var changed = false
        for row in try syncRows("SELECT id,title,lines,first_token FROM sticky.task_lists") where touched.contains(row[0]) {
            let id = row[0]
            guard let title = try syncRows("SELECT json_extract(payload,'$.name') FROM records WHERE kind='list' AND id=?", [id]).first?.first else {
                try execute("DELETE FROM sticky.task_lists WHERE id=?", [id])
                try retireWidgetIndexIfUnused()
                changed = true
                continue
            }
            let tasks = try widgetTasks(id)
            let titles = tasks.map { $0[1] }.joined(separator: "\n")
            let token = tasks.first.map { widgetToken(id, $0) } ?? ""
            if row[1] != title || row[2] != titles || row[3] != token {
                try execute("UPDATE sticky.task_lists SET title=?,lines=?,first_token=? WHERE id=?", [title, titles, token, id])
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
                try execute("INSERT OR IGNORE INTO sticky.task_lists(id,title,lines) VALUES(?,'','')", [id])
                let changes = try prepareListWidgets(touched: [id])
                _ = try refreshListWidgets(changes.touched)
            } else {
                try execute("DELETE FROM sticky.task_lists WHERE id=?", [id])
                try retireWidgetIndexIfUnused()
            }
            try execute("COMMIT")
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
        reloadListWidgets()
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
        if matches && entry["bookOnly"] as? Bool != true && ((entry["deleted"] as? NSNumber)?.int64Value ?? 0) == 0 {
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
            let title = String(cString: sqlite3_column_text(stmt, 1)).split(whereSeparator: \.isNewline).joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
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

    private func currentStickyStyle() throws -> (paper: StickyPreview.Paper, titleOnly: Bool) {
        let row = try syncRows("SELECT paper,title_only FROM sticky.style WHERE id=1").first
        return (StickyPreview.Paper(rawValue: row?[0] ?? "") ?? .butter, row?[1] == "1")
    }

    func stickyStyle() throws -> [String: Any] {
        guard try attachSticky() else { return ["paper": StickyPreview.Paper.butter.rawValue, "titleOnly": false] }
        defer { try? execute("DETACH DATABASE sticky") }
        let style = try currentStickyStyle()
        return ["paper": style.paper.rawValue, "titleOnly": style.titleOnly]
    }

    func setStickyStyle(paper: StickyPreview.Paper, titleOnly: Bool) throws {
        guard try attachSticky(create: true) else { throw HostError(message: "Widget storage is unavailable.") }
        defer { try? execute("DETACH DATABASE sticky") }
        try execute("BEGIN IMMEDIATE")
        do {
            let previous = try currentStickyStyle()
            try execute("INSERT OR REPLACE INTO sticky.style VALUES(1,?,?)", [paper.rawValue, titleOnly ? "1" : "0"])
            if titleOnly {
                // Also clear the text used by the WidgetKit entry picker.
                try execute("UPDATE sticky.notes SET excerpt='' WHERE excerpt<>''")
            } else if previous.titleOnly {
                // Rebuild only approved, still-visible previews. Never scan all journals.
                let ids = try syncRows("SELECT id FROM sticky.notes")
                for row in ids {
                    if let preview = try savedSticky(id: row[0], titleOnly: false) {
                        try execute("UPDATE sticky.notes SET excerpt=? WHERE id=?", [preview.excerpt, row[0]])
                    } else {
                        try execute("DELETE FROM sticky.notes WHERE id=?", [row[0]])
                    }
                }
            }
            try execute("COMMIT")
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
        WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.kind)
    }

    private func savedSticky(id: String, titleOnly: Bool) throws -> StickyPreview? {
        let stmt = try statement("SELECT payload FROM records WHERE kind='journal' AND id=?", [id])
        defer { sqlite3_finalize(stmt) }
        switch sqlite3_step(stmt) {
        case SQLITE_ROW: return StickyPreview(record: try recordValue(stmt, column: 0), titleOnly: titleOnly)
        case SQLITE_DONE: return nil
        default: throw HostError(message: "Could not read the selected journal entry.")
        }
    }

    func setStickyNote(id: String, enabled: Bool) throws -> Bool {
        guard StickyPreview.validID(id) else { throw HostError(message: "Invalid journal entry.") }
        guard try attachSticky(create: enabled) else { return false }
        defer { try? execute("DETACH DATABASE sticky") }
        if enabled {
            guard let preview = try savedSticky(id: id, titleOnly: currentStickyStyle().titleOnly) else {
                throw HostError(message: "Choose an existing journal entry.")
            }
            try execute("INSERT OR REPLACE INTO sticky.notes(id,title,excerpt,day) VALUES(?,?,?,?)",
                        [id, preview.title, preview.excerpt, preview.day])
        } else {
            try execute("DELETE FROM sticky.notes WHERE id=?", [id])
        }
        WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.kind)
        return enabled
    }

    func commit(_ data: [String: Any], assistant: AssistantTicket? = nil) throws -> Int64? {
        guard let upsert = data["upsert"] as? [[String: Any]], let drop = data["drop"] as? [[String: Any]], upsert.count <= 100000, drop.count <= 100000 else { throw HostError(message: "Invalid workspace commit.") }
        let replace = data["replace"] as? Bool == true
        let journalsChanged = replace || upsert.contains { $0["kind"] as? String == "journal" } || drop.contains { $0["kind"] as? String == "journal" }
        let listsChanged = replace || (upsert + drop).contains { ["task", "list"].contains($0["kind"] as? String ?? "") }
        let hasSticky = try (journalsChanged || listsChanged) && attachSticky()
        var reloadLists = false
        defer { try? cleanOriginals() }
        defer { if hasSticky { try? execute("DETACH DATABASE sticky") } }
        var reloadSticky = false
        let tag = hasSticky && journalsChanged ? try activeWidgetTag() : ""
        let titleOnly = hasSticky && journalsChanged ? try currentStickyStyle().titleOnly : false
        var reloadTag = false
        try execute("BEGIN IMMEDIATE")
        do {
            let sync = data["syncTxn"] as? [String: Any]
            if let sync { try requireSyncRevision(sync) }
            if replace, try !syncRows("SELECT 1 FROM sync_control").isEmpty {
                throw HostError(message: "Disconnect cloud sync before replacing this workspace.")
            }
            var permitted = Set<String>()
            var touched = Set<String>()
            if hasSticky && listsChanged && !replace {
                (permitted, touched) = try prepareListWidgets()
            }
            func trackWidgetChange(_ kind: String, _ id: String, to newList: String? = nil) throws {
                guard touched.count < permitted.count else { return }
                if kind == "list" {
                    if permitted.contains(id) { touched.insert(id) }
                } else if kind == "task" {
                    if let newList, permitted.contains(newList) { touched.insert(newList) }
                    // Read the previous membership before replacement or deletion.
                    if touched.count < permitted.count,
                       let old = try self.syncRows("SELECT json_extract(payload,'$.listId') FROM records WHERE kind='task' AND id=?", [id]).first?.first,
                       permitted.contains(old) { touched.insert(old) }
                }
            }
            if replace {
                try dropWidgetIndexes()
                cleanupCandidates.formUnion(try syncRows("SELECT DISTINCT digest FROM file_objects").map { $0[0] })
                try execute("DELETE FROM file_streams WHERE asset IS NOT NULL")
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
                try trackWidgetChange(kind, id)
                try execute("DELETE FROM records WHERE kind=? AND id=?", [kind, id])
                if kind == "attachment" { try retireOriginal(id) }
                if hasSticky && kind == "journal" {
                    try execute("DELETE FROM sticky.notes WHERE id=?", [id])
                    reloadSticky = sqlite3_changes(db) > 0 || reloadSticky
                    if !tag.isEmpty { try execute("DELETE FROM tag_widget_entries WHERE id=?", [id]) }
                }
            }
            for row in upsert {
                guard var value = row["value"] as? [String: Any] else { throw HostError(message: "Invalid record.") }
                let (kind, id) = try identity(row, value)
                try trackWidgetChange(kind, id, to: value["listId"] as? String)
                if kind == "attachment" {
                    try autoreleasepool {
                        try publishAttachment(id, value: &value, restoring: replace || row["recovering"] as? Bool == true)
                    }
                }
                let bytes = try JSONSerialization.data(withJSONObject: value, options: [.withoutEscapingSlashes])
                let payload = String(decoding: bytes, as: UTF8.self)
                // Match JS, Android and Windows for multilingual text. Encoded file limits remain byte based.
                let fits = kind == "attachment" ? bytes.count <= 7_100_000 : payload.utf16.count <= (kind == "journal" ? 760_000 : 240_000)
                guard fits else { throw HostError(message: "Record exceeds the size limit.") }
                try execute("INSERT OR REPLACE INTO records VALUES(?,?,?)", [kind, id, payload])
                if hasSticky && kind == "journal" && !replace {
                    if !tag.isEmpty { try indexTagEntry(value, tag: tag) }
                    if let note = StickyPreview(record: value, titleOnly: titleOnly) {
                        try execute("UPDATE sticky.notes SET title=?,excerpt=?,day=? WHERE id=? AND (title<>? OR excerpt<>? OR day<>?)",
                                    [note.title, note.excerpt, note.day, id, note.title, note.excerpt, note.day])
                    } else {
                        try execute("DELETE FROM sticky.notes WHERE id=?", [id])
                    }
                    reloadSticky = sqlite3_changes(db) > 0 || reloadSticky
                }
            }
            if replace {
                // Restore inputs stay staged until every replacement has succeeded.
                guard let drafts = data["drafts"] as? String else { throw HostError(message: "Could not read retained drafts.") }
                try replaceDrafts(drafts)
            }
            if !tag.isEmpty && !replace { reloadTag = try refreshTagPreview() }
            if !touched.isEmpty { reloadLists = try refreshListWidgets(touched) }
            if let sync { try updateSync(sync) }
            if replace { try saveAssistantState(nil) }
            else if let state = data["assistantState"] as? String { try saveAssistantState(state) }
            var revision: Int64?
            if sync != nil {
                guard let value = try syncRows("SELECT rev FROM sync_control").first?.first, let rev = Int64(value) else {
                    throw HostError(message: "Sync state changed. Retry.")
                }
                revision = rev
            }
            if let id = data["assistantTicket"] as? String, assistant?.valid(id) != true {
                throw HostError(message: "Request expired.")
            }
            try execute("COMMIT")
            if reloadLists { reloadListWidgets() }
            if reloadSticky { WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.kind) }
            if reloadTag { WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.tagKind) }
            return revision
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
        try execute("DELETE FROM file_streams WHERE draft IS NOT NULL AND touched<strftime('%s','now')-86400 AND instr(?,draft)=0", [value])
    }

    // Only captures can retain local streams across replacement. The hidden
    // sharedFile field contains a JSON descriptor, not the capture's own ID.
    private func replaceDrafts(_ value: String) throws {
        try writeDrafts(value)
        let retained = """
            WITH captures(file) AS (
                SELECT nullif(json_extract(value,'$[1].snapshot.values.sharedFile[0]'),'') FROM json_each(?1)
            ), retained(id,size) AS (
                SELECT json_extract(file,'$.id'),json_extract(file,'$.byteLength') FROM captures
                WHERE json_extract(file,'$.staged')=1
            )
            """
        // The primary key (stream,seq) guarantees each required block can
        // count only once. Check the final short block as well as the header.
        let missing = try syncRows(retained + """
             SELECT 1 FROM retained r LEFT JOIN file_streams s ON s.draft=r.id AND s.size=r.size
             WHERE s.stream IS NULL OR s.size<=0 OR (
                 SELECT count(*) FROM file_parts p WHERE p.stream=s.stream
                 AND p.seq BETWEEN 0 AND (s.size-1)/?2
                 AND length(p.bytes)=min(s.size,(p.seq+1)*?2)-p.seq*?2
             ) <> 1+(s.size-1)/?2 LIMIT 1
            """, [value, String(Self.partBytes)])
        guard missing.isEmpty else {
            throw HostError(message: "A draft’s original file is incomplete. Review the draft before restoring.")
        }
        try execute("DELETE FROM draft_files")
        try execute(retained + " DELETE FROM file_streams WHERE draft IS NOT NULL AND draft NOT IN (SELECT id FROM retained)", [value])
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
        guard Self.validAttachment(content) else { throw HostError(message: "Invalid attachment data.") }
        let size = String(content.utf8.count)
        try execute("INSERT OR REPLACE INTO draft_files VALUES(?,?,?,strftime('%s','now'))", [key,content,size])
    }
    func readDraftFile(_ id: String) throws -> String {
        guard let text = try syncRows("SELECT content FROM draft_files WHERE id=?", [draftFileId(id)]).first?.first else { throw HostError(message: "Draft attachment is unavailable.") }
        return text
    }
    func removeDraftFile(_ id: String) throws {
        try execute("DELETE FROM draft_files WHERE id=?", [draftFileId(id)])
        try execute("DELETE FROM file_streams WHERE draft=?", [id])
    }

    static let partBytes = 384 * 1024

    func stagePart(id: String, index: Int, bytes: Data) throws {
        let draft = try draftFileId(id)
        guard index >= 0, index < Int.max / Self.partBytes, (1...Self.partBytes).contains(bytes.count) else {
            throw HostError(message: "Invalid attachment part.")
        }
        try execute("BEGIN IMMEDIATE")
        do {
            if index == 0 {
                try execute("INSERT INTO file_streams(draft,size,touched) VALUES(?,0,strftime('%s','now'))", [draft])
            }
            // A repeated, missing or out-of-order block, including a block
            // after a short final block, can never advance the byte count.
            try execute("UPDATE file_streams SET size=size+?,touched=strftime('%s','now') WHERE draft=? AND size=?",
                        [String(bytes.count), draft, String(index * Self.partBytes)])
            guard sqlite3_changes(db) == 1 else { throw HostError(message: "Attachment part is out of order.") }
            let stmt = try statement("INSERT INTO file_parts SELECT stream,?2,?3 FROM file_streams WHERE draft=?1", [draft,String(index)])
            defer { sqlite3_finalize(stmt) }
            let status = bytes.withUnsafeBytes { (ptr: UnsafeRawBufferPointer) in
                sqlite3_bind_blob(stmt, 3, ptr.baseAddress, Int32(ptr.count), transient)
            }
            guard status == SQLITE_OK, sqlite3_step(stmt) == SQLITE_DONE, sqlite3_changes(db) == 1 else {
                throw HostError(message: "Could not save the file. Check available storage.")
            }
            try execute("COMMIT")
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
    }

    func filePart(id: String, index: Int, draft: Bool) throws -> Data {
        let key = draft ? "draft" : "asset"
        guard let stream = try syncRows("SELECT stream FROM file_streams WHERE \(key)=?", [id]).first?.first else {
            throw HostError(message: "This file is unavailable.")
        }
        return try filePart(stream: stream, index: index)
    }
    func filePart(stream: String, index: Int) throws -> Data {
        // A missing check on a saved original must fail closed. The left join
        // keeps that case distinct from a draft or pre-upgrade stream.
        if let object = try syncRows("""
            SELECT o.digest,s.size,c.digest FROM file_objects o JOIN file_streams s USING(stream)
            LEFT JOIN file_checks c ON c.stream=o.stream AND c.seq=? WHERE o.stream=?
            """, [String(index), stream]).first {
            guard let size = Int(object[1]), size > 0, index >= 0, index <= (size - 1) / Self.partBytes else { throw Self.incomplete }
            let offset = index * Self.partBytes
            let (handle, length) = try ShareInbox.openRegularFile(originalURL(object[0]))
            defer { try? handle.close() }
            try handle.seek(toOffset: UInt64(offset))
            let count = min(Self.partBytes, size - offset)
            guard size == length, let bytes = try handle.read(upToCount: count), bytes.count == count,
                  Self.hex(SHA256.hash(data: bytes)) == object[2] else { throw Self.incomplete }
            return bytes
        }
        return try embeddedPart(stream: stream, index: index)
    }

    private func embeddedPart(stream: String, index: Int) throws -> Data {
        let stmt = try statement("SELECT bytes FROM file_parts WHERE stream=? AND seq=?", [stream, String(index)])
        defer { sqlite3_finalize(stmt) }
        guard index >= 0, sqlite3_step(stmt) == SQLITE_ROW, let pointer = sqlite3_column_blob(stmt, 0) else {
            throw HostError(message: "This file part is unavailable.")
        }
        return Data(bytes: pointer, count: Int(sqlite3_column_bytes(stmt, 0)))
    }

    private func publishAttachment(_ id: String, value: inout [String: Any], restoring: Bool) throws {
        try retireOriginal(id)
        value.removeValue(forKey: "staged")
        if let staging = value.removeValue(forKey: "draftFile") {
            guard let key = staging as? String, value["content"] == nil else { throw HostError(message: "Invalid draft attachment.") }
            if let length = value["byteLength"] as? Int, length > 0 {
                try execute("UPDATE file_streams SET draft=NULL,asset=? WHERE draft=? AND size=?", [id,try draftFileId(key),String(length)])
                guard sqlite3_changes(db) == 1 else { throw HostError(message: "The file is incomplete. Choose it again.") }
                try persistStream(id, length: length, restoring: restoring)
                return
            }
            value["content"] = try readDraftFile(key)
        }
        value.removeValue(forKey: "byteLength")
        guard let content = value.removeValue(forKey: "content") as? String else { throw Self.incomplete }
        try persistInline(id, content: content, restoring: restoring)
    }
}

extension Store {
    private static let incomplete = HostError(message: "An attachment is incomplete or could not be verified. Keep your protected backup.")

    private func originalURL(_ digest: String) throws -> URL {
        guard digest.utf8.count == 64, digest.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {
            throw Self.incomplete
        }
        return originals.appendingPathComponent(digest)
    }

    private static func hex(_ hash: SHA256.Digest) -> String {
        hash.map { String(format: "%02x", $0) }.joined()
    }

    // Preserve the shape of an inline attachment across load, sync, backup
    // and export. Streamed attachments keep their original byteLength field.
    private func hydrateInline(_ value: inout [String: Any]) throws {
        guard value["content"] == nil, value["byteLength"] == nil else { return }
        guard let id = value["id"] as? String,
              let row = try syncRows("SELECT digest,size FROM file_objects JOIN file_streams USING(stream) WHERE asset=?", [id]).first,
              let size = Int(row[1]), (1...ShareInbox.fileLimit).contains(size) else { throw Self.incomplete }
        let bytes = try ShareInbox.readFile(originalURL(row[0]), limit: size)
        guard bytes.count == size, Self.hex(SHA256.hash(data: bytes)) == row[0] else { throw Self.incomplete }
        value["content"] = bytes.base64EncodedString()
    }

    private func persistInline(_ id: String, content: String, restoring: Bool = false) throws {
        guard !content.isEmpty, content.utf8.count <= 6_990_508, let bytes = Data(base64Encoded: content),
              (1...ShareInbox.fileLimit).contains(bytes.count) else { throw Self.incomplete }
        try execute("INSERT INTO file_streams(asset,size,touched) VALUES(?,?,strftime('%s','now'))", [id, String(bytes.count)])
        let stream = String(sqlite3_last_insert_rowid(db))
        try publishOriginal(stream: stream, size: bytes.count, restoring: restoring) { index in
            let start = index * Self.partBytes
            return bytes.subdata(in: start..<min(bytes.count, start + Self.partBytes))
        }
    }

    private func persistStream(_ id: String, length: Int, restoring: Bool = false) throws {
        guard length > 0, let stream = try syncRows("SELECT stream FROM file_streams WHERE asset=? AND size=?", [id, String(length)]).first?.first,
              try syncRows("SELECT count(*) FROM file_parts WHERE stream=?", [stream]).first?.first == String(1 + (length - 1) / Self.partBytes) else {
            throw Self.incomplete
        }
        try publishOriginal(stream: stream, size: length, restoring: restoring) { try embeddedPart(stream: stream, index: $0) }
        try execute("DELETE FROM file_parts WHERE stream=?", [stream])
    }

    // No mutable path comes from a record or filename. Write, sync and rename
    // on one volume. Verify the final file, including a deduplicated copy,
    // before the referencing SQLite transaction can commit.
    private func publishOriginal(stream: String, size: Int, restoring: Bool, block: (Int) throws -> Data) throws {
        let fm = FileManager.default
        let temp = originals.appendingPathComponent("pending-" + UUID().uuidString)
        try Data().write(to: temp, options: [.withoutOverwriting, .completeFileProtectionUntilFirstUserAuthentication])
        defer { try? fm.removeItem(at: temp) }
        let output = try FileHandle(forWritingTo: temp)
        var hash = SHA256()
        do {
            var offset = 0
            while offset < size {
                try Task.checkCancellation()
                let data = try block(offset / Self.partBytes)
                guard data.count == min(Self.partBytes, size - offset) else { throw Self.incomplete }
                hash.update(data: data)
                try output.write(contentsOf: data)
                offset += data.count
            }
            try output.synchronize()
            try output.close()
        } catch {
            try? output.close()
            throw error
        }
        let digest = Self.hex(hash.finalize()), target = try originalURL(digest)
        let exists = fm.fileExists(atPath: target.path)
        if restoring && exists {
            // A damaged original must not prevent an explicit restore of the
            // same bytes. Verify the staged copy independently and retain the
            // old file outside the digest namespace if repair is necessary.
            try verifyOriginal(stream: stream, size: size, digest: digest, publishing: true, source: temp)
            let info = try target.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey])
            guard info.isRegularFile == true, info.isSymbolicLink != true else { throw Self.incomplete }
            do {
                guard info.fileSize == size else { throw Self.incomplete }
                try verifyOriginal(stream: stream, size: size, digest: digest, publishing: false)
            } catch let error as HostError where error.message == Self.incomplete.message {
                _ = try fm.replaceItemAt(target, withItemAt: temp, backupItemName: "damaged-" + UUID().uuidString,
                                         options: [.usingNewMetadataOnly, .withoutDeletingBackupItem])
                try verifyOriginal(stream: stream, size: size, digest: digest, publishing: false)
            }
        } else {
            if !exists {
                try fm.moveItem(at: temp, to: target)
                cleanupCandidates.insert(digest)
            }
            try verifyOriginal(stream: stream, size: size, digest: digest, publishing: true)
        }
        try execute("INSERT INTO file_objects(stream,digest) VALUES(?,?)", [stream, digest])
    }

    private func verifyOriginal(stream: String, size: Int, digest: String, publishing: Bool, source: URL? = nil) throws {
        let file = try source ?? originalURL(digest)
        let (input, count) = try ShareInbox.openRegularFile(file)
        defer { try? input.close() }
        guard count == size else { throw Self.incomplete }
        var check = SHA256(), remaining = size
        while remaining > 0 {
            try Task.checkCancellation()
            let length = min(Self.partBytes, remaining)
            // FileHandle can retain each bridged NSData until the actor yields.
            // Drain it here since the transaction must not yield between blocks.
            let part = try autoreleasepool {
                guard let data = try input.read(upToCount: length), data.count == length else { throw Self.incomplete }
                check.update(data: data)
                return Self.hex(SHA256.hash(data: data))
            }
            let index = String((size - remaining) / Self.partBytes)
            if publishing {
                try execute("INSERT INTO file_checks VALUES(?,?,?)", [stream, index, part])
            } else {
                guard try syncRows("SELECT digest FROM file_checks WHERE stream=? AND seq=?", [stream, index]).first?.first == part else {
                    throw Self.incomplete
                }
            }
            remaining -= length
        }
        guard Self.hex(check.finalize()) == digest, (try input.read(upToCount: 1))?.isEmpty != false else { throw Self.incomplete }
    }

    private func retireOriginal(_ id: String) throws {
        if let digest = try syncRows("SELECT digest FROM file_objects JOIN file_streams USING(stream) WHERE asset=?", [id]).first?.first {
            cleanupCandidates.insert(digest)
        }
        try execute("DELETE FROM file_streams WHERE asset=?", [id])
    }

    // Check references only after COMMIT or ROLLBACK. Hold the writer lock
    // during unlink so a concurrent publisher cannot adopt a retiring copy.
    // On launch also recover files stranded by an interrupted transaction.
    private func cleanOriginals(afterRestart: Bool = false) throws {
        guard afterRestart || !cleanupCandidates.isEmpty else { return }
        try execute("BEGIN IMMEDIATE")
        defer { try? execute("ROLLBACK") }
        let fm = FileManager.default
        if afterRestart {
            // Never infer that all files are disposable from an empty or
            // newly restored database. Skip referenced files in one query.
            let live = Set(try syncRows("SELECT DISTINCT digest FROM file_objects").map { $0[0] })
            for name in try fm.contentsOfDirectory(atPath: originals.path) {
                if name.hasPrefix("pending-"), UUID(uuidString: String(name.dropFirst(8))) != nil {
                    let url = originals.appendingPathComponent(name)
                    if (try? url.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true { try? fm.removeItem(at: url) }
                } else if !live.isEmpty, !live.contains(name), (try? originalURL(name)) != nil { cleanupCandidates.insert(name) }
            }
        }
        for digest in cleanupCandidates {
            guard try syncRows("SELECT 1 FROM file_objects WHERE digest=? LIMIT 1", [digest]).isEmpty else { continue }
            let url = try originalURL(digest)
            if (try? url.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true { try? fm.removeItem(at: url) }
        }
        cleanupCandidates.removeAll()
    }

    // Only the explicit post-backup action may convert pre-existing records.
    // Keep the old inline or staged bytes until all new objects are verified.
    // UPDATE changes storage only, avoiding user-edit and sync INSERT triggers.
    func storageUpgrade(apply: Bool) throws -> [String: Bool] {
        let legacy = """
            SELECT r.id FROM records r
            LEFT JOIN file_streams s ON s.asset=r.id
            LEFT JOIN file_objects o ON o.stream=s.stream
            WHERE r.kind='attachment' AND o.stream IS NULL
            """
        if !apply { return ["needed": try !syncRows(legacy + " LIMIT 1").isEmpty] }
        try execute("BEGIN IMMEDIATE")
        defer { try? cleanOriginals() }
        do {
            // A user can save new files before choosing to migrate the old
            // ones. Verify both sets before reporting the upgrade complete.
            for row in try syncRows("SELECT stream,size,digest FROM file_objects JOIN file_streams USING(stream) WHERE asset IS NOT NULL") {
                guard let size = Int(row[1]), size > 0 else { throw Self.incomplete }
                try verifyOriginal(stream: row[0], size: size, digest: row[2], publishing: false)
            }
            for row in try syncRows(legacy) {
                // Release the decoded JSON and its inline base64 string per file.
                try autoreleasepool {
                    try Task.checkCancellation()
                    let id = row[0]
                    guard let payload = try syncRows("SELECT payload FROM records WHERE kind='attachment' AND id=?", [id]).first?.first,
                          let value = try JSONSerialization.jsonObject(with: Data(payload.utf8)) as? [String: Any],
                          value["id"] as? String == id else { throw Self.incomplete }
                    if let content = value["content"] as? String, value["byteLength"] == nil {
                        try persistInline(id, content: content)
                        try execute("UPDATE records SET payload=json_remove(payload,'$.content') WHERE kind='attachment' AND id=?", [id])
                    } else if let length = value["byteLength"] as? Int, value["content"] == nil {
                        try persistStream(id, length: length)
                    } else { throw Self.incomplete }
                }
            }
            guard try syncRows(legacy + " LIMIT 1").isEmpty else { throw Self.incomplete }
            try execute("COMMIT")
            return ["needed": false]
        } catch {
            try? execute("ROLLBACK")
            throw error
        }
    }
}
