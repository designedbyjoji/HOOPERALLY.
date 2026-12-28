import Foundation
import ActivityKit
import AppIntents

/// 球局倒數 on the Lock Screen and in the Dynamic Island (Live Activity) for the next game the player is in.
/// Built into both the app and the LiveScore widget extension (which draws it, LiveGameWidget.swift).
/// The page starts it (src/lib/liveGame.ts, through LiveGamePlugin); the server updates it by push when
/// the game changes (api/_lib/liveActivity.ts sends this ContentState as JSON, so its keys and types
/// must stay in step there; times are epoch seconds, not Date, for that reason).
struct GameCountdownAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var title: String
        var court: String
        /// epoch seconds
        var start: Double
        var end: Double
        var players: Int
        var capacity: Int
        /// the host cancelled it: shown for a while, then gone
        var cancelled: Bool
        /// after the game: "win" / "loss" once reported with the W / L buttons (missing from the server's pushes)
        var result: String?

        var startDate: Date { Date(timeIntervalSince1970: start) }
        var endDate: Date { Date(timeIntervalSince1970: end) }
    }

    var gameId: String
    /// the account in the game (several can be signed in on a phone): W / L reports for it
    var userId: String
}

@available(iOS 16.2, *)
enum LiveGameActivity {
    static var all: [Activity<GameCountdownAttributes>] { Activity<GameCountdownAttributes>.activities }

    /// Goes stale, so it is drawn again, at each moment its look changes: an hour before the start
    /// (the collapsed island goes from "1h" to a running countdown), at the start, and at the end.
    /// The server works out the same (api/_lib/liveActivity.ts, staleAt).
    static func content(_ s: GameCountdownAttributes.ContentState) -> ActivityContent<GameCountdownAttributes.ContentState> {
        let now = Date().timeIntervalSince1970
        let next = [s.start - 3600, s.start, s.end].first { $0 > now } ?? s.end
        return ActivityContent(state: s, staleDate: Date(timeIntervalSince1970: next))
    }
}

// MARK: - W / L after the game (iOS 17): runs in the app's process, even when the app isn't open.

@available(iOS 17.0, *)
struct LiveGameResultIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "回報戰績"
    static var isDiscoverable = false

    @Parameter(title: "球局") var gameId: String
    @Parameter(title: "帳號") var userId: String
    @Parameter(title: "結果") var result: String

    init() {}
    init(gameId: String, userId: String, result: String) {
        self.gameId = gameId
        self.userId = userId
        self.result = result
    }

    /// The tap shows at once ("已回報" with the W / L, the buttons gone, so a second tap can't send another
    /// result), then the same setResult the page sends goes out (signed in with the app's session cookie,
    /// kept by CapacitorCookies). Sent: it goes away half an hour later. Not sent: the buttons come back.
    func perform() async throws -> some IntentResult {
        guard await LiveGameReporting.shared.begin(gameId) else { return .result() }
        let activities = LiveGameActivity.all.filter { $0.attributes.gameId == gameId && $0.content.state.result == nil }
        guard !activities.isEmpty else {
            await LiveGameReporting.shared.finish(gameId)
            return .result()
        }
        for activity in activities {
            var state = activity.content.state
            state.result = result
            await activity.update(ActivityContent(state: state, staleDate: nil))
        }

        var ok = false
        do {
            var req = URLRequest(url: URL(string: "https://hooperally.com/api/action")!)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "content-type")
            req.httpBody = try JSONSerialization.data(withJSONObject: [
                "type": "setResult", "gameId": gameId, "userId": userId, "result": result,
            ])
            req.timeoutInterval = 15
            let (data, response) = try await URLSession.shared.data(for: req)
            ok = (response as? HTTPURLResponse)?.statusCode == 200
                && ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any])?["ok"] as? Bool == true
        } catch {}

        for activity in activities {
            var state = activity.content.state
            if ok {
                state.result = result
                await activity.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(30 * 60)))
            } else {
                state.result = nil
                await activity.update(LiveGameActivity.content(state))
            }
        }
        await LiveGameReporting.shared.finish(gameId)
        return .result()
    }
}

/// One report at a time per game: taps that come while one is being sent are dropped.
@available(iOS 17.0, *)
actor LiveGameReporting {
    static let shared = LiveGameReporting()
    private var sending: Set<String> = []

    func begin(_ gameId: String) -> Bool { sending.insert(gameId).inserted }
    func finish(_ gameId: String) { sending.remove(gameId) }
}
