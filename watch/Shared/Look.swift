import SwiftUI
import UIKit

/// The hub's dark colors, one meaning each: red needs someone, amber is close,
/// green is covered, blue is a plain reading (static/css/dark.css).
enum Look {
    static let card = Color(hex: 0x142238)
    static let button = Color(hex: 0x2A3B5C)
    static let track = Color(hex: 0x24344F)
    static let washedRed = Color(hex: 0x3D1826)
    static let red = Color(hex: 0xFF8FA6)
    static let act = Color(hex: 0xDD0031)
    static let amber = Color(hex: 0xF3C76A)
    static let green = Color(hex: 0x9FD9AE)
    static let blue = Color(hex: 0x7FC1E1)
    static let quiet = Color(hex: 0xB8C4D6)

    static func words(_ size: CGFloat, _ style: Font.TextStyle = .body, bold: Bool = false) -> Font {
        .custom(bold ? "Figtree-Bold" : "Figtree-Medium", size: size, relativeTo: style)
    }
    static func slab(_ size: CGFloat, _ style: Font.TextStyle = .headline) -> Font {
        // Figures all one height (CoreText's 21, 1), as the hub's "lnum": the
        // slab's own are old-style and dip under the line.
        let lining: [UIFontDescriptor.FeatureKey: Int] = [.type: 21, .selector: 1]
        let font = UIFont(descriptor: UIFontDescriptor(fontAttributes: [.name: "ZillaSlab-Bold", .featureSettings: [lining]]), size: size)
        return Font(UIFontMetrics(forTextStyle: style == .largeTitle ? .largeTitle : .headline).scaledFont(for: font))
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// One ring, how much of one thing is gone (the hub's `.hub-ring`).
struct Ring<Middle: View>: View {
    var part: Double
    var color: Color
    var width: CGFloat
    @ViewBuilder var middle: Middle

    var body: some View {
        ZStack {
            Circle().stroke(Look.track, lineWidth: width)
            Circle().trim(from: 0, to: part)
                .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
        .overlay { middle }        // laid over it, so what it says never sets its size
        .padding(width / 2)
    }
}

/// How the one thing reads, the same in the app and on the watch face.
struct Reading {
    var title: String
    var detail: String
    var color: Color
    var part: Double
    var symbol: String

    init(_ now: RightNow, at date: Date) {
        switch now {
        case .timer(let t):
            let over = t.isOver(at: date)
            self.init(title: t.name, detail: t.words(at: date), color: over ? Look.red : Look.amber, part: over ? 1 : t.gone(at: date), symbol: "timer")
        case .openSpots(let n, let names):
            self.init(title: n == 1 ? "1 open spot" : "\(n) open spots", detail: names, color: Look.red, part: 1, symbol: "person.fill.questionmark")
        case .covered(let next):
            self.init(title: "All covered", detail: next.map { "\($0.name) \($0.words(at: date))" } ?? "Nothing due", color: Look.green, part: 1, symbol: "checkmark")
        case .closed:
            self.init(title: "Closed", detail: "Rest up", color: Look.blue, part: 0, symbol: "moon.fill")
        }
    }

    init(title: String, detail: String, color: Color, part: Double, symbol: String) {
        (self.title, self.detail, self.color, self.part, self.symbol) = (title, detail, color, part, symbol)
    }
}

/// The line on the watch face: the one thing and how it stands.
struct FaceLine: View {
    var reading: Reading

    var body: some View {
        HStack(spacing: 8) {
            Ring(part: reading.part, color: reading.color, width: 5) {
                Image(systemName: reading.symbol).font(.system(size: 14, weight: .semibold))
            }
            .frame(width: 42, height: 42)
            VStack(alignment: .leading, spacing: 1) {
                Text(reading.title).font(Look.words(16, bold: true)).minimumScaleFactor(0.8)
                Text(reading.detail).font(Look.words(14)).foregroundStyle(reading.color)
            }
            .lineLimit(1)
            Spacer(minLength: 0)
        }
    }
}
