# Reporting a security issue

Use **Security → Report a vulnerability** on the official Kritado GitHub repository when private reporting is enabled. If the button is unavailable, open an issue requesting a private reporting channel. Keep technical details for that private conversation.

Include the Kritado version, platform, affected feature, expected behavior and observed impact. Use synthetic task or journal data. Keep credentials, signing material, personal backups and OneDrive contents out of reports.

## Official builds and contributions

The maintainer controls store signing and publishing. Verify the publisher and source when installing Kritado. Forks can modify every part of the app, including its network and storage behavior.

Pull-request checks run with read-only repository permissions. Keep signing keys and store credentials in the maintainer's separate release environment. Review changes to CI, the Gradle wrapper, native bridge permissions and dependency pins before running contributor code in that environment.

The [release security review](docs/open-source-security-review.md) records the checked release, fixes, verification and remaining coverage limits.
