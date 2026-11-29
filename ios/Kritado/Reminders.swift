import UserNotifications

@MainActor
final class Reminders: NSObject, UNUserNotificationCenterDelegate {
    private let center = UNUserNotificationCenter.current()
    private let store: Store
    private var refreshing = false
    private var needsRefresh = false

    init(store: Store) {
        self.store = store
        super.init()
        center.delegate = self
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

    func schedule() {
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
        guard await enabled() else { return }
        let pending = await center.pendingNotificationRequests()
        let owned = pending.filter { $0.identifier.hasPrefix("kritado:") }
        let oldByID = Dictionary(uniqueKeysWithValues: owned.map { ($0.identifier, $0) })
        let capacity = max(0, 64 - (pending.count - owned.count))
        // The last component is the effective delivery time. Quiet hours or
        // vacation can change it while a past-due reminder is still pending.
        let pendingTasks = Set(owned.compactMap { request -> String? in
            let id = request.identifier
            guard id.hasPrefix("kritado:task:"), let last = id.lastIndex(of: ":") else { return nil }
            return String(id[..<last])
        })
        let requests = Array(try desiredRequests(pendingTasks: pendingTasks).prefix(capacity))
        let desired = Set(requests.map(\.identifier))
        center.removePendingNotificationRequests(withIdentifiers: owned.map(\.identifier).filter { !desired.contains($0) })
        for request in requests {
            let old = oldByID[request.identifier]
            if old?.content.title != request.content.title || old?.content.body != request.content.body {
                try await center.add(request)
            }
        }
    }

    private func desiredRequests(pendingTasks: Set<String>) throws -> [UNNotificationRequest] {
        let now = Date()
        let calendar = Calendar.current
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm"
        let records = try store.reminderRecords()
        let settings = records.first { $0["kind"] as? String == "settings" }?["value"] as? [String: Any] ?? [:]
        let hideTitle = settings["reminderPrivacy"] as? Bool == true
        var pauseEnd: Date?
        if let vacation = settings["vacationUntil"] as? String,
           let midnight = formatter.date(from: vacation + "T00:00") {
            pauseEnd = calendar.date(byAdding: .day, value: 1, to: midnight)
        }
        var scheduled: [(Date, UNNotificationRequest)] = []
        func add(id: String, title: String, body: String, at date: Date) {
            guard date > now else { return }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .default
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
            for raw in dates {
                guard raw.count == 16, let date = formatter.date(from: raw), formatter.string(from: date) == raw else { continue }
                let at = quietEnd(after: max(date, pauseEnd ?? date), settings: settings, calendar: calendar)
                let base = "task:\(id):\(raw)"
                guard date > now || pendingTasks.contains("kritado:" + base) else { continue }
                add(id: "\(base):\(Int64(at.timeIntervalSince1970))",
                    title: hideTitle ? "Task reminder" : task["title"] as? String ?? "Task reminder",
                    body: "Kritado reminder", at: max(at, now.addingTimeInterval(1)))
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

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }
}
