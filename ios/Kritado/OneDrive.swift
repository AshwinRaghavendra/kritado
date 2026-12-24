import AuthenticationServices
import CryptoKit
import Foundation
import Security
import UIKit
import ImageIO
import zlib

private let clientID = "42fdad43-6ebc-411d-8b78-e119f6703c53"
private let driveScope = "https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access"
private let todoScope = "https://graph.microsoft.com/Tasks.Read"
private let uuidPattern = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"
private let folder = "/v1.0/me/drive/special/approot"

private func matches(_ text: String, _ pattern: String) -> Bool {
    text.range(of: "\\A(?:" + pattern + ")\\z", options: .regularExpression) != nil
}

// Shared by Graph and the private CloudKit zone. Keep the 3-byte K4 header
// inside the provider limit and use Base64 only at the WebView boundary.
enum SyncObject {
    static let marker = "kritado-workspace-v3.bin"
    static let previousMarker = "kritado-workspace-v2.bin"
    static let blobLimit = 4 * 1024 * 1024
    static let encodedLimit = 4 * ((blobLimit - 3 + 2) / 3)
    static let textLimit = 1_700_000
    private static let clock = "[1-9][0-9]{0,14}"
    private static let sequence = uuidPattern + "-" + uuidPattern + "-" + clock
    static func current(_ name: String) -> Bool {
        name == marker || matches(name, "s-" + sequence + "[.]kpack|d-" + sequence + "[.]klog|p-" + uuidPattern + "-[a-f0-9]{64}[.]kblob")
    }
    static func legacy(_ name: String) -> Bool {
        name == previousMarker || matches(name, "k[23]-" + uuidPattern + "-" + clock + "[.]bin|file3-[0-9a-f]{64}[.]bin")
    }
    static func upload(_ text: String, name: String) throws -> Data {
        let blob = name.hasSuffix(".kblob")
        guard !text.isEmpty, name != previousMarker, text.utf8.count <= (blob ? encodedLimit + 3 : textLimit) else {
            throw HostError(message: "Invalid sync upload.")
        }
        if blob || (name.hasPrefix("file3-") && text.hasPrefix("K4.")) {
            let encoded = String(text.dropFirst(3))
            guard text.hasPrefix("K4."), let sealed = Data(base64Encoded: encoded),
                  (28...(blobLimit - 3)).contains(sealed.count), sealed.base64EncodedString() == encoded else {
                throw HostError(message: "Invalid encrypted file upload.")
            }
            return Data("K4.".utf8) + sealed
        }
        if name == marker {
            let pattern = "\\{\"format\":\"kritado-sync-(?:text-)?7\",\"id\":\"" + uuidPattern + "\",\"key\":\"[A-Za-z0-9+/]{43}=\"\\}"
            guard matches(text, pattern), let obj = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: String],
                  let key = obj["key"], let raw = Data(base64Encoded: key), raw.count == 32, raw.base64EncodedString() == key else {
                throw HostError(message: "Invalid workspace marker.")
            }
        } else {
            guard let sealed = Data(base64Encoded: text), sealed.count >= 28, sealed.base64EncodedString() == text else {
                throw HostError(message: "Invalid encrypted upload.")
            }
        }
        return Data(text.utf8)
    }
    static func binaryText(_ data: Data) -> String? {
        guard (31...blobLimit).contains(data.count), data.starts(with: "K4.".utf8) else { return nil }
        return "K4." + data.dropFirst(3).base64EncodedString()
    }
}

private func secureURL(_ url: URL) -> Bool {
    url.scheme == "https" && url.user == nil && url.password == nil && url.fragment == nil && (url.port == nil || url.port == 443)
}

private func downloadAllowed(_ url: URL) -> Bool {
    guard secureURL(url), url.absoluteString.utf8.count <= 32_768, let host = url.host?.lowercased() else { return false }
    return host == "my.microsoftpersonalcontent.com" || host.hasSuffix(".files.1drv.com") ||
        host == "onedrive.live.com" || host.hasSuffix(".onedrive.live.com") ||
        host == "storage.live.com" || host.hasSuffix(".storage.live.com") ||
        host == "storage.msn.com" || host.hasSuffix(".storage.msn.com") || host.hasSuffix(".livefilestore.com")
}

