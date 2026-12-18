import Foundation
import CoreFoundation
import SQLite3

// This App Group holds only the previews explicitly made available to widgets.
struct StickyPreview {
    static let kind = "KritadoStickyJournal"
    static let listKind = "KritadoTaskList"
    static let nextKind = "KritadoNextUp"
    static let tagKind = "KritadoJournalTag"
    static let group = "group.com.ashwinraghavendra.kritado.widgets"
    let id: String
    let title: String
    let excerpt: String
    let day: String
    enum Paper: String {
        case butter, sky, peach, linen
    }
    let paper: Paper

    static func validID(_ id: String) -> Bool {
        id.utf8.count <= 100 && id.range(of: #"\Aj:[A-Za-z0-9_-]{1,98}\z"#, options: .regularExpression) != nil
    }

    init(id: String, title: String, excerpt: String, day: String, paper: Paper = .butter) {
        self.id = id
        self.title = title
        self.excerpt = excerpt
        self.day = day
        self.paper = paper
    }

    init?(record: [String: Any], titleOnly: Bool) {
        guard let id = record["id"] as? String, Self.validID(id), record["bookOnly"] as? Bool != true else { return nil }
        if let deleted = record["deleted"] {
            guard let timestamp = deleted as? NSNumber, CFGetTypeID(timestamp) != CFBooleanGetTypeID(),
                  timestamp.compare(0) == .orderedSame else { return nil }
        }
        let title = (record["title"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let text = titleOnly ? "" : (record["body"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        self.init(id: id, title: String(title.unicodeScalars.prefix(120)),
                  excerpt: String(text.unicodeScalars.prefix(400)), day: String((record["day"] as? String ?? "").prefix(10)))
    }

    var choiceLabel: String {
        if !title.isEmpty { return title }
        return day.isEmpty ? "Journal entry" : day
    }

    static func file(create: Bool = false) throws -> URL? {
        let fm = FileManager.default
        guard let group = fm.containerURL(forSecurityApplicationGroupIdentifier: Self.group) else {
            if !create { return nil }
            throw CocoaError(.fileNoSuchFile)
        }
        var folder = group.appendingPathComponent("StickyNotes", isDirectory: true)
        let file = folder.appendingPathComponent("previews.sqlite3")
        if create {
            try fm.createDirectory(at: folder, withIntermediateDirectories: true,
                                   attributes: [.protectionKey: FileProtectionType.complete])
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try folder.setResourceValues(values)
            if !fm.fileExists(atPath: file.path),
               !fm.createFile(atPath: file.path, contents: nil, attributes: [.protectionKey: FileProtectionType.complete]) {
                throw CocoaError(.fileWriteUnknown)
            }
        }
        return fm.fileExists(atPath: file.path) ? file : nil
    }

    struct TaskList: Identifiable {
        let id: String
        let title: String
        let lines: String
        let token: String
        var firstTitle: String? { lines.split(separator: "\n").first.map(String.init) }
    }

    static func taskLists(id: String? = nil) -> [TaskList] {
        guard let file = try? Self.file() else { return [] }
        var db: OpaquePointer?
        defer { if let db { sqlite3_close(db) } }
        guard sqlite3_open_v2(file.path, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else { return [] }
        sqlite3_busy_timeout(db, 500)
        var stmt: OpaquePointer?
        // The first three columns predate Next up links. Old previews can still open the list.
        let sql = "SELECT * FROM task_lists" + (id == nil ? " ORDER BY title COLLATE NOCASE,id" : " WHERE id=?")
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else { return [] }
        defer { sqlite3_finalize(stmt) }
        if let id { sqlite3_bind_text(stmt, 1, id, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self)) }
        var result: [TaskList] = []
        while sqlite3_step(stmt) == SQLITE_ROW {
            func column(_ index: Int32) -> String { String(cString: sqlite3_column_text(stmt, index)) }
            result.append(TaskList(id: column(0), title: column(1), lines: column(2),
                                   token: sqlite3_column_count(stmt) > 3 ? column(3) : ""))
        }
        return result
    }

    static func readTag() -> (label: String, lines: String)? {
        guard let file = try? Self.file() else { return nil }
        var db: OpaquePointer?
        defer { if let db { sqlite3_close(db) } }
        guard sqlite3_open_v2(file.path, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else { return nil }
        sqlite3_busy_timeout(db, 500)
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, "SELECT label,lines FROM tag WHERE id=1", -1, &stmt, nil) == SQLITE_OK, let stmt else { return nil }
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_step(stmt) == SQLITE_ROW else { return nil }
        return (String(cString: sqlite3_column_text(stmt, 0)), String(cString: sqlite3_column_text(stmt, 1)))
    }

    // The widget gets a short-lived read-only connection to committed previews.
    static func read(id: String? = nil, search: String = "") -> [StickyPreview] {
        guard id.map(validID) ?? true, let file = try? Self.file() else { return [] }
        var db: OpaquePointer?
        defer { if let db { sqlite3_close(db) } }
        guard sqlite3_open_v2(file.path, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else { return [] }
        sqlite3_busy_timeout(db, 500)
        let sql = id == nil
            ? "SELECT id,title,excerpt,day FROM notes WHERE instr(lower(title||' '||excerpt),lower(?))>0 ORDER BY day DESC,id LIMIT 60"
            : "SELECT id,title,excerpt,day FROM notes WHERE id=?"
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let statement else { return [] }
        defer { sqlite3_finalize(statement) }
        sqlite3_bind_text(statement, 1, id ?? String(search.prefix(160)), -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self))
        var notes: [StickyPreview] = []
        let paper = readPaper(db)
        while sqlite3_step(statement) == SQLITE_ROW {
            func column(_ index: Int32) -> String { String(cString: sqlite3_column_text(statement, index)) }
            notes.append(StickyPreview(id: column(0), title: column(1), excerpt: column(2), day: column(3), paper: paper))
        }
        return notes
    }

    // Existing preview stores may predate the appearance table. Excerpts are
    // removed by the app on write, so a missing style can only affect color.
    private static func readPaper(_ db: OpaquePointer?) -> Paper {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, "SELECT paper FROM style WHERE id=1", -1, &stmt, nil) == SQLITE_OK, let stmt else { return .butter }
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_step(stmt) == SQLITE_ROW else { return .butter }
        return Paper(rawValue: String(cString: sqlite3_column_text(stmt, 0))) ?? .butter
    }
}
