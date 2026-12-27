import SwiftUI
import WidgetKit
import ActivityKit
import AppIntents

/// 計分版 Live Activity: the score and both clocks on the Lock Screen and in the Dynamic Island.
/// Expanded and on the Lock Screen (iOS 17): +1 AWAY · −1 復原 · start/pause · +1 HOME.
/// The clocks count down by themselves (Text(timerInterval:)); the app only sends a new state
/// when something changes. State and buttons: ios/App/App/LiveScore.swift.

@main
struct LiveScoreBundle: WidgetBundle {
    var body: some Widget {
        LiveScoreWidget()
    }
}

private enum Look {
    static let away = Color(red: 0x16 / 255, green: 0x8a / 255, blue: 0xe2 / 255)
    static let home = Color(red: 0xbb / 255, green: 0x32 / 255, blue: 0x32 / 255)
    /// brighter team colours for text on the Dynamic Island's black
    static let awayText = Color(red: 0x4f / 255, green: 0xae / 255, blue: 0xf5 / 255)
    static let homeText = Color(red: 0xe8 / 255, green: 0x5a / 255, blue: 0x5a / 255)
    static let shot = Color(red: 0xe2 / 255, green: 0x3a / 255, blue: 0x3a / 255)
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
    /// 中文 in Chiron
    static func chiron(_ size: CGFloat) -> Font { .custom("ChironHeiHK-Bold", size: size) }
}

/// The state as it should look now: after the moment the clocks stop by themselves the activity goes
/// stale, and is drawn paused at that moment.
private struct Board {
    let s: ScoreboardAttributes.ContentState
    let running: Bool
    let since: Date
    let gameEnd: Date
    let shotEnd: Date
    let pauseAt: Date?

    init(_ s: ScoreboardAttributes.ContentState, stale: Bool) {
        self.s = s
        if s.running, stale, let stop = s.stopAt {
            running = false
            since = stop
            gameEnd = max(stop, s.gameEnd)
            shotEnd = max(stop, s.shotEnd)
            pauseAt = stop
        } else {
            running = s.running
            since = s.since
            gameEnd = s.gameEnd
            shotEnd = s.shotEnd
            pauseAt = s.running ? s.stopAt : s.since
        }
    }

    var gameRange: ClosedRange<Date> { since...max(since, gameEnd) }
    var shotRange: ClosedRange<Date> { since...max(since, shotEnd) }
    var shotLeft: Double { max(0, shotEnd.timeIntervalSince(since)) }
}

struct LiveScoreWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ScoreboardAttributes.self) { context in
            LockScreenView(b: Board(context.state, stale: context.isStale))
                .activityBackgroundTint(Look.home)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let b = Board(context.state, stale: context.isStale)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    TeamScore(label: "AWAY", score: b.s.away, color: Look.awayText)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    TeamScore(label: "HOME", score: b.s.home, color: Look.homeText)
                }
                DynamicIslandExpandedRegion(.center) {
                    Clocks(b: b, size: 26)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Buttons(b: b, glass: Color.white.opacity(0.16))
                        .padding(.top, 4)
                }
            } compactLeading: {
                Text("\(b.s.away)")
                    .font(Look.display(15))
                    .foregroundStyle(Look.awayText)
                    .contentTransition(.numericText())
            } compactTrailing: {
                Text("\(b.s.home)")
                    .font(Look.display(15))
                    .foregroundStyle(Look.homeText)
                    .contentTransition(.numericText())
            } minimal: {
                VStack(spacing: -1) {
                    Text("\(b.s.away)").foregroundStyle(Look.awayText)
                    Text("\(b.s.home)").foregroundStyle(Look.homeText)
                }
                .font(Look.display(9))
                .minimumScaleFactor(0.6)
            }
            .keylineTint(Look.home)
        }
    }
}

private struct TeamScore: View {
    let label: String
    let score: Int
    let color: Color

