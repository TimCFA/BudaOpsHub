import SwiftUI
import WatchKit

/// Layout A, "One thing at a time" (Tim, Dec 25 2026): it opens on what needs
/// you most; the crown turns to Timers, Breaks and Floor.
struct Pages: View {
    @Environment(HubStore.self) private var store
    @State private var page: Page = .start

    enum Page: String, CaseIterable {
        case now = "Right now", timers = "Timers", breaks = "Breaks", floor = "Floor"

        static var start: Page {
            #if DEBUG
            if let shown = Demo.page { return ["timers": .timers, "breaks": .breaks, "floor": .floor][shown] ?? .now }
            #endif
            return .now
        }
    }

    var body: some View {
        @Bindable var store = store
        // One stack round the pages, never one in each: watchOS closes the app
        // when pages bring navigation bars of their own.
        NavigationStack {
            TabView(selection: $page) {
                ForEach(Page.allCases, id: \.self) { p in
                    TimelineView(.periodic(from: .now, by: 10)) { tick in
                        if let hub = store.hub {
                            content(p, hub, tick.date)
                        } else if store.offline {
                            Text("The hub couldn’t be reached. It tries again by itself.").multilineTextAlignment(.center).foregroundStyle(Look.quiet)
                        } else {
                            ProgressView()
                        }
                    }
                    .navigationTitle { Text(p.rawValue).foregroundStyle(Look.blue) }
                    .tag(p)
                }
            }
            .tabViewStyle(.verticalPage)
        }
        .alert(store.problem ?? "", isPresented: .init(get: { store.problem != nil }, set: { if !$0 { store.problem = nil } })) {
            Button("OK") { store.problem = nil }
        }
    }

    @ViewBuilder private func content(_ p: Page, _ hub: Hub, _ now: Date) -> some View {
        switch p {
        case .now: NowPage(hub: hub, now: now, page: $page)
        case .timers: TimersPage(hub: hub, now: now)
        case .breaks: BreaksPage(hub: hub, now: now)
        case .floor: FloorPage(hub: hub)
        }
    }
}

/// The page's one action, red only when it is the thing that needs someone.
struct BigButton: ButtonStyle {
    var color: Color
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Look.words(17, bold: true))
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(color, in: Capsule())
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

struct NowPage: View {
    @Environment(HubStore.self) private var store
    var hub: Hub
    var now: Date
    @Binding var page: Pages.Page

