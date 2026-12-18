import Darwin
import Foundation
import LocalAuthentication
import Security

// Only the signed Mac companion reads this item. Its parent never receives
// key material. The App Group contains the socket, not the key or workspace.
private let group = "group.com.ashwinraghavendra.kritado.assistant"
private let keySuffix = ".com.ashwinraghavendra.kritado.assistant"

private func accessGroup() -> String? {
    guard let task = SecTaskCreateFromSelf(nil),
          let groups = SecTaskCopyValueForEntitlement(task, "com.apple.security.application-groups" as CFString, nil) as? [String],
          groups.contains(group),
          let keyGroups = SecTaskCopyValueForEntitlement(task, "keychain-access-groups" as CFString, nil) as? [String]
    else { return nil }
    let matches = keyGroups.filter { $0.hasSuffix(keySuffix) }
    guard matches.count == 1 else { return nil }
    let prefix = matches[0].dropLast(keySuffix.count)
    guard prefix.count == 10, prefix.allSatisfy({ $0.isASCII && ($0.isUppercase || $0.isNumber) }) else { return nil }
    return matches[0]
}

private func cleanPath(_ path: String, capacity: Int) -> Bool {
    // Control characters include format controls such as bidi overrides.
    path.hasPrefix("/") && path.utf8.count < capacity &&
        path.rangeOfCharacter(from: CharacterSet.controlCharacters.union(.newlines)) == nil
}

private func clientPath(_ pid: pid_t) -> String? {
    guard pid > 1 else { return nil }
    var buffer = [UInt8](repeating: 0, count: 4096)
    let length = buffer.withUnsafeMutableBytes { raw -> Int in
        guard let address = raw.baseAddress else { return 0 }
        return Int(proc_pidpath(pid, address, UInt32(raw.count)))
    }
    guard length > 0, length < buffer.count,
          let path = String(bytes: buffer.prefix(length), encoding: .utf8),
          cleanPath(path, capacity: 4096) else { return nil }
    let client = URL(fileURLWithPath: path).resolvingSymlinksInPath().standardizedFileURL.path
    guard cleanPath(client, capacity: 4096), FileManager.default.isExecutableFile(atPath: client) else { return nil }
    return client
}

private func copyPath(_ path: String, to output: UnsafeMutablePointer<UInt8>) {
    let bytes = Data(path.utf8)
    bytes.copyBytes(to: output, count: bytes.count)
    output[bytes.count] = 0
}

// ABI shared with the .NET helper. Output buffers are 104, 4096 and 32 bytes.
// 0 success, 1 disabled, 2 denied, 3 unavailable, 4 path too long.
// Never log paths or secrets.
@_cdecl("kritado_mac_identity")
public func kritadoMacIdentity(_ socket: UnsafeMutablePointer<UInt8>,
                               _ client: UnsafeMutablePointer<UInt8>,
                               _ key: UnsafeMutablePointer<UInt8>) -> Int32 {
    autoreleasepool {
        socket[0] = 0
        client[0] = 0
        key.update(repeating: 0, count: 32)
        let pid = getppid()
        guard let access = accessGroup(), let caller = clientPath(pid) else { return 2 }

        let context = LAContext()
        context.interactionNotAllowed = true
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Kritado.MacBridge",
            kSecAttrAccount as String: "v1",
            kSecAttrAccessGroup as String: access,
            kSecUseDataProtectionKeychain as String: true,
            kSecUseAuthenticationContext as String: context,
            kSecReturnData as String: true
        ]
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound { return 1 }
        if status == errSecInteractionNotAllowed || status == errSecAuthFailed || status == errSecMissingEntitlement { return 2 }
        guard status == errSecSuccess, let bytes = item as? Data, bytes.count == 32,
              let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
        else { return 3 }
        let path = directory.appendingPathComponent("k").path
        guard path.utf8.count < 104 else { return 4 }
        guard cleanPath(path, capacity: 104) else { return 3 }
        guard getppid() == pid else { return 2 }
        copyPath(path, to: socket)
        copyPath(caller, to: client)
        bytes.copyBytes(to: key, count: 32)
        return 0
    }
}
