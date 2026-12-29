import Foundation
import UserNotifications

/// What to be reminded of. Kept on this phone.
struct ReminderSettings: Codable, Equatable {
    /// Minutes before an event with a time, 0 for when it starts, or nil for no reminder.
    var lead: Int? = 60
    /// A list of tomorrow's events, the evening before.
    var evening = true
    /// When a to-do with a time is due.
    var todos = true

    static let leads = [0, 10, 30, 60, 120]

    static func load() -> ReminderSettings {
        Shared.defaults.data(forKey: "reminders").flatMap { try? JSONDecoder().decode(ReminderSettings.self, from: $0) } ?? ReminderSettings()
    }

    func save() { Shared.defaults.set(try? JSONEncoder().encode(self), forKey: "reminders") }
}

struct Reminder: Equatable {
    var id: String
    /// Year to minute with no time zone, so a 3 PM event stays at 3 PM when the phone travels.
    var at: DateComponents
    var title: String
    var body: String
    /// Which day, and maybe which task, a tap opens. Same as the widgets' links.
    var query: String
}

extension Snapshot {
    /// iOS keeps the 64 soonest and drops the rest. Each refresh tops these up.
    static let reminderLimit = 60
    private static let eveningHour = 20

    /// The next reminders after `now`, soonest first.
    func reminders(_ settings: ReminderSettings, now: Date) -> [Reminder] {
        let today = Day.from(now)
        let end = Day.add(366, to: today)
        var found: [(date: Date, reminder: Reminder)] = []

        func add(_ id: String, _ date: Date?, _ title: String, _ body: String, _ query: String) {
            guard let date, date > now else { return }
            let at = Day.calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
            found.append((date, Reminder(id: id, at: at, title: title, body: body, query: query)))
        }

        var events: [String: [TodoTask]] = [:]
        for t in open {
            guard let due = t.due else { continue }
            // A repeating to-do keeps reminding on its dates, even if an earlier one was never checked off.
            for day in Day.event(due: due, repeats: t.repeat, anchor: t.repeat_day, from: today, to: end) {
                if t.isEvent { events[day, default: []].append(t) }
                guard let time = t.start_time, let start = Day.date(day, at: time) else { continue }
                let clock = Day.clock(time) ?? time
                let query = "day=\(day)&task=\(t.id)"
                // A reminder set on the task itself wins over the settings here.
                guard let lead = t.remind_before ?? (t.isEvent ? settings.lead : (settings.todos ? 0 : Int?.none)),
                      let at = Day.calendar.date(byAdding: .minute, value: -lead, to: start) else { continue }
                if t.isEvent {
                    add("event \(t.id) \(day)", at, t.title, lead == 0 ? "Starting now, \(clock)" : "Starts at \(clock)", query)
                } else {
                    add("todo \(t.id) \(day)", at, t.title, lead == 0 ? "Due now, \(clock)" : "Due at \(clock)", query)
                }
            }
        }

        if settings.evening {
            for (day, list) in events {
                // All-day ones first, like the planner.
                let names = list.sorted { ($0.start_time ?? "", $0.created_at) < ($1.start_time ?? "", $1.created_at) }
                    .map { t in [t.start_time.flatMap(Day.clock), t.title].compactMap { $0 }.joined(separator: " ") }
                let shown = names.count > 4 ? names.prefix(3) + ["and \(names.count - 3) more"] : names[...]
                add("evening \(day)", Day.date(Day.add(-1, to: day), at: "\(Self.eveningHour):00"),
                    names.count == 1 ? "Tomorrow" : "Tomorrow: \(names.count) events", shown.joined(separator: "\n"), "day=\(day)")
            }
        }
        return found.sorted { ($0.date, $0.reminder.id) < ($1.date, $1.reminder.id) }.prefix(Self.reminderLimit).map(\.reminder)
    }
}

/// Hands reminders to iOS, which shows them even when the app is closed or the phone is offline.
enum Reminders {
    private static var center: UNUserNotificationCenter { .current() }

    static func isAllowed() async -> Bool {
        [.authorized, .provisional].contains(await center.notificationSettings().authorizationStatus)
    }

    /// Makes the waiting reminders match the saved tasks. Safe to run at any time, from the app or a widget.
    static func update() async {
        guard let saved = Snapshot.saved(), await isAllowed() else { return }
        // Includes tasks checked off but not yet saved.
        let wanted = Change.waiting().reduce(saved) { $0.applying($1) }.reminders(.load(), now: Date())
        let ids = Set(wanted.map(\.id))
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { !ids.contains($0) }
        center.removePendingNotificationRequests(withIdentifiers: old)
        for r in wanted {
            let content = UNMutableNotificationContent()
            content.title = r.title
            content.body = r.body
            content.sound = .default
            content.userInfo = ["query": r.query]
            // The same id replaces the earlier one, so an edited time or title takes over.
            try? await center.add(UNNotificationRequest(identifier: r.id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: r.at, repeats: false)))
        }
        // Signing out while this ran.
        if case .none = Session.load() { deleteAll() }
    }

    static func deleteAll() {
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }
}
