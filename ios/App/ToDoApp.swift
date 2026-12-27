import SwiftUI
import UserNotifications

@main
struct ToDoApp: App {
    @State private var signedIn: Bool
    /// The planner page's own sign-in, handed over right after signing in.
    @State private var pageSession: Data?
    @State private var page = URL(string: Settings.siteURL)!
    @State private var showReminders = false
    /// Reminders are offered once, and after that only from the planner's button.
    @AppStorage("offeredReminders") private var offered = false
    @UIApplicationDelegateAdaptor private var taps: ReminderTaps
    @Environment(\.scenePhase) private var phase

    init() {
        if case .none = Session.load() { signedIn = false } else { signedIn = true }
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if signedIn {
                    PlannerPage(page: page, session: pageSession, onSignOut: signOut, onChange: refresh, onReminders: { showReminders = true })
                        .ignoresSafeArea(.container, edges: .bottom)
                } else {
                    SignInView { pageSession = $0; signedIn = true; offerReminders(); refresh() }
                }
            }
            .sheet(isPresented: $showReminders) { RemindersView() }
            .onAppear(perform: offerReminders)
            .onOpenURL { show($0.query()) }
            // Also gets a tap that opened the app, which comes before this view exists.
            .onReceive(taps.$query) { query in
                guard let query else { return }
                // Not right away, because the new value is still being set.
                Task { taps.query = nil }
                showReminders = false
                show(query)
            }
        }
        .onChange(of: phase) { _, now in
            // Tasks may have changed in the planner.
            if now != .inactive { refresh() }
        }
    }

    /// Always loads the planner's own address, whatever the link says.
    private func show(_ query: String?) {
        var next = URLComponents(string: Settings.siteURL)!
        next.path = "/"
        next.query = query
        // Makes each tap a new address, so tapping the same task twice works.
        next.fragment = UUID().uuidString
        page = next.url!
    }

    private func offerReminders() {
        guard signedIn, !offered else { return }
        offered = true
        showReminders = true
    }

    /// Brings widgets and reminders up to date.
    private func refresh() {
        Freshness.expire()
        Sync.inBackground { await Sync.refreshAll() }
    }

    private func signOut() {
        Session.delete()
        Snapshot.delete()
        Change.deleteAll()
        Reminders.deleteAll()
        showReminders = false
        pageSession = nil
        signedIn = false
        refresh()
    }
}

/// Opens the day when a reminder is tapped, and shows reminders while the app is open too.
final class ReminderTaps: NSObject, UIApplicationDelegate, ObservableObject, UNUserNotificationCenterDelegate {
    @Published var query: String?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    @MainActor func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        query = response.notification.request.content.userInfo["query"] as? String
    }
}
