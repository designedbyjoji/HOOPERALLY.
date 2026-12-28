import SwiftUI
import WidgetKit
import ActivityKit
import AppIntents

/// 球局倒數: the next game the player is in, on the Lock Screen and in the Dynamic Island.
/// Before the start: the time until it starts; during the game: 進行中; after it: W / L buttons to report
/// the result (iOS 17), then the result, for half an hour. A cancelled game says so until the countdown
/// goes away. Tapping it opens the game.
/// State: ios/App/App/LiveGame.swift; started by the page, updated by the server's pushes.

private enum Phase: Equatable {
    /// after the game: `report` until W / L is tapped, then `reported`
    case before, playing, report, reported(win: Bool), cancelled

    /// `now` a second ahead: the redraw at the start (the stale date) can come a moment early,
    /// and would then draw the countdown at 0:00 again
    init(_ s: GameCountdownAttributes.ContentState, now: Date = Date().addingTimeInterval(1)) {
        if s.cancelled { self = .cancelled }
        else if now < s.startDate { self = .before }
        else if now < s.endDate { self = .playing }
        else if let r = s.result { self = .reported(win: r == "win") }
        else { self = .report }
    }

    var label: String {
        switch self {
        case .before: return "開打倒數"
        case .playing: return "已開打"
        case .report: return "回報戰績"
        case .reported: return "已回報"
        case .cancelled: return "球局已取消"
        }
    }

    /// the app's card grey (from the start on), instead of the brand red
    var grey: Bool {
        switch self {
        case .playing, .report, .reported: return true
        default: return false
        }
    }
}

private let brand = Color(red: 0x64 / 255, green: 0x19 / 255, blue: 0x19 / 255)
/// a game in progress: the app's card grey, with its colour stroke (.ticket-live in index.css),
/// standing still (a Live Activity can't run an animation)
private let surface = Color(red: 0x16 / 255, green: 0x16 / 255, blue: 0x16 / 255)
private let liveStroke = AngularGradient(
    colors: [
        Color(red: 0xd9 / 255, green: 0x41 / 255, blue: 0x3a / 255),
        Color(red: 0xf2 / 255, green: 0xae / 255, blue: 0x3d / 255),
        Color(red: 0x16 / 255, green: 0x8a / 255, blue: 0xe2 / 255),
        Color(red: 0xd9 / 255, green: 0x41 / 255, blue: 0x3a / 255),
    ],
    center: .center
)
private let accent = Color(red: 0xe8 / 255, green: 0x5a / 255, blue: 0x5a / 255)
/// 我的戰績's W and L (.wl-mark in index.css)
private let winColor = Color(red: 0x5f / 255, green: 0xd2 / 255, blue: 0x7a / 255)
private let lossColor = Color(red: 0xd9 / 255, green: 0x41 / 255, blue: 0x3a / 255)

private func clock(_ t: Double) -> String {
    let f = DateFormatter()
    f.dateFormat = "HH:mm"
    f.timeZone = .current
    return f.string(from: Date(timeIntervalSince1970: t))
}

struct LiveGameWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: GameCountdownAttributes.self) { context in
            let phase = Phase(context.state)
            let live = phase == .playing
            GameBoard(s: context.state, ids: context.attributes, place: .lock)
                .padding(.horizontal, 20)
                .padding(.top, 22)
                .padding(.bottom, 14)
                .background(phase.grey ? surface : brand)
                .overlay {
                    if live { ContainerRelativeShape().strokeBorder(liveStroke, lineWidth: 2) }
                }
                .activityBackgroundTint(phase.grey ? surface : brand)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(URL(string: "hooperally://game/\(context.attributes.gameId)"))
        } dynamicIsland: { context in
            let s = context.state
            let phase = Phase(s)
            return DynamicIsland {
                // the same board as the Lock Screen, below the camera, without the wordmark
                DynamicIslandExpandedRegion(.bottom) {
                    GameBoard(s: s, ids: context.attributes, place: .island)
                        .padding(.horizontal, 6)
                        .padding(.bottom, 4)
                }
            } compactLeading: {
                Image(systemName: "basketball.fill")
                    .foregroundStyle(accent)
            } compactTrailing: {
                CompactTime(s: s, phase: phase)
            } minimal: {
                // sharing the island (a hotspot, a call…): the countdown in small, else the ball
                if phase == .before {
                    ShortTime(s: s, size: 15, width: 34, narrow: true)
                } else {
                    Image(systemName: "basketball.fill")
                        .foregroundStyle(accent)
                }
            }
            .widgetURL(URL(string: "hooperally://game/\(context.attributes.gameId)"))
            .keylineTint(accent)
        }
    }
}

