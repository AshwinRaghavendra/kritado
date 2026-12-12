import UserNotifications

@MainActor
final class Reminders: NSObject {
    private let center = UNUserNotificationCenter.current()
    private let workspace: Workspace
    private var refreshing = false
    private var needsRefresh = false
    private var recentlyDelivered: [String: Date] = [:]

    init(workspace: Workspace) {
        self.workspace = workspace
        super.init()
    }

    func authorize() async throws -> String {
        if await center.notificationSettings().authorizationStatus == .notDetermined {
            _ = try await center.requestAuthorization(options: [.alert, .sound, .badge])
        }
        let enabled = await enabled()
        schedule()
        return enabled ? "iOS notifications are enabled." : "Allow notifications for Kritado in iOS Settings."
    }

    private func enabled() async -> Bool {
        let status = await center.notificationSettings().authorizationStatus
        return status == .authorized || status == .provisional || status == .ephemeral
    }

    func schedule(replacing: Bool = false) {
        if replacing {
            recentlyDelivered.removeAll()
            center.removeAllPendingNotificationRequests()
            center.removeAllDeliveredNotifications()
        }
        needsRefresh = true
        guard !refreshing else { return }
        refreshing = true
        Task {
            while needsRefresh {
                needsRefresh = false
                do { try await refresh() }
                catch { NSLog("Kritado could not refresh local notifications.") }
            }
            refreshing = false
        }
    }

    private func refresh() async throws {
        // Quiet hours and vacation can change the last component of an ID
        // without changing which reminder it represents.
        func taskKey(_ request: UNNotificationRequest) -> String? {
            let id = request.identifier
            guard id.hasPrefix("kritado:task:"), let last = id.lastIndex(of: ":") else { return nil }
            return String(id[..<last])
        }
        let delivered = await center.deliveredNotifications()
        let records = try await workspace.perform { try $0.reminderRecords() }
        guard !needsRefresh else { return }
        let settings = records.first { $0["kind"] as? String == "settings" }?["value"] as? [String: Any] ?? [:]
        let hideTitle = settings["reminderPrivacy"] as? Bool == true
        var active = [String: String]()
        for row in records where row["kind"] as? String == "task" {
            guard let task = row["value"] as? [String: Any], let id = task["id"] as? String else { continue }
            active[id] = hideTitle ? "Task reminder" : task["title"] as? String ?? "Task reminder"
        }
        let obsolete = delivered.compactMap { alert -> String? in
            let request = alert.request
            guard request.identifier.hasPrefix("kritado:task:") else { return nil }
            guard let id = request.content.userInfo["taskID"] as? String, active[id] == request.content.title else { return request.identifier }
            return nil
        }
        // Revoking a visible title must not turn a delivered reminder into a
        // new alert when the quiet-hours setting changes during this session.
        let cutoff = Date().addingTimeInterval(-86400)
        recentlyDelivered = recentlyDelivered.filter { $0.value > cutoff }
        for alert in delivered where alert.date > cutoff {
            if let key = taskKey(alert.request) { recentlyDelivered[key] = alert.date }
        }
        center.removeDeliveredNotifications(withIdentifiers: obsolete)
        guard await enabled() else {
            center.removeAllPendingNotificationRequests()
            return
        }
        let pending = await center.pendingNotificationRequests()
        let owned = pending.filter { $0.identifier.hasPrefix("kritado:") }
        let oldByID = Dictionary(uniqueKeysWithValues: owned.map { ($0.identifier, $0) })
        let capacity = max(0, 64 - (pending.count - owned.count))
        let pendingTasks = Set(owned.compactMap(taskKey))
        let deliveredTasks = Set(recentlyDelivered.keys)
        let requests = Array(desiredRequests(records: records, settings: settings, pendingTasks: pendingTasks, deliveredTasks: deliveredTasks).prefix(capacity))
        let desired = Set(requests.map(\.identifier))
        center.removePendingNotificationRequests(withIdentifiers: owned.map(\.identifier).filter { !desired.contains($0) })
        for request in requests {
            if needsRefresh { return }
            let old = oldByID[request.identifier]
            if old?.content.title != request.content.title || old?.content.body != request.content.body ||
                old?.content.userInfo["taskID"] as? String != request.content.userInfo["taskID"] as? String {
                try await center.add(request)
            }
        }
    }

