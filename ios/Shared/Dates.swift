import Foundation

/// Calendar dates as YYYY-MM-DD text in the phone's time zone. Same rules as lib/dates.ts.
enum Day {
    static let calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = .autoupdatingCurrent
        c.firstWeekday = 1
        return c
    }()

    static func from(_ date: Date) -> String {
        let p = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", p.year!, p.month!, p.day!)
    }

    static func make(_ year: Int, _ month: Int, _ day: Int) -> Date {
        calendar.date(from: DateComponents(year: year, month: month, day: day))!
    }

    static func date(_ day: String) -> Date {
        let p = day.split(separator: "-").compactMap { Int($0) }
        return p.count == 3 ? make(p[0], p[1], p[2]) : .distantPast
    }

    /// The moment a clock time such as 14:30 falls on a day.
    static func date(_ day: String, at time: String) -> Date? {
        let p = time.split(separator: ":").compactMap { Int($0) }
        guard p.count >= 2 else { return nil }
        return calendar.date(bySettingHour: p[0], minute: p[1], second: 0, of: date(day))
    }

    /// "14:30" as the phone's own clock shows it, such as 2:30 PM.
    static func clock(_ time: String) -> String? {
        let p = time.split(separator: ":").compactMap { Int($0) }
        guard p.count >= 2, let date = calendar.date(from: DateComponents(year: 2000, month: 1, day: 1, hour: p[0], minute: p[1])) else { return nil }
        return date.formatted(date: .omitted, time: .shortened)
    }

    static func add(_ n: Int, to day: String) -> String {
        from(calendar.date(byAdding: .day, value: n, to: date(day))!)
    }

    /// Sunday is 1, Saturday is 7.
    static func weekday(_ day: String) -> Int { calendar.component(.weekday, from: date(day)) }
    static func number(_ day: String) -> Int { calendar.component(.day, from: date(day)) }

    /// The first of the month, n months from a day.
    static func month(_ n: Int, from day: String) -> String {
        let p = calendar.dateComponents([.year, .month], from: date(day))
        return from(make(p.year!, p.month! + n, 1))
    }

    /// The Sunday-to-Saturday week that holds a day.
    static func week(of day: String) -> [String] {
        let start = add(1 - weekday(day), to: day)
        return (0..<7).map { add($0, to: start) }
    }

    /// Every day in a day's month.
    static func month(of day: String) -> [String] {
        let first = month(0, from: day)
        let count = calendar.range(of: .day, in: .month, for: date(first))!.count
        return (0..<count).map { add($0, to: first) }
    }

    private static func addMonths(_ n: Int, to day: String, anchor: Int) -> String {
        let first = date(month(n, from: day))
        let last = calendar.range(of: .day, in: .month, for: first)!.count
        let p = calendar.dateComponents([.year, .month], from: first)
        return from(make(p.year!, p.month!, min(anchor, last)))
    }

    /// The next date a repeating task falls on, always after today so missed days don't pile up.
    static func next(after due: String, repeats: String, today: String, anchor: Int?) -> String? {
        guard ["daily", "weekdays", "weekly", "biweekly", "monthly", "yearly"].contains(repeats) else { return nil }
        let anchor = anchor ?? number(due)
        var next = due
        repeat {
            switch repeats {
            case "monthly": next = addMonths(1, to: next, anchor: anchor)
            case "yearly": next = addMonths(12, to: next, anchor: anchor)
            case "weekly": next = add(7, to: next)
            case "biweekly": next = add(14, to: next)
            default: next = add(1, to: next)
            }
        } while next <= today || (repeats == "weekdays" && [1, 7].contains(weekday(next)))
        return next
    }

    /// Days from `start` to `end` that a repeating task will fall on after its current date.
    static func coming(due: String, repeats: String, today: String, anchor: Int?, from start: String, to end: String) -> [String] {
        let anchor = anchor ?? number(due)
        var days: [String] = []
        var next = next(after: due, repeats: repeats, today: today, anchor: anchor)
        while let day = next, day <= end {
            if day >= start { days.append(day) }
            next = Self.next(after: day, repeats: repeats, today: today, anchor: anchor)
        }
        return days
    }

    /// Every day from `start` to `end` that an event falls on. It repeats whether or not anyone checks it off.
    static func event(due: String, repeats: String, anchor: Int?, from start: String, to end: String) -> [String] {
        (due >= start && due <= end ? [due] : []) + coming(due: due, repeats: repeats, today: due, anchor: anchor, from: start, to: end)
    }
}
