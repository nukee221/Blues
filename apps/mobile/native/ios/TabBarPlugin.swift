import Capacitor
import UIKit

/// The phone's own tab bar (trial). Answers { shown: true } only once the bar is on screen; the page keeps its web
/// tabs until then. The current tab uses the system's selected style (filled icon and label), not colour alone.
@objc(TabBarPlugin)
public class TabBarPlugin: CAPPlugin, CAPBridgedPlugin, UITabBarDelegate {
    public let identifier = "TabBarPlugin"
    public let jsName = "TabBar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setTabs", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setCurrent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadge", returnType: CAPPluginReturnPromise),
    ]
    private var bar: UITabBar?
    private var hrefs: [String] = []

    @objc func setTabs(_ call: CAPPluginCall) {
        let tabs = call.getArray("tabs", JSObject.self) ?? []
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController, let web = self.bridge?.webView else { return call.reject("no view") }
            self.bar?.removeFromSuperview()
            self.bar = nil
            self.hrefs = []
            guard !tabs.isEmpty else {
                web.scrollView.contentInset.bottom = 0
                return call.resolve(["shown": false])
            }
            let bar = UITabBar()
            bar.delegate = self
            bar.translatesAutoresizingMaskIntoConstraints = false
            bar.items = tabs.enumerated().map { i, t in
                self.hrefs.append(t["href"] as? String ?? "")
                return UITabBarItem(title: t["label"] as? String ?? "", image: UIImage(systemName: Self.symbol(t["icon"] as? String)), tag: i)
            }
            vc.view.addSubview(bar)
            NSLayoutConstraint.activate([
                bar.leadingAnchor.constraint(equalTo: vc.view.leadingAnchor),
                bar.trailingAnchor.constraint(equalTo: vc.view.trailingAnchor),
                bar.bottomAnchor.constraint(equalTo: vc.view.bottomAnchor),
            ])
            vc.view.layoutIfNeeded()
            web.scrollView.contentInset.bottom = bar.frame.height
            self.bar = bar
            call.resolve(["shown": bar.window != nil && !bar.isHidden])
        }
    }

    @objc func setCurrent(_ call: CAPPluginCall) {
        let href = call.getString("href")
        DispatchQueue.main.async {
            if let i = self.hrefs.firstIndex(where: { $0 == href }) { self.bar?.selectedItem = self.bar?.items?[i] }
            else { self.bar?.selectedItem = nil }
        }
        call.resolve()
    }

    @objc func setBadge(_ call: CAPPluginCall) {
        let href = call.getString("href"), count = call.getInt("count") ?? 0
        DispatchQueue.main.async {
            if let i = self.hrefs.firstIndex(where: { $0 == href }) { self.bar?.items?[i].badgeValue = count > 0 ? "\(count)" : nil }
        }
        call.resolve()
    }

    public func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard item.tag < hrefs.count else { return }
        notifyListeners("tabTap", data: ["href": hrefs[item.tag]])
    }

    /// The site's icon names mapped to built-in iPhone symbols; anything unknown gets a plain circle.
    static func symbol(_ name: String?) -> String {
        switch name {
        case "home": return "house"
        case "events": return "calendar"
        case "standings": return "list.number"
        case "code": return "number"
        case "chat": return "bubble.left"
        case "me": return "person.crop.circle"
        case "stats": return "chart.bar"
        case "clubs": return "person.3"
        default: return "circle"
        }
    }
}
