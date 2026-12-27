import SwiftUI
import WidgetKit
import ActivityKit

/// 球局倒數: the next game the player is in, on the Lock Screen and in the Dynamic Island.
/// Before the start: the time until it starts; during the game: the time left; then 已結束.
/// A cancelled game says so until the countdown goes away. Tapping it opens the game.
/// State: ios/App/App/LiveGame.swift; started by the page, updated by the server's pushes.

private enum Phase {
    case before, playing, over, cancelled

    init(_ s: GameCountdownAttributes.ContentState, now: Date = Date()) {
        if s.cancelled { self = .cancelled }
        else if now < s.startDate { self = .before }
        else if now < s.endDate { self = .playing }
        else { self = .over }
    }

    var label: String {
        switch self {
        case .before: return "開打倒數"
        case .playing: return "比賽進行中"
        case .over: return "球局已結束"
        case .cancelled: return "球局已取消"
        }
    }
}

private let brand = Color(red: 0x64 / 255, green: 0x19 / 255, blue: 0x19 / 255)
private let accent = Color(red: 0xe8 / 255, green: 0x5a / 255, blue: 0x5a / 255)

private func clock(_ t: Double) -> String {
    let f = DateFormatter()
    f.dateFormat = "HH:mm"
    f.timeZone = .current
    return f.string(from: Date(timeIntervalSince1970: t))
}

struct LiveGameWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: GameCountdownAttributes.self) { context in
            LockView(s: context.state)
                .padding(.horizontal, 20)
                .padding(.top, 22)
                .padding(.bottom, 14)
                .background(brand)
                .activityBackgroundTint(brand)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(URL(string: "hooperally://game/\(context.attributes.gameId)"))
        } dynamicIsland: { context in
            let s = context.state
            let phase = Phase(s)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(s.title)
                            .font(Look.chiron(15))
                            .foregroundStyle(.white)
                        Text(s.court)
                            .font(Look.chiron(12))
                            .foregroundStyle(.white.opacity(0.7))
                    }
                    .lineLimit(1)
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Countdown(s: s, phase: phase, size: 22)
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack(spacing: 10) {
                        Text("\(clock(s.start)) - \(clock(s.end))")
                            .font(Look.chiron(12))
                            .foregroundStyle(.white.opacity(0.6))
                        Spacer(minLength: 0)
                        Players(s: s, empty: Color.white.opacity(0.2))
                    }
                    .padding(.horizontal, 4)
                    .padding(.top, 6)
                }
            } compactLeading: {
                Image(systemName: "basketball.fill")
                    .foregroundStyle(accent)
            } compactTrailing: {
                CompactTime(s: s, phase: phase)
            } minimal: {
                Image(systemName: "basketball.fill")
                    .foregroundStyle(accent)
            }
            .widgetURL(URL(string: "hooperally://game/\(context.attributes.gameId)"))
            .keylineTint(accent)
        }
    }
}

/// The label over the big time: until the start, until the end, or that it's over / cancelled.
private struct Countdown: View {
    let s: GameCountdownAttributes.ContentState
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
                    Text(timerInterval: s.startDate...s.endDate, countsDown: true)
                case .over, .cancelled:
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

/// Collapsed Dynamic Island, right of the camera: the running time, or a word.
private struct CompactTime: View {
    let s: GameCountdownAttributes.ContentState
    let phase: Phase

    var body: some View {
        switch phase {
        case .before:
            Text(timerInterval: Date()...max(Date(), s.startDate), countsDown: true)
                .font(Look.display(13))
                .monospacedDigit()
                .multilineTextAlignment(.trailing)
                .foregroundStyle(.white)
                .frame(maxWidth: 62, alignment: .trailing)
        case .playing:
            Text("進行中").font(Look.chiron(12)).foregroundStyle(accent)
        case .over:
            Text("結束").font(Look.chiron(12)).foregroundStyle(.white.opacity(0.6))
        case .cancelled:
            Text("取消").font(Look.chiron(12)).foregroundStyle(.white.opacity(0.6))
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

/// Lock Screen: the name and the countdown on top; the court, then the time with the spots taken beside it;
/// the wordmark at the foot. About 154 pt high (the Lock Screen allows 160).
private struct LockView: View {
    let s: GameCountdownAttributes.ContentState

    /// How far down 開打倒數 sits so its top lines up with the top of the name's letters.
    /// Chiron's line starts 1.16 em above the baseline; capitals reach 0.725 em and 漢字 0.855 em,
    /// so the room above them is 10.4 pt (capitals at 24 pt) or 7.3 pt (漢字 at 24 pt), against
    /// 4.0 pt above 開打倒數 at 13 pt.
    private var countdownDrop: CGFloat {
        let first = s.title.unicodeScalars.first { !$0.properties.isWhitespace }
        let hanzi = first.map { (0x2E80...0x9FFF).contains($0.value) || (0xF900...0xFAFF).contains($0.value) } ?? false
        return hanzi ? 3.3 : 6.4
    }

    var body: some View {
        let phase = Phase(s)
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 12) {
                Text(s.title)
                    .font(Look.chironHeavy(24))
                    .foregroundStyle(phase == .cancelled ? .white.opacity(0.6) : .white)
                    .strikethrough(phase == .cancelled)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Spacer(minLength: 0)
                Countdown(s: s, phase: phase, size: 20, gap: 8)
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
                    Players(s: s, empty: Color.black.opacity(0.45))
                }
            }
            .padding(.top, 5)
            Text("HOOPERALLY.")
                .font(Look.display(8))
                .tracking(1.2)
                .foregroundStyle(.white.opacity(0.5))
                .frame(maxWidth: .infinity)
                .padding(.top, 12)
        }
    }
}
