import Capacitor
import Foundation

/// ScoreVault: unsent scores and open rounds, in files private to the app (Application Support). The phone does not
/// clear these when it clears a web page's storage. Writes are atomic: a crash mid-write never leaves half a file.
@objc(ScoreVaultPlugin)
public class ScoreVaultPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ScoreVaultPlugin"
    public let jsName = "ScoreVault"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
    ]
    private let maxBytes = 512 * 1024

    private func dir() throws -> URL {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let d = base.appendingPathComponent("scorevault", isDirectory: true)
        try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    /// Only simple key names, so a key can never reach outside the vault folder.
    static func validKey(_ key: String?) -> Bool {
        guard let key = key, (1...120).contains(key.count) else { return false }
        return key.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), Self.validKey(key), let value = call.getString("value") else { return call.reject("bad key or value") }
        let data = Data(value.utf8)
        guard data.count <= maxBytes else { return call.reject("too large") }
        do {
            try data.write(to: dir().appendingPathComponent("\(key).json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            call.resolve()
        } catch { call.reject("could not save") }
    }

    @objc func get(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), Self.validKey(key) else { return call.reject("bad key") }
        do {
            let url = try dir().appendingPathComponent("\(key).json")
            if let data = try? Data(contentsOf: url), let s = String(data: data, encoding: .utf8) { call.resolve(["value": s]) }
            else { call.resolve(["value": NSNull()]) }
        } catch { call.reject("could not read") }
    }

    @objc func list(_ call: CAPPluginCall) {
        let prefix = call.getString("prefix") ?? ""
        var items: JSArray = []
        if let d = try? dir(), let names = try? FileManager.default.contentsOfDirectory(atPath: d.path) {
            for name in names where name.hasSuffix(".json") {
                let key = String(name.dropLast(5))
                guard key.hasPrefix(prefix), let data = try? Data(contentsOf: d.appendingPathComponent(name)),
                      let s = String(data: data, encoding: .utf8) else { continue }
                items.append(["key": key, "value": s] as JSObject)
            }
        }
        call.resolve(["items": items])
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), Self.validKey(key) else { return call.reject("bad key") }
        if let d = try? dir() { try? FileManager.default.removeItem(at: d.appendingPathComponent("\(key).json")) }
        call.resolve()
    }
}
