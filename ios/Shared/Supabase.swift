import Foundation

enum APIError: LocalizedError {
    case signInNeeded(String)
    /// May work later, for example when the server is busy.
    case failed(String)
    /// Won't work however often it's tried.
    case rejected(String)
    case expired

    var errorDescription: String? {
        switch self { case .signInNeeded(let m), .failed(let m), .rejected(let m): m
        case .expired: "Your sign-in expired."
        }
    }
}

/// The few database calls the app and widgets make. Row level security limits them to the signed-in user.
enum Supabase {
    private struct Token: Decodable {
        var access_token: String
        var refresh_token: String
        var expires_in: Double
    }

    private struct Problem: Decodable {
        var msg: String?
        var message: String?
        var error_description: String?
    }

    private static func send(_ method: String, _ path: String, _ query: [String: String], body: Any? = nil,
                             token: String? = nil, prefer: String? = nil) async throws -> (Data, Int) {
        var url = URLComponents(string: Settings.supabaseURL + path)!
        url.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
        // URLComponents leaves + alone, and the server would read it as a space.
        url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        var r = URLRequest(url: url.url!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        r.httpMethod = method
        r.setValue(Settings.supabaseKey, forHTTPHeaderField: "apikey")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let prefer { r.setValue(prefer, forHTTPHeaderField: "Prefer") }
        if let body { r.httpBody = try JSONSerialization.data(withJSONObject: body) }
        let (data, response) = try await URLSession.shared.data(for: r)
        return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }

    private static func message(_ data: Data, _ status: Int) -> String {
        let p = try? JSONDecoder().decode(Problem.self, from: data)
        return p?.msg ?? p?.message ?? p?.error_description ?? "Something went wrong (\(status))."
    }

    private static func token(_ grant: String, _ body: [String: String]) async throws -> Data {
        let (data, status) = try await send("POST", "/auth/v1/token", ["grant_type": grant], body: body)
        if status == 200 { return data }
        // Too many requests or a server problem will pass. Anything else needs a new sign-in.
        let m = message(data, status)
        throw status == 429 || status >= 500 ? APIError.failed(m) : APIError.signInNeeded(m)
    }

    private static func session(from data: Data) throws -> Session {
        let t = try JSONDecoder().decode(Token.self, from: data)
        return Session(access: t.access_token, refresh: t.refresh_token, expires: Date().addingTimeInterval(t.expires_in))
    }

    /// Signs in twice: once for the widgets, and once for the planner page, which gets the returned session.
    /// Each keeps its own, so one renewing its sign-in can't cancel the other's.
    static func signIn(email: String, password: String) async throws -> Data {
        let body = ["email": email, "password": password]
        let page = try await token("password", body)
        let widgets = try session(from: try await token("password", body))
        guard widgets.save() else { throw APIError.failed("Couldn't save your sign-in on this iPhone.") }
        return page
    }

    private static func renew(_ old: Session) async throws -> Session {
        let new = try session(from: try await token("refresh_token", ["refresh_token": old.refresh]))
        new.save()
        return new
    }

    /// Runs calls with a working sign-in. If it turns out to have expired, renews it once and runs them again.
    private static func signedIn<T>(_ calls: (String) async throws -> T) async throws -> T {
        var session: Session
        switch Session.load() {
        case .found(let s): session = s
        case .none: throw APIError.signInNeeded("Not signed in.")
        case .unavailable: throw APIError.failed("Unlock your iPhone first.")
        }
        if session.expires < Date().addingTimeInterval(60) { session = try await renew(session) }
        do { return try await calls(session.access) } catch APIError.expired {
            session = try await renew(session)
            return try await calls(session.access)
        }
    }

    private static func data(_ token: String, _ method: String, _ query: [String: String], body: Any? = nil, prefer: String? = nil) async throws -> Data {
        let (data, status) = try await send(method, "/rest/v1/tasks", query, body: body, token: token, prefer: prefer)
        switch status {
        case 200..<300: return data
        case 401: throw APIError.expired
        case 400..<500 where status != 408 && status != 429: throw APIError.rejected(message(data, status))
        default: throw APIError.failed(message(data, status))
        }
    }

    private static let fields = "id,kind,title,due,start_time,remind_before,priority,repeat,repeat_day,repeat_from,completed_at,created_at,labels(color)"

    /// Open tasks with a date, and the 200 most recently finished, like the planner.
    static func loadTasks() async throws -> Snapshot {
        try await signedIn { token in
            async let open = data(token, "GET", [
                "select": fields, "completed_at": "is.null", "due": "not.is.null", "order": "due.asc,start_time.asc,priority.desc,created_at.asc",
            ])
            async let done = data(token, "GET", [
                "select": fields, "completed_at": "not.is.null", "order": "completed_at.desc", "limit": "200",
            ])
            return Snapshot(open: try JSONDecoder().decode([TodoTask].self, from: try await open),
                            done: try JSONDecoder().decode([TodoTask].self, from: try await done), savedAt: Date())
        }
    }

    /// Asks the planner's site to bring in busy times from a connected work calendar, so they stay current
    /// while the app is closed. If it fails, the ones from last time are still there.
    static func checkWork() async {
        guard let url = URL(string: Settings.siteURL + "/api/work") else { return }
        _ = try? await signedIn { token in
            var r = URLRequest(url: url, timeoutInterval: 10)
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            r.httpBody = try JSONSerialization.data(withJSONObject: ["zone": TimeZone.current.identifier])
            _ = try await URLSession.shared.data(for: r)
        }
    }

    /// Same steps as the planner: a repeating task gets its next date first, so a dropped connection can't end the repeat.
    /// Every step can be repeated, so a change that stopped halfway can be tried again.
    static func setDone(_ change: Change) async throws {
        try await signedIn { token in
            let id = change.task
            let match = ["id": "eq.\(id)"]
            let found = try await data(token, "GET", match.merging(
                ["select": "id,title,notes,label_id,due,start_time,end_time,priority,repeat,repeat_day,remind_before,completed_at"]) { a, _ in a })
            // Gone.
            guard let row = (try JSONSerialization.jsonObject(with: found) as? [[String: Any]])?.first else { return }
            let isDone = row["completed_at"] is String

            if change.done {
                // Already finished on another device.
                if isDone { return }
                let at = Timestamp.string(change.at)
                if let due = row["due"] as? String, let rule = row["repeat"] as? String,
                   let next = Day.next(after: due, repeats: rule, today: Day.from(change.at), anchor: row["repeat_day"] as? Int) {
                    var copy = row
                    copy["id"] = change.next
                    copy["due"] = next
                    copy["repeat_from"] = id
                    copy["created_at"] = at
                    _ = try await data(token, "POST", ["on_conflict": "repeat_from"], body: copy,
                                       prefer: "resolution=ignore-duplicates,return=minimal")
                }
                _ = try await data(token, "PATCH", match, body: ["completed_at": at], prefer: "return=minimal")
            } else {
                if isDone { _ = try await data(token, "PATCH", match, body: ["completed_at": NSNull()], prefer: "return=minimal") }
                _ = try await data(token, "DELETE", ["repeat_from": "eq.\(id)", "completed_at": "is.null"], prefer: "return=minimal")
            }
        }
    }
}
