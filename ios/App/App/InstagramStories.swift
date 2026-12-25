import UIKit
import Capacitor

/// 發限動 straight into Instagram's story editor (Meta's "Sharing to Stories"):
/// the picture goes on the pasteboard under Instagram's keys, then instagram-stories://share opens the
/// editor with it. Instagram only accepts it with a Meta App ID as source_application.
/// Resolves { opened: false } when Instagram isn't installed, so the page can fall back to the share menu.
@objc(InstagramStoriesPlugin)
public class InstagramStoriesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "InstagramStoriesPlugin"
    public let jsName = "InstagramStories"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
    ]

    @objc func share(_ call: CAPPluginCall) {
        guard let appId = call.getString("appId"),
              let url = URL(string: "instagram-stories://share?source_application=\(appId)") else {
            call.reject("missing appId")
            return
        }
        var item: [String: Any] = [:]
        if let b64 = call.getString("backgroundImage"), let data = Data(base64Encoded: b64) {
            item["com.instagram.sharedSticker.backgroundImage"] = data
        }
        if let b64 = call.getString("stickerImage"), let data = Data(base64Encoded: b64) {
            item["com.instagram.sharedSticker.stickerImage"] = data
        }
        if let top = call.getString("topColor") { item["com.instagram.sharedSticker.backgroundTopColor"] = top }
        if let bottom = call.getString("bottomColor") { item["com.instagram.sharedSticker.backgroundBottomColor"] = bottom }
        if item["com.instagram.sharedSticker.backgroundImage"] == nil && item["com.instagram.sharedSticker.stickerImage"] == nil {
            call.reject("missing image")
            return
        }

        DispatchQueue.main.async {
            guard UIApplication.shared.canOpenURL(url) else {
                call.resolve(["opened": false])
                return
            }
            // Gone after 5 minutes, so the picture doesn't linger on the pasteboard.
            UIPasteboard.general.setItems([item], options: [.expirationDate: Date().addingTimeInterval(300)])
            UIApplication.shared.open(url) { ok in call.resolve(["opened": ok]) }
        }
    }
}
