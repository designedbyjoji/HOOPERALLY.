import Foundation
import ActivityKit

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

        var startDate: Date { Date(timeIntervalSince1970: start) }
        var endDate: Date { Date(timeIntervalSince1970: end) }
    }

    var gameId: String
}

@available(iOS 16.2, *)
enum LiveGameActivity {
    static var all: [Activity<GameCountdownAttributes>] { Activity<GameCountdownAttributes>.activities }

    /// Goes stale at the start (the view switches to the time left in the game) and again at the end.
    static func content(_ s: GameCountdownAttributes.ContentState) -> ActivityContent<GameCountdownAttributes.ContentState> {
        let now = Date().timeIntervalSince1970
        return ActivityContent(state: s, staleDate: Date(timeIntervalSince1970: now < s.start ? s.start : s.end))
    }
}
