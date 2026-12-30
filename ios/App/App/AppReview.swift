import StoreKit
import Capacitor

/// 評價我們, when the app itself asks: Apple's own rating window (App Review Guideline 5.6.1 allows no other).
/// iOS decides whether it really appears (at most 3 times a year; never in TestFlight) and never says which.
@objc(AppReviewPlugin)
public class AppReviewPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppReviewPlugin"
    public let jsName = "AppReview"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
    ]

    @objc func request(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = self.bridge?.viewController?.view.window?.windowScene else {
                call.reject("no window")
                return
            }
            AppStore.requestReview(in: scene)
            call.resolve()
        }
    }
}
