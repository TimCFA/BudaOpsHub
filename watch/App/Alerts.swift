import UserNotifications
import WatchKit

/// The buzz when a timer comes due or a break is over. Set on the watch from
/// the hub's last answer, and set again at every answer after it.
enum Alerts {
    static let resetAction = "reset"
    /// How often the watch asks for time in the background (watchOS decides).
    static let gap: TimeInterval = 15 * 60

    static func register(delegate: UNUserNotificationCenterDelegate) {
        let center = UNUserNotificationCenter.current()
        center.delegate = delegate
        let reset = UNNotificationAction(identifier: resetAction, title: "Reset")
        center.setNotificationCategories([UNNotificationCategory(identifier: "timer", actions: [reset], intentIdentifiers: [])])
    }

    static func ask() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    static func set(from hub: Hub?) {
        let center = UNUserNotificationCenter.current()
        center.removeAllPendingNotificationRequests()
        guard let hub else { return }
        for a in hub.alerts(at: .now, within: gap + 5 * 60) {
            let content = UNMutableNotificationContent()
            content.title = a.title
            content.body = a.body
            content.sound = .default
            if let timer = a.timer {
                content.categoryIdentifier = "timer"
                content.userInfo = ["timer": timer]
            }
            let wait = UNTimeIntervalNotificationTrigger(timeInterval: max(1, a.at.timeIntervalSinceNow), repeats: false)
            center.add(UNNotificationRequest(identifier: a.id, content: content, trigger: wait))
        }
        WKApplication.shared().scheduleBackgroundRefresh(withPreferredDate: .now.addingTimeInterval(gap), userInfo: "hub" as NSString) { _ in }
    }
}
