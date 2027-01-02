import Foundation
import Gateway
import Security
import Shell

/// The items of this app in the keychain: the address of the server, and the session.
///
/// The app writes them, and its share extension reads them: both have the same keychain group. On this device only,
/// and readable from the first unlock after a restart on. The functions of the keychain may be called from any
/// thread.
struct KeychainStore: ServerStore {
    struct Failure: Error {
        let status: OSStatus
    }

    enum Item: String {
        case server = "me.verdet.simplepaperless.server"
        case session = "me.verdet.simplepaperless.session"
    }

    /// The group that the app shares with its extension. None in a build without a team, which then uses the one
    /// that the system gives it.
    private let accessGroup: String?

    init() {
        accessGroup = KeychainGroup.name(
            in: Bundle.main.object(forInfoDictionaryKey: "KeychainAccessGroup") as? String)
    }

    func load() throws -> String? {
        try read(.server, account: "server").map { String(decoding: $0, as: UTF8.self) }
    }

    func save(_ address: String) throws {
        try write(Data(address.utf8), to: .server, account: "server")
    }

    func read(_ item: Item, account: String) throws -> Data? {
        var query = query(item, account: account)
        query[kSecReturnData] = true
        query[kSecMatchLimit] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        switch status {
        case errSecSuccess:
            guard let data = result as? Data else { throw Failure(status: errSecDecode) }
            return data
        case errSecItemNotFound: return nil
        // Locked, or without the right to it. That is not "nobody is signed in".
        default: throw Failure(status: status)
        }
    }

    func write(_ data: Data, to item: Item, account: String) throws {
        let query = query(item, account: account)
        let values: [CFString: Any] = [
            kSecValueData: data,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        var status = SecItemUpdate(query as CFDictionary, values as CFDictionary)
        if status == errSecItemNotFound {
            let new = query.merging(values) { _, value in value }
            status = SecItemAdd(new as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    /// Every item of this kind, whatever its account is.
    func removeAll(_ item: Item) throws {
        let status = SecItemDelete(query(item, account: nil) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Failure(status: status) }
    }

    private func query(_ item: Item, account: String?) -> [CFString: Any] {
        var query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: item.rawValue,
            kSecAttrSynchronizable: false,
            // On a Mac as well, where the default is the old keychain with its file and its dialogs.
            kSecUseDataProtectionKeychain: true,
        ]
        if let account { query[kSecAttrAccount] = account }
        if let accessGroup { query[kSecAttrAccessGroup] = accessGroup }
        return query
    }
}

/// The session at one server. The address is the account of the item, so a token is never read for another
/// server than the one that has issued it.
struct KeychainSessions: SessionStore {
    private struct Stored: Codable {
        let token: String
        let username: String
    }

    private let keychain: KeychainStore
    private let account: String

    init(_ keychain: KeychainStore, server: ServerAddress) {
        self.keychain = keychain
        account = server.text
    }

    func load() throws -> Session? {
        guard let data = try keychain.read(.session, account: account) else { return nil }
        let stored = try JSONDecoder().decode(Stored.self, from: data)
        return Session(token: stored.token, username: stored.username)
    }

    func save(_ session: Session) throws {
        let data = try JSONEncoder().encode(Stored(token: session.token, username: session.username))
        try keychain.write(data, to: .session, account: account)
    }

    /// There is one session in the app, so this leaves none behind, not even one of an earlier server.
    func clear() throws {
        try keychain.removeAll(.session)
    }
}
