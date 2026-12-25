import SwiftUI
import WidgetKit

/// The watch face's line: the one thing the app would open on.
struct FaceEntry: TimelineEntry {
    var date: Date
    var reading: Reading
}

struct FaceProvider: TimelineProvider {
    private static let signedOut = Reading(title: "Ops Hub", detail: "Tap to sign in", color: Look.blue, part: 0, symbol: "person.fill")

    func placeholder(in context: Context) -> FaceEntry {
        FaceEntry(date: .now, reading: Reading(.covered(nil), at: .now))
    }

    func getSnapshot(in context: Context, completion: @escaping (FaceEntry) -> Void) {
        completion(entry(HubClient.shared.lastHub, at: .now))
    }

    /// Asks the hub, else goes by its last answer. A minute an entry, so
    /// "4 min over" counts up by itself between asks.
    func getTimeline(in context: Context, completion: @escaping (Timeline<FaceEntry>) -> Void) {
        Task {
            var hub: Hub?
            if HubClient.shared.signedIn {
                hub = (try? await HubClient.shared.read()) ?? HubClient.shared.lastHub
            }
            let now = Date.now
            let entries = (0..<30).map { entry(hub, at: now.addingTimeInterval(Double($0) * 60)) }
            completion(Timeline(entries: hub == nil ? [entries[0]] : entries, policy: .after(now.addingTimeInterval(15 * 60))))
        }
    }

    private func entry(_ hub: Hub?, at date: Date) -> FaceEntry {
        FaceEntry(date: date, reading: hub.map { Reading($0.rightNow(at: date), at: date) } ?? Self.signedOut)
    }
}

struct FaceView: View {
    @Environment(\.widgetFamily) private var family
    var entry: FaceEntry

    var body: some View {
        let r = entry.reading
        switch family {
        case .accessoryInline:
            Text("\(r.title), \(r.detail)")
        case .accessoryRectangular:
            FaceLine(reading: r)
        default:
            Ring(part: r.part, color: r.color, width: 5) {
                Image(systemName: r.symbol).font(.system(size: 16, weight: .semibold))
            }
            .accessibilityLabel("\(r.title), \(r.detail)")
        }
    }
}

@main
struct OpsHubFace: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OpsHubFace", provider: FaceProvider()) { entry in
            FaceView(entry: entry).containerBackground(Look.card, for: .widget)
        }
        .configurationDisplayName("Right now")
        .description("The one thing that needs you.")
        .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryCorner, .accessoryInline])
    }
}
