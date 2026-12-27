import SwiftUI
import WidgetKit
import ActivityKit
import AppIntents

/// 計分版 Live Activity: the score on the Lock Screen and in the Dynamic Island.
/// Each team: its name, its score, and +1 / -1 (iOS 17). With the game clock in use, the time and
/// start/pause sit in the middle; without it, only the scores. The shot clock stays in the app.
/// The running clock counts down by itself (Text(timerInterval:)); the app only sends a new state
/// when something changes. State and buttons: ios/App/App/LiveScore.swift.

@main
struct LiveScoreBundle: WidgetBundle {
    var body: some Widget {
        LiveScoreWidget()
        LiveGameWidget()
    }
}

enum Look {
    static let away = Color(red: 0x16 / 255, green: 0x8a / 255, blue: 0xe2 / 255)
    static let home = Color(red: 0xbb / 255, green: 0x32 / 255, blue: 0x32 / 255)
    /// brighter team colours for text on the Dynamic Island's black
    static let awayText = Color(red: 0x4f / 255, green: 0xae / 255, blue: 0xf5 / 255)
    static let homeText = Color(red: 0xe8 / 255, green: 0x5a / 255, blue: 0x5a / 255)
    static let ink = Color(red: 0x16 / 255, green: 0x16 / 255, blue: 0x16 / 255)
    /// the scoreboard pill's gradient, left to right
    static let pill = LinearGradient(
        stops: [
            .init(color: away, location: 0),
            .init(color: Color(red: 0x5f / 255, green: 0x6a / 255, blue: 0x9e / 255), location: 0.45),
            .init(color: Color(red: 0x82 / 255, green: 0x51 / 255, blue: 0x6a / 255), location: 0.58),
            .init(color: home, location: 1),
        ],
        startPoint: .leading, endPoint: .trailing
    )

    static func display(_ size: CGFloat) -> Font { .custom("DelaGothicOne-Regular", size: size) }
    /// 中文 in Chiron (the common characters are in the bundled font; rarer ones fall back to the system's)
    static func chiron(_ size: CGFloat) -> Font { .custom("ChironHeiHK-Bold", size: size) }
    /// the heaviest Chiron, for a game's name
    static func chironHeavy(_ size: CGFloat) -> Font { .custom("ChironHeiHK-Heavy", size: size) }
}

/// The clock as it should look now: after the moment it stops by itself the activity goes stale,
/// and is drawn paused at that moment.
private struct Clock {
    let running: Bool
    /// seconds shown while paused
    let left: Double
    let range: ClosedRange<Date>

    init(_ s: ScoreboardAttributes.ContentState, stale: Bool) {
        if s.running, stale, let stop = s.stopAt {
            running = false
            left = max(0, s.gameEnd.timeIntervalSince(stop))
        } else {
            running = s.running
            left = s.left
        }
        let end = s.running ? s.gameEnd : Date()
        range = min(end, end.addingTimeInterval(-s.left))...end
    }

    /// "10:00", like the running timer
    var text: String {
        let t = Int(left.rounded(.up))
        return String(format: "%d:%02d", t / 60, t % 60)
    }
}

/// Where the board is drawn: the Lock Screen's gradient, or the Dynamic Island's black.
private enum Place { case lock, island }

struct LiveScoreWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ScoreboardAttributes.self) { context in
            BoardView(s: context.state, clock: Clock(context.state, stale: context.isStale), place: .lock)
                .padding(.horizontal, 18)
                .padding(.top, 16)
                .padding(.bottom, 10)
                .background(Look.pill)
                .activityBackgroundTint(Look.ink)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    BoardView(s: s, clock: Clock(s, stale: context.isStale), place: .island)
                        .padding(.bottom, 4)
                }
            } compactLeading: {
                Text("\(s.away)")
                    .font(Look.display(15))
                    .foregroundStyle(Look.awayText)
                    .contentTransition(.numericText())
            } compactTrailing: {
                Text("\(s.home)")
                    .font(Look.display(15))
                    .foregroundStyle(Look.homeText)
                    .contentTransition(.numericText())
            } minimal: {
                VStack(spacing: -1) {
                    Text("\(s.away)").foregroundStyle(Look.awayText)
                    Text("\(s.home)").foregroundStyle(Look.homeText)
                }
                .font(Look.display(9))
                .minimumScaleFactor(0.6)
            }
            .keylineTint(Look.home)
        }
    }
}

private struct BoardView: View {
    let s: ScoreboardAttributes.ContentState
    let clock: Clock
    let place: Place

    var body: some View {
        VStack(spacing: 6) {
            HStack(alignment: .bottom, spacing: 0) {
                TeamView(team: "away", score: s.away, place: place)
                if s.clockOn {
                    ClockView(clock: clock)
                        .fixedSize()
                        .padding(.bottom, 0)
                }
                TeamView(team: "home", score: s.home, place: place)
            }
            if place == .lock {
                Text("HOOPERALLY.")
                    .font(Look.display(9))
                    .tracking(1.2)
                    .foregroundStyle(.white.opacity(0.55))
            }
        }
    }
}

/// AWAY / HOME, the score, and +1 / -1 under it.
private struct TeamView: View {
    let team: String
    let score: Int
    let place: Place

    var body: some View {
        VStack(spacing: 6) {
            Text(team == "away" ? "AWAY" : "HOME")
                .font(Look.display(15))
                .foregroundStyle(place == .lock ? .white : (team == "away" ? Look.awayText : Look.homeText))
            Text("\(score)")
                .font(Look.display(34))
                .foregroundStyle(.white)
                .contentTransition(.numericText())
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            if #available(iOS 17.0, *) {
                HStack(spacing: 6) {
                    Button(intent: LiveScorePointIntent(team: team)) { Chip(text: "+1", fill: fill) }
                    Button(intent: LiveScoreMinusIntent(team: team)) { Chip(text: "-1", fill: fill) }
                        .disabled(score == 0)
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity)
    }

    /// darkened gradient on the Lock Screen; the team colour on the Dynamic Island's black
    private var fill: Color {
        if place == .lock { return Color.black.opacity(0.38) }
        return (team == "away" ? Look.away : Look.home).opacity(0.45)
    }
}

private struct Chip: View {
    let text: String
    let fill: Color

    var body: some View {
        Text(text)
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: 50, height: 30)
            .background(Capsule().fill(fill))
    }
}

/// The game clock, and start/pause under it.
private struct ClockView: View {
    let clock: Clock

    var body: some View {
        VStack(spacing: 10) {
            Group {
                if clock.running {
                    Text(timerInterval: clock.range, countsDown: true, showsHours: false)
                } else {
                    Text(clock.text)
                }
            }
            .font(.system(size: 19, weight: .medium))
            .monospacedDigit()
            .multilineTextAlignment(.center)
            .foregroundStyle(.white)
            .frame(width: 72)
            if #available(iOS 17.0, *) {
                Button(intent: LiveScoreClockIntent()) {
                    Image(systemName: clock.running ? "pause.fill" : "play.fill")
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 36, height: 36)
                        .background(Circle().fill(Look.ink))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.bottom, 0)
    }
}
