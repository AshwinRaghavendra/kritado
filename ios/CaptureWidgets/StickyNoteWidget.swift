import AppIntents
import SwiftUI
import WidgetKit

// WidgetKit renders outside the web view. Keep whole grapheme clusters together
// and apply one font per run so ligatures and Vedic marks shape with their base.
private func previewText(_ value: String, _ style: Font.TextStyle) -> Text {
    let size: CGFloat
    switch style {
    case .caption: size = 12
    case .footnote: size = 13
    case .subheadline: size = 15
    default: size = 17
    }

    var result = AttributedString()
    var start = value.startIndex
    var current: String?
    var previous: String?
    func append(until end: String.Index) {
        guard start < end else { return }
        var run = AttributedString(String(value[start..<end]))
        if let current {
            // Match app.css before Dynamic Type scales the text.
            let scale: CGFloat
            switch current {
            case "NotoSerifTelugu-Regular": scale = 1.12
            case "NotoSerifKannada-Regular": scale = 1.02
            default: scale = 0.96
            }
            run.font = Font.custom(current, size: size * scale, relativeTo: style)
        }
        result.append(run)
    }
    for index in value.indices {
        let character = value[index]
        guard let scalar = character.unicodeScalars.first else { continue }
        let face: String?
        switch scalar.value {
        case 0x0951...0x0952, 0x0964...0x0965, 0x1CDA: face = previous ?? "Shobhika-Regular"
        case 0x0900...0x097F, 0x1CD0...0x1CFF, 0xA8E0...0xA8FF: face = "Shobhika-Regular"
        case 0x0C00...0x0C7F: face = "NotoSerifTelugu-Regular"
        case 0x0C80...0x0CFF: face = "NotoSerifKannada-Regular"
        default: face = nil
        }
        if !character.isWhitespace { previous = face }
        if face != current {
            append(until: index)
            start = index
            current = face
        }
    }
    append(until: value.endIndex)
    return Text(result).font(.system(style))
}

struct StickyNoteChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Journal entry"
    static let defaultQuery = StickyNoteQuery()
    let id: String
    let label: String
    let day: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(label)", subtitle: "\(day)") }

    init(_ preview: StickyPreview) {
        id = preview.id
        label = preview.choiceLabel
        day = preview.day
    }
}

struct StickyNoteQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [StickyNoteChoice] {
        identifiers.compactMap { StickyPreview.read(id: $0).first.map(StickyNoteChoice.init) }
    }
    func suggestedEntities() async throws -> [StickyNoteChoice] {
        StickyPreview.read().map(StickyNoteChoice.init)
    }
    func entities(matching string: String) async throws -> [StickyNoteChoice] {
        StickyPreview.read(search: string).map(StickyNoteChoice.init)
    }
}

struct StickyNoteIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Sticky note"
    @Parameter(title: "Journal entry") var note: StickyNoteChoice?
}

private struct StickyEntry: TimelineEntry {
    let date = Date()
    let note: StickyPreview?
}

private struct StickyProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> StickyEntry {
        StickyEntry(note: nil)
    }
    func snapshot(for configuration: StickyNoteIntent, in context: Context) async -> StickyEntry {
        if context.isPreview { return StickyEntry(note: nil) }
        return entry(for: configuration)
    }
    func timeline(for configuration: StickyNoteIntent, in context: Context) async -> Timeline<StickyEntry> {
        // A device lock can make the protected preview temporarily unavailable.
        Timeline(entries: [entry(for: configuration)], policy: .after(Date().addingTimeInterval(3600)))
    }
    private func entry(for configuration: StickyNoteIntent) -> StickyEntry {
        StickyEntry(note: configuration.note.flatMap { StickyPreview.read(id: $0.id).first })
    }
}

private extension StickyPreview.Paper {
    var color: Color {
        switch self {
        case .butter: return Color(red: 1, green: 0.94, blue: 0.68)
        case .sky: return Color(red: 0.86, green: 0.92, blue: 1)
        case .peach: return Color(red: 1, green: 0.86, blue: 0.79)
        case .linen: return Color(red: 0.98, green: 0.96, blue: 0.91)
        }
    }
}

