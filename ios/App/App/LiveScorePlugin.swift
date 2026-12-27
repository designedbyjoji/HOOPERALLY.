import UIKit
import UserNotifications
import Capacitor

/// The page's side of the 計分版 Live Activity (LiveScore.swift):
/// - `update(state)`: start the activity, or show the page's new score and clocks on it.
///   While the activity's buttons have changes the page hasn't taken, it is left alone and
///   a `change` event asks the page to take them first.
/// - `take()`: what the buttons changed since the page last looked, or {} when nothing did.
/// - `end()`: take the activity down (leaving 計分版).
/// While the app is away and a clock runs, a local notification stands in for the page's buzzer.
@objc(LiveScorePlugin)
public class LiveScorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiveScorePlugin"
    public let jsName = "LiveScore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
    ]

    /// whether the page has the scoreboard up (between its first update and end)
    private var active = false

    override public func load() {
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(changed), name: LiveScoreStore.changed, object: nil)
        nc.addObserver(self, selector: #selector(wentAway), name: UIApplication.didEnterBackgroundNotification, object: nil)
        nc.addObserver(self, selector: #selector(cameBack), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func changed() {
        notifyListeners("change", data: [:])
    }

    @objc private func wentAway() {
        if active { LiveScoreStore.scheduleBuzzer() }
    }

    @objc private func cameBack() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [LiveScoreStore.buzzerId])
    }

    @objc func update(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve(["shown": false]) }
        guard let raw = call.getObject("state"),
              let data = try? JSONSerialization.data(withJSONObject: raw),
              let s = try? JSONDecoder().decode(LiveScoreState.self, from: data) else {
            return call.reject("bad state")
        }
        active = true
        if LiveScoreStore.dirty {
            notifyListeners("change", data: [:])
            return call.resolve(["shown": false])
        }
        LiveScoreStore.state = s
        Task {
            await LiveScoreActivity.show(s)
            call.resolve(["shown": LiveScoreActivity.current != nil])
        }
    }

    @objc func take(_ call: CAPPluginCall) {
        guard LiveScoreStore.dirty else { return call.resolve([:]) }
        LiveScoreStore.dirty = false
        var s = LiveScoreStore.state
        s.settle()
        call.resolve([
            "away": s.away,
            "home": s.home,
            "left": s.left,
            "endAt": s.endAt.map { $0 as Any } ?? NSNull(),
            "shotAnchor": s.shotAnchor,
            "log": s.log,
        ])
    }

    @objc func end(_ call: CAPPluginCall) {
        active = false
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [LiveScoreStore.buzzerId])
        guard #available(iOS 16.2, *) else { return call.resolve() }
        Task {
            await LiveScoreActivity.end()
            call.resolve()
        }
    }
}
