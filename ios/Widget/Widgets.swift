import SwiftUI
import WidgetKit

@main
struct Widgets: WidgetBundle {
    var body: some Widget {
        DayWidget()
        WeekWidget()
        MonthWidget()
    }
}

/// The background, margins and signed-out message every widget shares.
struct Frame<Content: View>: View {
    var entry: Entry
    var query: String
    @ViewBuilder var content: (Snapshot) -> Content

    var body: some View {
        Group {
            if let snapshot = entry.snapshot { content(snapshot) } else {
                Text(entry.status == .signedOut ? "Open To-do to sign in." : "Couldn't load your tasks. Check your connection.")
                    .font(.system(size: 14)).foregroundStyle(Color.soft)
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(Color.paper, for: .widget)
        .widgetURL(link(query))
    }
}

struct DayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "day", provider: Provider()) { entry in
            Frame(entry: entry, query: "") { DayView(entry: entry, snapshot: $0) }
        }
        .configurationDisplayName("Day")
        .description("What's due today and overdue.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}

struct WeekWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "week", provider: Provider()) { entry in
            Frame(entry: entry, query: "view=week") { CalendarView(mode: .week, entry: entry, snapshot: $0) }
        }
        .configurationDisplayName("Week")
        .description("Your week. Tap a day to see its tasks.")
        .supportedFamilies([.systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}

struct MonthWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "month", provider: Provider()) { entry in
            Frame(entry: entry, query: "view=month") { CalendarView(mode: .month, entry: entry, snapshot: $0) }
        }
        .configurationDisplayName("Month")
        .description("Your month. Tap a day to see its tasks.")
        .supportedFamilies([.systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}
