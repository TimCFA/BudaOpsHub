import XCTest

/// What the watch makes of the hub's answer. Names are made up.
final class HubTests: XCTestCase {
    let now = Date(timeIntervalSince1970: 1_798_069_320)     // 5:42 PM in Buda, Dec 23 2026
    func at(_ minutes: Double) -> Date { now.addingTimeInterval(minutes * 60) }
    func timer(_ id: String, _ due: Double?, every: Int = 60, paused: Double? = nil) -> TaskTimer {
        TaskTimer(id: id, name: id, every: every, due: due.map(at), paused: paused.map(at))
    }
    func hub(_ timers: [TaskTimer], open: [String] = [], breaks: [Break] = []) -> Hub {
        Hub(now: now, open: true, me: "Casey Lead", timers: timers, breaks: breaks,
            floor: Floor(foh: .init(daypart: "Dinner", on: 16, open: open), boh: .init(daypart: "Dinner", on: 11, open: [])))
    }

    func testReadsTheServersAnswer() throws {
        let json = """
        {"now":1798069320000,"open":true,"me":"Casey Lead","timers":[{"id":"lot","name":"Lot Sweep","every":120,"due":1798069080000},{"id":"x","name":"New one","every":30,"due":null}],
         "breaks":[{"side":"foh","name":"Jordan Reyes","short":"Jordan","until":1798070100000},{"side":"boh","name":"Sol Vega","short":"Sol","since":1798048800000,"off":1798081200000}],
         "floor":{"foh":{"daypart":"Dinner","on":16,"open":["Host 1 (Captain)"]},"boh":{"daypart":"Dinner","on":11,"open":[]}}}
        """
        let h = try Hub.decode(Data(json.utf8))
        XCTAssertEqual(h.rightNow(at: h.now), .timer(h.timers[0]))
        XCTAssertEqual(h.timers[0].words(at: h.now), "4 min over")
        XCTAssertEqual(h.timers[1].standing(at: h.now), .new)
        XCTAssertEqual(h.onBreak(at: h.now).map(\.short), ["Jordan"])
        XCTAssertEqual(HubClock.short(h.breaks[0].until!), "5:55")
        XCTAssertEqual(h.breaksToCome("boh").map(\.initials), ["SV"])
        XCTAssertEqual(h.floor?.openNames, "Host 1")
        XCTAssertEqual(try Hub.decode(h.encoded()!), h)
    }

    func testClosed() throws {
        let h = try Hub.decode(Data(#"{"now":1798069320000,"open":false,"me":"","timers":[],"breaks":[],"floor":null}"#.utf8))
        XCTAssertEqual(h.rightNow(at: now), .closed)
    }

    func testWorstFirst() {
        let late = timer("lot", -4), soon = timer("restroom", 3), later = timer("dining", 22)
        XCTAssertEqual(hub([soon, late, later], open: ["Drinks 2"]).rightNow(at: now), .timer(late))
        XCTAssertEqual(hub([soon, later], open: ["Drinks 2"]).rightNow(at: now), .openSpots(1, "Drinks 2"))
        XCTAssertEqual(hub([soon, later]).rightNow(at: now), .timer(soon))
        XCTAssertEqual(hub([later]).rightNow(at: now), .covered(later))
        XCTAssertEqual(hub([timer("lot", -4, paused: 10), later]).rightNow(at: now), .covered(later))   // paused waits for nobody
        XCTAssertEqual(hub([timer("new", nil)]).rightNow(at: now), .covered(nil))
    }

    func testATapShowsAtOnce() {
        let b = Break(side: "foh", name: "Leo Park", short: "Leo", since: at(-190))
        var h = hub([timer("lot", -4, every: 120)], breaks: [b])
        h.reset("lot", at: now)
        XCTAssertEqual(h.timers[0].words(at: now), "due in 120 min")
        h.startBreak(b, at: now)
        XCTAssertEqual(h.onBreak(at: now).first?.until, at(30))
        XCTAssertTrue(h.onBreak(at: at(31)).isEmpty)
        h.endBreak(b)
        XCTAssertTrue(h.breaks.isEmpty)
    }

    func testBuzzesOnlyForWhatItCanStillVouchFor() {
        let h = hub([timer("lot", -4), timer("restroom", 9), timer("dining", 40), timer("play", 5, paused: 30)],
                    breaks: [Break(side: "foh", name: "Jordan Reyes", short: "Jordan", until: at(28))])
        XCTAssertEqual(h.alerts(at: now, within: 20 * 60).map(\.title), ["restroom is due", "Jordan’s break is over"])
    }
}
