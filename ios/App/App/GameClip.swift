import UIKit
import AVFoundation
import Photos
import CoreImage
import PhotosUI
import UniformTypeIdentifiers
import Capacitor

/// 賽事錄影 in the app: what a web page can't do with a recording.
/// The recording (hundreds of MB) comes over from the page in pieces into a file of its own
/// (begin / append / finish), then: 存到相簿, 剪片段 with iOS's own trimmer, cut a 精華 out by time,
/// the phone's share menu, or straight into an Instagram story (a clip of 20 s at most).
/// A game video from the phone's library can come in too (`pick`), to be watched again, marked and
/// scored after the fact: its 精華 are cut with the scorebug laid over them (`frames` + `burn`).
/// Files live in tmp/gameclips and are removed with `remove` (iOS also clears tmp by itself).
@objc(GameClipPlugin)
public class GameClipPlugin: CAPPlugin, CAPBridgedPlugin, UIVideoEditorControllerDelegate, UINavigationControllerDelegate, UIAdaptivePresentationControllerDelegate, PHPickerViewControllerDelegate {
    public let identifier = "GameClipPlugin"
    public let jsName = "GameClip"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "begin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "append", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveToPhotos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "trim", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "igStory", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "story", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "latest", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "frames", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "burn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clean", returnType: CAPPluginReturnPromise),
    ]

    private var writers: [String: FileHandle] = [:]
    private var paths: [String: URL] = [:]
    private var trimCall: CAPPluginCall?
    private var pickCall: CAPPluginCall?
    private var pickProgress: NSKeyValueObservation?
    /// scorebug pictures sent over for a `burn`, by job: (seconds into the video, top-left x, y, PNG)
    private var jobs: [String: [(at: Double, x: Double, y: Double, png: Data)]] = [:]

    private var folder: URL {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("gameclips", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private func newFile(_ ext: String) -> URL {
        folder.appendingPathComponent("\(UUID().uuidString).\(ext)")
    }

    private func duration(_ url: URL) -> Double {
        CMTimeGetSeconds(AVURLAsset(url: url).duration)
    }

    private func file(_ call: CAPPluginCall) -> URL? {
        guard let path = call.getString("path"), FileManager.default.fileExists(atPath: path) else {
            call.reject("找不到影片檔")
            return nil
        }
        return URL(fileURLWithPath: path)
    }

    // MARK: the recording, in pieces

    @objc func begin(_ call: CAPPluginCall) {
        let ext = call.getString("ext") ?? "mp4"
        let url = newFile(ext)
        guard FileManager.default.createFile(atPath: url.path, contents: nil),
              let handle = try? FileHandle(forWritingTo: url) else {
            call.reject("無法建立影片檔")
            return
        }
        let id = UUID().uuidString
        writers[id] = handle
        paths[id] = url
        call.resolve(["id": id])
    }

    @objc func append(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let handle = writers[id],
              let b64 = call.getString("data"), let data = Data(base64Encoded: b64) else {
            call.reject("影片片段不正確")
            return
        }
        do {
            try handle.write(contentsOf: data)
            call.resolve()
        } catch {
            call.reject("手機空間不足，無法處理影片")
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let handle = writers[id], let url = paths[id] else {
            call.reject("影片檔不存在")
            return
        }
        try? handle.close()
        writers[id] = nil
        paths[id] = nil
        guard call.getBool("remux") ?? false else {
            call.resolve(["path": url.path, "duration": duration(url)])
            return
        }
        // The recorder writes its file in pieces with no index, which plays choppily (and the sound
        // drifts) in the page. Rewrapped as a plain MP4, same picture and sound, no re-encoding: quick.
        let asset = AVURLAsset(url: url)
        guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetPassthrough) else {
            call.resolve(["path": url.path, "duration": duration(url)])
            return
        }
        let out = newFile("mp4")
        export.outputURL = out
        export.outputFileType = .mp4
        export.shouldOptimizeForNetworkUse = true
        export.exportAsynchronously {
            if export.status == .completed {
                try? FileManager.default.removeItem(at: url)
                call.resolve(["path": out.path, "duration": self.duration(out)])
            } else {
                // still the recording, just as it came
                call.resolve(["path": url.path, "duration": self.duration(url)])
            }
        }
    }

    // MARK: 存到相簿

    @objc func saveToPhotos(_ call: CAPPluginCall) {
        guard let url = file(call) else { return }
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                call.reject("沒有相簿權限", "denied")
                return
            }
            PHPhotoLibrary.shared().performChanges({
                PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url)
            }) { ok, _ in
                if ok { call.resolve() } else { call.reject("無法存到相簿") }
            }
        }
    }

    // MARK: 剪片段: iOS's own trimmer

    @objc func trim(_ call: CAPPluginCall) {
        guard let url = file(call) else { return }
        let maxDuration = call.getDouble("maxDuration") ?? 0
        DispatchQueue.main.async {
            guard UIVideoEditorController.canEditVideo(atPath: url.path) else {
                call.reject("這段影片無法剪輯")
                return
            }
            guard let vc = self.bridge?.viewController else {
                call.reject("無法開啟剪輯畫面")
                return
            }
            // a trim still waiting (shouldn't happen) ends as cancelled, so the page never waits forever
            self.endTrim(["cancelled": true])
            let editor = UIVideoEditorController()
            editor.delegate = self
            editor.videoPath = url.path
            editor.videoQuality = .typeHigh
            if maxDuration > 0 { editor.videoMaximumDuration = maxDuration }
            // full screen: as a card it could be swiped away, and iOS doesn't tell the delegate when that happens
            editor.modalPresentationStyle = .fullScreen
            self.trimCall = call
            vc.present(editor, animated: true) {
                // and if it's dismissed some other way anyway, the page still hears of it
                editor.presentationController?.delegate = self
            }
        }
    }

    /** Answers the waiting trim, once. */
    private func endTrim(_ result: [String: Any]? = nil, error: String? = nil) {
        guard let call = trimCall else { return }
        trimCall = nil
        if let error { call.reject(error) } else { call.resolve(result ?? ["cancelled": true]) }
    }

    /**
     * Closes the trimmer, then answers. If it's already gone, answers at once: dismissing a screen that
     * isn't shown never calls back, and the page would wait forever.
     */
    private func close(_ editor: UIVideoEditorController, then answer: @escaping () -> Void) {
        guard editor.presentingViewController != nil, !editor.isBeingDismissed else {
            answer()
            return
        }
        editor.dismiss(animated: true, completion: answer)
    }

    public func videoEditorController(_ editor: UIVideoEditorController, didSaveEditedVideoToPath editedVideoPath: String) {
        // iOS may report the same result twice
        guard trimCall != nil else { return }
        // the trimmer's file is its own and may be removed: keep a copy
        let source = URL(fileURLWithPath: editedVideoPath)
        let url = newFile(source.pathExtension.isEmpty ? "mov" : source.pathExtension)
        do {
            try FileManager.default.copyItem(at: source, to: url)
        } catch {
            close(editor) { self.endTrim(error: "無法儲存剪好的影片") }
            return
        }
        let result: [String: Any] = ["path": url.path, "duration": duration(url)]
        close(editor) { self.endTrim(result) }
    }

    public func videoEditorControllerDidCancel(_ editor: UIVideoEditorController) {
        close(editor) { self.endTrim() }
    }

    public func videoEditorController(_ editor: UIVideoEditorController, didFailWithError error: Error) {
        close(editor) { self.endTrim(error: "剪輯失敗") }
    }

    public func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        if presentationController.presentedViewController is PHPickerViewController { endPick() } else { endTrim() }
    }

    // MARK: 精華: a part cut out by time

    @objc func cut(_ call: CAPPluginCall) {
        guard let url = file(call) else { return }
        let asset = AVURLAsset(url: url)
        let total = CMTimeGetSeconds(asset.duration)
        let start = max(0, call.getDouble("start") ?? 0)
        let end = min(total.isFinite && total > 0 ? total : .greatestFiniteMagnitude, call.getDouble("end") ?? total)
        guard end > start else {
            call.reject("無法剪出這段精華")
            return
        }
        let range = CMTimeRange(
            start: CMTime(seconds: start, preferredTimescale: 600),
            end: CMTime(seconds: end, preferredTimescale: 600)
        )
        // Copied out as it is (no re-encoding, so no picture lost); re-encoded only if that can't be done.
        cutOut(asset, range, preset: AVAssetExportPresetPassthrough, type: .mov, ext: "mov") { out in
            if let out {
                call.resolve(["path": out.path, "duration": self.duration(out)])
                return
            }
            self.cutOut(asset, range, preset: AVAssetExportPresetHighestQuality, type: .mp4, ext: "mp4") { out in
                if let out {
                    call.resolve(["path": out.path, "duration": self.duration(out)])
                } else {
                    call.reject("無法剪出這段精華")
                }
            }
        }
    }

    private func cutOut(_ asset: AVAsset, _ range: CMTimeRange, preset: String, type: AVFileType, ext: String, done: @escaping (URL?) -> Void) {
        guard let export = AVAssetExportSession(asset: asset, presetName: preset), export.supportedFileTypes.contains(type) else {
            done(nil)
            return
        }
        let out = newFile(ext)
        export.outputURL = out
        export.outputFileType = type
        export.shouldOptimizeForNetworkUse = true
        export.timeRange = range
        export.exportAsynchronously {
            if export.status == .completed {
                done(out)
            } else {
                try? FileManager.default.removeItem(at: out)
                done(nil)
            }
        }
    }

    // MARK: 分享到…: the phone's share menu (LINE, Instagram Reels / 貼文, 儲存影片…)

    @objc func share(_ call: CAPPluginCall) {
        guard let url = file(call) else { return }
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else {
                call.reject("無法開啟分享選單")
                return
            }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = vc.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.midY, width: 0, height: 0)
            sheet.completionWithItemsHandler = { _, completed, _, _ in call.resolve(["completed": completed]) }
            vc.present(sheet, animated: true)
        }
    }

    // MARK: Instagram 限時動態 (Meta's Sharing to Stories: a video of 20 s at most)

    @objc func igStory(_ call: CAPPluginCall) {
        guard let url = file(call) else { return }
        guard let appId = call.getString("appId"),
              let open = URL(string: "instagram-stories://share?source_application=\(appId)") else {
            call.reject("missing appId")
            return
        }
        guard let data = try? Data(contentsOf: url) else {
            call.reject("無法讀取影片")
            return
        }
        DispatchQueue.main.async {
            guard UIApplication.shared.canOpenURL(open) else {
                call.resolve(["opened": false])
                return
            }
            UIPasteboard.general.setItems(
                [["com.instagram.sharedSticker.backgroundVideo": data]],
                options: [.expirationDate: Date().addingTimeInterval(300)]
            )
            UIApplication.shared.open(open) { ok in call.resolve(["opened": ok]) }
        }
    }

    // MARK: 精華 → 限時動態: the sideways clip in an upright story

    /**
     * The clip laid under `overlay` (a 1080 × 1920 PNG from the page, the story's backdrop with a clear
     * hole) at x, y, w, h (from the top left), as an upright video with the clip's sound.
     * Done frame by frame with Core Image, whose y runs up from the bottom: turned round here.
     */
    @objc func story(_ call: CAPPluginCall) {
        guard let url = file(call) else { return }
        guard let b64 = call.getString("overlay"), let png = Data(base64Encoded: b64),
              let overlayImage = CIImage(data: png) else {
            call.reject("限動背景不正確")
            return
        }
        let W = CGFloat(call.getDouble("width") ?? 1080)
        let H = CGFloat(call.getDouble("height") ?? 1920)
        let hole = CGRect(
            x: CGFloat(call.getDouble("x") ?? 0),
            y: CGFloat(call.getDouble("y") ?? 0),
            width: CGFloat(call.getDouble("w") ?? Double(W)),
            height: CGFloat(call.getDouble("h") ?? Double(W) * 9 / 16)
        )
        let full = CGRect(x: 0, y: 0, width: W, height: H)
        let overlay = overlayImage.transformed(by: CGAffineTransform(scaleX: W / overlayImage.extent.width, y: H / overlayImage.extent.height))
        let black = CIImage(color: .black).cropped(to: full)
        // the hole, in Core Image's bottom-up coordinates
        let slot = CGRect(x: hole.minX, y: H - hole.maxY, width: hole.width, height: hole.height)

        let asset = AVURLAsset(url: url)
        let composition = AVMutableVideoComposition(asset: asset) { request in
            let frame = request.sourceImage
            let e = frame.extent
            // fill the slot (cover), centred
            let k = max(slot.width / e.width, slot.height / e.height)
            let placed = frame
                .transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
                .transformed(by: CGAffineTransform(scaleX: k, y: k))
                .transformed(by: CGAffineTransform(
                    translationX: slot.midX - e.width * k / 2,
                    y: slot.midY - e.height * k / 2))
                .cropped(to: slot)
            request.finish(with: overlay.composited(over: placed.composited(over: black)).cropped(to: full), context: nil)
        }
        composition.renderSize = CGSize(width: W, height: H)
        composition.frameDuration = CMTime(value: 1, timescale: 30)

        guard let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality) else {
            call.reject("無法製作限動影片")
            return
        }
        let out = newFile("mp4")
        export.outputURL = out
        export.outputFileType = .mp4
        export.shouldOptimizeForNetworkUse = true
        export.videoComposition = composition
        export.exportAsynchronously {
            if export.status == .completed {
                call.resolve(["path": out.path, "duration": self.duration(out)])
            } else {
                call.reject("無法製作限動影片")
            }
        }
    }

    // MARK: the library: the newest video's picture (for the button by the record button), and picking one

    /**
     * The newest video in the library as a small square picture. `ask`: ask for access if never asked.
     * status: ok (image, if there is a video), ask (never asked), denied.
     */
    @objc func latest(_ call: CAPPluginCall) {
        let ask = call.getBool("ask") ?? false
        let go = { (status: PHAuthorizationStatus) in
            guard status == .authorized || status == .limited else {
                call.resolve(["status": status == .notDetermined ? "ask" : "denied"])
                return
            }
            let opts = PHFetchOptions()
            opts.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
            opts.fetchLimit = 1
            guard let asset = PHAsset.fetchAssets(with: .video, options: opts).firstObject else {
                call.resolve(["status": "ok"])
                return
            }
            let o = PHImageRequestOptions()
            o.deliveryMode = .highQualityFormat
            o.resizeMode = .fast
            o.isNetworkAccessAllowed = true
            PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: 180, height: 180), contentMode: .aspectFill, options: o) { image, _ in
                guard let jpeg = image?.jpegData(compressionQuality: 0.8) else {
                    call.resolve(["status": "ok"])
                    return
                }
                call.resolve(["status": "ok", "image": jpeg.base64EncodedString()])
            }
        }
        let status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        if status == .notDetermined && ask {
            PHPhotoLibrary.requestAuthorization(for: .readWrite) { go($0) }
        } else {
            go(status)
        }
    }

    /**
     * iOS's own picker, videos only; the one picked is copied in as it is (no re-encoding).
     * While it copies (a video in iCloud downloads first), "importProgress" events say how far (0–1).
     * Resolves { path, duration, width, height } (the picture as it is seen, turned upright), or { cancelled }.
     */
    @objc func pick(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController else {
                call.reject("無法開啟相簿")
                return
            }
            self.endPick(["cancelled": true])
            var config = PHPickerConfiguration(photoLibrary: .shared())
            config.filter = .videos
            config.selectionLimit = 1
            config.preferredAssetRepresentationMode = .current
            let picker = PHPickerViewController(configuration: config)
            picker.delegate = self
            picker.presentationController?.delegate = self
            self.pickCall = call
            vc.present(picker, animated: true)
        }
    }

    private func endPick(_ result: [String: Any]? = nil, error: String? = nil) {
        pickProgress = nil
        guard let call = pickCall else { return }
        pickCall = nil
        if let error { call.reject(error) } else { call.resolve(result ?? ["cancelled": true]) }
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let item = results.first?.itemProvider else {
            endPick()
            return
        }
        let type = item.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: .movie) == true } ?? UTType.movie.identifier
        notifyListeners("importProgress", data: ["done": 0])
        let progress = item.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
            guard let url else {
                DispatchQueue.main.async { self.endPick(error: "無法讀取這段影片") }
                return
            }
            // the picker's file goes away when this returns: moved into the app (instant), copied if it can't be
            let ext = url.pathExtension.isEmpty ? "mov" : url.pathExtension.lowercased()
            let out = self.newFile(ext)
            do {
                try FileManager.default.moveItem(at: url, to: out)
            } catch {
                do {
                    try FileManager.default.copyItem(at: url, to: out)
                } catch {
                    DispatchQueue.main.async { self.endPick(error: "手機空間不足，無法匯入影片") }
                    return
                }
            }
            let asset = AVURLAsset(url: out)
            var size = CGSize(width: 1920, height: 1080)
            if let track = asset.tracks(withMediaType: .video).first {
                let s = track.naturalSize.applying(track.preferredTransform)
                size = CGSize(width: abs(s.width), height: abs(s.height))
            }
            let result: [String: Any] = ["path": out.path, "duration": CMTimeGetSeconds(asset.duration), "width": size.width, "height": size.height]
            DispatchQueue.main.async { self.endPick(result) }
        }
        pickProgress = progress.observe(\.fractionCompleted) { [weak self] p, _ in
            self?.notifyListeners("importProgress", data: ["done": p.fractionCompleted])
        }
    }

    // MARK: 精華 with the scorebug: the page's pictures of it, laid over the video by time

    /** Pictures of the scorebug for a `burn`, a batch at a time: [{ at, x, y, png }]. Resolves { job }. */
    @objc func frames(_ call: CAPPluginCall) {
        let job = call.getString("job") ?? UUID().uuidString
        var list = jobs[job] ?? []
        for f in call.getArray("frames", JSObject.self) ?? [] {
            guard let b64 = f["png"] as? String, let png = Data(base64Encoded: b64) else { continue }
            list.append((at: (f["at"] as? Double) ?? 0, x: (f["x"] as? Double) ?? 0, y: (f["y"] as? Double) ?? 0, png: png))
        }
        jobs[job] = list
        call.resolve(["job": job])
    }

    /**
     * start–end (seconds) of the video, with the job's pictures over it: each from its time until the
     * next one's, at its place (from the top left). `brand`: a picture the frame's size, over all of it.
     */
    @objc func burn(_ call: CAPPluginCall) {
        guard let url = file(call) else { return }
        let job = call.getString("job") ?? ""
        let list = (jobs.removeValue(forKey: job) ?? []).sorted { $0.at < $1.at }
        let asset = AVURLAsset(url: url)
        guard let track = asset.tracks(withMediaType: .video).first else {
            call.reject("這段影片沒有畫面")
            return
        }
        let turned = track.naturalSize.applying(track.preferredTransform)
        let W = abs(turned.width)
        let H = abs(turned.height)
        // Core Image's y runs up from the bottom
        let pictures: [(at: Double, image: CIImage)] = list.compactMap { f in
            guard let img = CIImage(data: f.png) else { return nil }
            let e = img.extent
            return (f.at, img.transformed(by: CGAffineTransform(translationX: CGFloat(f.x), y: H - CGFloat(f.y) - e.height)))
        }
        var brand: CIImage?
        if let b64 = call.getString("brand"), let png = Data(base64Encoded: b64), let img = CIImage(data: png) {
            brand = img.transformed(by: CGAffineTransform(scaleX: W / img.extent.width, y: H / img.extent.height))
        }
        let full = CGRect(x: 0, y: 0, width: W, height: H)
        let times = pictures.map { $0.at }
        let composition = AVMutableVideoComposition(asset: asset) { request in
            var frame = request.sourceImage
            let e = frame.extent
            // upright already, as it should be; if not, fitted to the frame anyway
            if abs(e.width - W) > 1 || abs(e.height - H) > 1 || e.minX != 0 || e.minY != 0 {
                frame = frame
                    .transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
                    .transformed(by: CGAffineTransform(scaleX: W / e.width, y: H / e.height))
            }
            let t = CMTimeGetSeconds(request.compositionTime)
            // the last picture at or before this moment
            var lo = 0, hi = times.count - 1, pick = -1
            while lo <= hi {
                let mid = (lo + hi) / 2
                if times[mid] <= t + 0.0005 { pick = mid; lo = mid + 1 } else { hi = mid - 1 }
            }
            if pick < 0, !pictures.isEmpty { pick = 0 }
            var out = frame
            if let brand { out = brand.composited(over: out) }
            if pick >= 0 { out = pictures[pick].image.composited(over: out) }
            request.finish(with: out.cropped(to: full), context: nil)
        }
        composition.renderSize = CGSize(width: W, height: H)
        // An iPhone video is usually HDR: the scorebug's white would come out as HDR's dimmer "paper white"
        // (grey next to the picture). Made in SDR (Rec. 709) instead, it stays white, and it plays alike everywhere.
        composition.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
        composition.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
        composition.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
        let fps = track.nominalFrameRate
        composition.frameDuration = CMTime(value: 1, timescale: CMTimeScale(fps > 0 ? min(60, max(24, fps.rounded())) : 30))

        let total = CMTimeGetSeconds(asset.duration)
        let start = max(0, call.getDouble("start") ?? 0)
        let end = min(total.isFinite && total > 0 ? total : .greatestFiniteMagnitude, call.getDouble("end") ?? total)
        // HEVC keeps more of the picture than H.264 at its best (and is what the iPhone records in)
        let presets = AVAssetExportSession.exportPresets(compatibleWith: asset)
        let preset = presets.contains(AVAssetExportPresetHEVCHighestQuality) ? AVAssetExportPresetHEVCHighestQuality : AVAssetExportPresetHighestQuality
        guard end > start, let export = AVAssetExportSession(asset: asset, presetName: preset) else {
            call.reject("無法剪出這段精華")
            return
        }
        let out = newFile("mp4")
        export.outputURL = out
        export.outputFileType = .mp4
        export.shouldOptimizeForNetworkUse = true
        export.videoComposition = composition
        export.timeRange = CMTimeRange(start: CMTime(seconds: start, preferredTimescale: 600), end: CMTime(seconds: end, preferredTimescale: 600))
        // how far along, for the page ("burnProgress", 0–1): a whole video takes a while
        let ticker = DispatchSource.makeTimerSource(queue: .main)
        ticker.schedule(deadline: .now(), repeating: 0.25)
        ticker.setEventHandler { [weak self] in self?.notifyListeners("burnProgress", data: ["done": Double(export.progress)]) }
        ticker.resume()
        export.exportAsynchronously {
            ticker.cancel()
            if export.status == .completed {
                call.resolve(["path": out.path, "duration": self.duration(out)])
            } else {
                call.reject("無法剪出這段精華")
            }
        }
    }

    /** Every file left in the folder removed but those in `keep` (clips from visits that ended without tidying up). */
    @objc func clean(_ call: CAPPluginCall) {
        let keep = Set(call.getArray("keep", String.self) ?? [])
        DispatchQueue.global(qos: .utility).async {
            let files = (try? FileManager.default.contentsOfDirectory(at: self.folder, includingPropertiesForKeys: nil)) ?? []
            var removed = 0
            for f in files where !keep.contains(f.path) {
                if (try? FileManager.default.removeItem(at: f)) != nil { removed += 1 }
            }
            call.resolve(["removed": removed])
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        if let path = call.getString("path"), path.hasPrefix(folder.path) {
            try? FileManager.default.removeItem(atPath: path)
        }
        call.resolve()
    }
}
