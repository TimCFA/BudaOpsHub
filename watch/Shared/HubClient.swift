import Foundation

enum HubError: Error, Equatable {
    case signedOut
    case notALeader
    case refused(String)
    case noSignal
}

/// The hub's own server, signed in with the same cookie a phone holds. The
/// cookie and the last answer sit in the app group, so the watch face reads
/// the hub as the same person.
struct HubClient {
    static let group = "group.com.budaopshub.watch"
    static let shared = HubClient()

    private let base: URL
    private let session: URLSession
    private var kept: UserDefaults { UserDefaults(suiteName: Self.group) ?? .standard }

    init() {
        let address = Bundle.main.object(forInfoDictionaryKey: "HubURL") as? String ?? ""
        base = URL(string: address) ?? URL(string: "https://invalid.local")!
        let c = URLSessionConfiguration.default
        c.httpCookieStorage = HTTPCookieStorage.sharedCookieStorage(forGroupContainerIdentifier: Self.group)
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 15
        session = URLSession(configuration: c)
    }

    // MARK: Kept on the watch

    var lastHub: Hub? { kept.data(forKey: "hub").flatMap { try? Hub.decode($0) } }
    var signedIn: Bool { kept.bool(forKey: "signedIn") }
    func keep(_ hub: Hub) { kept.set(hub.encoded(), forKey: "hub") }

    private func forget() {
        kept.removeObject(forKey: "hub")
        kept.set(false, forKey: "signedIn")
        session.configuration.httpCookieStorage?.cookies(for: base)?.forEach { session.configuration.httpCookieStorage?.deleteCookie($0) }
    }

    // MARK: Calls

    func read() async throws -> Hub {
        let hub = try Hub.decode(try await call("api/watch"))
        keep(hub)
        return hub
    }

    func signIn(pin: String) async throws -> Hub {
        _ = try await call("api/manager/login", ["pin": pin], signingIn: true)
        do {
            let hub = try await read()
            kept.set(true, forKey: "signedIn")
            return hub
        } catch HubError.notALeader {
            await signOut()
            throw HubError.notALeader
        }
    }

    func signOut() async {
        _ = try? await call("api/manager/logout", [String: String]())
        forget()
    }

    func reset(_ timer: String) async throws {
        _ = try await call("api/timers/events", TimerStep(type: "reset", data: .init(timerId: timer)))
    }

    func setBreak(_ b: Break, _ step: String) async throws -> Hub {
        let hub = try Hub.decode(try await call("api/watch/break", ["side": b.side, "name": b.name, "do": step]))
        keep(hub)
        return hub
    }

    private struct TimerStep: Encodable {
        struct Data: Encodable { var timerId: String }
        var type: String
        var data: Data
    }
    private struct Refusal: Decodable { var error: String? }

    private func call(_ path: String) async throws -> Data {
        try await send(URLRequest(url: base.appendingPathComponent(path)), signingIn: false)
    }

    private func call(_ path: String, _ body: some Encodable, signingIn: Bool = false) async throws -> Data {
        var r = URLRequest(url: base.appendingPathComponent(path))
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try JSONEncoder().encode(body)
        return try await send(r, signingIn: signingIn)
    }

    private func send(_ request: URLRequest, signingIn: Bool) async throws -> Data {
        let data: Data, reply: URLResponse
        do {
            (data, reply) = try await session.data(for: request)
        } catch {
            throw HubError.noSignal
        }
        let status = (reply as? HTTPURLResponse)?.statusCode ?? 0
        if (200..<300).contains(status) { return data }
        let words = (try? JSONDecoder().decode(Refusal.self, from: data))?.error
        // A server restarting (a deploy) answers 5xx: say it couldn't be reached.
        guard let words, status < 500 else { throw HubError.noSignal }
        if !signingIn {
            if status == 401 { forget(); throw HubError.signedOut }
            if status == 403 { throw HubError.notALeader }
        }
        throw HubError.refused(words)
    }
}
