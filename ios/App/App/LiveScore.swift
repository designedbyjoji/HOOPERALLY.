import Foundation
import ActivityKit
import AppIntents
import UserNotifications

/// 計分版 on the Lock Screen and in the Dynamic Island (Live Activity).
/// This file is built into both the app and the LiveScore widget extension: the widget draws
/// `ScoreboardAttributes.ContentState`, and the buttons' intents run in the app's process, where
/// they change the saved score and update the activity. The page (Scoreboard.tsx) sends its state
/// over through LiveScorePlugin and takes back what the buttons changed while it was away.

struct ScoreboardAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var away: Int
        var home: Int
        /// the game clock is in use (started at least once since it was set): the layout with the
        /// time and start/pause; otherwise only the scores, for keeping score without a clock
        var clockOn: Bool
        var running: Bool
        /// game clock seconds left, as of now (paused: what it shows)
        var left: Double
        /// running: when the game clock reads 0
        var gameEnd: Date
        /// running: the moment the clock stops by itself (game clock or shot clock at 0)
        var stopAt: Date?
    }
}

/// The scoreboard as the page keeps it (Scoreboard.tsx `Saved`), times in ms like there.
struct LiveScoreState: Codable {
    var away: Int = 0
    var home: Int = 0
    var total: Double = 15 * 60
    var left: Double = 15 * 60 * 1000
    var endAt: Double?
    var shotTotal: Double = 24
    var shotAnchor: Double = 15 * 60 * 1000
    var shotOn: Bool = true
    /// which team scored each point still on the board, oldest first: what −1 takes back
    var log: [String] = []

    static func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }

    /// game-clock ms-left at which the shot clock runs out
    private var shotStop: Double { shotAnchor - shotTotal * 1000 }

    /// running: when (ms) the clocks stop by themselves, the same rule as the page
    var stopAtMs: Double? {
        guard let end = endAt else { return nil }
        if shotOn && shotStop > 0 { return end - shotStop }
        return end
    }

    /// A clock that ran out while nobody looked: stop it where the page would have.
    mutating func settle(_ now: Double = nowMs()) {
        guard let end = endAt else { return }
        if end <= now {
            left = 0
            endAt = nil
        } else if shotOn && shotStop > 0 && end - now <= shotStop {
            left = shotStop
            endAt = nil
        }
    }

    mutating func score(_ team: String) {
        if team == "away" { away += 1 } else { home += 1 }
        log.append(team)
        if log.count > 50 { log.removeFirst(log.count - 50) }
    }

    /// One point off `team`, and off the end of the log (the page's takeBack).
    mutating func takeBack(_ team: String) {
        if team == "away" {
            guard away > 0 else { return }
            away -= 1
        } else {
            guard home > 0 else { return }
            home -= 1
        }
        if let i = log.lastIndex(of: team) { log.remove(at: i) }
    }

    /// The page's toggleClock.
    mutating func toggle(_ now: Double = nowMs()) {
        settle(now)
        if let end = endAt {
            left = max(0, end - now)
            endAt = nil
            return
        }
        let from = left > 0 ? left : total * 1000
        let shotOut = shotTotal * 1000 - (shotAnchor - left) <= 0
        if !(left > 0 && !shotOut) { shotAnchor = from }
        left = from
        endAt = now + from
    }

    var content: ScoreboardAttributes.ContentState {
        let now = LiveScoreState.nowMs()
        let gameLeft = endAt.map { max(0, $0 - now) } ?? left
        return .init(
            away: away,
            home: home,
            clockOn: endAt != nil || left != total * 1000,
            running: endAt != nil,
            left: gameLeft / 1000,
            gameEnd: Date(timeIntervalSince1970: (endAt ?? now) / 1000),
            stopAt: stopAtMs.map { Date(timeIntervalSince1970: $0 / 1000) }
        )
    }
}

/// Where the app keeps the scoreboard for the Live Activity, and whether its buttons changed it
/// since the page last looked (`dirty`).
enum LiveScoreStore {
    private static let stateKey = "liveScore.state"
    private static let dirtyKey = "liveScore.dirty"
    static let changed = Notification.Name("LiveScoreChanged")

    static var state: LiveScoreState {
        get {
            guard let data = UserDefaults.standard.data(forKey: stateKey),
                  let s = try? JSONDecoder().decode(LiveScoreState.self, from: data) else { return LiveScoreState() }
            return s
        }
        set {
            if let data = try? JSONEncoder().encode(newValue) { UserDefaults.standard.set(data, forKey: stateKey) }
        }
    }

    static var dirty: Bool {
        get { UserDefaults.standard.bool(forKey: dirtyKey) }
        set { UserDefaults.standard.set(newValue, forKey: dirtyKey) }
    }

    /// A button on the Live Activity: change the score, show it, and tell the page.
    @available(iOS 16.2, *)
    static func apply(_ change: (inout LiveScoreState) -> Void) async {
        var s = state
        s.settle()
        change(&s)
        state = s
        dirty = true
        await LiveScoreActivity.show(s)
        // the buttons are only there while the app is away, so the buzzer stands in for the page's
        scheduleBuzzer()
        NotificationCenter.default.post(name: changed, object: nil)
    }

    static let buzzerId = "liveScore.buzzer"

    /// 「比賽時間到／進攻時間到」 at the moment a running clock stops by itself, while the app is away
    /// (LiveScorePlugin takes it back when the app comes back).
    static func scheduleBuzzer() {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [buzzerId])
        let s = state
        guard let stop = s.stopAtMs, let end = s.endAt else { return }
        let wait = stop / 1000 - Date().timeIntervalSince1970
        guard wait > 0.5 else { return }
        let content = UNMutableNotificationContent()
        content.title = "計分版"
        content.body = stop == end ? "比賽時間到" : "進攻時間到"
        content.sound = .default
        content.interruptionLevel = .timeSensitive
        center.add(UNNotificationRequest(identifier: buzzerId, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
    }
}

@available(iOS 16.2, *)
enum LiveScoreActivity {
    static var current: Activity<ScoreboardAttributes>? { Activity<ScoreboardAttributes>.activities.first }

    /// Start the activity, or update the one that is up.
    static func show(_ s: LiveScoreState) async {
        let content = ActivityContent(state: s.content, staleDate: s.content.stopAt)
        if let activity = current {
            await activity.update(content)
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        _ = try? Activity.request(attributes: ScoreboardAttributes(), content: content, pushType: nil)
    }

    static func end() async {
        for activity in Activity<ScoreboardAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}

// MARK: - The buttons (iOS 17): they run in the app's process, even when the app isn't open.

@available(iOS 17.0, *)
struct LiveScorePointIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "加 1 分"
    static var isDiscoverable = false

    @Parameter(title: "隊伍") var team: String

    init() {}
    init(team: String) { self.team = team }

    func perform() async throws -> some IntentResult {
        let team = self.team
        await LiveScoreStore.apply { $0.score(team) }
        return .result()
    }
}

@available(iOS 17.0, *)
struct LiveScoreMinusIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "扣 1 分"
    static var isDiscoverable = false

    @Parameter(title: "隊伍") var team: String

    init() {}
    init(team: String) { self.team = team }

    func perform() async throws -> some IntentResult {
        let team = self.team
        await LiveScoreStore.apply { $0.takeBack(team) }
        return .result()
    }
}

@available(iOS 17.0, *)
struct LiveScoreClockIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "開始或暫停計時"
    static var isDiscoverable = false

    func perform() async throws -> some IntentResult {
        await LiveScoreStore.apply { $0.toggle() }
        return .result()
    }
}
