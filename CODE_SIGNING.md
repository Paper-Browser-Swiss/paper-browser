# Code signing policy

**Windows publisher signing is pending.** No Paper release has been signed by SignPath Foundation. Paper is preparing to apply for the [Foundation program](https://signpath.org/). This page will identify the first signed release if approved. Earlier downloads will remain unsigned. The proposed service credit, conditional on approval, is “Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/)”.

## Responsibility

The [Paper-Browser-Swiss organization](https://github.com/Paper-Browser-Swiss) owns and maintains [Paper](https://github.com/Paper-Browser-Swiss/paper-browser). The following roles refer to GitHub permission groups. The project currently has one repository administrator.

| Role | Responsible group | Duty |
| --- | --- | --- |
| Authors | [Repository maintainers with write access](https://github.com/Paper-Browser-Swiss/paper-browser/settings/access) | Maintain the code, dependencies, filters, workflows and packaging scripts. |
| Reviewers | [Repository administrators](https://github.com/Paper-Browser-Swiss/paper-browser/settings/access) | Review every outside contribution, including generated assets and build changes, before merging. |
| Release approvers | [Organization owners](https://github.com/orgs/Paper-Browser-Swiss/people?query=role%3Aowner) designated in SignPath | Check the commit, origin, version, build results, requested files and license obligations before manually approving each production request. |

Membership pages may require organization access. No SignPath roles are active yet. All team members must use multi-factor authentication on GitHub and SignPath before participating in signing. A build token may submit requests only. It may never approve them.

## Release checks

The [signing guide](docs/SIGNPATH.md) documents the proposed configuration, rehearsal, manual approvals and final checks.

Only reviewed release commits built on GitHub-hosted Windows runners qualify. The release workflow must verify the package version, source revision and build results. Development and pull request builds receive no signing credentials. Submit only the files explicitly approved by the Foundation. Keep upstream signatures and exclude third-party executables, libraries and native modules from requests.

Windows Authenticode verifies the publisher of a signed file. Paper separately verifies a detached Ed25519 signature on its Windows update manifest, then checks the installer's size and SHA-256. Sign the manifest only after the installer bytes are final. Do not replace binaries in an existing release. Publish the exact source tag, build instructions and signature status alongside the downloads.

If a check fails, stop the release. If a signing credential or build may be compromised, suspend signing, notify the affected provider, investigate, revoke affected access and tell users which downloads are affected. Follow the [security reporting process](SECURITY.md) and cooperate with Foundation investigations.

See the [privacy policy](PRIVACY.md), [license and source](README.md#license-and-source), [third-party notices](docs/THIRD-PARTY.md) and [Foundation conditions](https://signpath.org/terms). This policy concerns Windows Authenticode. macOS notarization and Linux package signing are separate.
