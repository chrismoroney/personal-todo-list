import WidgetKit

struct Entry: TimelineEntry {
    var date: Date
    var snapshot: Snapshot?
    var signedOut = false
    var offline = false
    /// Tasks whose last tap hasn't reached the database after a try.
    var unsaved: Set<String> = []
    var today: String { Day.from(date) }

    /// When the tasks were loaded, if that was a while ago.
    var oldSince: Date? {
        guard let at = snapshot?.savedAt, offline || date.timeIntervalSince(at) >= Self.old else { return nil }
        return at
    }

    static let old: TimeInterval = 60 * 60
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), snapshot: .sample) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        // The widget gallery shows sample tasks.
        if context.isPreview { return completion(placeholder(in: context)) }
        Task { completion(await load()) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            let entry = await load()
            let loaded = entry.snapshot?.savedAt ?? entry.date
            // The same tasks again when they turn old and when the day changes, in case iOS puts off the next refresh.
            let later = [loaded.addingTimeInterval(Entry.old), Day.date(Day.add(1, to: entry.today))].filter { $0 > entry.date }.sorted()
            let entries = [entry] + later.map { var e = entry; e.date = $0; return e }
            let next = max(loaded.addingTimeInterval(30 * 60), entry.date.addingTimeInterval(entry.offline ? 10 * 60 : 60))
            completion(Timeline(entries: entries, policy: .after(next)))
        }
    }

    private func load() async -> Entry {
        if Freshness.canUseSaved, let saved = Snapshot.saved() { return entry(saved) }
        do {
            return entry(try await Sync.shared.refresh())
        } catch APIError.signInNeeded {
            return Entry(date: Date(), snapshot: nil, signedOut: true)
        } catch {
            return entry(Snapshot.saved())
        }
    }

    /// Adds changes that are still being saved, so a tap never seems to undo itself.
    private func entry(_ snapshot: Snapshot?) -> Entry {
        let waiting = Change.waiting()
        return Entry(date: Date(), snapshot: waiting.reduce(snapshot) { $0?.applying($1) }, offline: Freshness.offline,
                     unsaved: Set(waiting.filter(\.failed).map(\.task)))
    }
}

extension Snapshot {
    static var sample: Snapshot {
        let today = Day.from(Date())
        func task(_ title: String, _ days: Int, _ color: String, _ rule: String = "none", at time: String? = nil) -> TodoTask {
            TodoTask(id: title, kind: time == nil ? "task" : "event", title: title, due: Day.add(days, to: today), start_time: time, repeat: rule, labels: TaskLabel(color: color))
        }
        return Snapshot(open: [
            task("Morning run", 0, "#1d8a4e", "daily"), task("Send the report", 0, "#2563c9"), task("Call the dentist", 0, "#b8328a"),
            task("Water plants", 1, "#75706a", "weekly"), task("Team lunch", 2, "#2563c9", at: "12:00"), task("Book flights", 4, "#b8328a"),
        ], done: [], savedAt: Date())
    }
}
