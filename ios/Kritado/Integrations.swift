import EventKitUI
import PhotosUI
import UniformTypeIdentifiers
import UIKit
import WebKit

extension HostController {
    func drainShares() {
        do { for item in try ShareInbox.pending() { deliverLaunch(item) } }
        catch { deliverLaunch(["event":"shareError","message":error.localizedDescription]) }
    }
}

@MainActor
final class Integrations: NSObject, UIDocumentPickerDelegate, PHPickerViewControllerDelegate, @preconcurrency EKEventEditViewDelegate {
    typealias Reply = (Result<Any, Error>) -> Void
    private nonisolated static let fileLimit = 5 * 1024 * 1024
    private static let backupLimit = 48 * 1024 * 1024

    private weak var owner: UIViewController?
    private var reply: Reply?
    private var exportFolder: URL?
    private var importLimit = fileLimit
    private var calendarStore: EKEventStore?

    init(owner: UIViewController) { self.owner = owner }

    private func present(_ controller: UIViewController, reply: @escaping Reply) throws {
        guard let owner, owner.presentedViewController == nil, self.reply == nil else {
            throw HostError(message: "Finish the current system action first.")
        }
        self.reply = reply
        controller.presentationController?.delegate = self
        owner.present(controller, animated: true)
    }

    private func finish(_ result: Result<Any, Error>) {
        if let exportFolder { try? FileManager.default.removeItem(at: exportFolder) }
        exportFolder = nil
        calendarStore = nil
        let reply = self.reply
        self.reply = nil
        reply?(result)
    }

