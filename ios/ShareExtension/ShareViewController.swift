import Social
import UIKit
import UniformTypeIdentifiers

final class ShareViewController: SLComposeServiceViewController {
    private var saving = false
    override func isContentValid() -> Bool { !saving && (contentText?.utf16.count ?? 0) <= 40000 }

    private nonisolated static func read(_ url: URL, limit: Int) throws -> Data {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        let metadata = try url.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
        guard metadata.isRegularFile == true, metadata.isSymbolicLink != true else {
            throw ShareInboxError(message: "Choose a regular file.")
        }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        guard let bytes = try handle.read(upToCount: limit + 1), !bytes.isEmpty, bytes.count <= limit else {
            throw ShareInboxError(message: "The shared file is empty or too large.")
        }
        return bytes
    }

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
                    continuation.resume(returning: try Self.read(url, limit: limit))
                } catch { continuation.resume(throwing: error) }
            }
        }
    }
    private func string(_ provider: NSItemProvider, _ type: String) async throws -> String {
        try await withCheckedThrowingContinuation { continuation in
            provider.loadItem(forTypeIdentifier: type) { value, error in
                if let error { continuation.resume(throwing: error); return }
                if let value = value as? String { continuation.resume(returning: value); return }
                if let value = value as? URL, !value.isFileURL { continuation.resume(returning: value.absoluteString); return }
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
                var bytes: Data?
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
                    let limit = mime.hasPrefix("text/") || mime == "message/rfc822" ? 2097152 : ShareInbox.fileLimit
                    let raw: Data
                    if let suppliedURL { raw = try Self.read(suppliedURL, limit: limit) }
                    else { raw = try await file(provider,type,limit: limit) }
                    if mime.hasPrefix("text/") || mime == "message/rfc822" {
                        guard let text = String(data: raw, encoding: .utf8) else { throw ShareInboxError(message:"Share a UTF-8 calendar or email file.") }
                        envelope["mime"] = mime; envelope["text"] = text
                    } else {
                        let valid: Bool
                        switch mime {
                        case "image/png": valid = raw.starts(with:[137,80,78,71,13,10,26,10])
                        case "image/jpeg": valid = raw.starts(with:[255,216,255])
                        case "image/webp": valid = raw.starts(with:"RIFF".utf8) && raw.dropFirst(8).starts(with:"WEBP".utf8)
                        default: valid = raw.starts(with:"%PDF-".utf8)
                        }
                        guard valid else { throw ShareInboxError(message:"The file contents do not match its type.") }
                        bytes = raw
                        let proposed = ((suppliedURL?.lastPathComponent ?? provider.suggestedName ?? "Shared file") as NSString).lastPathComponent
                        let stem = (proposed as NSString).deletingPathExtension.components(separatedBy: .controlCharacters).joined()
                        let name = String(stem.prefix(100)) + "." + suffix
                        envelope["file"] = ["id":id,"name":name,"mime":mime]
                        envelope["text"] = comment
                    }
                } else {
                    guard suppliedURL == nil else { throw ShareInboxError(message:"Share a text, email, calendar, PNG, JPEG, WebP, or PDF file.") }
                    let uri = provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) && !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier)
                    let type = uri ? UTType.url : provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) ? UTType.plainText : UTType.html
                    let text = try await string(provider,type.identifier)
                    envelope["text"] = text
                    envelope["mime"] = type == .html ? "text/html" : "text/plain"
                    if !comment.isEmpty && comment != text { envelope["comment"] = comment }
                }
                try ShareInbox.save(envelope,id:id,bytes:bytes)
                extensionContext?.completeRequest(returningItems:nil)
            } catch {
                saving = false; validateContent()
                let alert = UIAlertController(title:"Could not save to Kritado",message:error.localizedDescription,preferredStyle:.alert)
                alert.addAction(UIAlertAction(title:"OK",style:.default)); present(alert,animated:true)
            }
        }
    }
}