/// The label over the big time: until the start, 進行中, the W / L buttons, the result, or cancelled.
private struct Countdown: View {
    let s: GameCountdownAttributes.ContentState
    let ids: GameCountdownAttributes
    let phase: Phase
    let size: CGFloat
    /// between the label and the time
    var gap: CGFloat = 2

    var body: some View {
        VStack(alignment: .trailing, spacing: gap) {
            Text(phase.label)
                .font(Look.chiron(size > 20 ? 13 : 11))
                .foregroundStyle(.white.opacity(0.7))
            Group {
                switch phase {
                case .before:
                    Text(timerInterval: Date()...max(Date(), s.startDate), countsDown: true)
                case .playing:
                    Text("進行中").font(Look.chironHeavy(size))
                case .report:
                    ResultButtons(ids: ids)
                case .reported(let win):
                    Text(win ? "W" : "L")
                        .font(Look.chironHeavy(size + 6))
                        .foregroundStyle(win ? winColor : lossColor)
                case .cancelled:
                    Text("—")
                }
            }
            .font(Look.display(size))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .multilineTextAlignment(.trailing)
            .foregroundStyle(phase == .cancelled ? .white.opacity(0.5) : .white)
            .frame(maxWidth: 130, alignment: .trailing)
        }
    }
}

/// W and L, as in 我的戰績: tapping one reports the game (LiveGameResultIntent, in the app's process).
/// Before iOS 17 a Live Activity has no buttons: it says to report in the app.
private struct ResultButtons: View {
    let ids: GameCountdownAttributes

    var body: some View {
        if #available(iOS 17.0, *) {
            HStack(spacing: 8) {
                mark("W", "win", winColor)
                mark("L", "loss", lossColor)
            }
        } else {
            Text("請到 App 回報").font(Look.chiron(13)).foregroundStyle(.white)
        }
    }

    @available(iOS 17.0, *)
    private func mark(_ letter: String, _ result: String, _ color: Color) -> some View {
        Button(intent: LiveGameResultIntent(gameId: ids.gameId, userId: ids.userId, result: result)) {
            Text(letter)
                .font(Look.chironHeavy(22))
                .foregroundStyle(color)
                .frame(width: 48, height: 32)
                .background(Capsule().fill(Color.white.opacity(0.1)))
        }
        .buttonStyle(.plain)
    }
}

/// Collapsed Dynamic Island, right of the camera: the running time, or a word.
private struct CompactTime: View {
    let s: GameCountdownAttributes.ContentState
    let phase: Phase

    var body: some View {
        switch phase {
        case .before:
            ShortTime(s: s, size: 16, width: 58)
        case .playing:
            Text("進行中").font(Look.chiron(12)).foregroundStyle(accent)
        case .report:
            Text("回報").font(Look.chiron(12)).foregroundStyle(accent)
        case .reported(let win):
            Text(win ? "W" : "L").font(Look.chironHeavy(15)).foregroundStyle(win ? winColor : lossColor)
        case .cancelled:
            Text("取消").font(Look.chiron(12)).foregroundStyle(.white.opacity(0.6))
        }
    }
}

/// The time until the start, short enough for the collapsed island: "1h" with an hour or more to go
/// (the activity is drawn again an hour before the start), then "56:49" counting down, in red.
private struct ShortTime: View {
    let s: GameCountdownAttributes.ContentState
    let size: CGFloat
    /// a fixed width for the running countdown, or the island squeezes it away
    let width: CGFloat
    /// the minimal island (about 36 pt): Dela's wide digits only fit "56:49" at 9 pt there, so the running
    /// countdown is in the system's condensed bold instead, at a little under `size`
    var narrow = false

