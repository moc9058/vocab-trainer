import Capacitor
import UIKit

@objc(NativePdfExportPlugin)
public class NativePdfExportPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativePdfExportPlugin"
    public let jsName = "NativePdfExport"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "begin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "append", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "discard", returnType: CAPPluginReturnPromise)
    ]

    private let root = FileManager.default.temporaryDirectory.appendingPathComponent("VocabPrint", isDirectory: true)
    private var file: URL?
    private var id: String?
    private var sharing = false
    private var expiry: DispatchWorkItem?

    public override func load() {
        try? FileManager.default.removeItem(at: root)
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted),
                                               name: UIApplication.didEnterBackgroundNotification, object: nil)
    }

    private func clean() {
        expiry?.cancel()
        expiry = nil
        if let file { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        file = nil
        id = nil
        sharing = false
    }

    private func refreshExpiry() {
        expiry?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.sharing else { return }
            self.clean()
        }
        expiry = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 60, execute: work)
    }

    @objc private func interrupted() {
        DispatchQueue.main.async {
            if !self.sharing { self.clean() }
        }
    }

    @objc func begin(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard !self.sharing, self.file == nil,
                  let filename = call.getString("filename"),
                  filename.range(of: #"^chinese-(quiz|articles)-[0-9]{4}-[0-9]{2}-[0-9]{2}\.pdf$"#, options: .regularExpression) != nil else {
                call.reject("PDF export is unavailable")
                return
            }
            let id = UUID().uuidString
            let directory = self.root.appendingPathComponent(id, isDirectory: true)
            let file = directory.appendingPathComponent(filename)
            do {
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                try Data().write(to: file, options: .completeFileProtectionUntilFirstUserAuthentication)
                self.id = id
                self.file = file
                self.refreshExpiry()
                call.resolve(["id": id])
            } catch {
                try? FileManager.default.removeItem(at: directory)
                call.reject("Could not prepare PDF")
            }
        }
    }

    @objc func append(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard !self.sharing, let file = self.file, self.id == call.getString("id"),
                  let encoded = call.getString("data"), encoded.utf8.count <= 65536,
                  let bytes = Data(base64Encoded: encoded) else {
                call.reject("Could not write PDF")
                return
            }
            do {
                let handle = try FileHandle(forWritingTo: file)
                defer { try? handle.close() }
                try handle.seekToEnd()
                try handle.write(contentsOf: bytes)
                self.refreshExpiry()
                call.resolve()
            } catch {
                self.clean()
                call.reject("Could not write PDF")
            }
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard !self.sharing, let file = self.file, self.id == call.getString("id"),
                  let host = self.bridge?.viewController, host.presentedViewController == nil,
                  host.view.window != nil else {
                call.reject("Could not open PDF sharing")
                return
            }
            self.sharing = true
            self.expiry?.cancel()
            let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            if let popover = share.popoverPresentationController {
                popover.sourceView = host.view
                popover.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 1, height: 1)
            }
            share.completionWithItemsHandler = { [weak self] _, completed, _, error in
                DispatchQueue.main.async {
                    self?.clean()
                    if error != nil { call.reject("Could not share PDF") }
                    else { call.resolve(["completed": completed]) }
                }
            }
            host.present(share, animated: true)
        }
    }

    @objc func discard(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if !self.sharing, self.id == call.getString("id") { self.clean() }
            call.resolve()
        }
    }
}
