import UIKit
import AVFoundation
import Photos
import CoreImage
import Capacitor

/// 賽事錄影 in the app: what a web page can't do with a recording.
/// The recording (hundreds of MB) comes over from the page in pieces into a file of its own
/// (begin / append / finish), then: 存到相簿, 剪片段 with iOS's own trimmer, cut a 精華 out by time,
/// the phone's share menu, or straight into an Instagram story (a clip of 20 s at most).
/// Files live in tmp/gameclips and are removed with `remove` (iOS also clears tmp by itself).
@objc(GameClipPlugin)
public class GameClipPlugin: CAPPlugin, CAPBridgedPlugin, UIVideoEditorControllerDelegate, UINavigationControllerDelegate, UIAdaptivePresentationControllerDelegate {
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
    ]

    private var writers: [String: FileHandle] = [:]
    private var paths: [String: URL] = [:]
    private var trimCall: CAPPluginCall?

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
        endTrim()
    }

    // MARK: 精華: a part cut out by time

    @objc func cut(_ call: CAPPluginCall) {
        guard let url = file(call) else { return }
        let asset = AVURLAsset(url: url)
        let total = CMTimeGetSeconds(asset.duration)
        let start = max(0, call.getDouble("start") ?? 0)
        let end = min(total.isFinite && total > 0 ? total : .greatestFiniteMagnitude, call.getDouble("end") ?? total)
        guard end > start,
              let export = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetHighestQuality) else {
            call.reject("無法剪出這段精華")
            return
        }
        let out = newFile("mp4")
        export.outputURL = out
        export.outputFileType = .mp4
        export.shouldOptimizeForNetworkUse = true
        export.timeRange = CMTimeRange(
            start: CMTime(seconds: start, preferredTimescale: 600),
            end: CMTime(seconds: end, preferredTimescale: 600)
        )
        export.exportAsynchronously {
            if export.status == .completed {
                call.resolve(["path": out.path, "duration": self.duration(out)])
            } else {
                call.reject("無法剪出這段精華")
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

    @objc func remove(_ call: CAPPluginCall) {
        if let path = call.getString("path"), path.hasPrefix(folder.path) {
            try? FileManager.default.removeItem(atPath: path)
        }
        call.resolve()
    }
}