private struct NoteContent: View {
    @Environment(\.widgetRenderingMode) private var mode
    @Environment(\.showsWidgetContainerBackground) private var showsBackground
    let note: StickyPreview?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let note {
                HStack(spacing: 5) {
                    Image(decorative: "sticky-note").resizable().frame(width: 14, height: 14)
                    Text("Journal")
                }
                .font(.caption.weight(.medium)).widgetAccentable()
                previewText(note.choiceLabel, .headline).lineLimit(note.excerpt.isEmpty ? 4 : 2)
                if !note.excerpt.isEmpty {
                    previewText(note.excerpt, .subheadline).lineLimit(5)
                } else {
                    Text("Open to read").font(.caption)
                }
            } else {
                Text("Choose an entry").font(.headline)
                Text("Allow an entry in Kritado, then edit this widget.").font(.caption)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .foregroundStyle(mode == .fullColor && showsBackground ? Color(red: 0.14, green: 0.17, blue: 0.23) : Color.primary)
        .privacySensitive()
        .widgetURL(note.flatMap { URL(string: "kritado-capture://entry/" + $0.id) })
        .containerBackground(for: .widget) { (note?.paper ?? .butter).color }
    }
}

struct StickyNoteWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: StickyPreview.kind, intent: StickyNoteIntent.self, provider: StickyProvider()) { entry in
            NoteContent(note: entry.note)
        }
        .configurationDisplayName("Sticky note")
        .description("Keep a journal entry on your Home Screen.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
private struct TagWidgetEntry: TimelineEntry {
    let date = Date()
    let preview: (label: String, lines: String)?
}

private struct TagWidgetProvider: TimelineProvider {
    func placeholder(in context: Context) -> TagWidgetEntry { TagWidgetEntry(preview: nil) }
    func getSnapshot(in context: Context, completion: @escaping (TagWidgetEntry) -> Void) {
        completion(TagWidgetEntry(preview: context.isPreview ? nil : StickyPreview.readTag()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<TagWidgetEntry>) -> Void) {
        completion(Timeline(entries: [TagWidgetEntry(preview: StickyPreview.readTag())], policy: .after(Date().addingTimeInterval(3600))))
    }
}

// Stored journal dates are local calendar days. Avoid shifting them through UTC.
private func shortDay(_ day: String) -> String {
    let fields = day.split(separator: "-").compactMap { Int($0) }
    guard fields.count == 3,
          let date = Calendar(identifier: .gregorian).date(from: DateComponents(
            year: fields[0], month: fields[1], day: fields[2], hour: 12)) else { return day }
    return date.formatted(.dateTime.month(.abbreviated).day())
}

private struct TagContent: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.dynamicTypeSize) private var typeSize
    let entry: TagWidgetEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            if let preview = entry.preview {
                previewText("#" + preview.label, .headline).lineLimit(1)
                    .foregroundStyle(.tint).widgetAccentable()
                if preview.lines.isEmpty {
                    Text("No matching entries yet.").font(.subheadline).foregroundStyle(.secondary)
                } else {
                    let rows = preview.lines.split(separator: "\n").prefix(typeSize.isAccessibilitySize ? 1 : 3)
                    ForEach(rows.indices, id: \.self) { index in
                        let line = String(rows[index])
                        let split = line.range(of: " · ")
                        let day = shortDay(split.map { String(line[..<$0.lowerBound]) } ?? line)
                        let title = split.map { String(line[$0.upperBound...]) } ?? ""
                        HStack(spacing: 6) {
                            previewText(title.isEmpty ? day : title, .subheadline).lineLimit(1)
                            if !title.isEmpty && family != .systemSmall {
                                Spacer(minLength: 0)
                                Text(verbatim: day).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
            } else {
                Text("Journal tag").font(.headline)
                Text("Choose a tag in Kritado.").font(.subheadline)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct JournalTagWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: StickyPreview.tagKind, provider: TagWidgetProvider()) { entry in
            TagContent(entry: entry)
            .privacySensitive()
            .widgetURL(URL(string: "kritado-capture://tag"))
            .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
        }
        .configurationDisplayName("Journal tag")
        .description("Show recent journal dates and titles under one chosen tag.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct TaskListChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Task list"
    static let defaultQuery = TaskListQuery()
    let id: String
    let title: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)") }
    init(_ list: StickyPreview.TaskList) { id = list.id; title = list.title }
}

struct TaskListQuery: EntityQuery {
    func suggestedEntities() async throws -> [TaskListChoice] {
        StickyPreview.taskLists().map(TaskListChoice.init)
    }
    func entities(for identifiers: [String]) async throws -> [TaskListChoice] {
        identifiers.compactMap { StickyPreview.taskLists(id: $0).first.map(TaskListChoice.init) }
    }
}

struct TaskListIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Task list"
    @Parameter(title: "List") var list: TaskListChoice?
}

private struct TaskListEntry: TimelineEntry {
    let date = Date()
    let list: StickyPreview.TaskList?
}

private struct TaskListProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> TaskListEntry { TaskListEntry(list: nil) }
    func snapshot(for configuration: TaskListIntent, in context: Context) async -> TaskListEntry {
        if context.isPreview { return TaskListEntry(list: nil) }
        return entry(for: configuration)
    }
    func timeline(for configuration: TaskListIntent, in context: Context) async -> Timeline<TaskListEntry> {
        Timeline(entries: [entry(for: configuration)], policy: .after(Date().addingTimeInterval(3600)))
    }
    private func entry(for configuration: TaskListIntent) -> TaskListEntry {
        // WidgetKit may clear a selection when the configured list is revoked.
        TaskListEntry(list: configuration.list.flatMap { StickyPreview.taskLists(id: $0.id).first })
    }
}

private struct ListContent: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.dynamicTypeSize) private var typeSize
    let list: StickyPreview.TaskList?

    private var small: Bool { family == .systemSmall }

    private func rows(_ tasks: ArraySlice<Substring>) -> some View {
        VStack(alignment: .leading, spacing: small ? 4 : 7) {
            ForEach(tasks.indices, id: \.self) { index in
                HStack(alignment: .firstTextBaseline, spacing: small ? 4 : 7) {
                    Circle().stroke(.secondary, lineWidth: 1.3)
                        .frame(width: small ? 9 : 13, height: small ? 9 : 13)
                    previewText(String(tasks[index]), small ? .footnote : .subheadline)
                        .lineLimit(family == .systemMedium ? 1 : 2)
                }
            }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: small ? 5 : 7) {
            HStack(spacing: 6) {
                if !small {
                    Image(decorative: "list-checks").resizable().frame(width: 17, height: 17)
                        .foregroundStyle(.tint).widgetAccentable()
                }
                previewText(list?.title ?? "Task list", small ? .subheadline : .headline)
                    .fontWeight(.semibold)
                    .lineLimit(small ? 2 : 1)
            }
            if let list {
                if list.lines.isEmpty {
                    Text("No open tasks").font(.subheadline).foregroundStyle(.secondary)
                } else {
                    let count = typeSize.isAccessibilitySize ? 1 : (family == .systemLarge ? 5 : 3)
                    let lines = list.lines.split(separator: "\n").prefix(count)
                    ViewThatFits(in: .vertical) {
                        if lines.count > 2 { rows(lines) }
                        if lines.count > 1 { rows(lines.prefix(2)) }
                        rows(lines.prefix(1))
                    }
                }
            } else {
                Text("Allow a list in Kritado, then choose it in Edit Widget.").font(.caption)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct TaskListWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: StickyPreview.listKind, intent: TaskListIntent.self, provider: TaskListProvider()) { entry in
            ListContent(list: entry.list)
            .privacySensitive()
            .widgetURL(entry.list.flatMap { URL(string: "kritado-capture://list/" + $0.id) })
            .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
        }
        .configurationDisplayName("Task list")
        .description("See open tasks from a list and tap to open it in Kritado.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

struct NextUpWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: StickyPreview.nextKind, intent: TaskListIntent.self, provider: TaskListProvider()) { entry in
            VStack(alignment: .leading, spacing: 5) {
                Label("Next up", systemImage: "sun.max").font(.subheadline.weight(.medium))
                    .foregroundStyle(.tint).widgetAccentable()
                if let list = entry.list {
                    Spacer(minLength: 0)
                    previewText(list.firstTitle ?? "No open tasks", .headline).lineLimit(3)
                    Spacer(minLength: 0)
                    previewText(list.title, .caption).foregroundStyle(.secondary).lineLimit(1)
                } else {
                    Text("Allow a list in Kritado, then choose it in Edit Widget.").font(.caption)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .privacySensitive()
            .widgetURL(entry.list.flatMap { URL(string: "kritado-capture://next/" + $0.id + "?row=" + $0.token) })
            .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
        }
        .configurationDisplayName("Next up")
        .description("Open the first task in manual order. Unranked tasks follow, oldest first.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
