import SwiftUI
import UserNotifications
import WatchKit

@main
struct OpsHubApp: App {
    @WKApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @Environment(\.scenePhase) private var phase
    @State private var store = HubStore.shared

    var body: some Scene {
        WindowGroup {
            Group {
                #if DEBUG
                if Demo.page == "face" { FaceLine(reading: Reading(store.hub!.rightNow(at: .now), at: .now)).padding(8).background(Look.card, in: RoundedRectangle(cornerRadius: 18)) } else { screen }
                #else
                screen
                #endif
            }
            .environment(store)
            .font(Look.words(16))
            .task(id: phase) {
                // On screen it asks every half minute, as the phones do.
                while phase == .active, !Task.isCancelled {
                    await store.refresh()
                    try? await Task.sleep(for: .seconds(30))
                }
            }
        }
        .backgroundTask(.appRefresh("hub")) {
            await HubStore.shared.refresh()
        }
    }
}

extension OpsHubApp {
    @ViewBuilder private var screen: some View {
        if store.signedIn { Pages() } else { PinPad() }
    }
}

final class AppDelegate: NSObject, WKApplicationDelegate, UNUserNotificationCenterDelegate {
    func applicationDidFinishLaunching() {
        Alerts.register(delegate: self)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    /// "Reset" on the buzz itself.
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard response.actionIdentifier == Alerts.resetAction,
              let timer = response.notification.request.content.userInfo["timer"] as? String else { return }
        await HubStore.shared.reset(timer)
    }
}
