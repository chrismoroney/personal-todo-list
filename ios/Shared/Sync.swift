import Foundation
import WidgetKit

/// A task checked off, or reopened, in a widget. Kept on this phone until the database has it.
struct Change: Codable, Identifiable {
    var id = UUID()
    var task: String
    var done: Bool
    var at = Date()
    /// The id a repeating task's next copy gets, so the copy can be checked off before it's saved.
    var next = UUID().uuidString.lowercased()
    /// Set after a try that didn't get through.
    var failed = false
}

extension Snapshot {
    /// The tasks as they'll be once the change is saved. Safe to apply twice.
    func applying(_ change: Change) -> Snapshot {
        var s = self
        if change.done {
            guard let i = s.open.firstIndex(where: { $0.id == change.task }) else { return s }
            var task = s.open.remove(at: i)
            if let due = task.due, !s.open.contains(where: { $0.repeat_from == task.id }),
               let next = Day.next(after: due, repeats: task.repeat, today: Day.from(change.at), anchor: task.repeat_day) {
                var copy = task
                copy.id = change.next
                copy.due = next
                copy.repeat_from = task.id
                copy.created_at = Timestamp.string(change.at)
                s.open.append(copy)
            }
            task.completed_at = Timestamp.string(change.at)
            s.done.insert(task, at: 0)
        } else {
            s.open.removeAll { $0.repeat_from == change.task }
            guard let i = s.done.firstIndex(where: { $0.id == change.task }) else { return s }
            var task = s.done.remove(at: i)
            task.completed_at = nil
            s.open.append(task)
        }
        // Same order as the database query.
        s.open.sort { a, b in
            if a.due != b.due { return (a.due ?? "9999") < (b.due ?? "9999") }
            if a.priority != b.priority { return a.priority > b.priority }
            return a.created_at < b.created_at
        }
        return s
    }
}

/// When the widgets need new tasks from the database, and when the saved ones will do.
enum Freshness {
    private static let d = Shared.defaults

    /// The widgets' next redraw downloads tasks, because they may have changed.
    static func expire() {
        d.set(Date(), forKey: "asked")
        d.removeObject(forKey: "moved")
    }

    /// The next redraw only shows what's already on the phone, so it can appear at once.
    static func useSaved() { d.set(Date(), forKey: "moved") }

    static var canUseSaved: Bool { isRecent(d.object(forKey: "moved") as? Date, 5) }
    static var asked: Date { d.object(forKey: "asked") as? Date ?? .distantPast }

    /// Whether the last download failed.
    static var offline: Bool {
        get { d.bool(forKey: "offline") }
        set { d.set(newValue, forKey: "offline") }
    }

    static func isRecent(_ date: Date?, _ seconds: Double) -> Bool {
        date.map { abs($0.timeIntervalSinceNow) < seconds } ?? false
    }
}

/// One line for all loading and saving. Widgets share a download, and an older one can't overwrite a newer change.
actor Sync {
    static let shared = Sync()
    private var running: (start: Date, task: Task<Snapshot, Error>)?

    /// Saves waiting changes, then downloads the tasks.
    func refresh() async throws -> Snapshot {
        let asked = Freshness.asked
        while let now = running {
            let result = await now.task.result
            if now.start >= asked { return try result.get() }
            // That one began before the latest change, so wait for the next.
            if running?.start == now.start { running = nil }
        }
        if let saved = Snapshot.saved(), saved.savedAt >= asked, Freshness.isRecent(saved.savedAt, 10), Change.waiting().isEmpty { return saved }

        let start = Date()
        let task = Task { try await Self.run(start) }
        running = (start, task)
        defer { if running?.start == start { running = nil } }
        return try await task.value
    }

    private static func run(_ start: Date) async throws -> Snapshot {
        do {
            try await saveChanges()
            // Checking off a task shouldn't wait for this, so only now and then.
            if !Freshness.isRecent(Shared.defaults.object(forKey: "work") as? Date, 20 * 60) {
                Shared.defaults.set(Date(), forKey: "work")
                await Supabase.checkWork()
            }
            var snapshot = try await Supabase.loadTasks()
            snapshot.savedAt = start
            snapshot.save()
            Freshness.offline = false
            await Reminders.update()
            return snapshot
        } catch {
            Freshness.offline = true
            throw error
        }
    }

    private static func saveChanges() async throws {
        // In order, since reopening a task depends on finishing it first.
        while let change = Change.waiting().first {
            do {
                try await Supabase.setDone(change)
                Snapshot.saved()?.applying(change).save()
            } catch APIError.rejected {
                // The database will never take it, so show the task as it really is.
            } catch let error as APIError {
                Change.markFailed()
                if case .signInNeeded = error { throw error }
                return
            } catch {
                Change.markFailed()
                throw error
            }
            Change.remove(change)
        }
    }

    /// Downloads once, then has every widget redraw with the result.
    nonisolated static func refreshAll() async {
        do {
            _ = try await shared.refresh()
            Freshness.useSaved()
        } catch APIError.signInNeeded {
            Freshness.expire()
        } catch {
            Freshness.useSaved()
        }
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// Runs after a widget has already redrawn. If iOS stops it early, the next refresh picks up what's left.
    nonisolated static func inBackground(_ work: @escaping @Sendable () async -> Void) {
        let finished = DispatchSemaphore(value: 0)
        ProcessInfo.processInfo.performExpiringActivity(withReason: "Saving tasks") { expired in
            if expired { finished.signal(); return }
            Task { await work(); finished.signal() }
            finished.wait()
        }
    }
}
