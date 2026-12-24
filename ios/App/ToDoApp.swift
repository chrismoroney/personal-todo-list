import SwiftUI
import WidgetKit

@main
struct ToDoApp: App {
    @State private var signedIn: Bool
    /// The planner page's own sign-in, handed over right after signing in.
    @State private var pageSession: Data?
    @State private var page = URL(string: Settings.siteURL)!
    @Environment(\.scenePhase) private var phase

    init() {
        if case .none = Session.load() { signedIn = false } else { signedIn = true }
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if signedIn {
                    PlannerPage(page: page, session: pageSession, onSignOut: signOut, onChange: refreshWidgets).ignoresSafeArea(.container, edges: .bottom)
                } else {
                    SignInView { pageSession = $0; signedIn = true; refreshWidgets() }
                }
            }
            .onOpenURL { url in
                // Always loads the planner's own address, whatever the link says.
                var next = URLComponents(string: Settings.siteURL)!
                next.path = "/"
                next.query = url.query()
                // Makes each tap a new address, so tapping the same task twice works.
                next.fragment = UUID().uuidString
                page = next.url!
            }
        }
        .onChange(of: phase) { _, now in
            // Tasks may have changed in the planner.
            if now == .background { refreshWidgets() }
        }
    }

    private func refreshWidgets() {
        Freshness.expire()
        WidgetCenter.shared.reloadAllTimelines()
    }

    private func signOut() {
        Session.delete()
        Snapshot.delete()
        Change.deleteAll()
        pageSession = nil
        signedIn = false
        refreshWidgets()
    }
}
