import SwiftUI
import WidgetKit

extension Color {
    init(hex: String) {
        let n = UInt32(hex.dropFirst(), radix: 16) ?? 0x75706a
        self.init(red: Double(n >> 16 & 255) / 255, green: Double(n >> 8 & 255) / 255, blue: Double(n & 255) / 255)
    }

    static func pair(_ light: String, _ dark: String) -> Color {
        Color(UIColor { UIColor(Color(hex: $0.userInterfaceStyle == .dark ? dark : light)) })
    }

    static let paper = pair("#ffffff", "#171010")
    static let ink = pair("#1f1211", "#f6eae8")
    static let soft = pair("#6b5856", "#bba7a4")
    static let brand = pair("#d01c0c", "#ff6a55")
    static let onBrand = pair("#ffffff", "#1f1211")
    static let late = pair("#bf2f14", "#ff8f73")
}

func words(_ day: String, _ style: Date.FormatStyle) -> String { Day.date(day).formatted(style) }

/// Links open the app, which passes them on to the planner.
func link(_ query: String) -> URL { URL(string: "todo-planner://open?" + query)! }

struct Dot: View {
    var task: TodoTask
    var size: CGFloat
    /// Replaces the label's color.
    var color: Color?
    /// Events are bars and to-dos are circles, like in the planner.
    var body: some View {
        RoundedRectangle(cornerRadius: task.isEvent ? size / 4 : size / 2)
            .fill(color ?? task.labels.map { Color(hex: $0.color) } ?? .soft).frame(width: task.isEvent ? size * 1.8 : size, height: size)
    }
}

struct CheckStyle: ToggleStyle {
    var color: Color
    func makeBody(configuration: Configuration) -> some View {
        Image(systemName: configuration.isOn ? "checkmark.circle.fill" : "circle")
            .font(.system(size: 16)).foregroundStyle(color).frame(width: 24, height: 22, alignment: .leading).contentShape(.rect)
    }
}

struct TaskRow: View {
    var item: DayItem
    var today: String
    /// Shows the date, unless it's today.
    var showDay: Bool
    var unsaved = false
    var height: CGFloat = 22

    var body: some View {
        let t = item.task
        // With room to spare, the time and date go under a larger title.
        let roomy = height >= 32
        let time = t.start_time.flatMap(Day.clock)
        let date = showDay && item.day != today ? words(item.day, .dateTime.month(.abbreviated).day()) : nil
        let details = [date, time].compactMap { $0 }.joined(separator: ", ")
        let past = t.isEvent && item.day < today
        let late = !t.isEvent && !t.isDone && item.day < today
        HStack(spacing: 2) {
            if t.isEvent {
                RoundedRectangle(cornerRadius: 2).fill(t.labels.map { Color(hex: $0.color) } ?? .soft).opacity(past ? 0.5 : 1)
                    .frame(width: 4, height: roomy ? height - 8 : 16).padding(.leading, 6).frame(width: 24, alignment: .leading).accessibilityLabel("Event")
            } else if item.later {
                Image(systemName: "arrow.clockwise").font(.system(size: 11)).foregroundStyle(Color.soft)
                    .frame(width: 24, height: 22, alignment: .leading).accessibilityLabel("Coming repeat")
            } else {
                Toggle(isOn: t.isDone, intent: SetDone(id: t.id, done: !t.isDone)) { Text("Done: \(t.title)") }
                    .toggleStyle(CheckStyle(color: t.labels.map { Color(hex: $0.color) } ?? .soft))
            }
            Link(destination: link("day=\(t.isEvent ? item.day : t.due ?? today)&task=\(t.id)")) {
                HStack(spacing: 4) {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(t.title).font(.system(size: roomy ? 14 : 13)).strikethrough(t.isDone).italic(item.later)
                            .foregroundStyle(late ? Color.late : t.isDone || item.later || past ? .soft : .ink)
                            .lineLimit(height >= 50 || (roomy && details.isEmpty) ? 2 : 1).multilineTextAlignment(.leading)
                        if roomy && !details.isEmpty {
                            Text(details).font(.system(size: 11)).foregroundStyle(late ? Color.late : .soft).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                    if unsaved {
                        Image(systemName: "icloud.slash").font(.system(size: 11)).foregroundStyle(Color.soft).accessibilityLabel("Not saved yet")
                    }
                    if !roomy, let time {
                        Text(time).font(.system(size: 11)).foregroundStyle(late ? Color.late : .soft).lineLimit(1).layoutPriority(1)
                    }
                    if !roomy, let date {
                        Text(date).font(.system(size: 11)).foregroundStyle(late ? Color.late : .soft).lineLimit(1).layoutPriority(1)
                    }
                }.contentShape(.rect)
            }
        }.frame(height: height)
    }
}

/// As many tasks as fit. A short list gets taller rows. If there are more than fit, the last line has arrows to page through them.
struct TaskList: View {
    var items: [DayItem]
    var entry: Entry
    var slot: String
    var showDay: Bool
    var empty: String
    /// Narrow lists need taller rows, for titles that wrap.
    var tallest: CGFloat = 40

