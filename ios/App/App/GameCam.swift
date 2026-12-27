import UIKit
import AVFoundation
import CoreImage
import Capacitor

/// 賽事錄影's camera in the app: the phone's own camera (AVFoundation), not the web page's.
/// The picture shows behind the page (the page is see-through where it should show), so it's as sharp
/// and smooth as the phone's camera app; the page keeps drawing the scorebug and the buttons over it.
/// While recording, each camera frame gets the brand mark and the latest picture of the scorebug (both
/// sent from the page as PNGs, the scorebug only when what it shows changes) laid over it, and is written
/// as a 1920 × 1080 HEVC video with the microphone's sound. The file is written in fragments, so a
/// recording the app was closed during is still there, up to the last few seconds, to offer back.
@objc(GameCamPlugin)
public class GameCamPlugin: CAPPlugin, CAPBridgedPlugin, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
    public let identifier = "GameCamPlugin"
    public let jsName = "GameCam"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "layout", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "zoom", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "brand", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "overlay", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "record", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "probe", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
    ]

    /// the recording's picture, as the page's scorebug is laid out (scorebug.ts FRAME)
    private static let W = 1920
    private static let H = 1080
    private static let BITRATE = 12_000_000

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "hooperally.gamecam.session")
    /// camera frames, sound and the writer: all on this one queue
    private let dataQueue = DispatchQueue(label: "hooperally.gamecam.data", qos: .userInitiated)
    private let videoOut = AVCaptureVideoDataOutput()
    private let audioOut = AVCaptureAudioDataOutput()
    private var device: AVCaptureDevice?
    private var configured = false
    private var hasAudio = false
    /// the camera's zoom factor at "1×" (with an ultra-wide built in, its own 1 is the ultra-wide's 0.5×)
    private var base: CGFloat = 1
    private var savedAudio: (category: AVAudioSession.Category, mode: AVAudioSession.Mode, options: AVAudioSession.CategoryOptions)?

    // the picture behind the page (main thread)
    private var backdrop: UIView?
    private var preview: AVCaptureVideoPreviewLayer?
    private var savedWeb: (opaque: Bool, bg: UIColor?, scrollBg: UIColor?)?

    // the recording (dataQueue)
    private var writer: AVAssetWriter?
    private var videoIn: AVAssetWriterInput?
    private var audioIn: AVAssetWriterInput?
    private var adaptor: AVAssetWriterInputPixelBufferAdaptor?
    private var recording = false
    private var started = false
    private var recURL: URL?
    private lazy var ci = CIContext(options: [.cacheIntermediates: false])
    private let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

    // the page's pictures over the video
    private let lock = NSLock()
    private var brandImage: CIImage?
    private var bugImage: CIImage?

    private lazy var folder: URL = {
        var dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("recordings", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? dir.setResourceValues(values)
        return dir
    }()

    // MARK: the camera

    /**
     * Opens the camera (asking for it and the microphone the first time) and shows it behind the page.
     * `keep`: a recording to keep (offered back); any other left in the folder is removed.
     * Resolves { min, max, presets } (zooms as the phone's camera app numbers them) and { audio }.
     */
    @objc func start(_ call: CAPPluginCall) {
        let keep = call.getString("keep")
        if let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) {
            for f in files where f.path != keep && !(recording && f == recURL) { try? FileManager.default.removeItem(at: f) }
        }
        AVCaptureDevice.requestAccess(for: .video) { ok in
            guard ok else {
                call.reject("相機權限被拒絕", "denied")
                return
            }
            AVCaptureDevice.requestAccess(for: .audio) { mic in
                self.sessionQueue.async {
                    if !self.configured {
                        do {
                            try self.configure(mic: mic)
                        } catch {
                            call.reject((error as? CamError)?.message ?? "相機無法啟動")
                            return
                        }
                    }
                    self.takeAudio()
                    if !self.session.isRunning { self.session.startRunning() }
                    let zooms = self.zooms()
                    DispatchQueue.main.async {
                        self.showPreview()
                        call.resolve(["min": zooms.min, "max": zooms.max, "presets": zooms.presets, "audio": self.hasAudio])
                    }
                }
            }
        }
    }

    private struct CamError: Error { let message: String }

    private func configure(mic: Bool) throws {
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        // the sound is set up here, so the page's own sounds still play from the speaker
        session.automaticallyConfiguresApplicationAudioSession = false
        if session.canSetSessionPreset(.hd1920x1080) { session.sessionPreset = .hd1920x1080 } else { session.sessionPreset = .high }

        // the camera that switches lenses by itself as the zoom changes, as the phone's camera app does
        let types: [AVCaptureDevice.DeviceType] = [.builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera, .builtInWideAngleCamera]
        guard let dev = types.lazy.compactMap({ AVCaptureDevice.default($0, for: .video, position: .back) }).first else {
            throw CamError(message: "找不到相機。")
        }
        let input = try AVCaptureDeviceInput(device: dev)
        guard session.canAddInput(input) else { throw CamError(message: "相機無法啟動") }
        session.addInput(input)
        device = dev
        let hasWide = dev.constituentDevices.contains { $0.deviceType == .builtInUltraWideCamera }
        if hasWide, let first = dev.virtualDeviceSwitchOverVideoZoomFactors.first {
            base = CGFloat(truncating: first)
        } else {
            base = 1
        }

        try dev.lockForConfiguration()
        if dev.isFocusModeSupported(.continuousAutoFocus) { dev.focusMode = .continuousAutoFocus }
        if dev.isSmoothAutoFocusSupported { dev.isSmoothAutoFocusEnabled = true }
        if dev.isExposureModeSupported(.continuousAutoExposure) { dev.exposureMode = .continuousAutoExposure }
        dev.videoZoomFactor = min(max(base, dev.minAvailableVideoZoomFactor), dev.maxAvailableVideoZoomFactor)
        let fps = CMTime(value: 1, timescale: 30)
        if dev.activeFormat.videoSupportedFrameRateRanges.contains(where: { $0.minFrameRate <= 30 && $0.maxFrameRate >= 30 }) {
            dev.activeVideoMinFrameDuration = fps
            dev.activeVideoMaxFrameDuration = fps
        }
        dev.unlockForConfiguration()

        videoOut.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
        videoOut.alwaysDiscardsLateVideoFrames = true
        videoOut.setSampleBufferDelegate(self, queue: dataQueue)
        guard session.canAddOutput(videoOut) else { throw CamError(message: "相機無法啟動") }
        session.addOutput(videoOut)
        if let c = videoOut.connection(with: .video), c.isVideoStabilizationSupported {
            c.preferredVideoStabilizationMode = .auto
        }

        if mic, let micDev = AVCaptureDevice.default(for: .audio), let micIn = try? AVCaptureDeviceInput(device: micDev), session.canAddInput(micIn) {
            session.addInput(micIn)
            audioOut.setSampleBufferDelegate(self, queue: dataQueue)
            if session.canAddOutput(audioOut) {
                session.addOutput(audioOut)
                hasAudio = true
            }
        }
        configured = true
    }

    /** The microphone on, the page's own sounds still out of the speaker; and back as it was. */
    private func takeAudio() {
        guard hasAudio, savedAudio == nil else { return }
        let s = AVAudioSession.sharedInstance()
        savedAudio = (s.category, s.mode, s.categoryOptions)
        try? s.setCategory(.playAndRecord, mode: .videoRecording, options: [.defaultToSpeaker, .mixWithOthers, .allowBluetoothA2DP])
        try? s.setActive(true)
    }

    private func giveAudio() {
        guard let a = savedAudio else { return }
        savedAudio = nil
        try? AVAudioSession.sharedInstance().setCategory(a.category, mode: a.mode, options: a.options)
    }

    /** The zoom's range and the preset buttons, in the phone's camera app's numbers (1 = the main lens). */
    private func zooms() -> (min: Double, max: Double, presets: [Double]) {
        guard let d = device else { return (1, 5, [1, 2]) }
        let lo = Double(d.minAvailableVideoZoomFactor / base)
        let hi = min(10, Double(d.maxAvailableVideoZoomFactor / base))
        var presets: [Double] = []
        if lo < 0.99 { presets.append((lo * 10).rounded() / 10) }
        presets += [1, 2]
        // a telephoto lens: its own button (3×, 5×)
        for s in d.virtualDeviceSwitchOverVideoZoomFactors.dropFirst(base > 1 ? 1 : 0) {
            let v = (Double(truncating: s) / Double(base) * 10).rounded() / 10
            if v > 2.05 && v <= hi { presets.append(v) }
        }
        return (lo, hi, presets)
    }

    private func showPreview() {
        guard let web = bridge?.webView else { return }
        if backdrop == nil {
            let view = UIView(frame: web.bounds)
            view.backgroundColor = .black
            view.isUserInteractionEnabled = false
            view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            let layer = AVCaptureVideoPreviewLayer(session: session)
            layer.videoGravity = .resizeAspectFill
            layer.frame = .zero
            view.layer.addSublayer(layer)
            web.insertSubview(view, at: 0)
            backdrop = view
            preview = layer
        }
        if savedWeb == nil {
            savedWeb = (web.isOpaque, web.backgroundColor, web.scrollView.backgroundColor)
            web.isOpaque = false
            web.backgroundColor = .clear
            web.scrollView.backgroundColor = .clear
        }
    }

    private func hidePreview() {
        backdrop?.removeFromSuperview()
        backdrop = nil
        preview = nil
        if let web = bridge?.webView, let s = savedWeb {
            web.isOpaque = s.opaque
            web.backgroundColor = s.bg
            web.scrollView.backgroundColor = s.scrollBg
        }
        savedWeb = nil
    }

    /** The picture's place on the page (CSS pixels, `vw` the page's width), and the screen's way up. */
    @objc func layout(_ call: CAPPluginCall) {
        let x = call.getDouble("x") ?? 0, y = call.getDouble("y") ?? 0
        let w = call.getDouble("w") ?? 0, h = call.getDouble("h") ?? 0
        let vw = call.getDouble("vw") ?? 0
        DispatchQueue.main.async {
            guard let web = self.bridge?.webView, let layer = self.preview else {
                call.resolve()
                return
            }
            let k = vw > 0 ? web.bounds.width / CGFloat(vw) : 1
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            layer.frame = CGRect(x: x * k, y: y * k, width: w * k, height: h * k)
            CATransaction.commit()
            let o = web.window?.windowScene?.interfaceOrientation ?? .landscapeRight
            self.turn(layer.connection, o)
            self.sessionQueue.async { self.turn(self.videoOut.connection(with: .video), o) }
            call.resolve()
        }
    }

    /** The picture the right way up for the screen as it is held. */
    private func turn(_ c: AVCaptureConnection?, _ o: UIInterfaceOrientation) {
        guard let c else { return }
        if #available(iOS 17.0, *) {
            let angle: CGFloat
            switch o {
            case .portrait: angle = 90
            case .portraitUpsideDown: angle = 270
            case .landscapeLeft: angle = 180
            default: angle = 0
            }
            if c.isVideoRotationAngleSupported(angle), c.videoRotationAngle != angle { c.videoRotationAngle = angle }
        } else if c.isVideoOrientationSupported, let v = AVCaptureVideoOrientation(rawValue: o.rawValue), c.videoOrientation != v {
            c.videoOrientation = v
        }
    }

    /** Zoom to `z` (the camera app's numbers). Resolves the zoom it went to. */
    @objc func zoom(_ call: CAPPluginCall) {
        let z = CGFloat(call.getDouble("z") ?? 1)
        sessionQueue.async {
            guard let d = self.device else {
                call.resolve(["z": 1])
                return
            }
            let f = min(max(z * self.base, d.minAvailableVideoZoomFactor), min(d.maxAvailableVideoZoomFactor, 10 * self.base))
            if (try? d.lockForConfiguration()) != nil {
                d.videoZoomFactor = f
                d.unlockForConfiguration()
            }
            call.resolve(["z": Double(f / self.base)])
        }
    }

    /** The camera off for a while (the recording being reviewed), and back on. */
    @objc func pause(_ call: CAPPluginCall) {
        sessionQueue.async {
            if self.session.isRunning { self.session.stopRunning() }
            call.resolve()
        }
    }

    @objc func resume(_ call: CAPPluginCall) {
        sessionQueue.async {
            if self.configured && !self.session.isRunning { self.session.startRunning() }
            call.resolve()
        }
    }

    /** Leaving the page: a recording still going is finished (and offered back next time), the camera closed. */
    @objc func stop(_ call: CAPPluginCall) {
        dataQueue.async { self.endRecording(nil) }
        sessionQueue.async {
            if self.session.isRunning { self.session.stopRunning() }
            self.giveAudio()
        }
        DispatchQueue.main.async {
            self.hidePreview()
            call.resolve()
        }
    }

    // MARK: the page's pictures over the video

    /** The brand mark: a PNG the frame's size, over all of it. */
    @objc func brand(_ call: CAPPluginCall) {
        guard let b64 = call.getString("png"), let data = Data(base64Encoded: b64), let img = CIImage(data: data) else {
            call.reject("品牌圖不正確")
            return
        }
        let e = img.extent
        let fitted = img.transformed(by: CGAffineTransform(scaleX: CGFloat(Self.W) / e.width, y: CGFloat(Self.H) / e.height))
        lock.lock()
        brandImage = fitted
        lock.unlock()
        call.resolve()
    }

    /** The scorebug as it is now: a PNG of its box, its top left at x, y (pixels of the frame). Empty: none. */
    @objc func overlay(_ call: CAPPluginCall) {
        let b64 = call.getString("png") ?? ""
        var placed: CIImage?
        if !b64.isEmpty {
            guard let data = Data(base64Encoded: b64), let img = CIImage(data: data) else {
                call.reject("計分條圖不正確")
                return
            }
            let x = CGFloat(call.getDouble("x") ?? 0), y = CGFloat(call.getDouble("y") ?? 0)
            // Core Image's y runs up from the bottom
            placed = img.transformed(by: CGAffineTransform(translationX: x - img.extent.minX, y: CGFloat(Self.H) - y - img.extent.height - img.extent.minY))
        }
        lock.lock()
        bugImage = placed
        lock.unlock()
        call.resolve()
    }

    // MARK: recording

    @objc func record(_ call: CAPPluginCall) {
        dataQueue.async {
            guard !self.recording else {
                call.reject("已經在錄影")
                return
            }
            let stamp = Int(Date().timeIntervalSince1970)
            let url = self.folder.appendingPathComponent("game-\(stamp).mov")
            do {
                let w = try AVAssetWriter(outputURL: url, fileType: .mov)
                // written in pieces as it goes: a recording cut short (the app closed) still plays
                w.movieFragmentInterval = CMTime(seconds: 2, preferredTimescale: 600)
                let video = AVAssetWriterInput(mediaType: .video, outputSettings: [
                    AVVideoCodecKey: AVVideoCodecType.hevc,
                    AVVideoWidthKey: Self.W,
                    AVVideoHeightKey: Self.H,
                    AVVideoColorPropertiesKey: [
                        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
                    ],
                    AVVideoCompressionPropertiesKey: [
                        AVVideoAverageBitRateKey: Self.BITRATE,
                        AVVideoExpectedSourceFrameRateKey: 30,
                        // a key frame every second, so 精華 can be cut out without re-encoding
                        AVVideoMaxKeyFrameIntervalKey: 30,
                    ],
                ])
                video.expectsMediaDataInRealTime = true
                guard w.canAdd(video) else { throw CamError(message: "無法開始錄影") }
                w.add(video)
                let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
                    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                    kCVPixelBufferWidthKey as String: Self.W,
                    kCVPixelBufferHeightKey as String: Self.H,
                    kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
                ])
                var audio: AVAssetWriterInput?
                if self.hasAudio {
                    let recommended = self.audioOut.recommendedAudioSettingsForAssetWriter(writingTo: .mov)
                    let settings = recommended ?? [
                        AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44_100, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 128_000,
                    ]
                    let a = AVAssetWriterInput(mediaType: .audio, outputSettings: settings)
                    a.expectsMediaDataInRealTime = true
                    if w.canAdd(a) {
                        w.add(a)
                        audio = a
                    }
                }
                self.writer = w
                self.videoIn = video
                self.audioIn = audio
                self.adaptor = adaptor
                self.recURL = url
                self.started = false
                self.recording = true
                call.resolve(["path": url.path])
            } catch {
                try? FileManager.default.removeItem(at: url)
                call.reject("無法開始錄影")
            }
        }
    }

    /** Ends the recording. Resolves { path, duration }. */
    @objc func finish(_ call: CAPPluginCall) {
        dataQueue.async { self.endRecording(call) }
    }

    /** dataQueue: finishes the file (and answers `call`, if there is one). */
    private func endRecording(_ call: CAPPluginCall?) {
        guard recording, let w = writer, let url = recURL else {
            call?.reject("沒有進行中的錄影")
            return
        }
        recording = false
        let wasStarted = started
        let video = videoIn, audio = audioIn
        writer = nil
        videoIn = nil
        audioIn = nil
        adaptor = nil
        recURL = nil
        started = false
        guard wasStarted, w.status == .writing else {
            w.cancelWriting()
            try? FileManager.default.removeItem(at: url)
            call?.reject("錄影失敗，請再試一次")
            return
        }
        video?.markAsFinished()
        audio?.markAsFinished()
        w.finishWriting {
            guard let call else { return }
            if w.status == .completed {
                call.resolve(["path": url.path, "duration": CMTimeGetSeconds(AVURLAsset(url: url).duration)])
            } else {
                call.reject("錄影失敗，請再試一次")
            }
        }
    }

    public func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard recording, let w = writer else { return }
        let pts = CMSampleBufferGetPresentationTimeStamp(sample)
        if output === videoOut {
            guard let px = CMSampleBufferGetImageBuffer(sample) else { return }
            if !started {
                guard w.startWriting() else { return }
                w.startSession(atSourceTime: pts)
                started = true
            }
            guard w.status == .writing, let video = videoIn, video.isReadyForMoreMediaData,
                  let adaptor, let pool = adaptor.pixelBufferPool else { return }
            var made: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
            guard let out = made else { return }
            ci.render(compose(px), to: out, bounds: CGRect(x: 0, y: 0, width: Self.W, height: Self.H), colorSpace: sRGB)
            adaptor.append(out, withPresentationTime: pts)
        } else if output === audioOut {
            guard started, w.status == .writing, let audio = audioIn, audio.isReadyForMoreMediaData else { return }
            audio.append(sample)
        }
    }

    /** A camera frame filling the 16 : 9 picture (centred, as the preview shows it), the page's pictures over it. */
    private func compose(_ px: CVPixelBuffer) -> CIImage {
        let W = CGFloat(Self.W), H = CGFloat(Self.H)
        var img = CIImage(cvPixelBuffer: px)
        let e = img.extent
        let k = max(W / e.width, H / e.height)
        img = img
            .transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
            .transformed(by: CGAffineTransform(scaleX: k, y: k))
            .transformed(by: CGAffineTransform(translationX: (W - e.width * k) / 2, y: (H - e.height * k) / 2))
            .cropped(to: CGRect(x: 0, y: 0, width: W, height: H))
        lock.lock()
        let brand = brandImage, bug = bugImage
        lock.unlock()
        if let brand { img = brand.composited(over: img) }
        if let bug { img = bug.composited(over: img) }
        return img
    }

    // MARK: recordings kept

    /** A recording in the folder: { duration }, or rejected if it isn't there (or doesn't play). */
    @objc func probe(_ call: CAPPluginCall) {
        guard let path = call.getString("path"), path.hasPrefix(folder.path), FileManager.default.fileExists(atPath: path) else {
            call.reject("找不到錄影")
            return
        }
        let d = CMTimeGetSeconds(AVURLAsset(url: URL(fileURLWithPath: path)).duration)
        guard d.isFinite, d > 0.5 else {
            call.reject("錄影無法播放")
            return
        }
        call.resolve(["duration": d])
    }

    @objc func remove(_ call: CAPPluginCall) {
        if let path = call.getString("path"), path.hasPrefix(folder.path) {
            try? FileManager.default.removeItem(atPath: path)
        }
        call.resolve()
    }
}
