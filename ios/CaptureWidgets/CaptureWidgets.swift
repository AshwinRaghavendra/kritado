import SwiftUI
import WidgetKit

private struct CaptureEntry: TimelineEntry {
    let date = Date()
}

private struct CaptureProvider: TimelineProvider {
    func placeholder(in context: Context) -> CaptureEntry { CaptureEntry() }
    func getSnapshot(in context: Context, completion: @escaping (CaptureEntry) -> Void) {
        completion(CaptureEntry())
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<CaptureEntry>) -> Void) {
        completion(Timeline(entries: [CaptureEntry()], policy: .never))
    }
}

private struct CaptureLabel: View {
    @Environment(\.widgetFamily) private var family
    @ScaledMetric(relativeTo: .headline) private var accessoryIconSize: CGFloat = 18
    @ScaledMetric(relativeTo: .title) private var homeIconSize: CGFloat = 28
    let title: String
    let symbol: String

    var body: some View {
        if family == .accessoryRectangular {
            Label {
                Text(title)
            } icon: {
                Image(decorative: symbol).resizable().scaledToFit()
                    .frame(width: accessoryIconSize, height: accessoryIconSize)
            }.font(.headline)
        } else {
            VStack(alignment: .leading) {
                Image(decorative: symbol).resizable().scaledToFit()
                    .frame(width: homeIconSize, height: homeIconSize).foregroundStyle(.tint)
                Spacer()
                Text(title).font(.headline)
            }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }
}

private func captureConfiguration(_ kind: String, title: String, symbol: String, action: String,
                                  description: String) -> some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: CaptureProvider()) { _ in
        CaptureLabel(title: title, symbol: symbol)
            .tint(Color(red: 0, green: 0.37, blue: 0.72))
            .widgetURL(URL(string: "kritado-capture://" + action))
            .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
    }
    .configurationDisplayName(title)
    .description(description)
    .supportedFamilies([.systemSmall, .accessoryRectangular])
}

private struct QuickCaptureWidget: Widget {
    private func shortcut(_ title: LocalizedStringKey, icon: String, action: String) -> some View {
        Link(destination: URL(string: "kritado-capture://" + action)!) {
            VStack(spacing: 10) {
                Image(decorative: icon).resizable().scaledToFit()
                    .frame(width: 24, height: 24).foregroundStyle(.tint).widgetAccentable()
                Text(title).font(.headline).lineLimit(2).multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
        }
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "KritadoQuickCapture", provider: CaptureProvider()) { _ in
            HStack(spacing: 0) {
                shortcut("Add task", icon: "plus", action: "task")
                Divider().padding(.vertical, 12)
                shortcut("Write entry", icon: "square-pen", action: "journal")
            }
            .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
        }
        .configurationDisplayName("Quick capture")
        .description("Start a task or a journal entry without sharing any content.")
        .supportedFamilies([.systemMedium])
    }
}

private struct AddTaskWidget: Widget {
    var body: some WidgetConfiguration {
        captureConfiguration("KritadoAddTask", title: "Add task", symbol: "plus", action: "task",
                             description: "Open a new task in Kritado.")
    }
}

private struct WriteJournalWidget: Widget {
    var body: some WidgetConfiguration {
        captureConfiguration("KritadoWriteJournal", title: "Write journal", symbol: "square-pen", action: "journal",
                             description: "Start a journal entry for today.")
    }
}

private struct CaptureActions: WidgetBundle {
    var body: some Widget {
        AddTaskWidget()
        WriteJournalWidget()
        QuickCaptureWidget()
    }
}

@main
struct CaptureWidgets: WidgetBundle {
    var body: some Widget {
        CaptureActions().body
        TaskListWidget()
        NextUpWidget()
        StickyNoteWidget()
        JournalTagWidget()
    }
}