private func parameters(_ items: [URLQueryItem]?) throws -> [String: String] {
    var result: [String: String] = [:]
    for item in items ?? [] {
        guard let value = item.value, result[item.name] == nil else { throw HostError(message: "Invalid Microsoft sign-in parameters.") }
        result[item.name] = value
    }
    return result
}

final class MicrosoftConnection: NSObject, ASWebAuthenticationPresentationContextProviding {
    private weak var owner: UIViewController?
    private var session: ASWebAuthenticationSession?
    private var authTimer: Timer?
    init(owner: UIViewController) { self.owner = owner }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        owner?.view.window ?? ASPresentationAnchor()
    }
    func cancel() { session?.cancel() }

    func signIn(_ data: [String: Any], todo: Bool, reply: @escaping Integrations.Reply) throws {
        let scheme = "msal" + clientID
        guard session == nil, owner?.view.window != nil, let text = data["url"] as? String, text.utf8.count < 8192,
              let url = URL(string: text), secureURL(url), url.host == "login.microsoftonline.com",
              url.path == "/consumers/oauth2/v2.0/authorize", let state = data["state"] as? String,
              matches(state, "[a-zA-Z0-9_-]{43}"), data["redirect"] as? String == scheme + "://auth" else {
            throw HostError(message: "Could not start Microsoft sign-in.")
        }
        let query = try parameters(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
        guard query.count == 9, query["client_id"] == clientID, query["redirect_uri"] == scheme + "://auth",
              query["scope"]?.replacingOccurrences(of: "+", with: " ") == (todo ? todoScope : driveScope),
              query["response_type"] == "code", query["response_mode"] == "query", query["state"] == state,
              query["prompt"] == "select_account", query["code_challenge_method"] == "S256",
              matches(query["code_challenge"] ?? "", "[a-zA-Z0-9_-]{43}") else { throw HostError(message: "Unexpected Microsoft sign-in request.") }
        let auth = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callback, error in
            self?.authTimer?.invalidate()
            self?.authTimer = nil
            self?.session = nil
            guard error == nil, let callback,
                  callback.scheme == scheme, callback.host == "auth", callback.user == nil, callback.password == nil,
                  callback.port == nil, callback.fragment == nil, ["", "/"].contains(callback.path),
                  let response = try? parameters(URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems),
                  response["state"] == state, let code = response["code"], response["error"] == nil, !code.isEmpty, code.utf8.count <= 16384 else {
                reply(.failure(HostError(message: "Microsoft sign-in was canceled or did not complete.")))
                return
            }
            reply(.success(["code": code, "state": state]))
        }
        auth.presentationContextProvider = self
        session = auth
        guard auth.start() else { session = nil; throw HostError(message: "Could not open Microsoft sign-in.") }
        authTimer = Timer.scheduledTimer(withTimeInterval: 1200, repeats: false) { [weak self] _ in self?.cancel() }
    }

    private static var keychainItem: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "kritado.onedrive",
         kSecAttrAccount as String: "workspace-connection", kSecAttrSynchronizable as String: false]
    }
    static func read() throws -> Any {
        var query = keychainItem
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return NSNull() }
        guard status == errSecSuccess, let bytes = result as? Data, let value = String(data: bytes, encoding: .utf8) else {
            throw HostError(message: "Unlock this device to open the OneDrive connection.")
        }
        return value
    }
    static func save(_ value: String) throws {
        let bytes = Data(value.utf8), item = keychainItem
        guard bytes.count <= 65_536 else { throw HostError(message: "Invalid OneDrive connection.") }
        if value.isEmpty {
            let status = SecItemDelete(item as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { throw HostError(message: "Could not remove the OneDrive connection.") }
            return
        }
        let attributes: [String: Any] = [kSecValueData as String: bytes, kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status = SecItemUpdate(item as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound { status = SecItemAdd(item.merging(attributes) { _, value in value } as CFDictionary, nil) }
        guard status == errSecSuccess else { throw HostError(message: "Could not save the OneDrive connection in Keychain.") }
    }

    static func crypto(_ command: String, _ data: [String: Any]) throws -> String {
        // Import identity can include a long task note from a 32 MiB snapshot.
        if command == "syncDigest", let bytes = data["bytes"] as? String, bytes.utf8.count <= 48 * 1024 * 1024, let raw = Data(base64Encoded: bytes) {
            return Data(SHA256.hash(data: raw)).base64EncodedString()
        }
        let binary = data["binary"] as? Bool == true
        guard let keyText = data["key"] as? String, keyText.utf8.count == 44, let bytes = Data(base64Encoded: keyText), bytes.count == 32,
              let space = data["workspace"] as? String, matches(space, uuidPattern), let name = data["name"] as? String, name.utf8.count < 128,
              let text = data["text"] as? String, text.utf8.count <= (binary ? SyncObject.encodedLimit : SyncObject.textLimit) else { throw HostError(message: "Invalid sync cryptography request.") }
        let context = binary ? "Kritado 4/" : "Kritado 2/"
        let key = SymmetricKey(data: bytes), aad = Data((context + space + "/" + name).utf8)
        if command == "syncSeal" {
            let payload: Data
            if binary {
                guard let raw = Data(base64Encoded: text), raw.count <= SyncObject.blobLimit - 31, raw.base64EncodedString() == text else {
                    throw HostError(message: "Invalid binary sync payload.")
                }
                payload = raw
            } else { payload = Data(text.utf8) }
            guard let combined = try AES.GCM.seal(payload, using: key, authenticating: aad).combined else {
                throw HostError(message: "Could not protect sync data.")
            }
            return combined.base64EncodedString()
        }
        if command == "syncOpen", let sealed = Data(base64Encoded: text), sealed.count <= SyncObject.blobLimit - 3, sealed.base64EncodedString() == text {
            let box = try AES.GCM.SealedBox(combined: sealed)
            let payload = try AES.GCM.open(box, using: key, authenticating: aad)
            if binary { return payload.base64EncodedString() }
            if let result = String(data: payload, encoding: .utf8) { return result }
        }
        throw HostError(message: "Could not verify sync data.")
    }
}

// Only Graph content GETs may follow its preauthenticated download redirect.
// Each hop receives a fresh GET without account headers or session cookies.
private final class MicrosoftTransfer: NSObject, URLSessionDataDelegate {
    let allowed: Bool
    private let downloadName: String
    private var remaining = 3
    private let limit: Int
    private var body = Data()
    private var rejectedSize = false
    private var streamed: SyncDiskFile?
    private let streamDownload: Bool
    private let continuation: CheckedContinuation<[String: Any], Error>
    init(allowed: Bool, downloadName: String, streamDownload: Bool, continuation: CheckedContinuation<[String: Any], Error>) {
        self.allowed = allowed
        self.downloadName = downloadName
        self.streamDownload = streamDownload
        limit = downloadName.hasSuffix(".kblob") ? SyncObject.blobLimit : SyncObject.current(downloadName) ? SyncObject.textLimit : 1_800_000
        self.continuation = continuation
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        guard allowed, remaining > 0, let url = request.url, downloadAllowed(url) else { completionHandler(nil); return }
        remaining -= 1
        completionHandler(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        rejectedSize = response.expectedContentLength > limit
        if streamDownload, (response as? HTTPURLResponse)?.statusCode == 200 {
            do { streamed = try SyncDiskFile() }
            catch { completionHandler(.cancel); return }
        }
        completionHandler(rejectedSize ? .cancel : .allow)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard data.count <= limit - body.count else { rejectedSize = true; dataTask.cancel(); return }
        if let streamed {
            do { try streamed.append(data) } catch { dataTask.cancel() }
        } else { body.append(data) }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        defer { session.finishTasksAndInvalidate() }
        if rejectedSize { continuation.resume(throwing: HostError(message: "Microsoft response is too large.")); return }
        if error != nil { continuation.resume(throwing: HostError(message: "Microsoft could not be reached. Check the connection and try again.")); return }
        guard let http = task.response as? HTTPURLResponse else {
            continuation.resume(throwing: HostError(message: "Invalid Microsoft response.")); return
        }
        guard !(300..<400).contains(http.statusCode) else { continuation.resume(throwing: HostError(message: "Microsoft download redirect was refused.")); return }
        let text: String
        if let streamed {
            do { text = try streamed.publish() } catch { continuation.resume(throwing: error); return }
        } else if http.statusCode == 200, downloadName.hasSuffix(".kblob") || (downloadName.hasPrefix("file3-") && body.starts(with: "K4.".utf8)) {
            guard let decoded = SyncObject.binaryText(body), downloadName.hasSuffix(".kblob") || body.count <= 3 + 1_275_000 else {
                continuation.resume(throwing: HostError(message: "Invalid OneDrive file data.")); return
            }
            text = decoded
        } else if let response = String(data: body, encoding: .utf8) {
            text = response
        } else {
            continuation.resume(throwing: HostError(message: "Invalid Microsoft response.")); return
        }
        continuation.resume(returning: ["status": http.statusCode, "body": text, "retryAfter": http.value(forHTTPHeaderField: "Retry-After") ?? ""])
    }
}

enum MicrosoftHTTP {
    static func send(_ data: [String: Any], todo: Bool) async throws -> [String: Any] {
        guard let raw = data["url"] as? String, raw.utf8.count <= 32_768, let url = URL(string: raw), secureURL(url),
              let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw HostError(message: "Invalid Microsoft endpoint.") }
        let method = todo ? "GET" : (data["method"] as? String ?? "")
        let path = url.path
        let body = data["body"] as? String ?? ""
        let token = data["token"] as? String ?? ""
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.httpMethod = method
        var redirect = false
        var downloadName = ""
        var upload: SyncDiskFile?
        if !todo && url.host == "login.microsoftonline.com" && path == "/consumers/oauth2/v2.0/token" {
            guard method == "POST", parts.query == nil, token.isEmpty, body.utf8.count <= 64_000,
                  let formURL = URLComponents(string: "?" + body.replacingOccurrences(of: "+", with: "%20")) else { throw HostError(message: "Invalid token request.") }
            let form = try parameters(formURL.queryItems)
            guard form["client_id"] == clientID, let scope = form["scope"], [driveScope, todoScope].contains(scope) else { throw HostError(message: "Invalid Microsoft scope.") }
            switch form["grant_type"] {
            case "authorization_code":
                guard form.count == 6, form["redirect_uri"] == "msal" + clientID + "://auth", !(form["code"] ?? "").isEmpty,
                      matches(form["code_verifier"] ?? "", "[a-zA-Z0-9_-]{43}") else { throw HostError(message: "Invalid code exchange.") }
            case "refresh_token":
                guard form.count == 4, scope == driveScope, !(form["refresh_token"] ?? "").isEmpty else { throw HostError(message: "Invalid token renewal.") }
            default: throw HostError(message: "Unsupported Microsoft grant.")
            }
            request.httpBody = Data(body.utf8)
            request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        } else {
            guard url.host == "graph.microsoft.com", !token.isEmpty, token.utf8.count <= 64_000,
                  token.rangeOfCharacter(from: .whitespacesAndNewlines.union(.controlCharacters)) == nil else { throw HostError(message: "Invalid Graph request.") }
            request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            if todo {
                let id = "(?:[A-Za-z0-9_=~+-]|%2[Bb]|%3[Dd])(?:[A-Za-z0-9_.=~+-]|%2[Bb]|%3[Dd]){0,799}"
                guard matches(parts.percentEncodedPath, "/v1[.]0/me/todo/lists(?:/" + id + "/tasks(?:/" + id + "/checklistItems)?)?") else { throw HostError(message: "Invalid Microsoft To Do collection.") }
            } else if path.hasPrefix(folder + ":/") {
                let content = path.hasSuffix(":/content")
                let suffix = String(path.dropFirst(folder.count + 2))
                let name = content ? String(suffix.dropLast(9)) : suffix
                guard SyncObject.current(name) || SyncObject.legacy(name) else { throw HostError(message: "Invalid OneDrive filename.") }
                switch method {
                case "GET" where content && parts.query == nil:
                    redirect = true
                    downloadName = name
                case "PUT" where content && parts.query == "@microsoft.graph.conflictBehavior=fail":
                    if name.hasSuffix(".kblob"), body.hasPrefix("stream:") {
                        upload = try SyncDiskFile.find(body, upload: name)
                    } else { request.httpBody = try SyncObject.upload(body, name: name) }
                    request.setValue(upload != nil || body.hasPrefix("K4.") ? "application/octet-stream" : "text/plain", forHTTPHeaderField: "Content-Type")
                case "DELETE" where !content && (name.hasPrefix("k3-") || name.hasPrefix("d-")) && parts.query == nil && body.isEmpty:
                    guard let etag = data["ifMatch"] as? String, matches(etag, "\"[!#-~]{1,200}\"") else { throw HostError(message: "Invalid batch version.") }
                    request.setValue(etag, forHTTPHeaderField: "If-Match")
                default: throw HostError(message: "Invalid OneDrive operation.")
                }
            } else {
                let id = "[a-zA-Z0-9!_.:-]{1,512}"
                guard method == "GET", path == folder || path == folder + "/children" ||
                        matches(path, "/v1[.]0/(?:drives/" + id + "|me/drive)/items/" + id + "/children") else { throw HostError(message: "Invalid OneDrive collection.") }
            }
        }
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForResource = 25
        return try await withCheckedThrowingContinuation { continuation in
            let transfer = MicrosoftTransfer(allowed: redirect, downloadName: downloadName,
                streamDownload: downloadName.hasSuffix(".kblob") && data["stream"] as? Bool == true, continuation: continuation)
            let session = URLSession(configuration: config, delegate: transfer, delegateQueue: nil)
            if let upload { session.uploadTask(with: request, fromFile: upload.url).resume() }
            else { session.dataTask(with: request).resume() }
        }
    }
}

// A transfer ticket can reference only a protected temporary file created by
// this process. A received ticket cannot be reused as an upload capability.
final class SyncDiskFile: @unchecked Sendable {
    private final class Registry: @unchecked Sendable {
        let lock = NSLock()
        var files: [String: SyncDiskFile] = [:]
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("KritadoEncryptedTransfers", isDirectory: true)
        init() {
            // This folder is private to the host process, never an app group.
            if let old = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) {
                for url in old where UUID(uuidString: url.lastPathComponent) != nil { try? FileManager.default.removeItem(at: url) }
            }
        }
    }
    private static let registry = Registry()
    static let invalid = HostError(message: "Could not verify the sync file. Retry the transfer.")
    let url: URL
    private let upload: String?
    private var writer: FileHandle?
    private(set) var size = 0
    private var hash = SHA256()
    init(upload: String? = nil) throws {
        self.upload = upload
        let folder = Self.registry.folder
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        url = folder.appendingPathComponent(UUID().uuidString)
        try Data().write(to: url, options: [.withoutOverwriting, .completeFileProtection])
        writer = try FileHandle(forWritingTo: url)
    }
    deinit {
        try? writer?.close()
        try? FileManager.default.removeItem(at: url)
    }
    func append(_ data: Data) throws {
        guard let writer, data.count <= SyncObject.blobLimit - size else { throw Self.invalid }
        try writer.write(contentsOf: data)
        if upload != nil { hash.update(data: data) }
        size += data.count
    }
    func publish() throws -> String {
        guard let writer, size >= 31 else { throw Self.invalid }
        try writer.close()
        self.writer = nil
        let input = try FileHandle(forReadingFrom: url)
        defer { try? input.close() }
        guard try input.read(upToCount: 3) == Data("K4.".utf8) else { throw Self.invalid }
        let id = "stream:" + UUID().uuidString.lowercased()
        let registry = Self.registry
        registry.lock.lock()
        defer { registry.lock.unlock() }
        guard registry.files.count < 48 else { throw Self.invalid }
        registry.files[id] = self
        return id
    }
    var checksum: String { hash.finalize().map { String(format: "%02x", $0) }.joined() }
    static func receive(_ source: URL, size: Int) throws -> String {
        let file = try SyncDiskFile()
        let input = try FileHandle(forReadingFrom: source)
        defer { try? input.close() }
        while let data = try input.read(upToCount: 32768), !data.isEmpty { try file.append(data) }
        guard size == file.size else { throw invalid }
        return try file.publish()
    }
    static func find(_ body: String, upload name: String? = nil) throws -> SyncDiskFile {
        registry.lock.lock()
        defer { registry.lock.unlock() }
        guard let file = registry.files[body], name == file.upload else { throw invalid }
        return file
    }
    static func drop(_ id: String) {
        registry.lock.lock()
        defer { registry.lock.unlock() }
        registry.files.removeValue(forKey: id)
    }
}

extension Store {
    private static func transferHash(_ raw: Data) -> String {
        SHA256.hash(data: raw).map { String(format: "%02x", $0) }.joined()
    }
    // Use gzip framing on every platform. Never expand past a single native part.
    private static func transferCodec(_ input: Data, compress: Bool) throws -> Data {
        var stream = z_stream()
        let length = Int32(MemoryLayout<z_stream>.size)
        let status = compress
            ? deflateInit2_(&stream, Z_BEST_SPEED, Z_DEFLATED, 31, 8, Z_DEFAULT_STRATEGY, ZLIB_VERSION, length)
            : inflateInit2_(&stream, 31, ZLIB_VERSION, length)
        guard status == Z_OK else { throw SyncDiskFile.invalid }
        defer { if compress { deflateEnd(&stream) } else { inflateEnd(&stream) } }
        var buffer = Data(count: Self.partBytes + 1)
        let result = input.withUnsafeBytes { (source: UnsafeRawBufferPointer) in
            buffer.withUnsafeMutableBytes { (target: UnsafeMutableRawBufferPointer) -> Int32 in
                stream.next_in = UnsafeMutablePointer(mutating: source.bindMemory(to: Bytef.self).baseAddress)
                stream.avail_in = uInt(source.count)
                stream.next_out = target.bindMemory(to: Bytef.self).baseAddress
                stream.avail_out = uInt(target.count)
                return compress ? deflate(&stream, Z_FINISH) : inflate(&stream, Z_FINISH)
            }
        }
        if compress && (result != Z_STREAM_END || Int(stream.total_out) + 1 > input.count * 9 / 10) {
            return Data([0]) + input
        }
        guard result == Z_STREAM_END, stream.avail_in == 0, (1...Self.partBytes).contains(Int(stream.total_out)) else {
            throw SyncDiskFile.invalid
        }
        buffer.count = Int(stream.total_out)
        return compress ? Data([1]) + buffer : buffer
    }
    func diskOperation(_ command: String, _ data: [String: Any]) throws -> Any {
        let bad = SyncDiskFile.invalid
        let body = data["body"] as? String ?? ""
        if command == "syncBlobDrop" { SyncDiskFile.drop(body); return true }
        if command == "syncFileInfo" || command == "syncFileCheck" {
            guard let id = data["id"] as? String else { throw bad }
            if command == "syncFileCheck" {
                guard let mime = data["mime"] as? String, let size = data["byteLength"] as? Int,
                      size > 0, try syncRows("SELECT size FROM file_streams WHERE draft=?", [id]).first?.first == String(size) else { throw bad }
                return try validTransferFile(id, mime, size)
            }
            let draft = data["draft"] as? Bool == true
            guard let index = data["index"] as? Int, index >= 0, index < Int.max / Self.partBytes else { throw bad }
            if draft, try syncRows("SELECT 1 FROM file_streams WHERE draft=? AND size>?", [id, String(index * Self.partBytes)]).isEmpty { return NSNull() }
            let bytes = try filePart(id: id, index: index, draft: draft)
            return ["digest": Self.transferHash(bytes), "length": bytes.count] as [String: Any]
        }
        guard let epoch = data["workspace"] as? String, matches(epoch, uuidPattern),
              let encoded = data["key"] as? String, let raw = Data(base64Encoded: encoded), raw.count == 32 else { throw bad }
        let key = SymmetricKey(data: raw)
        func aad(_ digest: String) -> Data { Data("Kritado 4/\(epoch)/file3-\(digest).bin".utf8) }
        let frames = data["frames"] as? [[String: Any]] ?? []
        let keys = command == "syncBlobPack" ? frames.map { $0["digest"] as? String ?? "" } : data["keys"] as? [String] ?? []
        guard (1...256).contains(keys.count), Set(keys).count == keys.count, keys.allSatisfy({ matches($0, "[0-9a-f]{64}") }) else { throw bad }
        if command == "syncBlobPack" {
            let hash = keys.count == 1 ? keys[0] : Self.transferHash(Data(("Kritado group 7\n" + keys.joined(separator: "\n")).utf8))
            let file = try SyncDiskFile(upload: "p-\(epoch)-\(hash).kblob")
            try file.append(Data("K4.".utf8))
            for (frame, digest) in zip(frames, keys) {
                guard let id = frame["id"] as? String, let index = frame["index"] as? Int, index >= 0,
                      index < Int.max / Self.partBytes else { throw bad }
                let bytes = try filePart(id: id, index: index, draft: false)
                guard bytes.count == frame["length"] as? Int, Self.transferHash(bytes) == digest else { throw bad }
                let clear = bytes.count >= 4096 ? try Self.transferCodec(bytes, compress: true) : Data([0]) + bytes
                guard let sealed = try AES.GCM.seal(clear, using: key, authenticating: aad(digest)).combined else { throw bad }
                var header = (UInt32(sealed.count) | 0x80000000).bigEndian
                try file.append(withUnsafeBytes(of: &header) { Data($0) })
                try file.append(sealed)
            }
            return ["body": try file.publish(), "size": file.size, "sha256Checksum": file.checksum] as [String: Any]
        }
        guard command == "syncBlobRead" else { throw bad }
        let file = try SyncDiskFile.find(body)
        let input = try FileHandle(forReadingFrom: file.url)
        defer { try? input.close() }
        let wanted = data["digest"] as? String
        var pending: Data?
        var offset = 3
        for digest in keys {
            try input.seek(toOffset: UInt64(offset))
            guard let header = try input.read(upToCount: 4), header.count == 4, header[0] & 128 != 0 else { throw bad }
            let length = header.reduce(0) { $0 * 256 + Int($1) } & 0x7fffffff
            offset += length + 4
            guard (30...(Self.partBytes + 29)).contains(length), offset <= file.size else { throw bad }
            if let wanted, wanted != digest { continue }
            guard let sealed = try input.read(upToCount: length), sealed.count == length else { throw bad }
            let clear = try AES.GCM.open(AES.GCM.SealedBox(combined: sealed), using: key, authenticating: aad(digest))
            guard let codec = clear.first, codec <= 1 else { throw bad }
            let bytes = codec == 1 ? try Self.transferCodec(Data(clear.dropFirst()), compress: false) : Data(clear.dropFirst())
            guard Self.transferHash(bytes) == digest else { throw bad }
            if wanted != nil { pending = bytes }
        }
        guard offset == file.size else { throw bad }
        if wanted == nil { return true }
        guard let bytes = pending, let id = data["id"] as? String, let index = data["index"] as? Int,
              let length = data["length"] as? Int, (bytes.count...(bytes.count + 2)).contains(length) else { throw bad }
        try stagePart(id: id, index: index, bytes: bytes)
        return ["length": bytes.count]
    }

    private func validTransferFile(_ id: String, _ mime: String, _ size: Int) throws -> Bool {
        let last = (size - 1) / Self.partBytes
        func read(_ i: Int) throws -> Data { try filePart(id: id, index: i, draft: true) }
        if mime == "text/plain" {
            var carry = Data()
            for index in 0...last {
                var bytes = carry
                bytes.append(try read(index))
                if bytes.contains(where: { $0 < 9 || (14...31).contains($0) || $0 == 127 }) { return false }
                // Complete a UTF-8 sequence that straddles two native parts.
                carry = Data()
                if index < last {
                    let tail = bytes.suffix(4)
                    if let start = tail.lastIndex(where: { $0 & 0xc0 != 0x80 }), bytes[start] >= 0xc0 {
                        let count = bytes[start] < 0xe0 ? 2 : bytes[start] < 0xf0 ? 3 : 4
                        if bytes.count - start < count { carry = Data(bytes[start...]); bytes.removeLast(carry.count) }
                    }
                }
                if String(data: bytes, encoding: .utf8) == nil { return false }
            }
            return true
        }
        let head = try read(0)
        if mime == "application/pdf" {
            var tail = last == 0 ? head : try read(last)
            if last > 0 && tail.count < 1536 { tail = Data(try read(last - 1).suffix(1536)) + tail }
            return matches(String(decoding: head.prefix(8), as: UTF8.self), "%PDF-(?:1[.][0-9]|2[.]0)") &&
                   tail.suffix(1536).range(of: Data("%%EOF".utf8)) != nil
        }
        if mime == "audio/webm" {
            return head.starts(with: [26,69,223,163]) && head.prefix(192).range(of: Data("webm".utf8)) != nil
        }
        guard let type = ["image/jpeg": "public.jpeg", "image/png": "public.png", "image/webp": "org.webmproject.webp"][mime],
              let source = CGImageSourceCreateWithData(head as CFData, nil), CGImageSourceGetType(source) as String? == type,
              let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = props[kCGImagePropertyPixelWidth] as? Int, let height = props[kCGImagePropertyPixelHeight] as? Int else { return false }
        return (1...8192).contains(width) && (1...8192).contains(height) && width * height <= 30_000_000
    }
}
