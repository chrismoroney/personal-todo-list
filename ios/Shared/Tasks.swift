import Foundation

struct TaskLabel: Codable, Hashable {
    var color: String
}

struct TodoTask: Codable, Hashable, Identifiable {
    var id: String
    var title: String
    var due: String?
    /// HH:MM on a 24-hour clock.
    var start_time: String?
    var priority = 0
    var `repeat` = "none"
    var repeat_day: Int?
    var repeat_from: String?
    var completed_at: String?
    var created_at = ""
    var labels: TaskLabel?

    var isDone: Bool { completed_at != nil }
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
    /// What's on each day: open tasks, coming repeats, then finished ones. Same order as the planner.
    func byDay(_ days: [String], today: String) -> [String: [DayItem]] {
        guard let start = days.first, let end = days.last else { return [:] }
        var map: [String: [DayItem]] = [:]
        func put(_ task: TodoTask, _ day: String, later: Bool = false) {
            if day >= start && day <= end { map[day, default: []].append(DayItem(task: task, later: later, day: day)) }
        }
        for t in open { if let due = t.due { put(t, due) } }
        for t in open {
            guard let due = t.due else { continue }
            for d in Day.coming(due: due, repeats: t.repeat, today: today, anchor: t.repeat_day, from: start, to: end) { put(t, d, later: true) }
        }
        for t in done { if let due = t.due { put(t, due) } }
        return map
    }

    /// Overdue tasks, then what's due up to a day. Tasks finished today stay at the end, so a wrong tap can be undone.
    func agenda(through end: String, today: String) -> [DayItem] {
        let left = open.filter { ($0.due ?? "9999") <= end }
        let finished = done.filter { t in
            guard let at = t.completed_at.flatMap(Timestamp.parse), let due = t.due else { return false }
            return due <= end && Day.from(at) == today
        }
        return (left + finished).map { DayItem(task: $0, day: $0.due ?? today) }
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
