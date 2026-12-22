import EventKitUI
import ImageIO
import PhotosUI
import UniformTypeIdentifiers
import UIKit
import Vision
import WebKit

@MainActor
final class Integrations: NSObject, UIDocumentPickerDelegate, PHPickerViewControllerDelegate, @preconcurrency EKEventEditViewDelegate {
    typealias Reply = (Result<Any, Error>) -> Void
    private static let backupLimit = 128 * 1024 * 1024

    private weak var owner: UIViewController?
    private let workspace: Workspace
    private var active: (controller: UIViewController, reply: Reply)?
    private weak var printFormatter: UIPrintFormatter?
    private var exportFolder: URL?
    private var importLimit = ShareInbox.fileLimit
    private var importPurpose = ""

    init(owner: UIViewController, workspace: Workspace) {
        self.owner = owner
        self.workspace = workspace
    }

    func invalidate() {
        owner = nil
        if let printFormatter, UIPrintInteractionController.shared.printFormatter === printFormatter {
            UIPrintInteractionController.shared.dismiss(animated: false)
            UIPrintInteractionController.shared.printFormatter = nil
        }
        guard let controller = active?.controller else { return }
        _ = takeReply(for: controller)
        controller.dismiss(animated: false)
    }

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
        if purpose == "photo" || purpose == "captureImage" {
            var configuration = PHPickerConfiguration()
            configuration.filter = .images
            configuration.selectionLimit = 1
            configuration.preferredAssetRepresentationMode = .compatible
            let picker = PHPickerViewController(configuration: configuration)
            picker.delegate = self
            try present(picker, reply: reply)
            importPurpose = purpose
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
        importPurpose = purpose
        importLimit = purpose == "sharedCopy" ? 16 * 1024 * 1024 : purpose == "microsoftTodo" ? 32 * 1024 * 1024 : purpose == "backup" ? Self.backupLimit : ShareInbox.fileLimit
    }

    func export(_ data: [String: Any], sharing: Bool = false, reply: @escaping Reply) async throws {
        let assetID = data["assetId"] as? String
        let readableBackup = assetID != nil && data["draft"] as? Bool == true && (data["name"] as? String)?.lowercased().hasSuffix(".json") == true
        let name = exportFilename(data["name"] as? String, binary: !readableBackup && (assetID != nil || data["base64"] is String))
        let bytes: Data
        if assetID != nil {
            guard !sharing, data["base64"] == nil, data["text"] == nil else { throw HostError(message: "Invalid file export.") }
            bytes = Data()
        } else if let base64 = data["base64"] as? String {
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
            if let assetID {
                try await workspace.exportFile(id: assetID, draft: data["draft"] as? Bool == true, to: file)
            } else {
                try bytes.write(to: file, options: [.atomic, .completeFileProtection])
            }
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
        let limit = importLimit, purpose = importPurpose
        Task {
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            do {
                var file = try await workspace.importFile(ShareInbox.openRegularFile(url), purpose: purpose, limit: limit)
                file["name"] = String(url.lastPathComponent.prefix(180))
                file["mime"] = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                reply(.success(file))
            } catch { reply(.failure(error)) }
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
            reply(.failure(HostError(message: "Choose a JPEG, PNG, or WebP photo.")))
            return
        }
        let name = provider.suggestedName, purpose = importPurpose, store = workspace
        provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
            do {
                if let error { throw error }
                guard let url else { throw HostError(message: "Could not open the photo.") }
                let source = try ShareInbox.openRegularFile(url)
                let base = ((name ?? url.lastPathComponent) as NSString).deletingPathExtension
                let suffix = type.preferredFilenameExtension ?? url.pathExtension
                Task { @MainActor in
                    do {
                        var file = try await store.importFile(source, purpose: purpose, limit: ShareInbox.fileLimit)
                        file["name"] = String(base.prefix(170)) + "." + suffix
                        file["mime"] = type.preferredMIMEType ?? "application/octet-stream"
                        reply(.success(file))
                    } catch { reply(.failure(error)) }
                }
            } catch {
                Task { @MainActor in reply(.failure(error)) }
            }
        }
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

    func sharePDF(_ web: WKWebView, journal: Bool, reply: @escaping Reply) throws {
        guard let mark = UIImage(named: "KritadoPdfMark") else { throw HostError(message: "Could not prepare this PDF.") }
        let renderer = SharedPDFPages()
        renderer.addPrintFormatter(web.viewPrintFormatter(), startingAtPageAt: 0)
        let count = renderer.numberOfPages
        guard count > 0, count <= 1001 else { throw HostError(message: "Could not paginate this PDF.") }
        renderer.prepare(forDrawingPages: NSRange(location: 0, length: count))
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = folder.appendingPathComponent(journal ? "Kritado journal.pdf" : "Kritado checklist.pdf")
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.protectionKey: FileProtectionType.complete])
            try UIGraphicsPDFRenderer(bounds: renderer.paperRect).writePDF(to: file) { context in
                for index in 0..<count {
                    context.beginPage()
                    context.cgContext.saveGState()
                    renderer.drawPage(at: index, in: renderer.paperRect)
                    context.cgContext.restoreGState()
                    renderer.drawSignature(mark, page: index + 1, total: count)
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
        let formatter = web.viewPrintFormatter()
        printFormatter = formatter
        printer.printFormatter = formatter
        let complete: UIPrintInteractionController.CompletionHandler = { [weak formatter] controller, _, _ in
            if controller.printFormatter === formatter { controller.printFormatter = nil }
        }
        if UIDevice.current.userInterfaceIdiom == .pad {
            let anchor = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            printer.present(from: anchor, in: view, animated: true, completionHandler: complete)
        } else {
            printer.present(animated: true, completionHandler: complete)
        }
    }
}

// Keep image decoding and Vision off the main actor, one capture at a time.
actor CaptureReader {
    static let shared = CaptureReader()

    func preview(_ url: URL, edge: Int) throws -> String {
        let image = try sample(sourceURL: url, edge: edge)
        guard let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.86) else { throw HostError(message: "Could not prepare a preview.") }
        return jpeg.base64EncodedString()
    }

