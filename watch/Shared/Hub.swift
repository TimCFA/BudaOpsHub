import Foundation

/// What `GET /api/watch` answers (watch_api.py), and what the watch makes of
/// it. Nothing here draws or talks to the network, so the tests run it alone.
struct Hub: Codable, Equatable {
    var now: Date
    var open: Bool
    var me: String
    var timers: [TaskTimer]
    var breaks: [Break]
    var floor: Floor?

    static func decode(_ data: Data) throws -> Hub {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .millisecondsSince1970
        return try d.decode(Hub.self, from: data)
    }

    func encoded() -> Data? {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .millisecondsSince1970
        return try? e.encode(self)
    }
}

struct TaskTimer: Codable, Equatable, Identifiable {
    var id: String
    var name: String
    var every: Int          // minutes
    var due: Date?          // nil: nobody has reset it yet
    var paused: Date?       // when a paused one is back

    enum Standing: Equatable { case new, paused, over(Int), soon(Int), ok(Int) }

    /// As the Timers page has it: over from the moment it is due, soon in its
    /// last five minutes (or its last fifth, when that is shorter).
    func standing(at now: Date) -> Standing {
        guard let due else { return .new }
        if let paused, paused > now { return .paused }
        let left = due.timeIntervalSince(now)
        if left <= 0 { return .over(Int(-left / 60)) }
        let minutes = Int((left / 60).rounded(.up))
        return left <= min(5, Double(every) * 0.2) * 60 ? .soon(minutes) : .ok(minutes)
    }

    func isOver(at now: Date) -> Bool {
        if case .over = standing(at: now) { return true }
        return false
    }

    /// How much of the wait is gone, 0 to 1, for its ring.
    func gone(at now: Date) -> Double {
        guard let due else { return 0 }
        let whole = Double(every) * 60
        return min(1, max(0, 1 - due.timeIntervalSince(now) / whole))
    }

    func words(at now: Date) -> String {
        switch standing(at: now) {
        case .new: return "not started"
        case .paused: return "paused"
        case .over(0): return "due now"
        case .over(let m): return "\(m) min over"
        case .soon(let m), .ok(let m): return "due in \(m) min"
        }
    }
}

struct Break: Codable, Equatable, Identifiable {
    var side: String        // foh or boh
    var name: String        // as the roster has it: what a tap sends back
    var short: String       // as Set Ups shows it
    var until: Date?        // on a break now, back then
    var since: Date?        // on the floor since, with a break coming
    var off: Date?

    var id: String { side + name }
    static let length: TimeInterval = 30 * 60

    var initials: String {
        let words = name.split(separator: " ").filter { !$0.hasPrefix("(") }
        return ([words.first, words.count > 1 ? words.last : nil].compactMap { $0?.first }).map(String.init).joined().uppercased()
    }
}

struct Floor: Codable, Equatable {
    struct Side: Codable, Equatable {
        var daypart: String
        var on: Int
        var open: [String]
    }
    var foh: Side
    var boh: Side

    var openSpots: [String] { foh.open + boh.open }
    var openNames: String { openSpots.map(Self.tidy).joined(separator: ", ") }

    /// "Host 1 (Captain)" is "Host 1" on a wrist.
    static func tidy(_ spot: String) -> String {
        spot.replacingOccurrences(of: #"\s*\([^)]*\)"#, with: "", options: .regularExpression)
    }
}

/// The one thing the watch opens on and the watch face says (layout A).
enum RightNow: Equatable {
    case timer(TaskTimer)
    case openSpots(Int, String)
    case covered(TaskTimer?)
    case closed
}

extension Hub {
    /// Worst first: the timer longest over, spots nobody is on, a timer about
    /// to be due, else all covered with what comes next.
    func rightNow(at now: Date) -> RightNow {
        guard open else { return .closed }
        let waiting = timers.filter { $0.due != nil && $0.standing(at: now) != .paused }.sorted { $0.due! < $1.due! }
        if let over = waiting.first, over.isOver(at: now) { return .timer(over) }
        if let floor, !floor.openSpots.isEmpty { return .openSpots(floor.openSpots.count, floor.openNames) }
        if let next = waiting.first, case .soon = next.standing(at: now) { return .timer(next) }
        return .covered(waiting.first)
    }

    /// Out now, first back first. One whose half hour is up is done, as on Set Ups.
    func onBreak(at now: Date) -> [Break] {
        breaks.filter { ($0.until ?? .distantPast) > now }
    }

    func breaksToCome(_ side: String) -> [Break] {
        breaks.filter { $0.until == nil && $0.side == side }
    }

    // What a tap changes, drawn at once while the save goes out behind it.

    mutating func reset(_ id: String, at now: Date) {
        guard let i = timers.firstIndex(where: { $0.id == id }) else { return }
        timers[i].due = now.addingTimeInterval(Double(timers[i].every) * 60)
        timers[i].paused = nil
    }

    mutating func startBreak(_ b: Break, at now: Date) {
        guard let i = breaks.firstIndex(where: { $0.id == b.id }) else { return }
        breaks[i].until = now.addingTimeInterval(Break.length)
    }

    mutating func endBreak(_ b: Break) {
        breaks.removeAll { $0.id == b.id }
    }

    /// What to buzz for: a timer coming due, and a break that is over. Someone
    /// else may reset a timer meanwhile and the watch can't know, so only ones
    /// due before it next asks the hub (`within`) are set.
    func alerts(at now: Date, within: TimeInterval) -> [HubAlert] {
        timers.compactMap { t in
            guard let due = t.due, t.paused == nil, due > now, due < now.addingTimeInterval(within) else { return nil }
            return HubAlert(id: "timer-\(t.id)", at: due, title: "\(t.name) is due", body: "Every \(t.every) minutes.", timer: t.id)
        } + onBreak(at: now).map {
            HubAlert(id: "break-\($0.id)", at: $0.until!, title: "\($0.short)’s break is over", body: "Due back at \(HubClock.short($0.until!)).", timer: nil)
        }
    }
}

struct HubAlert: Equatable {
    var id: String
    var at: Date
    var title: String
    var body: String
    var timer: String?
}

enum HubClock {
    /// "5:55", the store's time: no a.m. or p.m., as on Set Ups' breaks.
    static func short(_ date: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.timeZone = TimeZone(identifier: "America/Chicago")
        f.dateFormat = "h:mm"
        return f.string(from: date)
    }
}
