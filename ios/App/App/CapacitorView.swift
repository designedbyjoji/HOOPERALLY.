import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        HooperallyViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Capacitor's view controller with the iOS edge-swipe back gesture turned on.
/// WKWebView leaves it off by default; Safari has it, so people expect it. The site uses a
/// HashRouter, so every page change is a history entry and swiping from the left edge goes back
/// one page (and swiping from the right edge goes forward again).
class HooperallyViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        webView?.allowsBackForwardNavigationGestures = true
    }
}
