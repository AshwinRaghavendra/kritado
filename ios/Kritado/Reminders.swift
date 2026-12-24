import CryptoKit
import UserNotifications

// Keep notification titles and task IDs out of the device-local delivery cache.
private func deliveryKey(_ key: String) -> String {
    Data(SHA256.hash(data: Data(key.utf8))).base64EncodedString()
}

private extension Workspace {
    func deliveryHistory(previous: [String: Date]?, observed: [String: Date], replacing: Bool) -> [String: Date] {
        let url = URL.cachesDirectory.appending(path: "kritado-delivered.json")
        let saved = previous ?? (try? JSONDecoder().decode([String: Date].self, from: Data(contentsOf: url))) ?? [:]
        let cutoff = Date().addingTimeInterval(-86400)
        var recent = replacing ? [:] : saved.merging(observed, uniquingKeysWith: max).filter { $0.value > cutoff }
        if recent.count > 512 {
            recent = Dictionary(uniqueKeysWithValues: recent.sorted { $0.value > $1.value }.prefix(512).map { ($0.key, $0.value) })
        }
        if replacing || recent != saved {
            if recent.isEmpty {
                try? FileManager.default.removeItem(at: url)
            } else {
                try? JSONEncoder().encode(recent).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
        }
        return recent
    }
}

@MainActor
final class Reminders: NSObject {
    private let center = UNUserNotificationCenter.current()
    private let workspace: Workspace
    private var refreshing = false
    private var needsRefresh = false
    private var recentlyDelivered: [String: Date]?
    private var replacingWorkspace = false

    init(workspace: Workspace) {
        self.workspace = workspace
        super.init()
    }

    func authorize() async throws -> [String: String] {
        if await center.notificationSettings().authorizationStatus == .notDetermined {
            _ = try await center.requestAuthorization(options: [.alert, .sound, .badge])
        }
        let settings = await center.notificationSettings()
        schedule()
        switch settings.authorizationStatus {
        case .notDetermined:
            return ["status": "pending", "message": "Allow notifications when iOS asks."]
        case .denied:
            return ["status": "disabled", "message": "Allow notifications for Kritado in iOS Settings."]
        default:
            if settings.authorizationStatus == .provisional || settings.scheduledDeliverySetting == .enabled {
                return ["status": "delayed", "message": "Alerts may arrive quietly or later. Choose immediate delivery for Kritado in iOS Settings."]
            }
            if settings.alertSetting == .disabled || settings.lockScreenSetting == .disabled {
                return ["status": "disabled", "message": "Enable alerts and Lock Screen for Kritado in iOS notification settings."]
            }
            return ["status": "enabled", "message": "iOS notifications are enabled."]
        }
    }

    private func enabled() async -> Bool {
        let status = await center.notificationSettings().authorizationStatus
        return status == .authorized || status == .provisional || status == .ephemeral
    }

    func schedule(replacing: Bool = false) {
        if replacing {
            replacingWorkspace = true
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

    private func reminderTimes(_ task: [String: Any]) -> Set<String> {
        Set([task["reminder"] as? String ?? ""] + (task["extraReminders"] as? [String] ?? []))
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
        var active = [String: [String: Any]]()
        for row in records where row["kind"] as? String == "task" {
            guard let task = row["value"] as? [String: Any], let id = task["id"] as? String else { continue }
            active[id] = task
        }
        let obsolete = delivered.compactMap { alert -> String? in
            let request = alert.request
            guard request.identifier.hasPrefix("kritado:task:") else { return nil }
            guard let id = request.content.userInfo["taskID"] as? String, let task = active[id], let key = taskKey(request),
                  reminderTimes(task).contains(where: { key == "kritado:task:\(id):\($0)" }) else { return request.identifier }
            let title = hideTitle ? "Task reminder" : task["title"] as? String ?? "Task reminder"
            return title == request.content.title ? nil : request.identifier
        }
        // Remember only confirmed deliveries, even after a title is withdrawn
        // or Notification Center is cleared and the app restarts.
        var observed = [String: Date]()
        for alert in delivered {
            if let key = taskKey(alert.request) { observed[deliveryKey(key)] = alert.date }
        }
        center.removeDeliveredNotifications(withIdentifiers: obsolete)
        let replacing = replacingWorkspace
        replacingWorkspace = false
        let recent = await workspace.deliveryHistory(previous: recentlyDelivered, observed: observed, replacing: replacing)
        recentlyDelivered = recent
        guard !needsRefresh else { return }
        guard await enabled() else {
            center.removeAllPendingNotificationRequests()
            return
        }
        let pending = await center.pendingNotificationRequests()
        let owned = pending.filter { $0.identifier.hasPrefix("kritado:") }
        let oldByID = Dictionary(uniqueKeysWithValues: owned.map { ($0.identifier, $0) })
        let capacity = max(0, 64 - (pending.count - owned.count))
        let pendingTasks = Set(owned.compactMap(taskKey))
        let deliveredTasks = Set(recent.keys)
        let requests = Array(desiredRequests(records: records, settings: settings, pendingTasks: pendingTasks, deliveredTasks: deliveredTasks).prefix(capacity))
        let unchanged = Set(requests.compactMap { request -> String? in
            let old = oldByID[request.identifier]
            guard old?.content.title == request.content.title, old?.content.body == request.content.body,
                old?.content.userInfo["taskID"] as? String == request.content.userInfo["taskID"] as? String else { return nil }
            return request.identifier
        })
        // Withdraw obsolete titles before any replacement can fail.
        center.removePendingNotificationRequests(withIdentifiers: owned.map(\.identifier).filter { !unchanged.contains($0) })
        for request in requests where !unchanged.contains(request.identifier) {
            if needsRefresh { return }
            do { try await center.add(request) }
            catch { NSLog("Kritado could not queue a local notification.") }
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
            // Reserve a slot for the running timer before applying the notification limit.
            // Only the sort key changes. The trigger still uses the timer's actual end.
            let order = taskID == nil ? Date.distantPast : date
            scheduled.append((order, UNNotificationRequest(identifier: "kritado:" + id, content: content, trigger: trigger)))
        }
        if let focus = settings["focus"] as? [String: Any], let until = focus["until"] as? Double, let stamp = Int64(exactly: until) {
            add(id: "focus:\(stamp)", title: focus["mode"] as? String == "break" ? "Break complete" : "Focus session complete",
                body: "Kritado", at: Date(timeIntervalSince1970: until / 1000))
        }
        for row in records where row["kind"] as? String == "task" {
            guard let task = row["value"] as? [String: Any], let id = task["id"] as? String else { continue }
            let imported = task["calendarAlarms"] as? [[String: Any]] ?? []
            for raw in reminderTimes(task) {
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
                guard (at > now && recent) || pendingTasks.contains(key) else { continue }
                if !deliveredTasks.isEmpty && deliveredTasks.contains(deliveryKey(key)) { continue }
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
        // On fall-back days the first occurrence can be earlier than the
        // imported alarm. Search forward from its actual instant.
        let parts = DateComponents(hour: end / 60, minute: end % 60, second: 0)
        return calendar.nextDate(after: date, matching: parts, matchingPolicy: .nextTime) ?? date
    }

}
