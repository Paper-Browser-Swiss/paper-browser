# Security policy

Paper is in beta. Fixes target the current development branch and the next beta release. Older beta versions receive no separate patches. Check the [published releases](https://github.com/Paper-Browser-Swiss/paper-browser/releases) for updates and the [code signing policy](CODE_SIGNING.md) for signature status.

## Automatic security updates

Paper checks for stable Electron releases every hour. The [release workflow](docs/RUNTIME.md) automatically publishes eligible patch and minor updates after testing all four desktop builds and verifying the signed manifest. This includes Chromium fixes once Electron ships them. Major upgrades require maintainer review.

With automatic updates enabled, Paper installs verified releases at startup. To apply an available update sooner, save your work and choose **Update Paper** from the browser menu. You can also check manually in **Settings → About Paper**.

## Report a security problem privately

Use [GitHub's private reporting form for Paper](https://github.com/Paper-Browser-Swiss/paper-browser/security/advisories/new). Include the Paper version, operating system, observed behavior and any safe reproduction steps using synthetic data. If you suspect a tampered download, include the public download URL, file hash and Windows signature status. Do not run a suspicious file.

Keep details out of public issues until a fix or disclosure plan is ready. Never send passwords, cookies, session data, update keys, access tokens, a live browser profile or personal browsing history. Remove private information from screenshots and logs.

Maintainers will review private reports, coordinate fixes and publish advisories when appropriate. If the form is unavailable, use a public issue only to request a private contact channel. For ordinary feedback use [Issues](https://github.com/Paper-Browser-Swiss/paper-browser/issues).