    var body: some View {
        GeometryReader { box in
            let room = max(1, Int(box.size.height / 22))
            let paged = items.count > room && room > 1
            let size = paged ? room - 1 : room
            let height = paged ? (box.size.height - 22) / CGFloat(size) : min(tallest, max(22, box.size.height / CGFloat(max(1, items.count))))
            let place = Place.load(slot, today: entry.today)
            // The list may have become shorter since the last tap.
            let last = paged ? (items.count - 1) / size : 0
            let page = min(place.page, last)
            let from = page * size
            VStack(alignment: .leading, spacing: 0) {
                if items.isEmpty { Text(empty).font(.system(size: 13)).foregroundStyle(Color.soft).padding(.top, 3) }
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(items.dropFirst(from).prefix(size)) {
                        TaskRow(item: $0, today: entry.today, showDay: showDay, unsaved: entry.unsaved.contains($0.task.id), height: height)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: paged ? CGFloat(size) * height : nil, alignment: .topLeading)
                .id(page).transition(.push(from: place.back ? .top : .bottom))
                if paged {
                    HStack(spacing: 0) {
                        Text("\(from + 1)–\(min(from + size, items.count)) of \(items.count)").font(.system(size: 11)).foregroundStyle(Color.soft)
                            .lineLimit(1).minimumScaleFactor(0.7)
                        Spacer(minLength: 0)
                        arrow("chevron.up", "Previous tasks", page - 1, on: page > 0)
                        arrow("chevron.down", "More tasks", page + 1, on: page < last)
                    }.frame(height: 22).background(Color.paper)
                }
            }.clipped()
        }
    }
}

extension TaskList {
    private func arrow(_ icon: String, _ label: String, _ page: Int, on: Bool) -> some View {
        Button(intent: ShowPage(slot: slot, page: page)) { ArrowIcon(name: icon).opacity(on ? 1 : 0.25) }
            .buttonStyle(.plain).disabled(!on).accessibilityLabel(label)
    }
}

/// Taller to tap than the line it sits on.
struct ArrowIcon: View {
    var name: String
    var width: CGFloat = 38
    var body: some View {
        Image(systemName: name).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.ink)
            .frame(width: width, height: 32).contentShape(.rect).padding(.vertical, -5)
    }
}

/// Downloads the tasks again. Says when they're from if that's a while ago.
struct RefreshButton: View {
    var entry: Entry
    var short = false
    var body: some View {
        Button(intent: Refresh()) {
            HStack(spacing: 4) {
                if let at = entry.oldSince {
                    let time = at.formatted(Day.from(at) == entry.today ? .dateTime.hour().minute() : .dateTime.month(.abbreviated).day())
                    Text(short ? time : "Updated \(time)").font(.system(size: 11, weight: .regular)).minimumScaleFactor(0.7)
                }
                Image(systemName: "arrow.clockwise").font(.system(size: 12, weight: .semibold))
            }
            .foregroundStyle(Color.soft).frame(minWidth: 26, minHeight: 32, alignment: .trailing).contentShape(.rect).padding(.vertical, -5)
        }.buttonStyle(.plain).accessibilityLabel(entry.oldSince == nil ? "Refresh" : "Refresh. Not up to date")
    }
}

/// Goes from a tapped day back to the whole week or month.
struct ShowAllButton: View {
    var slot: String
    var anchor: String
    var period: String
    var short = false
    var body: some View {
        Button(intent: ShowPeriod(slot: slot, anchor: anchor)) {
            HStack(spacing: 3) {
                Image(systemName: "xmark").font(.system(size: 9, weight: .bold))
                Text(short ? "All" : "Show all").font(.system(size: 12, weight: .semibold))
            }
            .foregroundStyle(Color.ink).fixedSize().padding(.horizontal, 8).frame(height: 22)
            .background(Color.soft.opacity(0.2), in: .capsule)
            // Taller to tap than it looks.
            .padding(.vertical, 5).contentShape(.rect).padding(.vertical, -5)
        }.buttonStyle(.plain).accessibilityLabel("Show the whole \(period)")
    }
}

