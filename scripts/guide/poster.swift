// The still shown before a guide video plays. Usage: swift poster.swift a.mp4 b.mp4 …  → a.jpg b.jpg …
import AVFoundation
import AppKit

for path in CommandLine.arguments.dropFirst() {
  let url = URL(fileURLWithPath: path)
  let gen = AVAssetImageGenerator(asset: AVURLAsset(url: url))
  gen.maximumSize = CGSize(width: 720, height: 1280)
  gen.requestedTimeToleranceBefore = .zero
  gen.requestedTimeToleranceAfter = .zero
  // the first words are fully in by then
  let image = try gen.copyCGImage(at: CMTime(seconds: 1.2, preferredTimescale: 600), actualTime: nil)
  let jpg = NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.8])!
  try jpg.write(to: url.deletingPathExtension().appendingPathExtension("jpg"))
}
