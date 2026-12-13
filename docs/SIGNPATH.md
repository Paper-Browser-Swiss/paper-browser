# Signing Paper for Windows

**Status — prepared for Foundation review.** Production is disabled. The [Windows signing workflow](../.github/workflows/signpath.yml) is manual and cannot publish releases. Regular [desktop builds](../.github/workflows/desktop.yml) do not request signatures. See the [Code signing policy](../CODE_SIGNING.md), [privacy policy](../PRIVACY.md) and [release notes template](RELEASE-NOTES.md).

## Rehearse without credentials

In [Actions](https://github.com/Paper-Browser-Swiss/paper-browser/actions/workflows/signpath.yml), choose **Run workflow** on main. Leave production signing unchecked. The rehearsal environment needs no secrets. A successful run exercises packaging, local XML checks, version checks, the NSIS payload and Electron archive verification. It makes no SignPath request and produces no verified release artifact. It cannot validate the provider configuration or exercise Windows certificate trust.

To reproduce on a clean Windows x64 checkout with Node 24, PowerShell 7 and the .NET Framework compiler installed, run the following in the repository root. Use a separate checkout from release staging. The build replaces files under dist and generated assets.

```powershell
npm ci
npm test
$env:PAPER_SMOKE_DESKTOP = '1'
npm run test:smoke
foreach ($stage in 'helper','app','setup','finish') {
    ./scripts/signpath.ps1 -Stage $stage -Rehearse
}
```

On an isolated Windows test machine verify a new interactive install shows the full policy. Uncheck both choices and confirm the first launch has both update checks and original title requests disabled. Verify an upgrade preserves existing choices, the desktop and Start shortcuts work, uninstall removes registration, and browser data follows the [privacy policy](../PRIVACY.md).

## Before enabling production

1. The owner should confirm redistribution rights for all original work, review the [third-party terms](THIRD-PARTY.md), assign real team members to the published roles and require MFA on both services. Describe maintenance, releases and independent use in the [application](https://signpath.org/apply). Ask the Foundation to confirm the roles if a single maintainer holds several.
2. Obtain explicit approval for the proposed files below. Disclose that Paper packages Electron, applies its fuses, embeds its ASAR digest and replaces Windows branding. Ask about the resulting launcher, the generated NSIS executables, the bundled Microsoft system libraries and upstream native modules. Never submit an upstream executable as a Paper binary. If a file is ineligible, stop and agree on a narrower workflow with the Foundation before enabling it.
3. In SignPath link the GitHub.com Trusted Build System to the project. Restrict origin to this repository, the reviewed signing workflow and release tags, with mandatory human review. Use GitHub-hosted runners. Grant the SignPath GitHub App only the requested repository access if required for audit logs. Confirm the expected certificate publisher, timestamp, size limits, ZIP handling, product version string and the configuration slugs with the provider. Have the provider validate the XML. Changes in this repository do not configure their service.
4. Protect main and release tags matching `v*` with GitHub rulesets. Restrict tag creation, updates and deletion to the authorized release process. Require review of external changes, including dependencies and workflows. Configure the **signpath-production** GitHub environment with a **tag** deployment rule for `v*`, no branches, and trusted reviewers. Keep **signpath-rehearsal** empty. Never use a repository-wide signing token.
5. Set the environment variables below. Confirm protections and run a rehearsal before enabling the repository switch. Do not use any token that can approve requests. Keep the updater private key outside GitHub Actions.

| Scope | Name | Value |
| --- | --- | --- |
| Production environment secret | `SIGNPATH_API_TOKEN` | Token limited to submitting this project's requests |
| Production environment variable | `SIGNPATH_ORGANIZATION_ID` | Organization ID from SignPath |
| Production environment variable | `SIGNPATH_PROJECT_SLUG` | Assigned project slug |
| Production environment variable | `SIGNPATH_POLICY_SLUG` | Manually approved signing policy slug |
| Repository variable | `SIGNPATH_ENABLED` | Set to `true` only after all checks and Foundation approval. Delete it to disable new production runs. |

## Requests and release

Create a protected tag `v<package version>` at a reviewed, tested commit on main before requesting signatures. Dispatch the workflow on that tag with production signing checked. A skipped job means the prerequisites failed. The [submission action](../.github/actions/signpath/action.yml) sends GitHub artifact IDs and the full version from package.json. Each request must be reviewed in SignPath within the configured 30-minute wait. Check origin, tag, commit, run, files, version, approval policy and expected inputs every time.

| Configuration to provision | ZIP root files | Packaging order |
| --- | --- | --- |
| [paper-helper](../.github/signpath/paper-helper.xml) | PaperUpdateWindow.exe | Build from C# and verify the returned helper before embedding both copies. |
| [paper-app](../.github/signpath/paper-app.xml) | Paper.exe and Uninstall Paper.exe | Build the browser and generate the NSIS uninstaller. Verify both before repacking. |
| [paper-setup](../.github/signpath/paper-setup.xml) | Paper-Setup.exe | Use the prepackaged browser and verified uninstaller. Verify setup and restore its versioned filename. |

The [staging script](../scripts/signpath.ps1) checks product name, version and file lists. For production it requires trusted timestamped SignPath Foundation signatures and Windows SDK SignTool verification. The [payload check](../scripts/check-payload.cjs) compares the executable before and after signing, allowing only the checksum, certificate directory, padding and appended certificate. It verifies the installed launcher, uninstaller, both copies of the updater, privacy text, notices, packaged version and ASAR digest. If any check fails, stop. Do not publish intermediate request ZIPs, unsigned setup files or block maps.

Download the **Paper-verified** artifact from the successful tagged run. Check the final SHA-256 against the run log, use `Get-AuthenticodeSignature` and `signtool verify /pa /all /tw` on the extracted installer and repeat the isolated installation checks on the signed build. Check the installed executables. Keep the exact installer bytes in dist on a clean checkout of the same tag. Do not rerun the build.

Follow the [update manifest instructions](PAPER-0.2.md#windows-updates-through-github-releases) using the local Ed25519 key only after the final installer is verified. Reuse the reviewed tag. Verify the uploaded bytes, manifest and signature before publishing. Identify the first signed release in the policy and use the Foundation credit only after acceptance.

References include [Foundation terms](https://signpath.org/terms), [GitHub integration](https://docs.signpath.io/trusted-build-systems/github), [artifact configuration](https://docs.signpath.io/artifact-configuration/examples) and [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
