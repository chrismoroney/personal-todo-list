import SwiftUI
import WebKit

/// The planner website. Signing out there signs out the app and its widgets too.
struct PlannerPage: View {
    var page: URL
    var session: Data?
    var onSignOut: () -> Void
    /// A task or label was saved in the planner.
    var onChange: () -> Void
    /// The planner's Reminders button.
    var onReminders: () -> Void
    @State private var failed = false
    @State private var attempt = 0

    var body: some View {
        if failed {
            ContentUnavailableView {
                Label("Can't reach your planner", systemImage: "wifi.slash")
            } description: {
                Text("Check your connection.")
            } actions: {
                Button("Try again") { failed = false; attempt += 1 }.buttonStyle(.borderedProminent)
            }
        } else {
            WebView(page: page, session: session, onSignOut: onSignOut, onChange: onChange, onReminders: onReminders, onFail: { failed = true }).id(attempt)
        }
    }
}

private struct WebView: UIViewRepresentable {
    var page: URL
    var session: Data?
    var onSignOut: () -> Void
    var onChange: () -> Void
    var onReminders: () -> Void
    var onFail: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        for name in ["signedOut", "changed", "reminders"] { config.userContentController.add(context.coordinator, name: name) }
        config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.isOpaque = false
        // The page fills the screen, home indicator included.
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.backgroundColor = .systemBackground
        context.coordinator.open(page, in: web)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.parent = self
        context.coordinator.open(page, in: web)
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeAllScriptMessageHandlers()
    }

    /// Hands the page its sign-in where supabase-js looks for it, and reports when the page removes it or saves a change.
    private var script: String {
        let host = URL(string: Settings.supabaseURL)?.host() ?? ""
        let key = "sb-\(host.split(separator: ".").first ?? "")-auth-token"
        let start = session.map { "localStorage.setItem(key, new TextDecoder().decode(Uint8Array.from(atob('\($0.base64EncodedString())'), c => c.charCodeAt(0))));" } ?? ""
        return """
        if (location.origin === '\(Settings.siteURL)') {
          const key = '\(key)';
          if (!window.sessionStorage.getItem('app-started')) { sessionStorage.setItem('app-started', '1'); \(start) }
          const remove = Storage.prototype.removeItem;
          Storage.prototype.removeItem = function (k) {
            const had = this === localStorage && k === key && this.getItem(k) !== null;
            remove.call(this, k);
            if (had) webkit.messageHandlers.signedOut.postMessage(null);
          };
          const send = window.fetch;
          window.fetch = async (...args) => {
            const reply = await send(...args);
            const method = args[1]?.method ?? args[0]?.method ?? 'GET';
            if (reply.ok && !['GET', 'HEAD'].includes(method) && String(args[0]?.url ?? args[0]).includes('/rest/v1/')) webkit.messageHandlers.changed.postMessage(null);
            return reply;
          };
        }
        """
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var parent: WebView
        private var opened: URL?
        private var changed: Task<Void, Never>?

        init(_ parent: WebView) { self.parent = parent }

        func open(_ page: URL, in web: WKWebView) {
            guard page != opened else { return }
            opened = page
            web.load(URLRequest(url: page))
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == "signedOut" { return parent.onSignOut() }
            if message.name == "reminders" { return parent.onReminders() }
            // One refresh for several saves in a row.
            changed?.cancel()
            changed = Task { [parent] in
                try? await Task.sleep(for: .seconds(1))
                if !Task.isCancelled { parent.onChange() }
            }
        }

        func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url, url.host() != URL(string: Settings.siteURL)?.host() else { return .allow }
            if action.navigationType == .linkActivated, url.scheme == "https" { await UIApplication.shared.open(url) }
            return .cancel
        }

        func webView(_ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            // A newer link replacing this one isn't a failure.
            if (error as NSError).code != NSURLErrorCancelled { parent.onFail() }
        }

        func webViewWebContentProcessDidTerminate(_ web: WKWebView) { web.reload() }
    }
}