    var body: some View {
        let left = s.start - Date().timeIntervalSince1970
        if left >= 3600 {
            Text("\(Int(left / 3600))h")
                .font(Look.display(size))
                .foregroundStyle(.white)
                .fixedSize()
        } else {
            Text(timerInterval: Date()...max(Date(), s.startDate), countsDown: true, showsHours: false)
                .font(narrow ? .system(size: size - 2, weight: .heavy).width(.condensed) : Look.display(size))
                .monospacedDigit()
                .multilineTextAlignment(.center)
                .foregroundStyle(accent)
                .minimumScaleFactor(0.6)
                .frame(width: width)
        }
    }
}

/// A dot for each spot (filled: taken), then "4/6 人".
private struct Players: View {
    let s: GameCountdownAttributes.ContentState
    let empty: Color
    /// smaller dots for a big game (up to 30), so they still fit on one line
    private var dot: CGFloat { s.capacity > 16 ? 4 : 6 }

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: s.capacity > 16 ? 2 : 2.5) {
                ForEach(0..<max(1, s.capacity), id: \.self) { i in
                    Circle()
                        .fill(i < s.players ? Color.white.opacity(0.8) : empty)
                        .frame(width: dot, height: dot)
                }
            }
            Text("\(s.players)/\(s.capacity) 人")
                .font(Look.chiron(11))
                .foregroundStyle(.white)
                .fixedSize()
        }
    }
}

/// The name and the countdown on top; the court, then the time with the spots taken beside it.
/// On the Lock Screen also the wordmark at the foot: about 154 pt high there (it allows 160).
/// Expanded in the Dynamic Island: the same, a size smaller, on black.
private struct GameBoard: View {
    enum Place { case lock, island }

    let s: GameCountdownAttributes.ContentState
    let ids: GameCountdownAttributes
    let place: Place

    private var titleSize: CGFloat { place == .lock ? 24 : 20 }

    /// How far down 開打倒數 sits so its top lines up with the top of the name's letters.
    /// Chiron's line starts 1.16 em above the baseline; capitals reach 0.725 em and 漢字 0.855 em,
    /// so the room above them is 0.435 em (capitals) or 0.305 em (漢字) of the name's size, against
    /// 3.4 pt above 開打倒數 (11 pt, 0.31 em).
    private var countdownDrop: CGFloat {
        let first = s.title.unicodeScalars.first { !$0.properties.isWhitespace }
        let hanzi = first.map { (0x2E80...0x9FFF).contains($0.value) || (0xF900...0xFAFF).contains($0.value) } ?? false
        let room = (hanzi ? 0.305 : 0.435) * titleSize
        return max(0, room - 3.4)
    }

    var body: some View {
        let phase = Phase(s)
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 12) {
                Text(s.title)
                    .font(Look.chironHeavy(titleSize))
                    .foregroundStyle(phase == .cancelled ? .white.opacity(0.6) : .white)
                    .strikethrough(phase == .cancelled)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Spacer(minLength: 0)
                Countdown(s: s, ids: ids, phase: phase, size: 20, gap: phase == .report ? 6 : 8)
                    .padding(.top, countdownDrop)
            }
            Text(s.court)
                .font(Look.chiron(12))
                .foregroundStyle(.white.opacity(0.6))
                .lineLimit(1)
                .padding(.top, 8)
            HStack(alignment: .center, spacing: 12) {
                Text("\(clock(s.start)) - \(clock(s.end))")
                    .font(Look.chiron(12))
                    .foregroundStyle(.white.opacity(0.6))
                Spacer(minLength: 0)
                if phase != .cancelled {
                    Players(s: s, empty: place == .lock && !phase.grey ? Color.black.opacity(0.45) : Color.white.opacity(0.2))
                }
            }
            .padding(.top, 5)
            if place == .lock {
                Text("HOOPERALLY.")
                    .font(Look.display(8))
                    .tracking(1.2)
                    .foregroundStyle(.white.opacity(0.5))
                    .frame(maxWidth: .infinity)
                    .padding(.top, 12)
            }
        }
    }
}