    func pick(_ purpose: String, reply: @escaping Reply) throws {
        if purpose == "photo" {
            var configuration = PHPickerConfiguration()
            configuration.filter = .images
            configuration.selectionLimit = 1
            configuration.preferredAssetRepresentationMode = .compatible
            let picker = PHPickerViewController(configuration: configuration)
            picker.delegate = self
            try present(picker, reply: reply)
            return
        }
        let types: [UTType]
        switch purpose {
        case "backup": types = [.json, UTType(filenameExtension: "kritado") ?? .data]
        case "microsoftTodo": types = [.json]
        case "tasks": types = [.commaSeparatedText, .plainText]
        case "calendar": types = [UTType(filenameExtension: "ics") ?? .data]
        default: types = [.data]
        }
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: true)
        picker.delegate = self
        try present(picker, reply: reply)
        importLimit = purpose == "microsoftTodo" ? 32 * 1024 * 1024 : purpose == "backup" ? Self.backupLimit : Self.fileLimit
    }

    func export(_ data: [String: Any], reply: @escaping Reply) throws {
        let name = try filename(data["name"] as? String)
        let bytes: Data
        if let base64 = data["base64"] as? String, let decoded = Data(base64Encoded: base64) {
            bytes = decoded
        } else if let text = data["text"] as? String {
            bytes = Data(text.utf8)
        } else {
            throw HostError(message: "Could not prepare this export.")
        }
        guard bytes.count <= Self.backupLimit else { throw HostError(message: "This export exceeds 48 MB.") }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = folder.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
            try bytes.write(to: file, options: [.atomic, .completeFileProtection])
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            try present(picker, reply: reply)
            exportFolder = folder
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if exportFolder != nil {
            finish(.success(!urls.isEmpty))
            return
        }
        guard let url = urls.first else { finish(.success(NSNull())); return }
        let limit = importLimit
        Task.detached {
            let result = Result { try Self.readFile(url, limit: limit) }
            await self.finish(result.map { $0 as Any })
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finish(.success(exportFolder == nil ? NSNull() as Any : false))
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let provider = results.first?.itemProvider else { finish(.success(NSNull())); return }
        let types: [UTType] = [.jpeg, .png, .webP]
        let original = provider.registeredTypeIdentifiers.lazy.compactMap { UTType($0) }.first { types.contains($0) }
        guard let type = original ?? types.first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }) else {
            finish(.failure(HostError(message: "Choose a JPEG, PNG, or WebP photo under 5 MB.")))
            return
        }
        let name = provider.suggestedName
        provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
            let result = Result {
                if let error { throw error }
                guard let url else { throw HostError(message: "Could not open the photo.") }
                var file = try Self.readFile(url, limit: Self.fileLimit)
                if let name, let suffix = type.preferredFilenameExtension {
                    file["name"] = ((name as NSString).deletingPathExtension + "." + suffix)
                }
                file["mime"] = type.preferredMIMEType ?? "application/octet-stream"
                return file
            }
            Task { @MainActor in self.finish(result.map { $0 as Any }) }
        }
    }

    private nonisolated static func readFile(_ url: URL, limit: Int) throws -> [String: String] {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        guard let bytes = try handle.read(upToCount: limit + 1), !bytes.isEmpty, bytes.count <= limit else {
            throw HostError(message: "Choose a nonempty file under \(limit / 1024 / 1024) MB.")
        }
        return ["name": String(url.lastPathComponent.prefix(180)),
                "mime": UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream",
                "content": bytes.base64EncodedString()]
    }

    private func filename(_ name: String?) throws -> String {
        guard let name, !name.isEmpty, name.utf8.count <= 240, name != ".", name != "..",
              !name.contains("/"), !name.contains("\\"), name.rangeOfCharacter(from: .controlCharacters) == nil else {
            throw HostError(message: "This file has an invalid name.")
        }
        return name
    }

    func calendar(_ data: [String: Any], reply: @escaping Reply) throws {
        guard let title = data["title"] as? String, !title.isEmpty,
              let start = data["start"] as? Double, let end = data["end"] as? Double, end > start else {
            throw HostError(message: "Choose a valid event title and date.")
        }
        let store = EKEventStore()
        let event = EKEvent(eventStore: store)
        event.title = title
        event.startDate = Date(timeIntervalSince1970: start / 1000)
        event.endDate = Date(timeIntervalSince1970: end / 1000)
        event.isAllDay = data["allDay"] as? Bool ?? false
        event.notes = data["notes"] as? String
        if let alert = data["alert"] as? Int { event.addAlarm(EKAlarm(relativeOffset: -Double(alert) * 60)) }
        let editor = EKEventEditViewController()
        editor.eventStore = store
        editor.event = event
        editor.editViewDelegate = self
        try present(editor, reply: reply)
        calendarStore = store
    }

    func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
        controller.dismiss(animated: true) {
            self.finish(.success(action == .saved ? "Calendar event saved" : ""))
        }
    }

    func share(_ data: [String: Any], reply: @escaping Reply) throws {
        let item: Any
        if let text = data["text"] as? String {
            item = text
        } else if let base64 = data["base64"] as? String, let bytes = Data(base64Encoded: base64),
                  let image = UIImage(data: bytes) {
            item = image
        } else {
            throw HostError(message: "Could not prepare this share.")
        }
        try presentShare(item, reply: reply)
    }

    func shareChecklistPdf(_ web: WKWebView, reply: @escaping Reply) throws {
        let renderer = ChecklistPages()
        renderer.addPrintFormatter(web.viewPrintFormatter(), startingAtPageAt: 0)
        let count = renderer.numberOfPages
        guard count > 0, count <= 1001 else { throw HostError(message: "Could not paginate this checklist.") }
        renderer.prepare(forDrawingPages: NSRange(location: 0, length: count))
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = folder.appendingPathComponent("Kritado checklist.pdf")
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.protectionKey: FileProtectionType.complete])
            try UIGraphicsPDFRenderer(bounds: renderer.paperRect).writePDF(to: file) { context in
                for index in 0..<count {
                    context.beginPage()
                    renderer.drawPage(at: index, in: renderer.paperRect)
                }
            }
            try presentShare(file, reply: reply)
            exportFolder = folder
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }

    private func presentShare(_ item: Any, reply: @escaping Reply) throws {
        let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        sheet.excludedActivityTypes = [.assignToContact]
        sheet.popoverPresentationController?.sourceView = owner?.view
        if let bounds = owner?.view.bounds {
            sheet.popoverPresentationController?.sourceRect = CGRect(x: bounds.midX, y: bounds.midY, width: 1, height: 1)
        }
        sheet.completionWithItemsHandler = { _, _, _, error in
            self.finish(error.map { .failure($0) } ?? .success(""))
        }
        try present(sheet, reply: reply)
    }

    func printPage(_ web: WKWebView, journal: Bool) throws {
        guard let view = owner?.view, owner?.presentedViewController == nil else {
            throw HostError(message: "Finish the current system action first.")
        }
        let printer = UIPrintInteractionController.shared
        let info = UIPrintInfo.printInfo()
        info.jobName = journal ? "Kritado journal" : "Kritado checklist"
        printer.printInfo = info
        printer.printFormatter = web.viewPrintFormatter()
        let complete: UIPrintInteractionController.CompletionHandler = { controller, _, _ in
            controller.printFormatter = nil
        }
        if UIDevice.current.userInterfaceIdiom == .pad {
            let anchor = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            printer.present(from: anchor, in: view, animated: true, completionHandler: complete)
        } else {
            printer.present(animated: true, completionHandler: complete)
        }
    }
}

private final class ChecklistPages: UIPrintPageRenderer {
    override var paperRect: CGRect { CGRect(x: 0, y: 0, width: 595, height: 842) }
    override var printableRect: CGRect { paperRect.insetBy(dx: 40, dy: 40) }
}

extension Integrations: UIAdaptivePresentationControllerDelegate {
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        switch presentationController.presentedViewController {
        case let picker as UIDocumentPickerViewController: documentPickerWasCancelled(picker)
        case is EKEventEditViewController, is UIActivityViewController: finish(.success(""))
        default: finish(.success(NSNull()))
        }
    }
}
