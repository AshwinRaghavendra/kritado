import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func applicationDidBecomeActive(_ application: UIApplication) {
        (window?.rootViewController as? HostController)?.refreshReminders()
    }
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = HostController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

final class Assets: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        do {
            guard let url = task.request.url, url.host == "app", let root = Bundle.main.resourceURL?.appendingPathComponent("app") else { throw HostError(message: "Invalid asset URL.") }
            let file = root.appendingPathComponent(url.path).standardizedFileURL
            guard file.path.hasPrefix(root.path + "/") else { throw HostError(message: "Invalid asset path.") }
            let data = try Data(contentsOf: file)
            let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml", "ttf": "font/ttf"]
            task.didReceive(URLResponse(url: url, mimeType: types[file.pathExtension] ?? "application/octet-stream", expectedContentLength: data.count, textEncodingName: "utf-8"))
            task.didReceive(data)
            task.didFinish()
        } catch { task.didFailWithError(error) }
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class HostController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private var web: WKWebView!
    private var store: Store?
    private var startupError: Error?
    private lazy var integrations = Integrations(owner: self)
    private var reminders: Reminders?

    func refreshReminders() { reminders?.schedule() }
    override func viewDidLoad() {
        super.viewDidLoad()
        do {
            let store = try Store()
            self.store = store
            reminders = Reminders(store: store)
        } catch { startupError = error }
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(Assets(), forURLScheme: "kritado")
        config.userContentController.add(self, name: "kritado")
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
        web.load(URLRequest(url: URL(string: "kritado://app/index.html")!))
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        decisionHandler(url?.scheme == "kritado" && url?.host == "app" ? .allow : .cancel)
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "kritado", message.frameInfo.securityOrigin.host == "app",
              let body = message.body as? [String: Any], let id = body["id"] as? Int, let command = body["command"] as? String else { return }
        let data = body["data"] as? [String: Any] ?? [:]
        do {
            if let startupError { throw startupError }
            guard let store else { throw HostError(message: "Workspace unavailable.") }
            let value: Any
            switch command {
            case "load", "all": value = try store.records(content: command == "all")
            case "commit":
                try store.commit(data)
                if Store.affectsReminders(data) { refreshReminders() }
                value = true
            case "readDrafts": value = try store.readDrafts()
            case "writeDrafts":
                guard let drafts = data["drafts"] as? String else { throw HostError(message: "Invalid drafts.") }
                try store.writeDrafts(drafts); value = true
            case "ready", "oneDriveRead": value = NSNull()
            case "missedReminders", "dismissMissed": value = [Any]()
            case "handleBack": value = true
            case "asset": value = try store.asset(id: data["id"] as? String ?? "") as Any? ?? NSNull()
            case "attachmentSize": value = try store.attachmentSize()
            case "appearance":
                if let background = data["background"] as? String { applyAppearance(background, dark: data["dark"] as? Bool == true) }
                value = true
            case "notifications":
                guard let reminders else { throw HostError(message: "Reminders are unavailable.") }
                Task {
                    do { reply(id, value: try await reminders.authorize()) }
                    catch { reply(id, error: error.localizedDescription) }
                }
                return
            case "copyText":
                UIPasteboard.general.string = data["text"] as? String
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
            case "export": try integrations.export(data, reply: response(id)); return
            case "calendarEvent": try integrations.calendar(data, reply: response(id)); return
            case "shareText", "shareImage": try integrations.share(data, reply: response(id)); return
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

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, presentedViewController == nil else { completionHandler(false); return }
        let alert = UIAlertController(title: "Kritado", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "Continue", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        guard frame.isMainFrame, presentedViewController == nil else { completionHandler(nil); return }
        let alert = UIAlertController(title: prompt, message: nil, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in completionHandler(alert?.textFields?.first?.text) })
        present(alert, animated: true)
    }

    private func response(_ id: Int) -> Integrations.Reply {
        { [weak self] result in
            switch result {
            case .success(let value): self?.reply(id, value: value)
            case .failure(let error): self?.reply(id, error: error.localizedDescription)
            }
        }
    }

    private func reply(_ id: Int, value: Any = NSNull(), error: String? = nil) {
        var payload: [String: Any] = ["id": id, "ok": error == nil, "value": value]
        if let error { payload["error"] = error }
        web.callAsyncJavaScript("window.dispatchEvent(new CustomEvent('kritado-ios-reply', {detail: reply}))", arguments: ["reply": payload], in: nil, in: .page, completionHandler: nil)
    }
}