    var body: some View {
        let what = hub.rightNow(at: now), r = Reading(what, at: now)
        VStack(spacing: 4) {
            let side = self.side(what)
            Ring(part: r.part, color: r.color, width: side * 0.115) { middle(what, r, side) }
                .frame(width: side, height: side)
            Text(r.title).font(Look.slab(20)).lineLimit(1).minimumScaleFactor(0.7)
            switch what {
            case .timer(let t):
                Button("Reset") { Task { await store.reset(t.id) } }
                    .buttonStyle(BigButton(color: t.isOver(at: now) ? Look.act : Look.button))
            case .openSpots:
                Button("See the floor") { withAnimation { page = .floor } }
                    .buttonStyle(BigButton(color: Look.button))
            case .covered, .closed:
                Text(r.detail).font(Look.words(14, .footnote)).foregroundStyle(Look.quiet).lineLimit(2).multilineTextAlignment(.center)
            }
            if store.offline {
                Text("No signal. As of \(HubClock.short(hub.now)).").font(Look.words(12, .caption2)).foregroundStyle(Look.amber)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(.horizontal, 12)
        .padding(.bottom, 14)
        .ignoresSafeArea(edges: .bottom)        // the ring gets the room under the button
    }

    /// The ring's size, from the screen's own height: what is left once the
    /// title, the name and the button have theirs. 96 on the big watch.
    private func side(_ what: RightNow) -> CGFloat {
        let left = WKInterfaceDevice.current().screenBounds.height - 146 - (store.offline ? 18 : 0)
        switch what {
        case .timer, .openSpots: return min(96, max(56, left))
        case .covered, .closed: return min(108, max(56, left + 22))
        }
    }

    @ViewBuilder private func middle(_ what: RightNow, _ r: Reading, _ side: CGFloat) -> some View {
        switch what {
        case .timer(let t):
            switch t.standing(at: now) {
            case .over(let m) where m > 0: number(m, "min over", r.color, side)
            case .soon(let m): number(m, "min left", r.color, side)
            default: Text("Due\nnow").font(Look.words(side * 0.18, bold: true)).multilineTextAlignment(.center)
            }
        case .openSpots(let n, _): number(n, "open", r.color, side)
        case .covered, .closed: Image(systemName: r.symbol).font(.system(size: 34, weight: .semibold)).foregroundStyle(r.color)
        }
    }

    private func number(_ n: Int, _ unit: String, _ color: Color, _ side: CGFloat) -> some View {
        VStack(spacing: -5) {
            Text("\(n)").font(Look.words(side * 0.38, .largeTitle, bold: true))
            Text(unit).font(Look.words(side * 0.135, .footnote)).foregroundStyle(color)
        }
        .lineLimit(1).minimumScaleFactor(0.5).padding(.horizontal, 9)
    }
}

/// A row on Timers and Breaks: a round mark, two lines, one small button.
struct HubRow<Mark: View>: View {
    var title: String
    var detail: String
    var tone: Color = Look.quiet
    var action: String?
    var color: Color = Look.button
    var tap: () -> Void = {}
    @ViewBuilder var mark: Mark

    var body: some View {
        HStack(spacing: 6) {
            mark.frame(width: 30, height: 30)
            VStack(alignment: .leading, spacing: 0) {
                Text(title).font(Look.words(15, bold: true)).minimumScaleFactor(0.75)
                Text(detail).font(Look.words(13, .footnote)).foregroundStyle(tone).minimumScaleFactor(0.8)
            }
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            if let action {
                Button(action, action: tap)
                    .font(Look.words(13, .footnote, bold: true))
                    .buttonStyle(.plain)
                    .padding(.horizontal, 9).frame(minHeight: 36)
                    .background(color, in: Capsule())
                    .fixedSize()
            }
        }
        .padding(.vertical, 4)
        .listRowInsets(EdgeInsets(top: 4, leading: 7, bottom: 4, trailing: 7))
    }
}

struct TimersPage: View {
    @Environment(HubStore.self) private var store
    @State private var asking: TaskTimer?
    var hub: Hub
    var now: Date

    var body: some View {
        if hub.timers.isEmpty {
            Text(hub.open ? "No timers yet." : "Timers rest while the store is closed.").multilineTextAlignment(.center).foregroundStyle(Look.quiet)
        } else {
            List(hub.timers) { t in
                row(t).listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Look.card))
            }
            .confirmationDialog(asking?.name ?? "", isPresented: .init(get: { asking != nil }, set: { if !$0 { asking = nil } }), presenting: asking) { t in
                Button("Reset now") { Task { await store.reset(t.id) } }
            } message: { t in
                Text(t.words(at: now).prefix(1).uppercased() + t.words(at: now).dropFirst() + ".")
            }
        }
    }

    // One over its time resets on one tap; any other asks first, so a brush of
    // the wrist never restarts it.
    @ViewBuilder private func row(_ t: TaskTimer) -> some View {
        let over = t.isOver(at: now), soon = { if case .soon = t.standing(at: now) { return true } else { return false } }()
        let color = over ? Look.red : soon ? Look.amber : Look.blue
        let line = HubRow(title: t.name, detail: t.words(at: now), tone: over ? Look.red : soon ? Look.amber : Look.quiet,
                          action: over ? "Reset" : nil, color: Look.act, tap: { Task { await store.reset(t.id) } }) {
            Ring(part: over ? 1 : t.gone(at: now), color: color, width: 5) { EmptyView() }
        }
        if over { line } else { Button { asking = t } label: { line }.buttonStyle(.plain) }
    }
}

struct BreaksPage: View {
    @Environment(HubStore.self) private var store
    var hub: Hub
    var now: Date