    private func desiredRequests(records: [[String: Any]], settings: [String: Any], pendingTasks: Set<String>, deliveredTasks: Set<String>) -> [UNNotificationRequest] {
        let now = Date()
        let calendar = Calendar.current
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm"
        let hideTitle = settings["reminderPrivacy"] as? Bool == true
        var pauseEnd: Date?
        if let vacation = settings["vacationUntil"] as? String,
           let midnight = formatter.date(from: vacation + "T00:00") {
            pauseEnd = calendar.date(byAdding: .day, value: 1, to: midnight)
        }
        var scheduled: [(Date, UNNotificationRequest)] = []
        func add(id: String, title: String, body: String, at date: Date, taskID: String? = nil) {
            guard date > now else { return }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .default
            if let taskID { content.userInfo = ["taskID": taskID] }
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, date.timeIntervalSinceNow), repeats: false)
            scheduled.append((date, UNNotificationRequest(identifier: "kritado:" + id, content: content, trigger: trigger)))
        }
        if let focus = settings["focus"] as? [String: Any], let until = focus["until"] as? Double, let stamp = Int64(exactly: until) {
            add(id: "focus:\(stamp)", title: focus["mode"] as? String == "break" ? "Break complete" : "Focus session complete",
                body: "Kritado", at: Date(timeIntervalSince1970: until / 1000))
        }
        for row in records where row["kind"] as? String == "task" {
            guard let task = row["value"] as? [String: Any], let id = task["id"] as? String else { continue }
            let dates = Set([task["reminder"] as? String ?? ""] + (task["extraReminders"] as? [String] ?? []))
            let imported = task["calendarAlarms"] as? [[String: Any]] ?? []
            for raw in dates {
                guard raw.count == 16 else { continue }
                let date: Date
                if let stamp = imported.first(where: { $0["local"] as? String == raw })?["instant"] as? NSNumber {
                    date = Date(timeIntervalSince1970: stamp.doubleValue / 1000)
                } else {
                    guard let local = formatter.date(from: raw), formatter.string(from: local) == raw else { continue }
                    date = local
                }
                let at = quietEnd(after: max(date, pauseEnd ?? date), settings: settings, calendar: calendar)
                let base = "task:\(id):\(raw)"
                let key = "kritado:" + base
                // A first sync can deliver an alarm during the quiet interval.
                // Pausing notifications must not resurrect older reminders.
                let recent = date > now.addingTimeInterval(-86400)
                guard !deliveredTasks.contains(key), (at > now && recent) || pendingTasks.contains(key) else { continue }
                add(id: "\(base):\(Int64(at.timeIntervalSince1970))",
                    title: hideTitle ? "Task reminder" : task["title"] as? String ?? "Task reminder",
                    body: "Kritado reminder", at: max(at, now.addingTimeInterval(1)), taskID: id)
            }
        }
        return scheduled.sorted { $0.0 == $1.0 ? $0.1.identifier < $1.1.identifier : $0.0 < $1.0 }.map(\.1)
    }

    private func quietEnd(after date: Date, settings: [String: Any], calendar: Calendar) -> Date {
        func minutes(_ string: String?) -> Int? {
            let parts = string?.split(separator: ":").compactMap { Int($0) } ?? []
            guard parts.count == 2, (0...23).contains(parts[0]), (0...59).contains(parts[1]) else { return nil }
            return parts[0] * 60 + parts[1]
        }
        guard let start = minutes(settings["quietStart"] as? String),
              let end = minutes(settings["quietEnd"] as? String), start != end else { return date }
        let current = calendar.component(.hour, from: date) * 60 + calendar.component(.minute, from: date)
        let overnight = start > end
        guard overnight ? current >= start || current < end : current >= start && current < end else { return date }
        let day = overnight && current >= start ? calendar.date(byAdding: .day, value: 1, to: date) ?? date : date
        return calendar.date(bySettingHour: end / 60, minute: end % 60, second: 0, of: day) ?? date
    }

}
