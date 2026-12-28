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
        CAPPluginMethod(name: "setQuality", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "brand", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "overlay", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "record", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "probe", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
    ]

    /// The recording's size and frame rate: HD (1920 × 1080) or 4K (3840 × 2160), 30 or 60 fps.
    /// The page sends the scorebug drawn at this size.
    private struct Quality: Equatable {
        var res: String
        var fps: Int
        var w: Int { res == "4k" ? 3840 : 1920 }
        var h: Int { res == "4k" ? 2160 : 1080 }
        /// HEVC, about what the phone's camera app uses
        var bitrate: Int {
            switch (res, fps) {
            case ("4k", 60): return 50_000_000
            case ("4k", _): return 30_000_000
            case (_, 60): return 16_000_000
            default: return 12_000_000
            }
        }
    }
    private var quality = Quality(res: "hd", fps: 30)
    /// the qualities this phone's camera can give (hd30, hd60, 4k30, 4k60)
    private var supported: [String] = []

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "hooperally.gamecam.session")
    /// camera frames, sound and the writer: all on this one queue
    private let dataQueue = DispatchQueue(label: "hooperally.gamecam.data", qos: .userInitiated)
    private let videoOut = AVCaptureVideoDataOutput()
    private let audioOut = AVCaptureAudioDataOutput()
    private var device: AVCaptureDevice?
    private var configured = false
    /// sessionQueue: whether the camera should be giving pictures now (not resting, not closed)
    private var wantRunning = false
    /// dataQueue: when the camera last gave a picture (CACurrentMediaTime)
    private var lastFrame: CFTimeInterval = 0
    private var lastRestart: CFTimeInterval = 0
    private var watchdog: DispatchSourceTimer?

    // MARK: the camera's log (Library/Caches/gamecam.log): what it did and what cut it off, to read
    // off the phone (xcrun devicectl device copy from … --domain-type appDataContainer)

    private let logQueue = DispatchQueue(label: "hooperally.gamecam.log", qos: .utility)
    private lazy var logURL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("gamecam.log")
    private static let stamp: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "MM-dd HH:mm:ss.SSS"
        return f
    }()

    private func note(_ text: String) {
        NSLog("[GameCam] \(text)")
        let line = "\(Self.stamp.string(from: Date())) \(text)\n"
        logQueue.async {
            let url = self.logURL
            // kept short: the last 256 KB or so
            if let size = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? Int, size > 512_000,
               let data = try? Data(contentsOf: url) {
                try? data.suffix(256_000).write(to: url)
            }
            if let h = try? FileHandle(forWritingTo: url) {
                h.seekToEndOfFile()
                h.write(Data(line.utf8))
                try? h.close()
            } else {
                try? Data(line.utf8).write(to: url)
            }
        }
    }
    private var hasAudio = false
    /// the camera's zoom factor at "1×" (with an ultra-wide built in, its own 1 is the ultra-wide's 0.5×)
    private var base: CGFloat = 1
    /// the microphone, while it's in the session (taken out if iOS won't let the app record sound)
    private var micInput: AVCaptureDeviceInput?
    /// whether the microphone may be used (asked as the camera first opens)
    private var micAllowed = false
    /// sessionQueue: the session's recent errors (a run of them with the microphone in: it goes)
    private var errorTimes: [CFTimeInterval] = []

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
    private var recQuality = Quality(res: "hd", fps: 30)
    private lazy var ci = CIContext(options: [.cacheIntermediates: false])
    private let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!
    private let rec709 = CGColorSpace(name: CGColorSpace.itur_709)!

    // the page's pictures over the video
    private let lock = NSLock()
    private var brandImage: CIImage?
    private var bugImage: CIImage?
    /// the frame height they were placed for (they're dropped if the quality changes)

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
        let want = Quality(res: call.getString("res") == "4k" ? "4k" : "hd", fps: call.getInt("fps") == 60 ? 60 : 30)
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
                    if !self.recording { self.apply(want) }
                    // dropped last time (something else had it): tried again
                    if !self.recording { self.addMic() }
                    self.wantRunning = true
                    self.dataQueue.sync { self.lastFrame = CACurrentMediaTime() }
                    if !self.session.isRunning { self.session.startRunning() }
                    self.watch()
                    let zooms = self.zooms()
                    DispatchQueue.main.async {
                        self.showPreview()
                        self.note("start: \(self.quality.res)\(self.quality.fps), audio \(self.hasAudio), running \(self.session.isRunning)")
                        call.resolve(self.state(["min": zooms.min, "max": zooms.max, "presets": zooms.presets, "audio": self.hasAudio]))
                    }
                }
            }
        }
    }

    private struct CamError: Error { let message: String }

    private func configure(mic: Bool) throws {
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        // the app's sound is set up by the session itself, as for the phone's camera app (setting it up
        // here made iOS refuse the microphone, '!pri', which stopped the camera with it)
        session.automaticallyConfiguresApplicationAudioSession = true
        if session.canSetSessionPreset(.hd1920x1080) { session.sessionPreset = .hd1920x1080 } else { session.sessionPreset = .high }
        // (the exact size and frame rate are set by `apply`, once the camera is in)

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
        dev.unlockForConfiguration()
        supported = ["hd", "4k"].flatMap { res in [30, 60].compactMap { fps in format(dev, Quality(res: res, fps: fps)) != nil ? "\(res)\(fps)" : nil } }

        videoOut.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
        videoOut.alwaysDiscardsLateVideoFrames = true
        videoOut.setSampleBufferDelegate(self, queue: dataQueue)
        guard session.canAddOutput(videoOut) else { throw CamError(message: "相機無法啟動") }
        session.addOutput(videoOut)
        if let c = videoOut.connection(with: .video), c.isVideoStabilizationSupported {
            c.preferredVideoStabilizationMode = .auto
        }

        micAllowed = mic
        audioOut.setSampleBufferDelegate(self, queue: dataQueue)
        if session.canAddOutput(audioOut) { session.addOutput(audioOut) }
        addMic()
        configured = true
    }

    /** sessionQueue: the microphone into the session (if allowed and not already in). */
    private func addMic() {
        guard micAllowed, micInput == nil, let dev = AVCaptureDevice.default(for: .audio),
              let input = try? AVCaptureDeviceInput(device: dev) else { return }
        session.beginConfiguration()
        if session.canAddInput(input) {
            session.addInput(input)
            micInput = input
        }
        session.commitConfiguration()
        hasAudio = micInput != nil && session.outputs.contains(audioOut)
    }

    /**
     * sessionQueue: the microphone out, so the camera goes on without sound rather than not at all
     * (iOS stops the whole session when it won't give the app the microphone). The page is told.
     */
    private func dropMic() {
        guard let input = micInput else { return }
        session.beginConfiguration()
        session.removeInput(input)
        session.commitConfiguration()
        micInput = nil
        hasAudio = false
        note("microphone dropped: going on without sound")
        notifyListeners("mic", data: ["on": false])
    }

    /**
     * The camera's own format for a quality: that size, that frame rate, 8-bit (SDR, so the scorebug's
     * white stays white), one that steadies the picture if there is one.
     */
    private func format(_ d: AVCaptureDevice, _ q: Quality) -> AVCaptureDevice.Format? {
        let fits = d.formats.filter { f in
            let dim = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
            let sub = CMFormatDescriptionGetMediaSubType(f.formatDescription)
            return Int(dim.width) == q.w && Int(dim.height) == q.h
                && (sub == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange || sub == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange)
                && f.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= Double(q.fps) - 0.01 }
        }
        return fits.first { $0.isVideoStabilizationModeSupported(.auto) && $0.supportedColorSpaces.contains(.sRGB) }
            ?? fits.first { $0.supportedColorSpaces.contains(.sRGB) }
            ?? fits.first
    }

    /** sessionQueue: the camera set to a quality (or the nearest it has: 30 fps, then HD). */
    private func apply(_ want: Quality) {
        guard let d = device else { return }
        let tries = [want, Quality(res: want.res, fps: 30), Quality(res: "hd", fps: want.fps), Quality(res: "hd", fps: 30)]
        guard let (q, f) = tries.lazy.compactMap({ q in self.format(d, q).map { (q, $0) } }).first else { return }
        let zoom = d.videoZoomFactor
        session.beginConfiguration()
        if (try? d.lockForConfiguration()) != nil {
            d.activeFormat = f
            if f.supportedColorSpaces.contains(.sRGB) { d.activeColorSpace = .sRGB }
            let frame = CMTime(value: 1, timescale: CMTimeScale(q.fps))
            d.activeVideoMinFrameDuration = frame
            d.activeVideoMaxFrameDuration = frame
            d.videoZoomFactor = min(max(zoom, d.minAvailableVideoZoomFactor), d.maxAvailableVideoZoomFactor)
            d.unlockForConfiguration()
        }
        if let c = videoOut.connection(with: .video), c.isVideoStabilizationSupported {
            c.preferredVideoStabilizationMode = .auto
        }
        session.commitConfiguration()
        quality = q
    }

    /** The quality in use (what the page draws the scorebug at), and those there are, added to `extra`. */
    private func state(_ extra: [String: Any] = [:]) -> [String: Any] {
        var r = extra
        r["res"] = quality.res
        r["fps"] = quality.fps
        r["width"] = quality.w
        r["height"] = quality.h
        r["supported"] = supported
        return r
    }

    /** Change the quality (not while recording). Resolves the quality it got, as `start` does. */
    @objc func setQuality(_ call: CAPPluginCall) {
        let want = Quality(res: call.getString("res") == "4k" ? "4k" : "hd", fps: call.getInt("fps") == 60 ? 60 : 30)
        sessionQueue.async {
            if !self.recording { self.apply(want) }
            call.resolve(self.state())
        }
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
            self.wantRunning = false
            if self.session.isRunning { self.session.stopRunning() }
            self.note("pause")
            call.resolve()
        }
    }

    /**
     * The camera on, and giving pictures: if it isn't (cut off by something else), started over.
     * Resolves { ok } once a picture has come (or after a few seconds without one).
     */
    @objc func resume(_ call: CAPPluginCall) {
        sessionQueue.async {
            guard self.configured else {
                call.resolve(["ok": false])
                return
            }
            self.wantRunning = true
            if !self.session.isRunning || self.frameAge() > 1 { self.restart(force: true) }
            // wait for a picture (they come on the other queue)
            for _ in 0..<30 where self.frameAge() > 0.5 { Thread.sleep(forTimeInterval: 0.1) }
            let ok = self.frameAge() <= 0.5
            self.note("resume: \(ok ? "pictures coming" : "NO PICTURES") (running: \(self.session.isRunning), interrupted: \(self.session.isInterrupted))")
            call.resolve(["ok": ok])
        }
    }

    private func frameAge() -> CFTimeInterval {
        CACurrentMediaTime() - dataQueue.sync { lastFrame }
    }

    /** sessionQueue: the camera started over (sound set up again first). */
    private func restart(force: Bool = false) {
        let now = CACurrentMediaTime()
        guard force || now - lastRestart > 3 else { return }
        lastRestart = now
        note("restart (running: \(session.isRunning), interrupted: \(session.isInterrupted), last picture \(String(format: "%.1f", frameAge()))s ago)")
        if session.isRunning { session.stopRunning() }
        dataQueue.sync { lastFrame = CACurrentMediaTime() }
        session.startRunning()
    }

    /**
     * sessionQueue: every second, while the camera should be on, checks that pictures are coming; if
     * they stopped (the session cut off by a sound, a call, the system), it is started over.
     * Also listens for the session's own errors and cuts.
     */
    private func watch() {
        guard watchdog == nil else { return }
        let t = DispatchSource.makeTimerSource(queue: sessionQueue)
        t.schedule(deadline: .now() + 2, repeating: 1)
        t.setEventHandler { [weak self] in
            guard let self, self.wantRunning, self.configured else { return }
            if !self.session.isRunning || self.frameAge() > 2.5 { self.restart() }
        }
        t.resume()
        watchdog = t
        let nc = NotificationCenter.default
        nc.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: nil) { [weak self] n in
            let err = n.userInfo?[AVCaptureSessionErrorKey] as? NSError
            let code = (err?.userInfo[NSUnderlyingErrorKey] as? NSError)?.code ?? err?.code ?? 0
            self?.note("session error \(code): \(err?.localizedFailureReason ?? err?.localizedDescription ?? "?")")
            self?.sessionQueue.async {
                guard let self, self.wantRunning else { return }
                let now = CACurrentMediaTime()
                self.errorTimes = self.errorTimes.filter { now - $0 < 10 } + [now]
                // iOS won't give the app the microphone ('!pri', 561017449), or errors keep coming:
                // on without it. Started over a few times at most, not in a loop.
                if code == 561017449 || self.errorTimes.count >= 3 { self.dropMic() }
                if self.errorTimes.count <= 4 { self.restart(force: true) }
            }
        }
        nc.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: nil) { [weak self] n in
            let raw = (n.userInfo?[AVCaptureSessionInterruptionReasonKey] as? NSNumber)?.intValue ?? -1
            let reason: String
            switch AVCaptureSession.InterruptionReason(rawValue: raw) {
            case .videoDeviceNotAvailableInBackground: reason = "in background"
            case .audioDeviceInUseByAnotherClient: reason = "audio in use by another client"
            case .videoDeviceInUseByAnotherClient: reason = "camera in use by another client"
            case .videoDeviceNotAvailableWithMultipleForegroundApps: reason = "multiple foreground apps"
            case .videoDeviceNotAvailableDueToSystemPressure: reason = "system pressure (heat)"
            default: reason = "reason \(raw)"
            }
            self?.note("interrupted: \(reason)")
        }
        nc.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: nil) { [weak self] _ in
            self?.note("interruption ended")
        }
        nc.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] n in
            let type = (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? NSNumber)?.uintValue ?? 99
            self?.note("audio interruption \(type == 1 ? "began" : type == 0 ? "ended" : "\(type)")")
        }
        nc.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { [weak self] n in
            let why = (n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? NSNumber)?.uintValue ?? 99
            let s = AVAudioSession.sharedInstance()
            self?.note("audio route change \(why): category \(s.category.rawValue), mode \(s.mode.rawValue)")
        }
        nc.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: nil) { [weak self] _ in
            self?.note("media services were reset")
        }
    }

    /** Leaving the page: a recording still going is finished (and offered back next time), the camera closed. */
    @objc func stop(_ call: CAPPluginCall) {
        dataQueue.async { self.endRecording(nil) }
        sessionQueue.async {
            self.wantRunning = false
            if self.session.isRunning { self.session.stopRunning() }
            self.note("stop")
        }
        DispatchQueue.main.async {
            self.hidePreview()
            call.resolve()
        }
    }

    // MARK: the page's pictures over the video

    /** The brand mark: a PNG of its corner, its top left at x, y (pixels of the recording's frame). */
    @objc func brand(_ call: CAPPluginCall) {
        guard let img = placed(call) else {
            call.reject("品牌圖不正確")
            return
        }
        lock.lock()
        brandImage = img
        lock.unlock()
        call.resolve()
    }

    /** The scorebug as it is now: a PNG of its box, its top left at x, y (pixels of the frame). Empty: none. */
    @objc func overlay(_ call: CAPPluginCall) {
        if (call.getString("png") ?? "").isEmpty {
            lock.lock()
            bugImage = nil
            lock.unlock()
            call.resolve()
            return
        }
        guard let img = placed(call) else {
            call.reject("計分條圖不正確")
            return
        }
        lock.lock()
        bugImage = img
        lock.unlock()
        call.resolve()
    }

    /** A PNG from the page, put in its place in Core Image's terms (y runs up from the bottom). */
    private func placed(_ call: CAPPluginCall) -> CIImage? {
        guard let b64 = call.getString("png"), let data = Data(base64Encoded: b64), let img = CIImage(data: data) else { return nil }
        let x = CGFloat(call.getDouble("x") ?? 0), y = CGFloat(call.getDouble("y") ?? 0)
        let H = CGFloat(call.getInt("frameH") ?? quality.h)
        let e = img.extent
        return img.transformed(by: CGAffineTransform(translationX: x - e.minX, y: H - y - e.height - e.minY))
    }

    // MARK: recording

    @objc func record(_ call: CAPPluginCall) {
        dataQueue.async {
            guard !self.recording else {
                call.reject("已經在錄影")
                return
            }
            let q = self.quality
            self.recQuality = q
            let stamp = Int(Date().timeIntervalSince1970)
            let url = self.folder.appendingPathComponent("game-\(stamp).mov")
            do {
                let w = try AVAssetWriter(outputURL: url, fileType: .mov)
                // written in pieces as it goes: a recording cut short (the app closed) still plays
                w.movieFragmentInterval = CMTime(seconds: 2, preferredTimescale: 600)
                let video = AVAssetWriterInput(mediaType: .video, outputSettings: [
                    AVVideoCodecKey: AVVideoCodecType.hevc,
                    AVVideoWidthKey: q.w,
                    AVVideoHeightKey: q.h,
                    AVVideoColorPropertiesKey: [
                        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
                    ],
                    AVVideoCompressionPropertiesKey: [
                        AVVideoAverageBitRateKey: q.bitrate,
                        AVVideoExpectedSourceFrameRateKey: q.fps,
                        // a key frame every second, so 精華 can be cut out without re-encoding
                        AVVideoMaxKeyFrameIntervalKey: q.fps,
                    ],
                ])
                video.expectsMediaDataInRealTime = true
                guard w.canAdd(video) else { throw CamError(message: "無法開始錄影") }
                w.add(video)
                let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
                    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                    kCVPixelBufferWidthKey as String: q.w,
                    kCVPixelBufferHeightKey as String: q.h,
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
                self.note("record \(q.res)\(q.fps) → \(url.lastPathComponent)")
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
            note("finish FAILED: \(wasStarted ? "writer \(w.status.rawValue) \(String(describing: w.error))" : "no picture came")")
            call?.reject(wasStarted ? "錄影失敗，請再試一次" : "錄影失敗：相機沒有畫面，請再試一次")
            return
        }
        video?.markAsFinished()
        audio?.markAsFinished()
        w.finishWriting {
            guard let call else { return }
            if w.status == .completed {
                let d = CMTimeGetSeconds(AVURLAsset(url: url).duration)
                self.note("finish: \(String(format: "%.1f", d))s")
                call.resolve(["path": url.path, "duration": d])
            } else {
                self.note("finish FAILED: \(String(describing: w.error))")
                call.reject("錄影失敗，請再試一次")
            }
        }
    }

    public func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        if output === videoOut { lastFrame = CACurrentMediaTime() }
        guard recording, let w = writer else { return }
        let pts = CMSampleBufferGetPresentationTimeStamp(sample)
        if output === videoOut {
            guard let px = CMSampleBufferGetImageBuffer(sample) else { return }
            if !started {
                guard w.startWriting() else { return }
                w.startSession(atSourceTime: pts)
                started = true
            }
            guard w.status == .writing, let video = videoIn, video.isReadyForMoreMediaData, let adaptor else { return }
            let q = recQuality
            if CVPixelBufferGetWidth(px) == q.w && CVPixelBufferGetHeight(px) == q.h {
                // the camera's frame is the recording's size (the phone sideways): the brand mark and the
                // scorebug drawn straight onto it, only where they are (quick enough for 4K at 60 fps)
                lock.lock()
                let marks = [brandImage, bugImage].compactMap { $0 }
                lock.unlock()
                if !marks.isEmpty {
                    let frame = CIImage(cvPixelBuffer: px)
                    let full = CGRect(x: 0, y: 0, width: q.w, height: q.h)
                    for m in marks {
                        let r = m.extent.integral.intersection(full)
                        guard !r.isEmpty else { continue }
                        ci.render(m.composited(over: frame).cropped(to: r), to: px, bounds: r, colorSpace: rec709)
                    }
                }
                adaptor.append(px, withPresentationTime: pts)
            } else {
                // upright: the 16 : 9 band out of the middle, filled to the recording's size
                guard let pool = adaptor.pixelBufferPool else { return }
                var made: CVPixelBuffer?
                CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
                guard let out = made else { return }
                ci.render(compose(px, q), to: out, bounds: CGRect(x: 0, y: 0, width: q.w, height: q.h), colorSpace: sRGB)
                adaptor.append(out, withPresentationTime: pts)
            }
        } else if output === audioOut {
            guard started, w.status == .writing, let audio = audioIn, audio.isReadyForMoreMediaData else { return }
            audio.append(sample)
        }
    }

    /** A camera frame filling the 16 : 9 picture (centred, as the preview shows it), the page's pictures over it. */
    private func compose(_ px: CVPixelBuffer, _ q: Quality) -> CIImage {
        let W = CGFloat(q.w), H = CGFloat(q.h)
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
