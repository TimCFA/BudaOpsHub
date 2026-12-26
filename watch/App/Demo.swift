#if DEBUG
import SwiftUI

/// Made-up people for pictures of the app: `simctl launch … -demo timers`.
/// Never in a release build, and it never asks the hub for anything.
enum Demo {
    static let page: String? = UserDefaults.standard.string(forKey: "demo")

    static var hub: Hub? {
        guard let page else { return nil }
        let now = Date.now
        func at(_ minutes: Double) -> Date { now.addingTimeInterval(minutes * 60 + 5) }
        let late = page != "covered"
        return Hub(now: now, open: true, me: "Casey Lead", timers: [
            TaskTimer(id: "lot", name: "Lot Sweep", every: 120, due: at(late ? -4.5 : 75)),
            TaskTimer(id: "restroom", name: "Restrooms", every: 30, due: at(8.8)),
            TaskTimer(id: "dining", name: "Dining Room Touch", every: 45, due: at(21.8)),
        ].sorted { $0.due! < $1.due! }, breaks: [
            Break(side: "foh", name: "Jordan Reyes", short: "Jordan", until: at(12.8)),
            Break(side: "foh", name: "Ana Moss", short: "Ana", since: at(-250), off: at(230)),
            Break(side: "foh", name: "Leo Park", short: "Leo", since: at(-190), off: at(200)),
            Break(side: "boh", name: "Sol Vega", short: "Sol", since: at(-280), off: at(180)),
        ], floor: Floor(foh: .init(daypart: "Dinner", on: 16, open: late ? ["Drinks 2", "Host 1"] : []), boh: .init(daypart: "Dinner", on: 11, open: [])))
    }
}
#endif