struct Header<Buttons: View>: View {
    var title: String
    var count: Int?
    @ViewBuilder var buttons: Buttons

    var body: some View {
        HStack(spacing: 6) {
            Text(title).foregroundStyle(Color.brand).widgetAccentable().minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            if let count { Text("\(count)").foregroundStyle(Color.ink).accessibilityLabel("\(count) left") }
            buttons
        }.font(.system(size: 15, weight: .bold)).lineLimit(1).frame(height: 22)
    }
}

struct DayView: View {
    var entry: Entry
    var snapshot: Snapshot
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let items = snapshot.agenda(through: entry.today, today: entry.today)
        VStack(alignment: .leading, spacing: 4) {
            Header(title: "Today", count: items.filter { !$0.task.isDone }.count) {
                RefreshButton(entry: entry, short: family == .systemSmall)
            }
            TaskList(items: items, entry: entry, slot: "day.\(family)", showDay: family != .systemSmall, empty: "Nothing planned today.")
        }
    }
}

struct DayCell: View {
    var day: String
    var items: [DayItem]
    var today: String
    var selected: Bool
    var slot: String
    var letter = false
    var font: CGFloat
    var dot: CGFloat = 3.5
    @Environment(\.widgetRenderingMode) private var mode

    var body: some View {
        let isToday = day == today
        let filled = isToday && mode == .fullColor
        let late = day < today && items.contains { !$0.task.isEvent && !$0.task.isDone }
        Button(intent: SelectDay(slot: slot, day: day)) {
            VStack(spacing: 1) {
                if letter { Text(words(day, .dateTime.weekday(.narrow))).font(.system(size: 11)).foregroundStyle(filled ? Color.onBrand : .soft) }
                Text("\(Day.number(day))").font(.system(size: font, weight: isToday || selected ? .bold : .regular))
                    .foregroundStyle(filled ? Color.onBrand : late ? .late : day < today ? .soft : .ink)
                HStack(spacing: 1.5) {
                    ForEach(items.prefix(3)) { item in
                        if filled { Dot(task: item.task, size: dot, color: .onBrand) }
                        else { Dot(task: item.task, size: dot).opacity(item.later || item.task.isDone ? 0.5 : 1) }
                    }
                }.frame(height: dot + 0.5)
            }
            .minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background { if isToday { RoundedRectangle(cornerRadius: 6).fill(filled ? Color.brand : .primary.opacity(0.2)) } }
            .overlay { if selected { RoundedRectangle(cornerRadius: 6).inset(by: isToday ? 1.5 : 0.75).stroke(filled ? Color.onBrand : .ink, lineWidth: 1.5) } }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(words(day, .dateTime.weekday(.wide).month(.wide).day())), \(items.count) planned")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// The week and month widgets.
struct CalendarView: View {
    enum Mode: String { case week, month }
    var mode: Mode
    var entry: Entry
    var snapshot: Snapshot
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let today = entry.today
        let slot = "\(mode.rawValue).\(family == .systemMedium ? "medium" : "large")"
        let place = Place.load(slot, today: today)
        let days = mode == .week ? Day.week(of: place.anchor) : Day.month(of: place.anchor)
        let map = snapshot.byDay(days, today: today)
        let current = days.contains(today)
        // Without a tapped day, list what's left in the current period, overdue included. Other periods list everything on them.
        let all = current ? snapshot.agenda(through: days.last!, today: today) : days.flatMap { map[$0] ?? [] }
        let items = place.selected.map { map[$0] ?? [] } ?? all
        let narrow = mode == .month && family == .systemMedium
        let list = TaskList(items: items, entry: entry, slot: slot, showDay: place.selected == nil,
                            empty: current && place.selected == nil ? "Nothing left." : "Nothing planned.", tallest: narrow ? 56 : 40)
        let step = { (n: Int) in mode == .week ? Day.add(7 * n, to: place.anchor) : Day.month(n, from: place.anchor) }
        let slide = AnyTransition.push(from: place.back ? .leading : .trailing)
        let showAll = ShowAllButton(slot: slot, anchor: place.anchor, period: mode.rawValue, short: narrow)
        let header = Header(title: title(days), count: nil) {
            if mode == .week && family == .systemMedium && place.selected != nil { showAll }
            if !narrow { RefreshButton(entry: entry, short: true) }
            if !current { arrow("arrow.uturn.backward", "Today", slot, "") }
            arrow("chevron.left", "Previous \(mode.rawValue)", slot, step(-1))
            arrow("chevron.right", "Next \(mode.rawValue)", slot, step(1))
        }
        let cell = { (day: String, letter: Bool, font: CGFloat, dot: CGFloat) in
            DayCell(day: day, items: map[day] ?? [], today: today, selected: place.selected == day, slot: slot, letter: letter, font: font, dot: dot)
        }
        // Says what the list is showing, and leads back from a tapped day.
        let heading = HStack(spacing: 4) {
            Text(place.selected.map { words($0, narrow ? .dateTime.month(.abbreviated).day() : .dateTime.weekday(.wide).month(.abbreviated).day()) }
                 ?? (current ? (narrow ? "What's left" : "Left this \(mode.rawValue)") : "Whole \(mode.rawValue)"))
                .font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.ink).lineLimit(1).minimumScaleFactor(0.8)
            Spacer(minLength: 0)
            if place.selected != nil { showAll } else if narrow { RefreshButton(entry: entry, short: true) }
        }.frame(height: 22)

        if family == .systemMedium && mode == .week {
            VStack(alignment: .leading, spacing: 4) {
                header
                HStack(spacing: 2) { ForEach(days, id: \.self) { cell($0, true, 15, 3.5) } }.frame(height: 42).id(days[0]).transition(slide)
                list
            }
        } else if family == .systemMedium {
            HStack(alignment: .top, spacing: 12) {
                VStack(spacing: 1) { header; grid(days) { cell($0, false, 11, 3.5) }.id(days[0]).transition(slide) }.frame(width: 168).clipped()
                VStack(alignment: .leading, spacing: 2) { heading; list }
            }
        } else {
            GeometryReader { box in
                let free = box.size.height - 2 * 22 - 3 * 4
                // Room for the longest list any day or the whole period needs, so the calendar stays put when a day is tapped.
                let rows = max(3, all.count, days.map { map[$0]?.count ?? 0 }.max() ?? 0)
                let spare = free - CGFloat(rows) * 28
                let height = mode == .week ? min(64, max(42, spare)) : max(min(180, free * 0.65), spare)
                let row = mode == .week ? height - 14 : (height - 11) / CGFloat((Day.weekday(days[0]) + days.count + 5) / 7)
                let font = min(18, max(14, row * 0.42))
                let dot: CGFloat = row > 34 ? 5 : 3.5
                VStack(alignment: .leading, spacing: 4) {
                    header
                    Group {
                        if mode == .week { HStack(spacing: 2) { ForEach(days, id: \.self) { cell($0, true, font, dot) } } }
                        else { grid(days) { cell($0, false, font, dot) } }
                    }.frame(height: height).id(days[0]).transition(slide)
                    heading
                    list
                }
            }
        }
    }

    private func title(_ days: [String]) -> String {
        if mode == .month { return words(days[0], days[0].prefix(4) == entry.today.prefix(4) ? .dateTime.month(.wide) : .dateTime.month(.abbreviated).year()) }
        let short = Date.FormatStyle.dateTime.month(.abbreviated).day()
        return "\(words(days[0], short)) – \(words(days[6], short))"
    }

    private func arrow(_ icon: String, _ label: String, _ slot: String, _ anchor: String) -> some View {
        Button(intent: ShowPeriod(slot: slot, anchor: anchor)) {
            ArrowIcon(name: icon, width: mode == .month && family == .systemMedium ? 30 : 38)
        }.buttonStyle(.plain).accessibilityLabel(label)
    }

    private func grid(_ days: [String], @ViewBuilder cell: @escaping (String) -> some View) -> some View {
        let lead = Day.weekday(days[0]) - 1
        let slots: [String?] = Array(repeating: nil, count: lead) + days + Array(repeating: nil, count: (7 - (lead + days.count) % 7) % 7)
        return VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(Day.week(of: days[0]), id: \.self) {
                    Text(words($0, .dateTime.weekday(.narrow))).font(.system(size: 9)).foregroundStyle(Color.soft).frame(maxWidth: .infinity)
                }
            }.accessibilityHidden(true)
            ForEach(0..<slots.count / 7, id: \.self) { row in
                HStack(spacing: 0) {
                    ForEach(0..<7, id: \.self) { n in
                        if let day = slots[row * 7 + n] { cell(day) } else { Color.clear }
                    }
                }
            }
        }
    }
}
