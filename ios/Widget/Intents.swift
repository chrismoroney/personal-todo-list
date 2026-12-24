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
        place.page = 0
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
        let anchor = anchor.isEmpty ? today : anchor
        Place(anchor: anchor, selected: nil, setOn: today, back: anchor < Place.load(slot, today: today).anchor).save(slot)
        return .result()
    }
}

/// Widgets can't scroll, so arrows page through a long list.
struct ShowPage: AppIntent {
    static let title: LocalizedStringResource = "Show more tasks"
    static let isDiscoverable = false

    @Parameter(title: "Widget") var slot: String
    @Parameter(title: "Page") var page: Int

    init() {}
    init(slot: String, page: Int) { self.slot = slot; self.page = page }

    func perform() async throws -> some IntentResult {
        var place = Place.load(slot, today: Day.from(Date()))
        place.back = page < place.page
        place.page = page
        place.save(slot)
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
        Change.add(Change(task: id, done: done))
        Freshness.expire()
        Freshness.useSaved()
        // The widget redraws as soon as this returns, and the database catches up behind it.
        Sync.inBackground { await refreshAll() }
        return .result()
    }
}

struct Refresh: AppIntent {
    static let title: LocalizedStringResource = "Refresh tasks"
    static let isDiscoverable = false

    func perform() async throws -> some IntentResult {
        Freshness.expire()
        await refreshAll()
        return .result()
    }
}

/// Downloads once, then has every widget redraw with the result.
private func refreshAll() async {
    do {
        _ = try await Sync.shared.refresh()
        Freshness.useSaved()
    } catch APIError.signInNeeded {
        Freshness.expire()
    } catch {
        Freshness.useSaved()
    }
    WidgetCenter.shared.reloadAllTimelines()
}
