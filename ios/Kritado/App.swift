import CommonCrypto
import CryptoKit
import OSLog
import UIKit
import WebKit
import WidgetKit
import PDFKit
import UserNotifications
import CloudKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                             withCompletionHandler completionHandler: @escaping @Sendable () -> Void) {
        // UIKit restores the scene from the completion handler. The async delegate
        // adapter can invoke it on a worker even when the navigation runs on main.
        Task { @MainActor in
            defer { completionHandler() }
            let scene = UIApplication.shared.connectedScenes.compactMap { $0.delegate as? SceneDelegate }.first
            scene?.openReminder(response)
        }
    }

    func applicationProtectedDataWillBecomeUnavailable(_ application: UIApplication) {
        AssistantBridge.shared.suspend()
        for scene in application.connectedScenes {
            ((scene.delegate as? SceneDelegate)?.window?.rootViewController as? HostController)?.closePDF()
        }
    }
    func applicationProtectedDataDidBecomeAvailable(_ application: UIApplication) {
        for scene in application.connectedScenes {
            (scene.delegate as? SceneDelegate)?.openPendingSticky()
            ((scene.delegate as? SceneDelegate)?.window?.rootViewController as? HostController)?.resumeProtectedData()
        }
        if (try? StickyPreview.file()) != nil {
            WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.kind)
            WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.tagKind)
            WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.listKind)
            WidgetCenter.shared.reloadTimelines(ofKind: StickyPreview.nextKind)
        }
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var stickyIDAfterUnlock: String?

    func openReminder(_ response: UNNotificationResponse) {
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
              let host = window?.rootViewController as? HostController else { return }
        let request = response.notification.request
        if let id = request.content.userInfo["taskID"] as? String {
            host.deliverLaunch(["event": "showTask", "id": id])
        } else if request.identifier.hasPrefix("kritado:focus:") {
            host.deliverLaunch(["event": "openFocus"])
        }
    }

    func openPendingSticky() {
        if let id = stickyIDAfterUnlock, let host = window?.rootViewController as? HostController {
            stickyIDAfterUnlock = nil
            openSticky(id, host: host)
        }
    }
    @discardableResult
    private func openSticky(_ id: String, host: HostController) -> Bool {
        guard !StickyPreview.read(id: id).isEmpty else { return false }
        host.deliverLaunch(["event": "showJournalEntry", "id": id])
        return true
    }
    func sceneDidEnterBackground(_ scene: UIScene) {
        (window?.rootViewController as? HostController)?.closePDF()
        #if targetEnvironment(macCatalyst)
        MacBridge.shared.cancel()
        #endif
    }
    func sceneDidDisconnect(_ scene: UIScene) { sceneDidEnterBackground(scene) }
    #if !targetEnvironment(macCatalyst)
    private let privacyCover = UIView()
    func sceneWillResignActive(_ scene: UIScene) {
        if let window {
            privacyCover.frame = window.bounds
            privacyCover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            privacyCover.backgroundColor = .systemBackground
            window.addSubview(privacyCover)
        }
        AssistantBridge.shared.cancel()
    }
    #endif
    func sceneDidBecomeActive(_ scene: UIScene) {
        #if !targetEnvironment(macCatalyst)
        privacyCover.removeFromSuperview()
        #endif
        (window?.rootViewController as? HostController)?.refreshReminders()
        if let host = window?.rootViewController as? HostController, host.webReady {
            host.resumeProtectedData()
            host.deliverLaunch(["event": "resumed"])
        }
    }
    private func openCapture(_ url: URL) -> Bool {
        guard let host = window?.rootViewController as? HostController else { return false }
        switch url.absoluteString {
        case "kritado-capture://task": stickyIDAfterUnlock = nil; host.deliverLaunch(["event": "quickAdd"])
        case "kritado-capture://journal": stickyIDAfterUnlock = nil; host.deliverLaunch(["event": "writeJournal"])
        case "kritado-capture://tag": stickyIDAfterUnlock = nil; host.deliverLaunch(["event": "showJournalTag"])
        default:
            if (url.host == "list" || url.host == "next") && url.scheme == "kritado-capture" {
                let id = String(url.path.dropFirst())
                guard id.range(of: #"\A[A-Za-z0-9:_-]{1,100}\z"#, options: .regularExpression) != nil,
                      !StickyPreview.taskLists(id: id).isEmpty else { return false }
                stickyIDAfterUnlock = nil
                if url.host == "next" {
                    let token = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "row" }?.value
                    host.openNextWidgetTask(id, token: token ?? "")
                } else { host.deliverLaunch(["event": "openWidget", "source": "list/" + id]) }
                return true
            }
            let prefix = "kritado-capture://entry/"
            guard url.absoluteString.hasPrefix(prefix) else { return false }
            let id = String(url.absoluteString.dropFirst(prefix.count))
            guard StickyPreview.validID(id) else { return false }
            guard UIApplication.shared.isProtectedDataAvailable else { stickyIDAfterUnlock = id; return true }
            stickyIDAfterUnlock = nil
            return openSticky(id, host: host)
        }
        return true
    }
    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        for context in contexts {
            let url = context.url
            if url.isFileURL, ["kritadobook","kritadoentry","kritadolist"].contains(url.pathExtension.lowercased()),
               let host = window?.rootViewController as? HostController {
                Task {
                    let result = await Task.detached {
                        try ShareInbox.readFile(url, limit: 16 * 1024 * 1024, requireScope: true)
                    }.result
                    if case .success(let data) = result, let text = String(data: data, encoding: .utf8) {
                        host.deliverLaunch(["event": "sharedCopy", "id": UUID().uuidString, "text": text])
                    } else {
                        host.deliverLaunch(["event": "shareError", "message": "Could not read the shared copy. Choose it from Import in Kritado."])
                    }
                }
                return
            }
            if openCapture(url) { return }
        }
    }
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = HostController()
        self.window = window
        window.makeKeyAndVisible()
        self.scene(scene, openURLContexts: connectionOptions.urlContexts)
        if let response = connectionOptions.notificationResponse { openReminder(response) }
    }
}

