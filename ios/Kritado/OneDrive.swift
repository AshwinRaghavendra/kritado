import AuthenticationServices
import CryptoKit
import Foundation
import Security
import UIKit

private let clientID = "42fdad43-6ebc-411d-8b78-e119f6703c53"
private let driveScope = "https://graph.microsoft.com/Files.ReadWrite.AppFolder offline_access"
private let todoScope = "https://graph.microsoft.com/Tasks.Read"
private let uuidPattern = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"
private let folder = "/v1.0/me/drive/special/approot"

private func matches(_ text: String, _ pattern: String) -> Bool {
    text.range(of: "\\A(?:" + pattern + ")\\z", options: .regularExpression) != nil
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
        guard let keyText = data["key"] as? String, keyText.utf8.count == 44, let bytes = Data(base64Encoded: keyText), bytes.count == 32,
              let space = data["workspace"] as? String, matches(space, uuidPattern), let name = data["name"] as? String, name.utf8.count < 128,
              let text = data["text"] as? String, text.utf8.count <= 1_700_000 else { throw HostError(message: "Invalid sync cryptography request.") }
        let binary = data["binary"] as? Bool == true
        let context = binary ? "Kritado 4/" : "Kritado 2/"
        let key = SymmetricKey(data: bytes), aad = Data((context + space + "/" + name).utf8)
        if command == "syncSeal" {
            let payload: Data
            if binary {
                guard let raw = Data(base64Encoded: text), raw.base64EncodedString() == text else {
                    throw HostError(message: "Invalid binary sync payload.")
                }
                payload = raw
            } else { payload = Data(text.utf8) }
            guard let combined = try AES.GCM.seal(payload, using: key, authenticating: aad).combined else {
                throw HostError(message: "Could not protect sync data.")
            }
            return combined.base64EncodedString()
        }
        if command == "syncOpen", let sealed = Data(base64Encoded: text), sealed.base64EncodedString() == text {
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
    private let fileDownload: Bool
    private var remaining = 3
    private static let limit = 1_800_000
    private var body = Data()
    private var rejectedSize = false
    private let continuation: CheckedContinuation<[String: Any], Error>
    init(allowed: Bool, fileDownload: Bool, continuation: CheckedContinuation<[String: Any], Error>) {
        self.allowed = allowed
        self.fileDownload = fileDownload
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
        rejectedSize = response.expectedContentLength > Self.limit
        completionHandler(rejectedSize ? .cancel : .allow)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard data.count <= Self.limit - body.count else { rejectedSize = true; dataTask.cancel(); return }
        body.append(data)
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
        if fileDownload, http.statusCode == 200, body.starts(with: "K4.".utf8) {
            guard body.count >= 3 + 28, body.count <= 3 + 1_275_000 else {
                continuation.resume(throwing: HostError(message: "Invalid OneDrive file data.")); return
            }
            text = "K4." + body.dropFirst(3).base64EncodedString()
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
        var fileDownload = false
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
                let batch = "k[23]-" + uuidPattern + "-[1-9][0-9]{0,14}[.]bin"
                let marker = name == "kritado-workspace-v2.bin"
                guard marker || matches(name, batch) || matches(name, "file3-[0-9a-f]{64}[.]bin") else { throw HostError(message: "Invalid OneDrive filename.") }
                switch method {
                case "GET" where content && parts.query == nil:
                    redirect = true
                    fileDownload = name.hasPrefix("file3-")
                case "PUT" where content && parts.query == "@microsoft.graph.conflictBehavior=fail":
                    guard !body.isEmpty, body.utf8.count <= 1_700_000 else { throw HostError(message: "Invalid OneDrive upload.") }
                    if name.hasPrefix("file3-"), body.hasPrefix("K4.") {
                        let encoded = String(body.dropFirst(3))
                        guard let sealed = Data(base64Encoded: encoded), sealed.count >= 28, sealed.base64EncodedString() == encoded else {
                            throw HostError(message: "Invalid encrypted file upload.")
                        }
                        request.httpBody = Data("K4.".utf8) + sealed
                        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
                        break
                    } else if marker {
                        guard let obj = try JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: String], obj.count == 3,
                              ["kritado-sync-2","kritado-sync-4","kritado-sync-5","kritado-sync-text-1","kritado-sync-text-4","kritado-sync-text-5"].contains(obj["format"] ?? ""), matches(obj["id"] ?? "", uuidPattern),
                              let key = Data(base64Encoded: obj["key"] ?? ""), key.count == 32 else { throw HostError(message: "Invalid OneDrive marker.") }
                    } else {
                        guard let sealed = Data(base64Encoded: body), sealed.count >= 28, sealed.base64EncodedString() == body else { throw HostError(message: "Invalid encrypted upload.") }
                    }
                    request.httpBody = Data(body.utf8)
                    request.setValue("text/plain", forHTTPHeaderField: "Content-Type")
                case "DELETE" where !content && name.hasPrefix("k3-") && parts.query == nil && body.isEmpty:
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
            let transfer = MicrosoftTransfer(allowed: redirect, fileDownload: fileDownload, continuation: continuation)
            let session = URLSession(configuration: config, delegate: transfer, delegateQueue: nil)
            session.dataTask(with: request).resume()
        }
    }
}
