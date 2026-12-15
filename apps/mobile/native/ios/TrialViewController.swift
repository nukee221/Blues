import Capacitor
import UIKit

/// Registers the app's own plugins (Capacitor's documented way for plugins kept in the app project).
class TrialViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ScoreVaultPlugin())
        bridge?.registerPluginInstance(TabBarPlugin())
    }
}