final class Assets: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.resourceURL?.appendingPathComponent("app", isDirectory: true).standardizedFileURL

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        do {
            guard let url = task.request.url, task.request.httpMethod == "GET", let root else { throw HostError(message: "Invalid asset URL.") }
            let prefix = "kritado://app/"
            guard url.absoluteString.hasPrefix(prefix) else { throw HostError(message: "Invalid asset URL.") }
            let path = String(url.absoluteString.dropFirst(prefix.count))
            guard path.range(of: #"\A(?:index\.html|(?:app|nakshatra)\.css|(?:kritado-mark|nakshatra-border|nakshatra-corner)\.svg|[a-z][a-z0-9-]*\.js|fonts/(?:[A-Za-z0-9_-]+\.ttf|Shobhika\.otf))\z"#, options: .regularExpression) != nil else {
                throw HostError(message: "Invalid asset path.")
            }
            let file = root.appendingPathComponent(path)
            let data = try Data(contentsOf: file)
            let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml", "ttf": "font/ttf", "otf": "font/otf"]
            let mime = types[file.pathExtension] ?? "application/octet-stream"
            task.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: data.count, textEncodingName: mime.hasPrefix("font/") ? nil : "utf-8"))
            task.didReceive(data)
            task.didFinish()
        } catch { task.didFailWithError(error) }
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

@MainActor
private final class WorkspaceBridge: NSObject, WKScriptMessageHandler {
    weak var host: HostController?
    init(_ host: HostController) { self.host = host }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        host?.receive(message)
    }
}

// The renderer queue owns all PDFKit access. Only the cancellation flag is
// shared with the main thread, under lock. The source task is immutable.
private final class PDFPreview: @unchecked Sendable {
    private static let queue = DispatchQueue(label: "Kritado.pdfPreview", qos: .userInitiated)
    let id: String
    let session: String?
    private let source: Task<PDFSource, Error>
    private let lock = NSLock()
    private var closed = false
    private var pdf: PDFDocument? // Only accessed on the serial renderer queue.

    init(id: String, session: String?, workspace: Workspace) {
        self.id = id
        self.session = session
        source = Task { try await workspace.pdfSource(id: id) }
    }

    func close() {
        lock.withLock { closed = true }
        source.cancel()
    }

    func page(_ page: Int, edge: Int) async throws -> [String: Any] {
        let original = try await source.value
        return try await withCheckedThrowingContinuation { continuation in
            Self.queue.async {
                continuation.resume(with: Result {
                    guard !self.lock.withLock({ self.closed }) else { throw CancellationError() }
                    let result = try self.render(original, page: page, edge: edge)
                    guard !self.lock.withLock({ self.closed }) else { throw CancellationError() }
                    return result
                })
            }
        }
    }

    private func render(_ original: PDFSource, page: Int, edge: Int) throws -> [String: Any] {
        if pdf == nil {
            pdf = original.file.flatMap { PDFDocument(url: $0) } ?? original.data.flatMap { PDFDocument(data: $0) }
        }
        guard let pdf, !pdf.isLocked, page < pdf.pageCount, let sheet = pdf.page(at: page) else {
            throw HostError(message: "This PDF page could not be opened.")
        }
        let size = sheet.bounds(for: .cropBox).size
        guard size.width.isFinite, size.height.isFinite, min(size.width,size.height) > 0 else {
            throw HostError(message: "Invalid PDF page size.")
        }
        let scale = CGFloat(edge) / max(size.width,size.height)
        let target = CGSize(width: max(1,size.width*scale), height: max(1,size.height*scale))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: target, format: format).image { context in
            UIColor.white.setFill(); context.fill(CGRect(origin: .zero, size: target))
            let cg = context.cgContext
            cg.translateBy(x: 0, y: target.height); cg.scaleBy(x: 1, y: -1)
            if let ref = sheet.pageRef {
                cg.concatenate(ref.getDrawingTransform(.cropBox, rect: CGRect(origin: .zero, size: target), rotate: 0, preserveAspectRatio: true))
                cg.drawPDFPage(ref)
            }
        }
        guard let result = image.jpegData(compressionQuality: 0.88)?.base64EncodedString() else {
            throw HostError(message: "Cannot preview this PDF.")
        }
        return ["pages": pdf.pageCount, "image": result]
    }
}

