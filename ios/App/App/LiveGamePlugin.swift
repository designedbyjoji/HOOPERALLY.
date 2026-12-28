import UIKit
import ActivityKit
import Capacitor

/// The page's side of 球局倒數 (LiveGame.swift):
/// - `show({ gameId, userId, state })`: start the countdown for that game, or update it (one game at a time:
///   a countdown for another game is taken down).
/// - `end()`: take it down (no game coming up).
/// Events: `token` { gameId, token } — the push token the server updates it with (api saveLiveActivity);
/// `open` { hash } — the countdown was tapped: the page to show (kept until the page listens).
@objc(LiveGamePlugin)
public class LiveGamePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiveGamePlugin"
    public let jsName = "LiveGame"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
    ]

    /// activities whose push token is being watched
    private var watching = Set<String>()

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(openURL(_:)), name: .capacitorOpenURL, object: nil)
        // launched by tapping the countdown: the link came before this plugin was listening
        if let url = ApplicationDelegateProxy.shared.lastURL { open(url) }
        if #available(iOS 16.2, *) {
            // countdowns left from before the app was closed: their tokens come again
            for activity in LiveGameActivity.all { watch(activity) }
        }
    }

    /// hooperally://game/<id>, the countdown's link
    @objc private func openURL(_ note: Notification) {
        if let url = (note.object as? [String: Any])?["url"] as? URL { open(url) }
    }

    private func open(_ url: URL) {
        guard url.scheme == "hooperally", url.host == "game",
              let id = url.pathComponents.dropFirst().first else { return }
        notifyListeners("open", data: ["hash": "/game/\(id)"], retainUntilConsumed: true)
    }

    @available(iOS 16.2, *)
    private func watch(_ activity: Activity<GameCountdownAttributes>) {
        guard !watching.contains(activity.id) else { return }
        watching.insert(activity.id)
        let gameId = activity.attributes.gameId
        Task { [weak self] in
            for await data in activity.pushTokenUpdates {
                let token = data.map { String(format: "%02x", $0) }.joined()
                self?.notifyListeners("token", data: ["gameId": gameId, "token": token], retainUntilConsumed: true)
            }
        }
    }

    @objc func show(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve(["shown": false]) }
        guard let gameId = call.getString("gameId"),
              let userId = call.getString("userId"),
              let raw = call.getObject("state"),
              let data = try? JSONSerialization.data(withJSONObject: raw),
              let state = try? JSONDecoder().decode(GameCountdownAttributes.ContentState.self, from: data) else {
            return call.reject("bad state")
        }
        Task {
            var current: Activity<GameCountdownAttributes>?
            for activity in LiveGameActivity.all {
                if activity.attributes.gameId == gameId && activity.attributes.userId == userId && current == nil { current = activity }
                else { await activity.end(nil, dismissalPolicy: .immediate) }
            }
            if let activity = current {
                // nothing new: leave it be (the page calls this on every refresh). Past its stale date
                // (it started or ended, and the system may not have drawn it again): draw it again.
                let stale = activity.content.staleDate.map { $0 <= Date() } ?? false
                if activity.content.state != state || stale { await activity.update(LiveGameActivity.content(state)) }
                return call.resolve(["shown": true])
            }
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { return call.resolve(["shown": false]) }
            do {
                let activity = try Activity.request(
                    attributes: GameCountdownAttributes(gameId: gameId, userId: userId),
                    content: LiveGameActivity.content(state),
                    pushType: .token
                )
                watch(activity)
                call.resolve(["shown": true])
            } catch {
                call.resolve(["shown": false, "error": error.localizedDescription])
            }
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve() }
        Task {
            for activity in LiveGameActivity.all { await activity.end(nil, dismissalPolicy: .immediate) }
            call.resolve()
        }
    }
}
