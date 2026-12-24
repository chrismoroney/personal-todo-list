import AppIntents
import WidgetKit

/// Tap a day to see its tasks in the widget. Tap it again to go back to the whole week or month.
struct SelectDay: AppIntent {
    static let title: LocalizedStringResource = "Show a day"
    static let isDiscoverable = false

    @Parameter(title: "Widget") var slot: String
    @Parameter(title: "Day") var day: String

    init() {}
    init(slot: String, day: String) { self.slot = slot; self.day = day }

    func perform() async throws -> some IntentResult {
        var place = Place.load(slot, today: Day.from(Date()))
        place.selected = place.selected == day ? nil : day
        place.save(slot)
        return .result()
    }
}

/// Move to another week or month. An empty day goes back to today.
struct ShowPeriod: AppIntent {
    static let title: LocalizedStringResource = "Show another week or month"
    static let isDiscoverable = false

    @Parameter(title: "Widget") var slot: String
    @Parameter(title: "Day") var anchor: String

    init() {}
    init(slot: String, anchor: String) { self.slot = slot; self.anchor = anchor }

    func perform() async throws -> some IntentResult {
        let today = Day.from(Date())
        Place(anchor: anchor.isEmpty ? today : anchor, selected: nil, setOn: today).save(slot)
        return .result()
    }
}

struct SetDone: AppIntent {
    static let title: LocalizedStringResource = "Check off a task"
    static let isDiscoverable = false

    @Parameter(title: "Task") var id: String
    @Parameter(title: "Done") var done: Bool

    init() {}
    init(id: String, done: Bool) { self.id = id; self.done = done }

    func perform() async throws -> some IntentResult {
        Place.clearMoved()
        // If this fails, the widget redraws with the task as it was.
        try? await Supabase.setDone(id, done)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
