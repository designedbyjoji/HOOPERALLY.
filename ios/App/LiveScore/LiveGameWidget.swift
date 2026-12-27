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
                .padding(16)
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
                        Text("\(clock(s.start)) – \(clock(s.end))")
                            .font(Look.display(12))
                            .foregroundStyle(.white.opacity(0.85))
                        Players(s: s, track: Color.white.opacity(0.18))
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

    var body: some View {
        VStack(alignment: .trailing, spacing: 2) {
            Text(phase.label)
                .font(Look.chiron(11))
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

/// "7 / 10 人" with a bar of the spots taken.
private struct Players: View {
    let s: GameCountdownAttributes.ContentState
    let track: Color

    var body: some View {
        HStack(spacing: 8) {
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(track)
                    Capsule()
                        .fill(Color.white)
                        .frame(width: geo.size.width * min(1, Double(s.players) / Double(max(1, s.capacity))))
                }
            }
            .frame(height: 5)
            (Text("\(s.players) / \(s.capacity)").font(Look.display(12)) + Text(" 人").font(Look.chiron(12)))
                .foregroundStyle(.white)
                .fixedSize()
        }
    }
}

/// Lock Screen: the game on the left, the countdown on the right, the spots taken underneath.
private struct LockView: View {
    let s: GameCountdownAttributes.ContentState

    var body: some View {
        let phase = Phase(s)
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("HOOPERALLY.")
                        .font(Look.display(9))
                        .tracking(1.2)
                        .foregroundStyle(.white.opacity(0.55))
                    Text(s.title)
                        .font(Look.chiron(18))
                        .foregroundStyle(phase == .cancelled ? .white.opacity(0.6) : .white)
                        .strikethrough(phase == .cancelled)
                    Text(s.court)
                        .font(Look.chiron(13))
                        .foregroundStyle(.white.opacity(0.75))
                    Text("\(clock(s.start)) – \(clock(s.end))")
                        .font(Look.display(12))
                        .foregroundStyle(.white.opacity(0.75))
                }
                .lineLimit(1)
                Spacer(minLength: 0)
                Countdown(s: s, phase: phase, size: 28)
            }
            if phase != .cancelled {
                Players(s: s, track: Color.black.opacity(0.3))
            }
        }
    }
}