final class HostController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private static let logger = Logger(subsystem: "app.kritado.planner", category: "WebView")
    private static let workspaceURL = URL(string: "kritado://app/index.html")!
    private var previewPDF: PDFPreview?
    private var pdfThumbnails = [ObjectIdentifier: PDFPreview]()
    private var pdfGeneration = UUID()
    func closePDF(session: String? = nil) {
        if let session {
            guard previewPDF?.session == session else { return }
        } else {
            pdfGeneration = UUID()
            for thumbnail in pdfThumbnails.values { thumbnail.close() }
            pdfThumbnails.removeAll()
        }
        previewPDF?.close()
        previewPDF = nil
    }
    private static let recoveryQueue = DispatchQueue(label: "Kritado.recovery", qos: .utility)
    private var web: WKWebView!
    private var loadFailure: UIStackView?
    private let workspace = Workspace()
    private let archive = ArchiveCipher()
    private lazy var integrations = Integrations(owner: self, workspace: workspace)
    private lazy var microsoft = MicrosoftConnection(owner: self)
    private lazy var reminders = Reminders(workspace: workspace)
    private(set) var webReady = false
    private var pendingLaunch: [String: Any]?
    private struct Request {
        let document: UUID
        let number: Int
    }
    private var document = UUID()
    private var draining = false
    private var drainAgain = false
    private var inboxRevision = UUID()
    private var cancelPanel: (() -> Void)?

    // The next document can start its request counter at one even if a
    // callback from the terminated WebKit process is still in flight.
    private func invalidateDocument() {
        document = UUID()
        webReady = false
        cancelPanel?()
        integrations.invalidate()
        integrations = Integrations(owner: self, workspace: workspace)
        microsoft.cancel()
        microsoft = MicrosoftConnection(owner: self)
        closePDF()
        #if targetEnvironment(macCatalyst)
        MacBridge.shared.cancel()
        #else
        AssistantBridge.shared.cancel()
        #endif
    }

    private func assistantSettings(for generation: UUID) async throws -> String? {
        let bridge = AssistantBridge.shared
        do {
            let state = try await workspace.perform { try $0.readAssistantState() }
            guard generation == document else { throw CancellationError() }
            guard UIApplication.shared.isProtectedDataAvailable else {
                throw HostError(message: "Unlock this device to use assistant access.")
            }
            bridge.activate(state)
            guard !bridge.suspended else { throw HostError(message: "The saved assistant settings are invalid.") }
            return state
        } catch {
            if generation == document && !bridge.suspended { bridge.suspend() }
            throw error
        }
    }

    func resumeProtectedData() {
        guard webReady, UIApplication.shared.isProtectedDataAvailable, view.window?.windowScene?.activationState != .background else { return }
        if AssistantBridge.shared.needsRefresh {
            let generation = document
            Task { _ = try? await assistantSettings(for: generation) }
        }
        drainShares()
    }

    private func drainShares() {
        guard webReady, UIApplication.shared.isProtectedDataAvailable else { return }
        guard !draining else { drainAgain = true; return }
        draining = true
        let generation = document
        let revision = inboxRevision
        Task {
            defer {
                draining = false
                if drainAgain { drainAgain = false; drainShares() }
            }
            do {
                let items = try await Task.detached { try ShareInbox.pending() }.value
                guard generation == document, webReady, UIApplication.shared.isProtectedDataAvailable else { return }
                // A discard can finish while the old directory snapshot is being read.
                guard revision == inboxRevision else { drainAgain = true; return }
                for item in items { deliverLaunch(item) }
            } catch {
                if generation == document && webReady {
                    deliverLaunch(["event":"shareError","message":"Could not check shared items. Unlock this device and reopen Kritado."])
                }
            }
        }
    }

    func deliverLaunch(_ event: [String: Any]) {
        guard webReady else { pendingLaunch = event; return }
        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('kritado-native', {detail: event}))",
                                arguments: ["event": event], in: nil, in: .page, completionHandler: nil)
    }

    func openNextWidgetTask(_ listID: String, token: String) {
        Task {
            let task = try? await workspace.perform { try $0.nextWidgetTask(listID, token: token) }
            guard UIApplication.shared.isProtectedDataAvailable,
                  !StickyPreview.taskLists(id: listID).isEmpty else { return }
            if let task { deliverLaunch(["event": "showTask", "id": task]) }
            else { deliverLaunch(["event": "openWidget", "source": "list/" + listID]) }
        }
    }
    func refreshReminders() { reminders.schedule() }
    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(Assets(), forURLScheme: "kritado")
        // WebKit's bundled custom origin may expose getRandomValues without
        // randomUUID. Both task creation and sync require secure v4 IDs.
        config.userContentController.addUserScript(WKUserScript(source: """
            if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', {value() {
                const bytes = crypto.getRandomValues(new Uint8Array(16));
                bytes[6] = (bytes[6] & 15) | 64;
                bytes[8] = (bytes[8] & 63) | 128;
                const h = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
                return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
            }});
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.add(WorkspaceBridge(self), name: "kritado")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        view.backgroundColor = .systemBackground
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor)
        ])
        registerForTraitChanges([UITraitPreferredContentSizeCategory.self]) { (self: Self, _: UITraitCollection) in
            self.updateWebTextSize()
        }
        loadWorkspacePage()
    }

    private func updateWebTextSize() {
        guard web.url == Self.workspaceURL else { return }
        let points = UIFont.preferredFont(forTextStyle: .body, compatibleWith: traitCollection).pointSize
        web.callAsyncJavaScript("document.documentElement.style.setProperty('--ios-body-size', points + 'px')",
                                arguments: ["points": Double(points)], in: nil, in: .page, completionHandler: nil)
    }

    private func loadWorkspacePage() {
        web.load(URLRequest(url: Self.workspaceURL))
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        invalidateDocument()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loadFailure?.removeFromSuperview()
        loadFailure = nil
        web.isHidden = false
        updateWebTextSize()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showLoadFailure(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showLoadFailure(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        showLoadFailure(HostError(message: "Web content process terminated."))
    }

    private func showLoadFailure(_ error: Error) {
        let failure = error as NSError
        guard failure.domain != NSURLErrorDomain || failure.code != NSURLErrorCancelled else { return }
        invalidateDocument()
        Self.logger.error("Workspace page failed to load: \(failure.domain, privacy: .public) (\(failure.code))")
        guard loadFailure == nil else { return }
        let message = UILabel()
        message.text = "Kritado couldn’t load the workspace."
        message.font = .preferredFont(forTextStyle: .headline)
        message.adjustsFontForContentSizeCategory = true
        message.numberOfLines = 0
        message.textAlignment = .center
        let retry = UIButton(configuration: .borderedProminent(), primaryAction: UIAction(title: "Try again") { [weak self] _ in
            self?.loadWorkspacePage()
        })
        let stack = UIStackView(arrangedSubviews: [message, retry])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        web.isHidden = true
        view.addSubview(stack)
        let safeArea = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: safeArea.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: safeArea.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: safeArea.leadingAnchor, constant: 24),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: safeArea.trailingAnchor, constant: -24)
        ])
        loadFailure = stack
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let workspace = action.targetFrame?.isMainFrame == true && action.request.httpMethod == "GET" &&
            action.request.url?.absoluteString == Self.workspaceURL.absoluteString
        decisionHandler(workspace ? .allow : .cancel)
    }
    fileprivate func receive(_ message: WKScriptMessage) {
        guard message.webView === web, message.frameInfo.isMainFrame, message.frameInfo.request.url?.absoluteString == Self.workspaceURL.absoluteString,
              message.frameInfo.securityOrigin.protocol == "kritado", message.frameInfo.securityOrigin.host == "app",
              let body = message.body as? [String: Any], let id = body["id"] as? Int, let command = body["command"] as? String else { return }
        let data = body["data"] as? [String: Any] ?? [:]
        let request = Request(document: document, number: id)
        let generation = pdfGeneration
        Task {
            if command == "pdfPage", generation != pdfGeneration {
                reply(request, error: "PDF preview closed.")
                return
            }
            await handle(command, id: request, data: data)
        }
    }

    private func handle(_ command: String, id: Request, data: [String: Any]) async {
        guard id.document == document else { return }
        do {
            if command == "oneDriveCapability" || command == "microsoftTodoCapability" {
                reply(id, value: true)
                return
            }
            // Offline snapshot imports use SHA-256 even in builds without cloud access.
            if command == "syncDigest" {
                reply(id, value: try MicrosoftConnection.crypto(command, data))
                return
            }
            let value: Any
            switch command {
            case "load", "all":
                value = try await workspace.perform { try $0.records(content: command == "all") }
                if command == "load" { refreshReminders() }
            case "storageUpgrade":
                let apply = data["apply"] as? Bool == true
                value = try await workspace.perform { try $0.storageUpgrade(apply: apply) }
            #if !targetEnvironment(macCatalyst)
            case "completionHaptic":
                if view.window?.windowScene?.activationState == .foregroundActive {
                    UIImpactFeedbackGenerator(style: .light).impactOccurred()
                }
                value = true
            #endif
            case "stickyStyle":
                if data.isEmpty {
                    value = try await workspace.perform { try $0.stickyStyle() }
                } else {
                    guard let name = data["paper"] as? String, let paper = StickyPreview.Paper(rawValue: name),
                          let titleOnly = data["titleOnly"] as? Bool else { throw HostError(message: "Invalid sticky note style.") }
                    try await workspace.perform { try $0.setStickyStyle(paper: paper, titleOnly: titleOnly) }
                    value = ["paper": name, "titleOnly": titleOnly] as [String: Any]
                }
            case "stickyNoteStatus":
                guard let noteID = data["id"] as? String, StickyPreview.validID(noteID) else {
                    throw HostError(message: "Invalid journal entry.")
                }
                value = !StickyPreview.read(id: noteID).isEmpty
            case "journalWidgetTag": value = StickyPreview.readTag()?.label ?? ""
            case "setJournalWidgetTag":
                guard let tag = data["tag"] as? String else { throw HostError(message: "Invalid journal tag.") }
                try await workspace.perform { try $0.setJournalWidgetTag(tag) }
                value = true
            case "listWidgetStatus": value = !StickyPreview.taskLists(id: data["id"] as? String ?? "").isEmpty
            case "setListWidget":
                guard let listID = data["id"] as? String, let enabled = data["enabled"] as? Bool else { throw HostError(message: "Invalid list selection.") }
                try await workspace.perform { try $0.setListWidget(id: listID, enabled: enabled) }
                value = true
            case "setStickyNote":
                guard let noteID = data["id"] as? String, let enabled = data["enabled"] as? Bool else {
                    throw HostError(message: "Invalid widget selection.")
                }
                value = try await workspace.perform { try $0.setStickyNote(id: noteID, enabled: enabled) }
            case "assistantInfo":
                let state = try await assistantSettings(for: id.document)
                #if targetEnvironment(macCatalyst)
                value = MacBridge.shared.info(state)
                #else
                value = ["available": true, "state": state as Any? ?? NSNull(),
                         "system": "Siri and Shortcuts", "systemId": "ios-system"] as [String: Any]
                #endif
            case "assistantConfigure":
                guard UIApplication.shared.isProtectedDataAvailable, view.window?.windowScene?.activationState == .foregroundActive,
                      let state = data["state"] as? String else { throw HostError(message: "Unlock this device to change assistant access.") }
                #if targetEnvironment(macCatalyst)
                try await MacBridge.shared.configure(state) {
                    try await self.workspace.perform { try $0.saveAssistantState(state) }
                }
                #else
                AssistantBridge.shared.cancel()
                try await workspace.perform { try $0.saveAssistantState(state) }
                AssistantBridge.shared.activate(state)
                #endif
                value = true
            case "assistantReply":
                try AssistantBridge.shared.reply(data)
                value = true
            case "commit":
                let ticket = try AssistantBridge.shared.authorize(data)
                if data["replace"] as? Bool == true { closePDF() }
                let revision = try await workspace.perform { store in
                    try store.commit(data, assistant: ticket)
                }
                if data["replace"] as? Bool == true { AssistantBridge.shared.activate(nil) }
                if previewPDF != nil || !pdfThumbnails.isEmpty, data["replace"] as? Bool == true || ["upsert","drop"].contains(where: { key in
                    (data[key] as? [[String: Any]] ?? []).contains { $0["kind"] as? String == "attachment" }
                }) { closePDF() }
                if Store.affectsReminders(data) { reminders.schedule(replacing: data["replace"] as? Bool == true) }
                if let revision { value = ["rev": revision] } else { value = true }
            case "archiveBegin", "archivePart", "archiveEnd":
                value = try await archive.run(command, data)
            case "backupSeal", "backupOpen":
                Self.recoveryQueue.async {
                    do {
                        let result = try backupCipher(command, data)
                        DispatchQueue.main.async { self.reply(id, value: result) }
                    } catch {
                        DispatchQueue.main.async { self.reply(id, error: "Could not protect or unlock the backup. Check the passphrase and file.") }
                    }
                }
                return
            case "recovery":
                let staged: (file: URL, hash: String)?
                if data["action"] as? String == "save", let asset = data["assetId"] as? String {
                    let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
                    do {
                        guard let hash = try await workspace.exportFile(id: asset, draft: true, to: url, verifying: true) else {
                            throw HostError(message: "Could not verify recovery data.")
                        }
                        staged = (url, hash)
                    } catch {
                        try? FileManager.default.removeItem(at: url)
                        throw error
                    }
                } else { staged = nil }
                defer { if let staged { try? FileManager.default.removeItem(at: staged.file) } }
                let result: Any = try await withCheckedThrowingContinuation { continuation in
                    Self.recoveryQueue.async {
                        continuation.resume(with: Result { try RecoveryPoints.run(data, staged: staged) })
                    }
                }
                if let stream = result as? RecoveryPoints.Stream {
                    value = try await workspace.importFile((stream.handle,stream.size), purpose: "backup", limit: 0)
                } else { value = result }
            case "readDrafts": value = try await workspace.perform { try $0.readDrafts() }
            case "draftFileRead": value = try await workspace.perform { try $0.readDraftFile(data["id"] as? String ?? "") }
            case "syncFileInfo", "syncFileCheck", "syncBlobPack", "syncBlobRead", "syncBlobDrop":
                value = try await workspace.perform { try $0.diskOperation(command, data) }
            case "filePart":
                guard let key = data["id"] as? String, let index = data["index"] as? Int else { throw HostError(message: "Invalid file part request.") }
                value = try await workspace.perform { try $0.filePart(id: key, index: index, draft: data["draft"] as? Bool == true).base64EncodedString() }
            case "stagePart":
                try await workspace.perform { store in
                    guard let key = data["id"] as? String, let index = data["index"] as? Int, let content = data["content"] as? String,
                          content.utf8.count <= Store.partBytes / 3 * 4, let bytes = Data(base64Encoded: content), bytes.base64EncodedString() == content else {
                        throw HostError(message: "Invalid attachment part.")
                    }
                    try store.stagePart(id: key, index: index, bytes: bytes)
                }
                value = true
            case "draftFilePut":
                try await workspace.perform { try $0.putDraftFile(data["id"] as? String ?? "", data["content"] as? String ?? "") }; value = true
            case "draftFileRemove":
                try await workspace.perform { try $0.removeDraftFile(data["id"] as? String ?? "") }; value = true
            case "writeDrafts":
                guard let drafts = data["drafts"] as? String else { throw HostError(message: "Invalid drafts.") }
                try await workspace.perform { try $0.writeDrafts(drafts) }; value = true
            case "ready":
                _ = try? await assistantSettings(for: id.document)
                guard id.document == document else { return }
                webReady = true
                value = pendingLaunch as Any? ?? NSNull()
                pendingLaunch = nil
                DispatchQueue.main.async { self.drainShares() }
            case "iCloudTransfer":
                guard let action = data["action"] as? String else { throw HostError(message: "Invalid iCloud request.") }
                Task {
                    do { reply(id, value: try await ICloud.perform(action, data)) }
                    catch {
                        reply(id, value: ["failure": ICloud.message(error), "invalidObject": error is ICloud.ObjectError,
                                          "quotaExceeded": (error as? CKError)?.code == .quotaExceeded,
                                          "retryAfter": (error as? CKError)?.retryAfterSeconds ?? 0])
                    }
                }
                return
            case "iCloudCursor":
                value = try await workspace.perform { try $0.cloudCursor(data) }
            case "syncLinkInfo": value = try await workspace.perform { try $0.syncRows("SELECT workspace FROM sync_control").first?.first as Any? ?? NSNull() }
            case "syncLinked": value = try await workspace.perform { try !$0.syncRows("SELECT 1 FROM sync_control").isEmpty }
            case "oneDriveRead":
                // Keychain may survive uninstall. Only a previously linked database
                // can resume a connection without a new interactive sign-in.
                let unlinked = try await workspace.perform { try $0.syncRows("SELECT 1 FROM sync_control").isEmpty }
                if unlinked { try MicrosoftConnection.save(""); value = NSNull() }
                else { value = try MicrosoftConnection.read() }
            case "oneDriveSave":
                guard let connection = data["value"] as? String else { throw HostError(message: "Invalid OneDrive connection.") }
                try MicrosoftConnection.save(connection); value = true
            case "oneDriveSignIn", "microsoftTodoSignIn":
                try microsoft.signIn(data, todo: command == "microsoftTodoSignIn", reply: response(id)); return
            case "oneDriveCancel", "microsoftTodoCancel": microsoft.cancel(); value = true
            case "oneDriveHttp", "microsoftTodoRead":
                Task {
                    do { reply(id, value: try await MicrosoftHTTP.send(data, todo: command == "microsoftTodoRead")) }
                    catch { reply(id, error: error.localizedDescription) }
                }
                return
            case "syncSeal", "syncOpen": value = try MicrosoftConnection.crypto(command, data)
            case "syncRead": value = try await workspace.perform { try $0.readSync(data) }
            case "syncChunk": value = try await workspace.perform { try $0.syncChunk(data) }
            case "syncDisconnect": value = try await workspace.perform { try $0.disconnectSync(keepPending: data["keepPending"] as? Bool ?? false) }
            case "missedReminders", "dismissMissed": value = [Any]()
            case "asset": value = try await workspace.perform { try $0.asset(id: data["id"] as? String ?? "", stream: data["stream"] as? Bool == true) as Any? ?? NSNull() }
            case "imagePreview":
                guard let key = data["id"] as? String, let edge = data["edge"] as? Int, [320, 1600].contains(edge) else {
                    throw HostError(message: "Invalid image preview request.")
                }
                let file = try await workspace.previewFile(id: key, draft: data["draft"] as? Bool == true)
                defer { try? FileManager.default.removeItem(at: file) }
                value = try await CaptureReader.shared.preview(file, edge: edge)
            case "pdfClose":
                if let session = data["session"] as? String { closePDF(session: session) }
                value = true
            case "pdfPage":
                let fileID = data["id"] as? String ?? ""
                let session = data["session"] as? String
                guard UIApplication.shared.isProtectedDataAvailable, view.window?.windowScene?.activationState != .background,
                      session == nil || UUID(uuidString: session ?? "") != nil, let page = data["page"] as? Int, page >= 0,
                      let edge = data["edge"] as? Int, (64...1600).contains(edge) else {
                    if let session { closePDF(session: session) }
                    throw HostError(message: "Invalid PDF page request.")
                }
                let preview: PDFPreview
                if let current = previewPDF, current.id == fileID, current.session == session {
                    preview = current
                } else {
                    preview = PDFPreview(id: fileID, session: session, workspace: workspace)
                    if session != nil {
                        previewPDF?.close()
                        previewPDF = preview
                    } else { pdfThumbnails[ObjectIdentifier(preview)] = preview }
                }
                defer { pdfThumbnails.removeValue(forKey: ObjectIdentifier(preview)) }
                do {
                    value = try await preview.page(page, edge: edge)
                    guard previewPDF === preview || pdfThumbnails[ObjectIdentifier(preview)] === preview,
                          UIApplication.shared.isProtectedDataAvailable, view.window?.windowScene?.activationState != .background else {
                        throw CancellationError()
                    }
                } catch {
                    if previewPDF === preview { closePDF(session: session) }
                    throw error
                }
            case "attachmentSize": value = try await workspace.perform { try $0.attachmentSize() }
            case "appearance":
                if let background = data["background"] as? String { applyAppearance(background, dark: data["dark"] as? Bool == true) }
                value = true
            case "notifications":
                value = try await reminders.authorize()
            case "copyText":
                guard let text = data["text"] as? String, text.utf16.count <= 250000 else { throw HostError(message: "Choose less text to copy.") }
                UIPasteboard.general.string = text
                value = "Copied to clipboard"
            case "openLink":
                guard let raw = data["url"] as? String, let url = URL(string: raw), url.scheme == "https",
                      url.host != nil, url.user == nil, url.password == nil else { throw HostError(message: "Choose a valid HTTPS link.") }
                UIApplication.shared.open(url) { opened in
                    if opened { self.reply(id, value: true) }
                    else { self.reply(id, error: "Could not open the link.") }
                }
                return
            case "pick": try integrations.pick(data["purpose"] as? String ?? "attachment", reply: response(id)); return
            case "recognizeImage":
                let imageID = data["id"] as? String
                let draft: URL?
                if data["draft"] as? Bool == true {
                    guard let imageID, data["content"] == nil, data["mime"] == nil else {
                        throw HostError(message: "Choose one screenshot.")
                    }
                    draft = try await workspace.previewFile(id: imageID, draft: true)
                } else { draft = nil }
                defer { if let draft { try? FileManager.default.removeItem(at: draft) } }
                value = try await CaptureReader.shared.read(id: imageID, content: data["content"] as? String,
                                                            mime: data["mime"] as? String, draft: draft)
            case "shareCopy": try await integrations.export(data, sharing: true, reply: response(id)); return
            case "export": try await integrations.export(data, reply: response(id)); return
            case "calendarEvent": try integrations.calendar(data, reply: response(id)); return
            case "shareText", "shareImage": try integrations.share(data, reply: response(id)); return
            case "sharePdf": try integrations.sharePDF(web, journal: data["journal"] as? Bool == true, reply: response(id)); return
            case "readSharedFile":
                let url = try ShareInbox.attachmentURL(data["id"] as? String ?? "")
                let file = try await workspace.importFile(ShareInbox.openRegularFile(url), purpose: "attachment", limit: ShareInbox.fileLimit)
                if let content = file["content"] as? String { value = content } else { value = file }
            case "retryShared", "discardSharedReceipt":
                guard let receipt = data["id"] as? String else { throw HostError(message: "Invalid shared item.") }
                guard UIApplication.shared.isProtectedDataAvailable else {
                    throw HostError(message: "Unlock this device to retry the shared item.")
                }
                if command == "retryShared" {
                    let event = try await Task.detached { try ShareInbox.recover(receipt) }.value
                    value = event as Any? ?? NSNull()
                } else {
                    try await workspace.perform { store in
                        guard (try store.readDrafts() as? String)?.contains(receipt) != true else {
                            throw HostError(message: "Review the saved draft before discarding this item.")
                        }
                        try ShareInbox.discardUnreadable(receipt)
                    }
                    inboxRevision = UUID()
                    value = true
                }
            case "discardShared":
                let receipt = data["id"] as? String ?? ""
                try await Task.detached { try ShareInbox.discard(receipt) }.value
                inboxRevision = UUID()
                value = true
            case "printChecklist":
                try integrations.printPage(web, journal: data["journal"] as? Bool == true)
                value = true
            default: throw HostError(message: "\(command) is not yet available in the iOS preview.")
            }
            reply(id, value: value)
        } catch { reply(id, error: error.localizedDescription) }
    }
    private var darkStatusBar = false
    override var preferredStatusBarStyle: UIStatusBarStyle { darkStatusBar ? .lightContent : .darkContent }

    private func applyAppearance(_ background: String, dark: Bool) {
        guard background.count == 7, background.hasPrefix("#"), let hex = UInt32(background.dropFirst(), radix: 16) else { return }
        let color = UIColor(red: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
                            blue: CGFloat(hex & 255) / 255, alpha: 1)
        view.backgroundColor = color
        web.underPageBackgroundColor = color
        darkStatusBar = dark
        setNeedsStatusBarAppearanceUpdate()
    }

    private func presentPanel<T>(_ alert: UIAlertController, button: String, cancel: T,
                                 accept: @escaping () -> T, completion: @escaping (T) -> Void) {
        var pending = true
        let finish: (T) -> Void = { [weak self] value in
            guard pending else { return }
            pending = false
            self?.cancelPanel = nil
            completion(value)
        }
        cancelPanel = { [weak alert] in alert?.dismiss(animated: false); finish(cancel) }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in finish(cancel) })
        alert.addAction(UIAlertAction(title: button, style: .default) { _ in finish(accept()) })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, presentedViewController == nil else { completionHandler(false); return }
        let alert = UIAlertController(title: "Kritado", message: message, preferredStyle: .alert)
        presentPanel(alert, button: "Continue", cancel: false, accept: { true }, completion: completionHandler)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard frame.isMainFrame, presentedViewController == nil else { completionHandler(nil); return }
        let alert = UIAlertController(title: prompt, message: nil, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        presentPanel(alert, button: "OK", cancel: nil, accept: { [weak alert] in alert?.textFields?.first?.text }, completion: completionHandler)
    }

    private func response(_ id: Request) -> Integrations.Reply {
        { [weak self] result in
            switch result {
            case .success(let value): self?.reply(id, value: value)
            case .failure(let error): self?.reply(id, error: error.localizedDescription)
            }
        }
    }

    private func reply(_ id: Request, value: Any = NSNull(), error: String? = nil) {
        guard id.document == document else { return }
        var payload: [String: Any] = ["id": id.number, "ok": error == nil, "value": value]
        if let error { payload["error"] = error }
        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('kritado-ios-reply', {detail: reply}))", arguments: ["reply": payload], in: nil, in: .page, completionHandler: nil)
    }
}

private func backupKey(_ password: String, header: Data) throws -> SymmetricKey {
    var derived = [UInt8](repeating: 0, count: 32)
    let salt = Array(header[8..<24])
    let status = password.withCString { pointer in
        CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), pointer, password.utf8.count,
                             salt, salt.count, CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                             600_000, &derived, 32)
    }
    guard status == kCCSuccess else { throw HostError(message: "Could not derive the backup key.") }
    return SymmetricKey(data: derived)
}

// Version 3 has a random 4-byte nonce prefix and a big-endian frame number.
// The passphrase and derived key never go into the database or a recovery point.
private actor ArchiveCipher {
    private var session: (id: String, key: SymmetricKey, header: Data, encrypt: Bool)?
    private var index: UInt64 = 0
    func run(_ command: String, _ data: [String: Any]) throws -> String {
        let invalid = HostError(message: "Invalid protected backup data.")
        if command == "archiveBegin" {
            guard let password = data["password"] as? String, password.utf8.count <= 4096,
                  let mode = data["mode"] as? String, ["encrypt","decrypt"].contains(mode),
                  let encoded = data["header"] as? String, encoded.utf8.count == 40,
                  let header = Data(base64Encoded: encoded), header.count == 28,
                  header.starts(with: "KRITADO\u{3}".utf8) else { throw invalid }
            let id = UUID().uuidString
            session = (id, try backupKey(password, header: header), header, mode == "encrypt")
            index = 0
            return id
        }
        guard let active = session, data["session"] as? String == active.id else { throw invalid }
        if command == "archiveEnd" { session = nil; return "" }
        guard let text = data["body"] as? String, text.utf8.count <= ((Store.partBytes + 19) / 3) * 4,
              let body = Data(base64Encoded: text), index < UInt64.max else { throw invalid }
        var iv = Data(active.header.suffix(4))
        withUnsafeBytes(of: index.bigEndian) { iv.append(contentsOf: $0) }
        index += 1
        let nonce = try AES.GCM.Nonce(data: iv)
        if active.encrypt {
            guard body.count <= Store.partBytes + 1 else { throw invalid }
            let box = try AES.GCM.seal(body, using: active.key, nonce: nonce, authenticating: active.header)
            return (box.ciphertext + box.tag).base64EncodedString()
        }
        guard (16...(Store.partBytes + 17)).contains(body.count) else { throw invalid }
        let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: body.dropLast(16), tag: body.suffix(16))
        return try AES.GCM.open(box, using: active.key, authenticating: active.header).base64EncodedString()
    }
}

// Same portable format as backup.js. Authenticate the complete versioned header.
private func backupCipher(_ command: String, _ data: [String: Any]) throws -> String {
    let limit = 128 * 1024 * 1024
    guard let password = data["password"] as? String, password.utf8.count <= 4096,
          let encodedHeader = data["header"] as? String, encodedHeader.count == 48,
          let header = Data(base64Encoded: encodedHeader), header.count == 36,
          header.prefix(7) == Data("KRITADO".utf8), [1, 2].contains(header[7]),
          let encoded = data["body"] as? String, encoded.utf8.count <= ((limit + 2) / 3) * 4,
          let body = Data(base64Encoded: encoded), body.count <= limit - header.count else {
        throw HostError(message: "Invalid protected backup.")
    }
    let key = try backupKey(password, header: header)
    let nonce = try AES.GCM.Nonce(data: header.suffix(12))
    if command == "backupSeal" {
        guard body.count <= limit - header.count - 16 else { throw HostError(message: "Backup is too large.") }
        let box = try AES.GCM.seal(body, using: key, nonce: nonce, authenticating: header)
        return (box.ciphertext + box.tag).base64EncodedString()
    }
    guard body.count >= 16 else { throw HostError(message: "Backup is incomplete.") }
    let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: body.dropLast(16), tag: body.suffix(16))
    return try AES.GCM.open(box, using: key, authenticating: header).base64EncodedString()
}
