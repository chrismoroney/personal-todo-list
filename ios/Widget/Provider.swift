import WidgetKit

struct Entry: TimelineEntry {
    enum Status { case fine, offline, signedOut }
    var date: Date
    var snapshot: Snapshot?
    var status = Status.fine
    var today: String { Day.from(date) }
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
            var tomorrow = entry
            tomorrow.date = Day.date(Day.add(1, to: entry.today))
            completion(Timeline(entries: [entry, tomorrow], policy: .after(entry.date.addingTimeInterval(30 * 60))))
        }
    }

    private func load() async -> Entry {
        if Place.justMoved, let saved = Snapshot.saved() { return Entry(date: Date(), snapshot: saved) }
        do {
            return Entry(date: Date(), snapshot: try await Supabase.loadTasks())
        } catch APIError.signInNeeded {
            return Entry(date: Date(), snapshot: nil, status: .signedOut)
        } catch {
            return Entry(date: Date(), snapshot: Snapshot.saved(), status: .offline)
        }
    }
}

extension Snapshot {
    static var sample: Snapshot {
        let today = Day.from(Date())
        func task(_ title: String, _ days: Int, _ color: String, _ rule: String = "none") -> TodoTask {
            TodoTask(id: title, title: title, due: Day.add(days, to: today), repeat: rule, labels: TaskLabel(color: color))
        }
        return Snapshot(open: [
            task("Morning run", 0, "#1d8a4e", "daily"), task("Send the report", 0, "#2563c9"), task("Call the dentist", 0, "#b8328a"),
            task("Water plants", 1, "#75706a", "weekly"), task("Team lunch", 2, "#2563c9"), task("Book flights", 4, "#b8328a"),
        ], done: [], savedAt: Date())
    }
}
