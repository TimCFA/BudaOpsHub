import Observation
import SwiftUI
import WatchKit
import WidgetKit

/// The hub's last answer and what the person taps. A tap shows at once and
/// the save goes out behind it, one at a time; one that fails goes back.
@MainActor @Observable
final class HubStore {
    static let shared = HubStore()

    private(set) var hub: Hub?
    private(set) var signedIn: Bool
    private(set) var offline = false
    var problem: String?

    private let client = HubClient.shared
    private var saving = 0
    private var last: Task<Void, Never>?
    private var demo = false

    private init() {
        signedIn = client.signedIn
        hub = client.lastHub
        #if DEBUG
        if let shown = Demo.hub {
            (hub, signedIn, demo) = (shown, Demo.page != "pin", true)
        }
        #endif
    }

    func refresh() async {
        guard signedIn, !demo, saving == 0 else { return }
        do {
            let fresh = try await client.read()
            if saving == 0 { take(fresh) }
        } catch {
            failed(error, quietly: true)
        }
    }

    // MARK: Signing in

    /// Nil once in, else what to say.
    func signIn(pin: String) async -> String? {
        do {
            let fresh = try await client.signIn(pin: pin)
            signedIn = true
            await Alerts.ask()
            take(fresh)
            return nil
        } catch HubError.refused(let words) {
            return words
        } catch HubError.notALeader {
            return "The watch app is for Team Leads and up."
        } catch {
            return "The hub couldn’t be reached. Try again."
        }
    }

    func signOut() async {
        await client.signOut()
        leave()
    }

    private func leave() {
        (signedIn, hub) = (false, nil)
        Alerts.set(from: nil)
        WidgetCenter.shared.reloadAllTimelines()
    }

    // MARK: Taps

    func reset(_ timer: String) async {
        await save { $0.reset(timer, at: .now) } sending: { [client] in
            try await client.reset(timer)
            return try await client.read()
        }
    }

    func start(_ b: Break) async {
        await save { $0.startBreak(b, at: .now) } sending: { [client] in try await client.setBreak(b, "start") }
    }

    func done(_ b: Break) async {
        await save { $0.endBreak(b) } sending: { [client] in try await client.setBreak(b, "done") }
    }

    func cancel(_ b: Break) async {
        await save { hub in
            if let i = hub.breaks.firstIndex(where: { $0.id == b.id }) { hub.breaks[i].until = nil }
        } sending: { [client] in try await client.setBreak(b, "cancel") }
    }

    private func save(_ change: (inout Hub) -> Void, sending: @escaping () async throws -> Hub) async {
        if hub != nil { change(&hub!) }
        WKInterfaceDevice.current().play(.success)
        if demo { return }
        saving += 1
        let before = last
        let mine = Task {
            await before?.value
            do {
                let fresh = try await sending()
                saving -= 1
                if saving == 0 { take(fresh) }        // a tap still on its way out stays drawn
            } catch {
                saving -= 1
                failed(error, quietly: false)
                await refresh()
            }
        }
        last = mine
        await mine.value
    }

    private func take(_ fresh: Hub) {
        let changed = fresh.timers != hub?.timers || fresh.breaks != hub?.breaks || fresh.floor != hub?.floor
        (hub, offline) = (fresh, false)
        Alerts.set(from: fresh)
        if changed { WidgetCenter.shared.reloadAllTimelines() }
    }

    private func failed(_ error: Error, quietly: Bool) {
        switch error as? HubError {
        case .signedOut, .notALeader: leave()
        case .refused(let words): problem = words
        default:
            offline = true
            if !quietly {
                WKInterfaceDevice.current().play(.failure)
                problem = "That didn’t save. Check your signal and tap again."
                hub = client.lastHub
            }
        }
    }
}
