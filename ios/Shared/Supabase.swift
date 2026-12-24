import Foundation

enum APIError: LocalizedError {
    case signInNeeded(String)
    case failed(String)

    var errorDescription: String? {
        switch self { case .signInNeeded(let m), .failed(let m): m }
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

    private static func data(_ method: String, _ path: String, _ query: [String: String], body: Any? = nil, prefer: String? = nil) async throws -> Data {
        var session: Session
        switch Session.load() {
        case .found(let s): session = s
        case .none: throw APIError.signInNeeded("Not signed in.")
        case .unavailable: throw APIError.failed("Unlock your iPhone first.")
        }
        if session.expires < Date().addingTimeInterval(60) { session = try await renew(session) }
        var (data, status) = try await send(method, path, query, body: body, token: session.access, prefer: prefer)
        if status == 401 {
            session = try await renew(session)
            (data, status) = try await send(method, path, query, body: body, token: session.access, prefer: prefer)
        }
        guard (200..<300).contains(status) else { throw APIError.failed(message(data, status)) }
        return data
    }

    private static let fields = "id,title,due,priority,repeat,repeat_day,completed_at,created_at,labels(color)"

    /// Open tasks with a date, and the 200 most recently finished, like the planner.
    static func loadTasks() async throws -> Snapshot {
        let open = try await data("GET", "/rest/v1/tasks", [
            "select": fields, "completed_at": "is.null", "due": "not.is.null", "order": "due.asc,priority.desc,created_at.asc",
        ])
        let done = try await data("GET", "/rest/v1/tasks", [
            "select": fields, "completed_at": "not.is.null", "order": "completed_at.desc", "limit": "200",
        ])
        let snapshot = Snapshot(open: try JSONDecoder().decode([TodoTask].self, from: open),
                                done: try JSONDecoder().decode([TodoTask].self, from: done), savedAt: Date())
        snapshot.save()
        return snapshot
    }

    /// Same steps as the planner: a repeating task gets its next date first, so a dropped connection can't end the repeat.
    static func setDone(_ id: String, _ done: Bool) async throws {
        let match = ["id": "eq.\(id)"]
        let found = try await data("GET", "/rest/v1/tasks", match.merging(
            ["select": "id,title,notes,label_id,due,priority,repeat,repeat_day,completed_at"]) { a, _ in a })
        // Gone, or already changed on another device.
        guard let row = (try JSONSerialization.jsonObject(with: found) as? [[String: Any]])?.first,
              (row["completed_at"] is String) != done else { return }

        if done {
            let now = Timestamp.string(Date())
            if let due = row["due"] as? String, let rule = row["repeat"] as? String,
               let next = Day.next(after: due, repeats: rule, today: Day.from(Date()), anchor: row["repeat_day"] as? Int) {
                var copy = row
                copy["id"] = UUID().uuidString.lowercased()
                copy["due"] = next
                copy["repeat_from"] = id
                copy["created_at"] = now
                _ = try await data("POST", "/rest/v1/tasks", ["on_conflict": "repeat_from"], body: copy,
                                   prefer: "resolution=ignore-duplicates,return=minimal")
            }
            _ = try await data("PATCH", "/rest/v1/tasks", match, body: ["completed_at": now], prefer: "return=minimal")
        } else {
            _ = try await data("PATCH", "/rest/v1/tasks", match, body: ["completed_at": NSNull()], prefer: "return=minimal")
            _ = try await data("DELETE", "/rest/v1/tasks", ["repeat_from": "eq.\(id)", "completed_at": "is.null"], prefer: "return=minimal")
        }
    }
}
