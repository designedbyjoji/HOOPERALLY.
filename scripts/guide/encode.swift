// Puts a guide video together from the recorder's folder (video.json): the screen's JPEG frames inside the
// phone, the caption above it, on the backdrop, as an H.264 MP4 at a steady 30 fps.
// record.mjs compiles and runs it: encode <folder> <out.mp4>
import AVFoundation
import AppKit

struct Frame: Decodable { let file: String; let t: Double }
struct Screen: Decodable { let w, h, x, y, r: Double }
struct Video: Decodable { let width, height: Int; let screen: Screen; let frames, captions: [Frame] }
let dir = URL(fileURLWithPath: CommandLine.arguments[1])
let out = URL(fileURLWithPath: CommandLine.arguments[2])
let video = try JSONDecoder().decode(Video.self, from: Data(contentsOf: dir.appendingPathComponent("video.json")))
let frames = video.frames
func image(_ f: Frame) -> CGImage {
  let src = CGImageSourceCreateWithURL(dir.appendingPathComponent(f.file) as CFURL, nil)!
  return CGImageSourceCreateImageAtIndex(src, 0, nil)!
}
let w = video.width, h = video.height
let rgb = CGColorSpace(name: CGColorSpace.sRGB)!
let layout = CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
/// drawn once into memory: a PNG drawn straight from its file is decoded again on every draw
func still(_ names: [String]) -> CGImage {
  let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: rgb, bitmapInfo: layout)!
  for n in names { c.draw(image(Frame(file: n, t: 0)), in: CGRect(x: 0, y: 0, width: w, height: h)) }
  return c.makeImage()!
}
let back = still(["back.png", "phone.png"])
let bar = still(["bar.png"]) // island, status bar and home indicator, over the screen
let captions = video.captions.map { (t: $0.t, image: still([$0.file])) }
let full = CGRect(x: 0, y: 0, width: w, height: h)
let sc = video.screen
let screen = CGRect(x: sc.x, y: Double(h) - sc.y - sc.h, width: sc.w, height: sc.h)
try? FileManager.default.removeItem(at: out)
let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 1_400_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel],
])
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
  kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h,
])
writer.add(input)
writer.startWriting()
writer.startSession(atSourceTime: .zero)
let total = Int(frames.last!.t * 30)
var i = 0
var last: (frame: Int, caption: Int, alpha: Double) = (-1, -1, -1)
var held: CVPixelBuffer?
for n in 0...total {
  autoreleasepool {
    while i + 1 < frames.count && frames[i + 1].t <= Double(n) / 30 { i += 1 }
    let now = Double(n) / 30
    let c = captions.lastIndex { $0.t <= now } ?? -1
    let alpha = c <= 0 ? 1 : min(1, (now - captions[c].t) / 0.25)
    while !input.isReadyForMoreMediaData { usleep(2000) }
    // nothing moved: the same picture again
    if let held, last == (i, c, alpha) {
      adaptor.append(held, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: 30))
      return
    }
    last = (i, c, alpha)
    var pb: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
    CVPixelBufferLockBaseAddress(pb!, [])
    let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pb!), width: w, height: h, bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(pb!), space: rgb, bitmapInfo: layout)!
    ctx.interpolationQuality = .medium
    ctx.draw(back, in: full)
    ctx.saveGState()
    ctx.addPath(CGPath(roundedRect: screen, cornerWidth: sc.r, cornerHeight: sc.r, transform: nil))
    ctx.clip()
    ctx.draw(image(frames[i]), in: screen)
    ctx.restoreGState()
    ctx.draw(bar, in: full)
    if c >= 0 {
      ctx.setAlpha(alpha)
      ctx.draw(captions[c].image, in: full)
    }
    CVPixelBufferUnlockBaseAddress(pb!, [])
    held = pb
    adaptor.append(pb!, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: 30))
  }
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
print(writer.status == .completed ? "\(w)x\(h), \(frames.count) frames, \(Double(total) / 30)s" : "failed: \(String(describing: writer.error))")
exit(writer.status == .completed ? 0 : 1)