    var body: some View {
        VStack(spacing: 0) {
            Text(label)
                .font(Look.display(12))
                .foregroundStyle(color)
            Text("\(score)")
                .font(Look.display(34))
                .foregroundStyle(.white)
                .contentTransition(.numericText())
                .minimumScaleFactor(0.6)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity)
    }
}

/// The game clock, and under it the red 進攻計時 bar with its seconds.
private struct Clocks: View {
    let b: Board
    let size: CGFloat

    var body: some View {
        VStack(spacing: 5) {
            Text(timerInterval: b.gameRange, pauseTime: b.pauseAt, countsDown: true, showsHours: false)
                .font(Look.display(size))
                .monospacedDigit()
                .multilineTextAlignment(.center)
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
            if b.s.shotOn {
                HStack(spacing: 6) {
                    Text("進攻")
                        .font(Look.chiron(10))
                        .foregroundStyle(.white.opacity(0.75))
                    ShotBar(b: b)
                        .frame(maxWidth: 74)
                    // "0:14" with the "0:" cut off, so it reads like a shot clock
                    Text(timerInterval: b.shotRange, pauseTime: b.pauseAt, countsDown: true, showsHours: false)
                        .font(Look.display(12))
                        .monospacedDigit()
                        .multilineTextAlignment(.trailing)
                        .foregroundStyle(.white)
                        .frame(width: 18, alignment: .trailing)
                        .clipped()
                }
            }
        }
    }
}

private struct ShotBar: View {
    let b: Board

    var body: some View {
        Group {
            if b.running {
                ProgressView(timerInterval: b.shotRange, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
            } else {
                ProgressView(value: min(b.shotLeft, b.s.shotTotal), total: max(1, b.s.shotTotal))
            }
        }
        .progressViewStyle(.linear)
        .tint(Look.shot)
    }
}

/// +1 AWAY · −1 復原 · start/pause · +1 HOME (the buttons need iOS 17).
private struct Buttons: View {
    let b: Board
    let glass: Color
    /// +1 in the team colours (the Dynamic Island's black); on the gradient they'd vanish into it
    var teams = true

    var body: some View {
        if #available(iOS 17.0, *) {
            HStack(spacing: 8) {
                Button(intent: LiveScorePointIntent(team: "away")) {
                    Pill(fill: teams ? Look.away : glass) { Text("+1").font(Look.display(15)) }
                }
                Button(intent: LiveScoreUndoIntent()) {
                    Pill(fill: glass) { Text("−1 復原").font(Look.chiron(13)) }
                }
                .disabled(!b.s.canUndo)
                .opacity(b.s.canUndo ? 1 : 0.4)
                Button(intent: LiveScoreClockIntent()) {
                    Image(systemName: b.running ? "pause.fill" : "play.fill")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(.black)
                        .frame(width: 38, height: 38)
                        .background(Circle().fill(.white))
                }
                Button(intent: LiveScorePointIntent(team: "home")) {
                    Pill(fill: teams ? Look.home : glass) { Text("+1").font(Look.display(15)) }
                }
            }
            .buttonStyle(.plain)
            .foregroundStyle(.white)
        }
    }
}

private struct Pill<Label: View>: View {
    let fill: Color
    @ViewBuilder let label: Label

    var body: some View {
        label
            .lineLimit(1)
            .frame(maxWidth: .infinity, minHeight: 38)
            .background(Capsule().fill(fill))
    }
}

/// Lock Screen / Notification Center: the pill's gradient, scores either side, clocks in the middle,
/// the buttons underneath.
private struct LockScreenView: View {
    let b: Board

    var body: some View {
        VStack(spacing: 12) {
            HStack(alignment: .center) {
                TeamScore(label: "AWAY", score: b.s.away, color: .white.opacity(0.85))
                Clocks(b: b, size: 28)
                    .frame(maxWidth: .infinity)
                    .layoutPriority(1)
                TeamScore(label: "HOME", score: b.s.home, color: .white.opacity(0.85))
            }
            Buttons(b: b, glass: Color.black.opacity(0.28), teams: false)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .background(Look.pill)
    }
}
