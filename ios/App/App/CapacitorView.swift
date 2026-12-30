import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        HooperallyViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Capacitor's view controller, set up to feel like an app rather than a web page:
/// - the iOS edge-swipe back gesture is on. WKWebView leaves it off by default; Safari has it, so
///   people expect it. The site uses a HashRouter, so every page change is a history entry and
///   swiping from the left edge goes back one page (and swiping from the right edge goes forward again).
/// - long-pressing a link doesn't open a web page preview.
class HooperallyViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(InstagramStoriesPlugin())
        bridge?.registerPluginInstance(GameClipPlugin())
        bridge?.registerPluginInstance(GameCamPlugin())
        bridge?.registerPluginInstance(LiveScorePlugin())
        bridge?.registerPluginInstance(LiveGamePlugin())
        bridge?.registerPluginInstance(AppReviewPlugin())
        webView?.allowsBackForwardNavigationGestures = true
        webView?.allowsLinkPreview = false
    }
}