    var body: some View {
        let out = hub.onBreak(at: now), front = hub.breaksToCome("foh"), kitchen = hub.breaksToCome("boh")
        if out.isEmpty && front.isEmpty && kitchen.isEmpty {
            Text("No breaks left to run right now.").multilineTextAlignment(.center).foregroundStyle(Look.quiet)
        } else {
            List {
                ForEach(out) { b in
                    HubRow(title: b.short, detail: "back at \(HubClock.short(b.until!))", action: "Done", tap: { Task { await store.done(b) } }) {
                        Ring(part: b.until!.timeIntervalSince(now) / Break.length, color: Look.blue, width: 4) {
                            Text("\(Int((b.until!.timeIntervalSince(now) / 60).rounded(.up)))").font(Look.words(13, .footnote, bold: true))
                        }
                    }
                    .swipeActions { Button("Not on break") { Task { await store.cancel(b) } } }
                    .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Look.card))
                }
                coming("Front", front)
                coming("Kitchen", kitchen)
            }
            .listSectionSpacing(4)
        }
    }

    @ViewBuilder private func coming(_ name: String, _ people: [Break]) -> some View {
        if !people.isEmpty {
            Section {
                ForEach(people) { b in
                    HubRow(title: b.short, detail: b.since.map { "on since \(HubClock.short($0))" } ?? "", action: "Start", tap: { Task { await store.start(b) } }) {
                        Text(b.initials).font(Look.words(13, .footnote, bold: true)).frame(width: 30, height: 30).background(Look.button, in: Circle())
                    }
                    .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Look.card))
                }
            } header: {
                Text(name).font(Look.words(13, .footnote, bold: true)).foregroundStyle(Look.blue)
            }
        }
    }
}

struct FloorPage: View {
    @Environment(HubStore.self) private var store
    @State private var leaving = false
    var hub: Hub

    var body: some View {
        ScrollView {
            VStack(spacing: 6) {
                if let floor = hub.floor {
                    Text(floor.foh.daypart.uppercased()).font(Look.words(12, .caption, bold: true)).kerning(1).foregroundStyle(Look.blue)
                    HStack(spacing: 6) {
                        count(floor.foh.on, "Front on")
                        count(floor.boh.on, "Kitchen on")
                    }
                    spots(floor)
                } else {
                    Text("The store is closed.").foregroundStyle(Look.quiet).padding(.vertical, 24)
                }
                if !hub.me.isEmpty {
                    Button("Signed in as \(hub.me)") { leaving = true }
                        .buttonStyle(.plain).font(Look.words(12, .caption2)).foregroundStyle(Look.quiet)
                        .frame(maxWidth: .infinity, minHeight: 44)
                }
            }
            .padding(.horizontal, 2)
        }
        .confirmationDialog("Sign out of Ops Hub on this watch?", isPresented: $leaving) {
            Button("Sign out", role: .destructive) { Task { await store.signOut() } }
        }
    }

    private func count(_ n: Int, _ words: String) -> some View {
        VStack(spacing: -2) {
            Text("\(n)").font(Look.slab(32, .largeTitle))
            Text(words).font(Look.words(13, .footnote)).foregroundStyle(Look.quiet)
        }
        .lineLimit(1).minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity).padding(.vertical, 6)
        .background(Look.card, in: RoundedRectangle(cornerRadius: 14))
    }

    private func spots(_ floor: Floor) -> some View {
        let n = floor.openSpots.count
        return VStack(spacing: 1) {
            Text(n == 0 ? "All spots filled" : n == 1 ? "1 open spot" : "\(n) open spots").font(Look.words(16, bold: true)).foregroundStyle(n == 0 ? Look.green : Look.red)
            if n > 0 { Text(floor.openNames).font(Look.words(13, .footnote)).multilineTextAlignment(.center) }
        }
        .frame(maxWidth: .infinity).padding(8)
        .background(n == 0 ? Look.card : Look.washedRed, in: RoundedRectangle(cornerRadius: 14))
    }
}
