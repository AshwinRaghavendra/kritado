# Open-source security review

Reviewed the 2611.28.42 working tree in November 2026. The review covers public-source hygiene, shipped packages, the local web UI, native file bridges, account and sync boundaries, and release dependencies.

## Expected behavior

- The public repository and release packages contain no private signing keys, access tokens, workspace databases or personal recovery files. Public application identifiers can be disclosed.
- Pull-request checks run with read-only access. Signing and publishing remain separate maintainer operations.
- External names and bytes are data. Opening a backup or a synced record cannot launch an attachment. Exporting an unsupported legacy file must use a neutral filename while preserving the original bytes.
- Each native bridge serves only the packaged app. File access and network access require their specific native operation. Credentials stay within their intended account and service boundary.
- Build tools and distributed dependencies are checked against trusted digests and known advisories. Verification describes the versions, environments and limits actually checked.

## Changes and evidence

| Surface | What changed and how it was tested |
| --- | --- |
| Windows app assets | The executable contains a manifest of expected asset paths, lengths and SHA-256 digests. WebView2 receives the verified bytes. Unknown or changed files are refused. A packaged-host test accepted the original icon, rejected a same-length modification and accepted the restored icon. The task UI, planning model, share intake and recovery workflows ran on isolated profiles. |
| Native navigation and files | Windows cancels WebView-initiated OS protocol launches. The iOS bridge requires the owning WebView, main frame and exact workspace document. File-provider reads and native export operations enforce their limits before consuming the entire input. Verified on Windows and Android with normal files, picker actions and rejected types. iOS has source and syntax coverage. |
| Attachments and exports | Supported attachment names and formats are checked when bytes leave Kritado. Unsupported legacy attachments retain their bytes and receive a neutral `.bin` filename. Base64 encoding and size are checked before this fallback. Backups, CSV, Markdown, journal and task-note exports count UTF-8 bytes while assembling output. PDFs stay opaque within Kritado. Format checks do not certify external documents as malware-free. |
| OneDrive | Native clients restrict account grants, scopes and download destinations. A permitted file download redirect receives a new credential-free request. Incoming sync transactions validate metadata and bounds. Offline checks exercised the compiled Windows and Android policies. A SQLite test verified that a rejected transaction also rolled back the user record and revision. A new legitimate Microsoft download hostname would require review. |
| Source disclosure | Gitleaks 8.30.1 ran locally with full redaction against all locally reachable Git refs and the candidate source. The remote had one branch/tag tip and it was present locally. No matches were reported across 14 commits. Sensitive file patterns are excluded from new untracked files. The [reporting policy](../SECURITY.md) describes private disclosure. |
| Contributions | The new GitHub workflow gives pull requests read-only repository permissions, disables checkout credential persistence, checks the wrapper digest, scans reachable history with a pinned scanner, and runs the regression suite. It has no signing or publishing step. GitHub branch protection, private reporting and the official store publisher remain maintainer-controlled settings. |

## Running the checks

The original Android Gradle Plugin resolved 124 build artifacts. OSV reported 48 distinct advisory IDs across 12 of them. An intermediate update cleaned the plugin graph but still carried an affected library in Gradle's own distribution. Moving the build to Gradle 9.9.3 and Android Gradle Plugin 9.5.3, updating affected plugin dependencies and disabling the unused Kotlin runtime closed both sets of findings. The final release built and passed bundle validation using Java 17. The Java app retained its application ID, SDK levels 26/36, version code 42 and disabled debugging. [Gradle release checksums](https://gradle.org/release-checksums/) · [Android Gradle Plugin compatibility](https://developer.android.com/build/releases/gradle-plugin)

| Final checked scope | Components | OSV advisory matches |
| --- | ---: | ---: |
| Windows pinned NuGet packages | 15 | 0 |
| Android build-plugin classpath | 108 | 0 |
| Third-party Android app runtime dependencies | 0 | 0 |
| External libraries identified in the Gradle distribution | 126 | 0 |

The Windows package versions were also checked against Microsoft's NuGet vulnerability feed. The 18 vendor binaries in the Windows ZIP matched the bytes of the pinned NuGet packages. These checks identify advisories recorded for published package versions. Shaded implementation code without separate metadata, Gradle's own implementation classes and SDK/JDK internals have different coverage. [NuGet vulnerability data](https://learn.microsoft.com/en-us/nuget/api/vulnerability-info) · [OSV batch query semantics](https://google.github.io/osv.dev/post-v1-querybatch/)

The Windows ZIP, Android APK and unsigned store AAB passed archive integrity and sensitive-filename checks. All 28 shared JS/CSS files in each matched the reviewed source. Gitleaks reported zero matches in their 180 extracted text and metadata files. Android emulator checks exercised real system picker behavior and saved bytes. The standard .42 application was installed in place as the sole enabled Kritado app.

- Run `npm test` to check validation, content handling, encrypted sync boundaries, recovery and data integrity using synthetic fixtures.
- Run `npm run audit:release` to resolve the release build graph and check public package names and versions with OSV. It covers pinned NuGet packages, the Android release runtime, the build plugin and identifiable libraries shipped with Gradle. It requires Java, Android build tooling and network access. A lookup failure or a reported match fails the check. GitHub runs this check on pushes and pull requests.
- Build an isolated Windows host with `node scripts/build.mjs windows --test`. Run `scripts/verify-windows-assets.ps1 -Executable <test-exe>` and use Windows PowerShell 5.1 for `scripts/verify-onedrive-transport.ps1 -Executable <test-exe>`. The latter also compiles and checks the Android transport. Native UI suites include `--native-review`, `--audit`, `--sharing-integrations` and `--recovery`.
- The local Android store command now builds and validates the AAB with the EAS Gradle project. This removes the separately downloaded all-in-one bundletool JAR from that release path. The APK used for emulator checks keeps its development identity.

## Coverage limits

At the time of this review, the repository was private, `main` was unprotected and the private-reporting API returned 404. The repository is now public. GitHub requires an up-to-date pull request with the GitHub Actions `check` job from **Source checks** before any merge to `main`, including the owner’s. A separate rule limits merges to **AshwinRaghavendra**. Direct pushes, force pushes and deletion of `main` are blocked. [Active branch rules](https://github.com/AshwinRaghavendra/kritado/rules?ref=refs%2Fheads%2Fmain) · [Security reporting instructions](../SECURITY.md)

The account tests used synthetic credentials and a simulated service. Live Microsoft account behavior, physical-device file providers, Apple SDK type checking, store signing and hosted GitHub policy enforcement need their respective environments. OS WebViews, system SQLite, OS document readers and vendor services have their own update cycles. A compromised build machine or a modified fork can replace the app and its checks. The official publisher signature remains the distribution trust boundary.

Kritado intentionally stores the workspace recovery key in the user's OneDrive app folder to support recovery through Microsoft sign-in. Account access is therefore part of the confidentiality boundary. Optional file attachments can carry harmful content into an external reader. Text-only sync, attachment admission checks, bounded decoding and explicit export reduce that exposure.
