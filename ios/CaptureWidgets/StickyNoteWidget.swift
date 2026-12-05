import AppIntents
import SwiftUI
import WidgetKit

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

struct StickyNoteWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: StickyPreview.kind, intent: StickyNoteIntent.self, provider: StickyProvider()) { entry in
            VStack(alignment: .leading, spacing: 5) {
                if let note = entry.note {
                    Text(verbatim: note.day).font(.caption).foregroundStyle(.secondary)
                    if !note.title.isEmpty { Text(verbatim: note.title).font(.headline).lineLimit(2) }
                    Text(verbatim: note.excerpt).font(.body).lineLimit(5)
                } else {
                    Image(systemName: "note.text").foregroundStyle(.tint)
                    Text("Choose a journal entry").font(.headline)
                    Text("Allow an entry in Kritado, then edit this widget.").font(.caption).foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .privacySensitive()
            .widgetURL(entry.note.flatMap { URL(string: "kritado-capture://entry/" + $0.id) })
            .containerBackground(for: .widget) { Color(uiColor: .secondarySystemBackground) }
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

struct JournalTagWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: StickyPreview.tagKind, provider: TagWidgetProvider()) { entry in
            VStack(alignment: .leading, spacing: 5) {
                Text(verbatim: entry.preview?.label ?? "Journal tag").font(.headline).lineLimit(1)
                if let preview = entry.preview {
                    Text(verbatim: preview.lines.isEmpty ? "No matching entries yet." : preview.lines).font(.subheadline)
                } else {
                    Text("Choose a tag in Kritado.").font(.subheadline)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .privacySensitive()
            .widgetURL(URL(string: "kritado-capture://tag"))
            .containerBackground(for: .widget) { Color(uiColor: .secondarySystemBackground) }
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
    func defaultResult() async -> TaskListChoice? {
        let lists = StickyPreview.taskLists()
        return lists.count == 1 ? TaskListChoice(lists[0]) : nil
    }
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
        if let choice = configuration.list {
            return TaskListEntry(list: StickyPreview.taskLists(id: choice.id).first)
        }
        let lists = StickyPreview.taskLists()
        return TaskListEntry(list: lists.count == 1 ? lists[0] : nil)
    }
    func timeline(for configuration: TaskListIntent, in context: Context) async -> Timeline<TaskListEntry> {
        let entry = await snapshot(for: configuration, in: context)
        return Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(3600)))
    }
}

struct TaskListWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: StickyPreview.listKind, intent: TaskListIntent.self, provider: TaskListProvider()) { entry in
            VStack(alignment: .leading, spacing: 4) {
                Label(entry.list?.title ?? "Task list", systemImage: "checklist").font(.headline).lineLimit(1)
                if let list = entry.list {
                    if list.lines.isEmpty {
                        Text("No open tasks").font(.subheadline)
                    } else {
                        let lines = list.lines.split(separator: "\n")
                        ForEach(lines.indices, id: \.self) { index in
                            Text(verbatim: String(lines[index])).font(.subheadline).lineLimit(1)
                        }
                    }
                } else {
                    Text("Allow a list in Kritado, then choose it in Edit Widget.").font(.caption)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .privacySensitive()
            .widgetURL(entry.list.flatMap { URL(string: "kritado-capture://list/" + $0.id) })
            .containerBackground(for: .widget) { Color(uiColor: .secondarySystemBackground) }
        }
        .configurationDisplayName("Task list")
        .description("See open tasks from a list and tap to open it in Kritado.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