    private func sample(sourceURL url: URL, edge: Int) throws -> CGImage {
        let (handle, _) = try ShareInbox.openRegularFile(url)
        defer { try? handle.close() }
        guard let head = try handle.read(upToCount: 12), let type = imageType(head),
              let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary) else {
            throw HostError(message: "Choose a JPEG, PNG or WebP image.")
        }
        return try sample(source, type: type, edge: edge)
    }

    func read(id: String?, content: String?, mime: String?, draft: URL? = nil) throws -> String {
        let image: CGImage
        if let id, content == nil, mime == nil {
            image = try sample(sourceURL: draft ?? ShareInbox.attachmentURL(id), edge: 3000)
        } else if let content, id == nil, let mime,
                  content.utf8.count <= ((ShareInbox.fileLimit + 2) / 3) * 4,
                  let bytes = Data(base64Encoded: content), bytes.count <= ShareInbox.fileLimit,
                  let type = imageType(bytes), mime == type.preferredMIMEType,
                  let source = CGImageSourceCreateWithData(bytes as CFData, nil) {
            image = try sample(source, type: type, edge: 3000)
        } else {
            throw HostError(message: "Choose a single JPEG, PNG, or WebP screenshot.")
        }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.automaticallyDetectsLanguage = true
        do {
            try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        } catch {
            throw HostError(message: "Could not read this image. Try a clearer screenshot or paste the text.")
        }
        return lines(request.results ?? [])
    }

    private func sample(_ source: CGImageSource, type: UTType, edge: Int) throws -> CGImage {
        let invalid = HostError(message: "Choose a single JPEG, PNG, or WebP image.")
        guard let identifier = CGImageSourceGetType(source), identifier as String == type.identifier,
              CGImageSourceGetCount(source) == 1,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int
        else { throw invalid }
        guard (1...8192).contains(width), (1...8192).contains(height), width * height <= 30_000_000 else {
            throw HostError(message: "This image is too large. Crop it to the appointment details and try again.")
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: edge
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { throw invalid }
        return image
    }

    private func imageType(_ bytes: Data) -> UTType? {
        if bytes.starts(with: [137, 80, 78, 71, 13, 10, 26, 10]) { return .png }
        if bytes.starts(with: [255, 216, 255]) { return .jpeg }
        if bytes.starts(with: "RIFF".utf8), bytes.dropFirst(8).starts(with: "WEBP".utf8) { return .webP }
        return nil
    }

    private func lines(_ observations: [VNRecognizedTextObservation]) -> String {
        // Vision uses a bottom-left origin. Rejoin fragments on the same line,
        // e.g. a date and time separated by a gap in an email.
        let sorted = observations.sorted { $0.boundingBox.midY > $1.boundingBox.midY }
        var result = ""
        var remaining = 40_000
        var start = 0
        while start < sorted.count {
            let anchor = sorted[start].boundingBox
            var end = start + 1
            while end < sorted.count {
                let next = sorted[end].boundingBox
                guard anchor.midY - next.midY <= min(anchor.height, next.height) / 2 else { break }
                end += 1
            }
            var separator = result.isEmpty ? "" : "\n"
            for part in sorted[start..<end].sorted(by: { $0.boundingBox.minX < $1.boundingBox.minX }) {
                guard let text = part.topCandidates(1).first?.string, !text.isEmpty else { continue }
                remaining -= separator.utf16.count + text.utf16.count
                guard remaining >= 0 else { return result }
                result += separator + text
                separator = " "
            }
            start = end
        }
        return result
    }
}

private final class SharedPDFPages: UIPrintPageRenderer {
    override var paperRect: CGRect { CGRect(x: 0, y: 0, width: 595, height: 842) }
    override var printableRect: CGRect { paperRect.inset(by: UIEdgeInsets(top: 42, left: 42, bottom: 82, right: 42)) }

    func drawSignature(_ mark: UIImage, page: Int, total: Int) {
        let left = printableRect.minX, right = printableRect.maxX, bottom = paperRect.maxY
        UIColor(red: 0.86, green: 0.89, blue: 0.94, alpha: 1).setStroke()
        let line = UIBezierPath()
        line.move(to: CGPoint(x: left, y: bottom - 72))
        line.addLine(to: CGPoint(x: right, y: bottom - 72))
        line.lineWidth = 0.55
        line.stroke()
        mark.draw(in: CGRect(x: left, y: bottom - 51, width: 16, height: 16))
        let ink = UIColor(red: 0.32, green: 0.40, blue: 0.51, alpha: 1)
        let label: [NSAttributedString.Key: Any] = [.foregroundColor: ink, .font: UIFont.systemFont(ofSize: 10.5, weight: .semibold)]
        ("Kritado" as NSString).draw(at: CGPoint(x: left + 21, y: bottom - 49), withAttributes: label)
        let folio = "\(page) / \(total)" as NSString
        let style: [NSAttributedString.Key: Any] = [.foregroundColor: ink, .font: UIFont.systemFont(ofSize: 10.5)]
        folio.draw(at: CGPoint(x: right - folio.size(withAttributes: style).width, y: bottom - 49), withAttributes: style)
    }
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
