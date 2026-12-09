import EventKitUI
import ImageIO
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
    private static let backupLimit = 128 * 1024 * 1024

    private weak var owner: UIViewController?
    private var active: (controller: UIViewController, reply: Reply)?
    private var exportFolder: URL?
    private var importLimit = ShareInbox.fileLimit

    init(owner: UIViewController) { self.owner = owner }

    private func present(_ controller: UIViewController, reply: @escaping Reply) throws {
        guard let owner, owner.presentedViewController == nil, active == nil else {
            throw HostError(message: "Finish the current system action first.")
        }
        active = (controller, reply)
        owner.present(controller, animated: true)
        controller.presentationController?.delegate = self
    }

    private func takeReply(for controller: UIViewController) -> Reply? {
        guard let active, active.controller === controller else { return nil }
        self.active = nil
        if let exportFolder { try? FileManager.default.removeItem(at: exportFolder) }
        exportFolder = nil
        return active.reply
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
        case "sharedCopy": types = [.data]
        case "tasks": types = [.commaSeparatedText, .plainText]
        case "calendar": types = [UTType(filenameExtension: "ics") ?? .data]
        default: types = [.data]
        }
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: true)
        picker.delegate = self
        try present(picker, reply: reply)
        importLimit = purpose == "sharedCopy" ? 16 * 1024 * 1024 : purpose == "microsoftTodo" ? 32 * 1024 * 1024 : purpose == "backup" ? Self.backupLimit : ShareInbox.fileLimit
    }

    func export(_ data: [String: Any], sharing: Bool = false, reply: @escaping Reply) throws {
        let name = exportFilename(data["name"] as? String, binary: data["base64"] is String)
        let bytes: Data
        if let base64 = data["base64"] as? String {
            guard base64.utf8.count <= ((Self.backupLimit + 2) / 3) * 4,
                  let decoded = Data(base64Encoded: base64), decoded.count <= Self.backupLimit else { throw HostError(message: "Invalid or oversized export.") }
            bytes = decoded
        } else if let text = data["text"] as? String {
            guard text.utf8.count <= Self.backupLimit else { throw HostError(message: "This file exceeds 128 MiB. Use a protected backup for a large workspace.") }
            bytes = Data(text.utf8)
        } else {
            throw HostError(message: "Could not prepare this export.")
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = folder.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
            try bytes.write(to: file, options: [.atomic, .completeFileProtection])
            if sharing {
                guard ["Book.kritadobook","Entry.kritadoentry","List.kritadolist"].contains(name), bytes.count <= 16 * 1024 * 1024 else { throw HostError(message: "Invalid shared file.") }
                try presentShare(file, reply: reply)
            } else {
                let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
                picker.delegate = self
                try present(picker, reply: reply)
            }
            exportFolder = folder
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        let exporting = exportFolder != nil
        guard let reply = takeReply(for: controller) else { return }
        if exporting {
            reply(.success(!urls.isEmpty))
            return
        }
        guard let url = urls.first else { reply(.success(NSNull())); return }
        let limit = importLimit
        Task {
            let result = await Task.detached { Result { try Self.readFile(url, limit: limit) } }.value
            reply(result.map { $0 as Any })
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        let value: Any = exportFolder == nil ? NSNull() as Any : false
        takeReply(for: controller)?(.success(value))
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        guard let reply = takeReply(for: picker) else { return }
        picker.dismiss(animated: true)
        guard let provider = results.first?.itemProvider else { reply(.success(NSNull())); return }
        let types: [UTType] = [.jpeg, .png, .webP]
        let original = provider.registeredTypeIdentifiers.lazy.compactMap { UTType($0) }.first { types.contains($0) }
        guard let type = original ?? types.first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }) else {
            reply(.failure(HostError(message: "Choose a JPEG, PNG, or WebP photo under 5 MB.")))
            return
        }
        let name = provider.suggestedName
        provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
            let result = Result {
                if let error { throw error }
                guard let url else { throw HostError(message: "Could not open the photo.") }
                var file = try Self.readFile(url, limit: ShareInbox.fileLimit)
                if let name, let suffix = type.preferredFilenameExtension {
                    file["name"] = ((name as NSString).deletingPathExtension + "." + suffix)
                }
                file["mime"] = type.preferredMIMEType ?? "application/octet-stream"
                return file
            }
            Task { @MainActor in reply(result.map { $0 as Any }) }
        }
    }

    private nonisolated static func readFile(_ url: URL, limit: Int) throws -> [String: String] {
        let bytes = try ShareInbox.readFile(url, limit: limit)
        return ["name": String(url.lastPathComponent.prefix(180)),
                "mime": UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream",
                "content": bytes.base64EncodedString()]
    }

    private func exportFilename(_ name: String?, binary: Bool) -> String {
        let fallback = binary ? "Attachment.bin" : "Export.txt"
        guard let name, !name.isEmpty, name.utf8.count <= 240,
              !name.hasPrefix("."), name == name.trimmingCharacters(in: .whitespacesAndNewlines),
              name.rangeOfCharacter(from: CharacterSet(charactersIn: "/\\:*?\"<>|").union(.controlCharacters)) == nil
        else { return fallback }
        let ext = (name as NSString).pathExtension.lowercased()
        let formats = binary ? ["png","jpg","jpeg","webp","pdf","webm","kritado","bin"] : ["ics","json","html","kritadobook","kritadoentry","kritadolist"]
        return (["txt","md","csv"].contains(ext) || formats.contains(ext)) ? name : fallback
    }

    func calendar(_ data: [String: Any], reply: @escaping Reply) throws {
        let notes = data["notes"] as? String ?? ""
        guard let title = data["title"] as? String, !title.isEmpty, title.utf16.count <= 500, notes.utf16.count <= 40000,
              let start = data["start"] as? Double, let end = data["end"] as? Double,
              start.isFinite, end.isFinite, start >= -62135596800000, end < 253402300800000,
              end > start, end - start <= 27 * 60 * 60 * 1000 else {
            throw HostError(message: "Choose a valid event title and date.")
        }
        let store = EKEventStore()
        let event = EKEvent(eventStore: store)
        event.title = title
        event.startDate = Date(timeIntervalSince1970: start / 1000)
        event.endDate = Date(timeIntervalSince1970: end / 1000)
        event.isAllDay = data["allDay"] as? Bool ?? false
        event.notes = notes
        if let alert = data["alert"] as? Int {
            guard [0, 5, 15, 30, 60, 1440].contains(alert) else { throw HostError(message: "Choose a supported calendar alert.") }
            event.addAlarm(EKAlarm(relativeOffset: -Double(alert) * 60))
        }
        let editor = EKEventEditViewController()
        editor.eventStore = store
        editor.event = event
        editor.editViewDelegate = self
        try present(editor, reply: reply)
    }

    func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
        guard let reply = takeReply(for: controller) else { return }
        controller.dismiss(animated: true) {
            reply(.success(action == .saved ? "Calendar event saved" : ""))
        }
    }

    func share(_ data: [String: Any], reply: @escaping Reply) throws {
        let item: Any
        if let text = data["text"] as? String, text.utf16.count <= 250000 {
            item = text
        } else if let base64 = data["base64"] as? String, base64.utf8.count <= ((ShareInbox.fileLimit + 2) / 3) * 4,
                  let bytes = Data(base64Encoded: base64), bytes.count <= ShareInbox.fileLimit, bytes.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]),
                  let source = CGImageSourceCreateWithData(bytes as CFData, nil), CGImageSourceGetCount(source) == 1,
                  let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
                  let width = properties[kCGImagePropertyPixelWidth] as? Int, (1...4096).contains(width),
                  let height = properties[kCGImagePropertyPixelHeight] as? Int, (1...4096).contains(height),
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
        sheet.completionWithItemsHandler = { [weak self, weak sheet] _, _, _, error in
            guard let sheet else { return }
            self?.takeReply(for: sheet)?(error.map { .failure($0) } ?? .success(""))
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
        let controller = presentationController.presentedViewController
        switch controller {
        case let picker as UIDocumentPickerViewController: documentPickerWasCancelled(picker)
        case is EKEventEditViewController, is UIActivityViewController: takeReply(for: controller)?(.success(""))
        default: takeReply(for: controller)?(.success(NSNull()))
        }
    }
}
