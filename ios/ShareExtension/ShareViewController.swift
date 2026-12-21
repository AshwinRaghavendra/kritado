import Social
import UIKit
import UniformTypeIdentifiers

final class ShareViewController: SLComposeServiceViewController {
    private var saving = false
    override func isContentValid() -> Bool { !saving && (contentText?.utf16.count ?? 0) <= 40000 }

    private func fileURL(_ provider: NSItemProvider) async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            provider.loadItem(forTypeIdentifier: UTType.fileURL.identifier, options: nil) { value, error in
                if let error { continuation.resume(throwing: error); return }
                let url = (value as? URL) ?? (value as? Data).flatMap { URL(dataRepresentation: $0, relativeTo: nil) }
                guard let url, url.isFileURL else { continuation.resume(throwing: ShareInboxError(message: "The file is unavailable.")); return }
                continuation.resume(returning: url)
            }
        }
    }

    private func file(_ provider: NSItemProvider, _ type: String, limit: Int) async throws -> Data {
        try await withCheckedThrowingContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: type) { url, error in
                do {
                    if let error { throw error }
                    guard let url else { throw ShareInboxError(message: "The source could not provide the file.") }
                    continuation.resume(returning: try ShareInbox.readFile(url, limit: limit))
                } catch { continuation.resume(throwing: error) }
            }
        }
    }
    private func saveMedia(_ provider: NSItemProvider, type: String, url: URL?, envelope: [String: Any], id: String) async throws {
        if provider.hasItemConformingToTypeIdentifier(type) {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                provider.loadFileRepresentation(forTypeIdentifier: type) { selected, error in
                    do {
                        if let error { throw error }
                        guard let selected else { throw ShareInboxError(message: "The source could not provide the file.") }
                        try ShareInbox.save(envelope, id: id, source: selected)
                        continuation.resume()
                    } catch { continuation.resume(throwing: error) }
                }
            }
        } else if let url {
            try await Task.detached { try ShareInbox.save(envelope, id: id, source: url, requireScope: true) }.value
        } else { throw ShareInboxError(message: "The source could not provide the file.") }
    }
    private func string(_ provider: NSItemProvider, _ type: String) async throws -> String {
        try await withCheckedThrowingContinuation { continuation in
            provider.loadItem(forTypeIdentifier: type) { value, error in
                if let error { continuation.resume(throwing: error); return }
                if let value = value as? String, value.utf8.count <= 2097152 { continuation.resume(returning: value); return }
                if let value = value as? URL, !value.isFileURL, value.absoluteString.utf8.count <= 2048 {
                    continuation.resume(returning: value.absoluteString); return
                }
                if let value = value as? Data, value.count <= 2097152, let text = String(data: value, encoding: .utf8) {
                    continuation.resume(returning: text); return
                }
                continuation.resume(throwing: ShareInboxError(message: "The source did not supply readable text."))
            }
        }
    }
    override func didSelectPost() {
        guard !saving, let item = extensionContext?.inputItems.first as? NSExtensionItem, let provider = item.attachments?.first else { return }
        saving = true; validateContent()
        Task { @MainActor in
            do {
                let id = UUID().uuidString.lowercased()
                let title = item.attributedTitle?.string ?? ""
                var envelope: [String:Any] = ["id":id,"event":"sharedContent","subject":String(title.prefix(160))]
                let comment = (contentText ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                let types: [(String,String,String)] = [
                    ("com.apple.ical.ics","text/calendar","ics"),("public.email-message","message/rfc822","eml"),("com.apple.mail.email","message/rfc822","eml"),
                    (UTType.pdf.identifier,"application/pdf","pdf"),(UTType.png.identifier,"image/png","png"),(UTType.jpeg.identifier,"image/jpeg","jpg"),
                    (UTType.webP.identifier,"image/webp","webp"), (UTType.plainText.identifier,"text/plain","txt")
                ]
                let suppliedURL = provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) ? try await fileURL(provider) : nil
                let ext = suppliedURL?.pathExtension.lowercased()
                let normalized = ext == "jpeg" ? "jpg" : ext == "md" ? "txt" : ext
                let match = suppliedURL == nil ? types.dropLast().first(where: { provider.hasItemConformingToTypeIdentifier($0.0) }) : types.first(where: { $0.2 == normalized })
                if let (type,mime,suffix) = match {
                    if mime.hasPrefix("text/") || mime == "message/rfc822" {
                        let raw: Data
                        if provider.hasItemConformingToTypeIdentifier(type) { raw = try await file(provider,type,limit: 2097152) }
                        else if let suppliedURL { raw = try ShareInbox.readFile(suppliedURL, limit: 2097152, requireScope: true) }
                        else { throw ShareInboxError(message: "The source could not provide the file.") }
                        guard let text = String(data: raw, encoding: .utf8) else { throw ShareInboxError(message:"Share a UTF-8 text, calendar or email file.") }
                        envelope["mime"] = mime; envelope["text"] = text
                    } else {
                        let proposed = ((suppliedURL?.lastPathComponent ?? provider.suggestedName ?? "Shared file") as NSString).lastPathComponent
                        let stem = (proposed as NSString).deletingPathExtension.components(separatedBy: .controlCharacters).joined()
                        let name = String(stem.prefix(100)) + "." + suffix
                        envelope["file"] = ["id":id,"name":name,"mime":mime]
                        envelope["text"] = comment
                        try await saveMedia(provider, type: type, url: suppliedURL, envelope: envelope, id: id)
                        extensionContext?.completeRequest(returningItems:nil)
                        return
                    }
                } else {
                    guard suppliedURL == nil else { throw ShareInboxError(message:"Share a text, email, calendar, PNG, JPEG, WebP, or PDF file.") }
                    let uri = provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) && !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier)
                    let type = uri ? UTType.url : provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) ? UTType.plainText : UTType.html
                    let text = try await string(provider,type.identifier)
                    envelope["text"] = text
                    envelope["mime"] = type == .html ? "text/html" : "text/plain"
                }
                // The shared parser decodes mail before merging the comment. Calendar data stays intact.
                if !comment.isEmpty, let text = envelope["text"] as? String,
                   comment != text.trimmingCharacters(in: .whitespacesAndNewlines) {
                    envelope["comment"] = comment
                }
                try ShareInbox.save(envelope,id:id)
                extensionContext?.completeRequest(returningItems:nil)
            } catch {
                saving = false; validateContent()
                let alert = UIAlertController(title:"Could not save to Kritado",message:error.localizedDescription,preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:"OK",style:.default)); present(alert,animated:true)
            }
        }
    }
}
