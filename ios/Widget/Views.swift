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
    var body: some View {
        Circle().fill(task.labels.map { Color(hex: $0.color) } ?? .soft).frame(width: size, height: size)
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

    var body: some View {
        let t = item.task
        let late = !t.isDone && item.day < today
        HStack(spacing: 2) {
            if item.later {
                Image(systemName: "arrow.clockwise").font(.system(size: 11)).foregroundStyle(Color.soft)
                    .frame(width: 24, height: 22, alignment: .leading).accessibilityLabel("Coming repeat")
            } else {
                Toggle(isOn: t.isDone, intent: SetDone(id: t.id, done: !t.isDone)) { Text("Done: \(t.title)") }
                    .toggleStyle(CheckStyle(color: t.labels.map { Color(hex: $0.color) } ?? .soft))
            }
            Link(destination: link("day=\(t.due ?? today)&task=\(t.id)")) {
                HStack(spacing: 4) {
                    Text(t.title).font(.system(size: 13)).strikethrough(t.isDone).italic(item.later)
                        .foregroundStyle(late ? Color.late : t.isDone || item.later ? .soft : .ink)
                    Spacer(minLength: 0)
                    if showDay && item.day != today {
                        Text(words(item.day, .dateTime.month(.abbreviated).day())).font(.system(size: 11))
                            .foregroundStyle(late ? Color.late : .soft).layoutPriority(1)
                    }
                }.lineLimit(1).contentShape(.rect)
            }
        }.frame(height: 22)
    }
}

/// As many tasks as fit, with a last line for the rest.
struct TaskList: View {
    var items: [DayItem]
    var today: String
    var showDay: Bool
    var empty: String

    var body: some View {
        GeometryReader { box in
            let room = max(1, Int(box.size.height / 22))
            let shown = items.count > room && room > 2 ? room - 1 : room
            VStack(alignment: .leading, spacing: 0) {
                if items.isEmpty { Text(empty).font(.system(size: 13)).foregroundStyle(Color.soft).padding(.top, 3) }
                ForEach(items.prefix(shown)) { TaskRow(item: $0, today: today, showDay: showDay) }
                if items.count > shown && room > 2 {
                    Text("+\(items.count - shown) more").font(.system(size: 11)).foregroundStyle(Color.soft).frame(height: 22)
                }
            }
        }
    }
}

struct Header<Buttons: View>: View {
    var title: String
    var count: Int?
    var offline: Bool
    @ViewBuilder var buttons: Buttons

    var body: some View {
        HStack(spacing: 6) {
            Text(title).foregroundStyle(Color.brand).widgetAccentable().minimumScaleFactor(0.7)
            if offline { Image(systemName: "wifi.slash").font(.system(size: 11)).foregroundStyle(Color.soft).accessibilityLabel("Not up to date") }
            Spacer(minLength: 0)
            if let count { Text("\(count)").foregroundStyle(Color.ink).accessibilityLabel("\(count) to do") }
            buttons
        }.font(.system(size: 15, weight: .bold)).lineLimit(1).frame(height: 20)
    }
}

struct DayView: View {
    var entry: Entry
    var snapshot: Snapshot
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let items = snapshot.agenda(through: entry.today, today: entry.today)
        VStack(alignment: .leading, spacing: 4) {
            Header(title: "Today", count: items.filter { !$0.task.isDone }.count, offline: entry.status == .offline) {}
            TaskList(items: items, today: entry.today, showDay: family != .systemSmall, empty: "Nothing due today.")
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
    @Environment(\.widgetRenderingMode) private var mode

    var body: some View {
        let isToday = day == today
        let filled = isToday && mode == .fullColor
        let late = day < today && items.contains { !$0.task.isDone }
        Button(intent: SelectDay(slot: slot, day: day)) {
            VStack(spacing: 1) {
                if letter { Text(words(day, .dateTime.weekday(.narrow))).font(.system(size: 11)).foregroundStyle(filled ? Color.onBrand : .soft) }
                Text("\(Day.number(day))").font(.system(size: font, weight: isToday || selected ? .bold : .regular))
                    .foregroundStyle(filled ? Color.onBrand : late ? .late : day < today ? .soft : .ink)
                HStack(spacing: 1.5) {
                    ForEach(items.prefix(3)) { item in
                        if filled { Circle().fill(Color.onBrand).frame(width: 3.5, height: 3.5) }
                        else { Dot(task: item.task, size: 3.5).opacity(item.later || item.task.isDone ? 0.5 : 1) }
                    }
                }.frame(height: 4)
            }
            .minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background { if isToday { RoundedRectangle(cornerRadius: 6).fill(filled ? Color.brand : .primary.opacity(0.2)) } }
            .overlay { if selected { RoundedRectangle(cornerRadius: 6).inset(by: isToday ? 1.5 : 0.75).stroke(filled ? Color.onBrand : .ink, lineWidth: 1.5) } }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(words(day, .dateTime.weekday(.wide).month(.wide).day())), \(items.count) tasks")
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
        let items = place.selected.map { map[$0] ?? [] }
            ?? (current ? snapshot.agenda(through: days.last!, today: today) : days.flatMap { map[$0] ?? [] })
        let list = TaskList(items: items, today: today, showDay: place.selected == nil && !(mode == .month && family == .systemMedium),
                            empty: current && place.selected == nil ? "Nothing left." : "Nothing planned.")
        let step = { (n: Int) in mode == .week ? Day.add(7 * n, to: place.anchor) : Day.month(n, from: place.anchor) }
        let header = Header(title: title(days), count: nil, offline: entry.status == .offline) {
            if !current { arrow("arrow.uturn.backward", "Today", slot, "") }
            arrow("chevron.left", "Previous \(mode.rawValue)", slot, step(-1))
            arrow("chevron.right", "Next \(mode.rawValue)", slot, step(1))
        }
        let cell = { (day: String, letter: Bool, font: CGFloat) in
            DayCell(day: day, items: map[day] ?? [], today: today, selected: place.selected == day, slot: slot, letter: letter, font: font)
        }
        let picked = place.selected.map { Text(words($0, .dateTime.weekday(.wide).month().day())).font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.ink).lineLimit(1) }

        if mode == .week {
            VStack(alignment: .leading, spacing: 4) {
                header
                HStack(spacing: 2) { ForEach(days, id: \.self) { cell($0, true, 15) } }.frame(height: 42)
                if family == .systemLarge { picked.padding(.top, 4) }
                list
            }
        } else if family == .systemMedium {
            HStack(alignment: .top, spacing: 12) {
                VStack(spacing: 1) { header; grid(days) { cell($0, false, 11) } }.frame(width: 168)
                VStack(alignment: .leading, spacing: 2) { picked; list }
            }
        } else {
            VStack(alignment: .leading, spacing: 4) {
                header
                grid(days) { cell($0, false, 14) }.frame(height: 190)
                picked.padding(.top, 2)
                list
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
            Image(systemName: icon).font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.ink).frame(width: 26, height: 22).contentShape(.rect)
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
