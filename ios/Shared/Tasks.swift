import Foundation

struct TaskLabel: Codable, Hashable {
    var color: String
}

struct TodoTask: Codable, Hashable, Identifiable {
    var id: String
    /// "task" is a to-do and "event" is an event. Missing in tasks saved by an older version.
    var kind: String?
    var title: String
    var due: String?
    /// HH:MM on a 24-hour clock.
    var start_time: String?
    /// Minutes before start_time to be reminded, 0 for at the time. Nil goes by the Reminders screen.
    var remind_before: Int?
    var priority = 0
    var `repeat` = "none"
    var repeat_day: Int?
    var repeat_from: String?
    var completed_at: String?
    var created_at = ""
    var labels: TaskLabel?

    var isDone: Bool { completed_at != nil }
    var isEvent: Bool { kind == "event" }
}

/// Everything the widgets need, as last loaded.
struct Snapshot: Codable {
    var open: [TodoTask]
    var done: [TodoTask]
    var savedAt: Date
}

struct DayItem: Identifiable {
    var task: TodoTask
    /// A later date of a repeating task, which can't be checked off yet.
    var later = false
    var day: String
    var id: String { "\(task.id) \(day)" }
}

extension Snapshot {
    /// Events from one day to another, in order. All-day ones come first on their day.
    private func events(from start: String, to end: String) -> [DayItem] {
        open.filter(\.isEvent).flatMap { t in
            Day.event(due: t.due ?? "", repeats: t.repeat, anchor: t.repeat_day, from: start, to: end).map { DayItem(task: t, day: $0) }
        }.sorted { ($0.day, $0.task.start_time ?? "", $0.task.created_at) < ($1.day, $1.task.start_time ?? "", $1.task.created_at) }
    }

    /// What's on each day: events, open to-dos, coming repeats, then finished ones. Same order as the planner.
    func byDay(_ days: [String], today: String) -> [String: [DayItem]] {
        guard let start = days.first, let end = days.last else { return [:] }
        var map: [String: [DayItem]] = [:]
        func put(_ task: TodoTask, _ day: String, later: Bool = false) {
            if day >= start && day <= end { map[day, default: []].append(DayItem(task: task, later: later, day: day)) }
        }
        for item in events(from: start, to: end) { map[item.day, default: []].append(item) }
        let todos = open.filter { !$0.isEvent }
        for t in todos { if let due = t.due { put(t, due) } }
        for t in todos {
            guard let due = t.due else { continue }
            for d in Day.coming(due: due, repeats: t.repeat, today: today, anchor: t.repeat_day, from: start, to: end) { put(t, d, later: true) }
        }
        for t in done { if let due = t.due { put(t, due) } }
        return map
    }

    /// Overdue to-dos, then each day's events and to-dos up to a day. Tasks finished today stay at the end, so a wrong tap can be undone.
    func agenda(through end: String, today: String) -> [DayItem] {
        let left = open.filter { !$0.isEvent && ($0.due ?? "9999") <= end }.map { DayItem(task: $0, day: $0.due ?? today) }
        let ahead = events(from: today, to: end)
        let days = Set((left + ahead).map(\.day)).sorted()
        let planned = days.flatMap { day in ahead.filter { $0.day == day } + left.filter { $0.day == day } }
        let finished = done.filter { t in
            guard let at = t.completed_at.flatMap(Timestamp.parse), let due = t.due else { return false }
            return due <= end && Day.from(at) == today
        }
        return planned + finished.map { DayItem(task: $0, day: $0.due ?? today) }
    }
}

enum Timestamp {
    static func string(_ date: Date) -> String { date.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }

    /// The database sends anywhere from zero to six decimal places, so drop them.
    static func parse(_ text: String) -> Date? {
        let plain = text.replacingOccurrences(of: #"\.\d+"#, with: "", options: .regularExpression)
        return ISO8601DateFormatter().date(from: plain)
    }
}
