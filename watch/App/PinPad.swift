import SwiftUI

/// Signing in, once, with the clock-in PIN. It goes in at its sixth digit, as
/// on the hub's log in page.
struct PinPad: View {
    @Environment(HubStore.self) private var store
    @State private var pin = ""
    @State private var checking = false
    @State private var problem: String?

    private static let length = 6
    private static let keys = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["", "0", "back"]]

    var body: some View {
        NavigationStack {
            VStack(spacing: 4) {
                HStack(spacing: 7) {
                    ForEach(0..<Self.length, id: \.self) { i in
                        Circle().strokeBorder(Look.blue, lineWidth: 1.5)
                            .background(Circle().fill(i < pin.count ? Look.blue : .clear))
                            .frame(width: 8, height: 8)
                    }
                }
                .padding(.bottom, 2)
                .accessibilityElement()
                .accessibilityLabel("\(pin.count) of \(Self.length) digits")
                ForEach(Self.keys, id: \.self) { row in
                    HStack(spacing: 4) {
                        ForEach(row, id: \.self) { key($0) }
                    }
                }
            }
            .disabled(checking)
            .opacity(checking ? 0.5 : 1)
            .padding(.horizontal, 4)
            .ignoresSafeArea(edges: .bottom)
            .padding(.bottom, 6)
            .navigationTitle { Text("Clock-in PIN").foregroundStyle(Look.blue) }
            .navigationBarTitleDisplayMode(.inline)
            .alert(problem ?? "", isPresented: .init(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
                Button("OK") { problem = nil }
            }
        }
    }

    @ViewBuilder private func key(_ k: String) -> some View {
        if k.isEmpty {
            Color.clear
        } else {
            Button { tap(k) } label: {
                Group {
                    if k == "back" { Image(systemName: "delete.left").font(.system(size: 16, weight: .semibold)) } else { Text(k).font(Look.words(20, bold: true)) }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Look.card, in: RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(k == "back" ? "Delete" : k)
        }
    }

    private func tap(_ k: String) {
        if k == "back" { _ = pin.popLast(); return }
        guard pin.count < Self.length else { return }
        pin += k
        guard pin.count == Self.length else { return }
        checking = true
        Task {
            problem = await store.signIn(pin: pin)
            (pin, checking) = ("", false)
        }
    }
}
