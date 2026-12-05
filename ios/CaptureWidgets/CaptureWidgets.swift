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

@main
struct CaptureWidgets: WidgetBundle {
    var body: some Widget {
        AddTaskWidget()
        TaskListWidget()
        WriteJournalWidget()
        StickyNoteWidget()
        JournalTagWidget()
    }
}
