import Foundation
import Security

/// Shared by the app and its widgets.
enum Shared {
    static let group = "group.io.github.chrismoroney.todo"
    static var defaults: UserDefaults { UserDefaults(suiteName: group) ?? .standard }
}

struct Session: Codable {
    var access: String
    var refresh: String
    var expires: Date

    private static let query: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrService: "todo-session",
        kSecAttrAccount: "session",
        kSecAttrAccessGroup: Shared.group,
    ]

    enum Stored { case found(Session), none, unavailable }

    static func load() -> Stored {
        var q = query
        q[kSecReturnData] = true
        var out: CFTypeRef?
        switch SecItemCopyMatching(q as CFDictionary, &out) {
        case errSecSuccess:
            guard let data = out as? Data, let s = try? JSONDecoder().decode(Session.self, from: data) else { return .none }
            return .found(s)
        case errSecItemNotFound: return .none
        default: return .unavailable // For example, before the first unlock after a restart
        }
    }

    @discardableResult func save() -> Bool {
        guard let data = try? JSONEncoder().encode(self) else { return false }
        // Readable while the phone is locked, so widgets can refresh. Never leaves this phone.
        let values: [CFString: Any] = [kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = SecItemUpdate(Self.query as CFDictionary, values as CFDictionary)
        if status == errSecSuccess { return true }
        guard status == errSecItemNotFound else { return false }
        return SecItemAdd(Self.query.merging(values) { $1 } as CFDictionary, nil) == errSecSuccess
    }

    static func delete() { SecItemDelete(query as CFDictionary) }
}

extension Snapshot {
    private static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Shared.group)?.appending(path: "tasks.json")
    }

    static func saved() -> Snapshot? {
        file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(Snapshot.self, from: $0) }
    }

    func save() {
        guard let file = Self.file, let data = try? JSONEncoder().encode(self) else { return }
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func delete() {
        if let file { try? FileManager.default.removeItem(at: file) }
    }
}

/// Which week or month a widget shows, and the day tapped in it. Widgets of the same kind and size share this.
struct Place: Codable {
    var anchor: String
    var selected: String?
    /// The day this was set. It's dropped the next day, so widgets go back to today.
    var setOn: String

    static func load(_ slot: String, today: String) -> Place {
        let saved = Shared.defaults.data(forKey: "place." + slot).flatMap { try? JSONDecoder().decode(Place.self, from: $0) }
        if let saved, saved.setOn == today { return saved }
        return Place(anchor: today, selected: nil, setOn: today)
    }

    func save(_ slot: String) {
        Shared.defaults.set(try? JSONEncoder().encode(self), forKey: "place." + slot)
        // The next redraw only moves around, so it can use the saved tasks and show at once.
        Shared.defaults.set(Date(), forKey: "moved")
    }

    static var justMoved: Bool {
        guard let at = Shared.defaults.object(forKey: "moved") as? Date else { return false }
        return abs(at.timeIntervalSinceNow) < 5
    }

    static func clearMoved() { Shared.defaults.removeObject(forKey: "moved") }
}
