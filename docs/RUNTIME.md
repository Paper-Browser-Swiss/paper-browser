# Electron support has ended

Paper 0.4.121-beta.152 delivers the warning on Windows, Linux and Intel Mac. Its signed manifest omits Apple silicon while that runner is pending. The final Electron release is Paper 0.4.122-beta.153 for all four platforms. It includes Electron 45.8.2 and Chromium 156.0.8078.159. Switch to a supported browser. The warning appears on every launch, before restoring tabs. Existing clients can still discover and verify the final update.

The scheduled release trigger has been removed. The runtime workflow accepts only manual version checks, regardless of repository variables. The previous signing service cannot sign the changed workflows under its existing pins.

For the final build, the desktop workflow tests each native package and uploads four raw artifacts. The maintainer verifies the successful main run and signs the manifest built from its package names, sizes and SHA-256 digests locally. The annotated version tag carries the run ID and public signature. The release job retrieves those exact artifacts, rebuilds and verifies the manifest, and checks the six GitHub asset digests before publication. No private signing key goes to GitHub.

## Historical automation

The rest of this document describes the former release process. These instructions no longer activate releases.

[Runtime workflow](https://github.com/Paper-Browser-Swiss/paper-browser/actions/workflows/runtime.yml) · [Desktop packages](DESKTOP.md) · [Signing service](../ops/runtime/README.md)

GitHub Actions checks for stable Electron releases **every hour at 17 minutes past the hour** (`17 * * * *`, UTC). Paper automatically builds and tests eligible patch and minor updates, including any bundled Chromium security fixes. Once all four platforms pass and the signed manifest verifies, the workflow publishes a new Paper release. Major Electron upgrades require maintainer approval.

The hourly schedule governs discovery. [GitHub can delay scheduled runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), and builds and installation take additional time. The schedule only runs on main in the original public repository. Keep Actions enabled and monitor the last successful run. GitHub can suspend schedules in inactive public repositories.

Paper uses the Chromium bundled with Electron. It checks npm's stable Electron tags against the [Electron release list](https://releases.electronjs.org/) and verifies the actual Electron and Chromium versions on all four hosts. Chromium fixes arrive when Electron ships them. Beta, nightly, deprecated and non-advancing Electron releases are excluded. Paper's own release channel is independent.

## Controls

- Set the Actions repository variable `PAPER_RUNTIME_ENABLED` to `true` to activate scheduled releases. To pause, set it to `false` and cancel in-flight runs. If `SIGNPATH_ENABLED` is true, unattended publication stops until the approved signing workflow is integrated.
- In Actions, choose **Paper runtime updates → Run workflow → main**. **check** only resolves versions. **rehearse** builds main and verifies a domain-separated test signature with no tag, release or browser update. **release** ships a real upgrade when available. Leave **approved_major** empty for normal updates.
- If a new major is available, an issue requests review. Review breaking changes and support for the supported desktop versions. Enter the **exact** current stable version, such as `46.0.0`, in **approved_major** on a manual **release** run. Only maintainers with workflow dispatch access can do this. An issue comment never approves an upgrade. Same-major fixes continue while npm publishes them. A major with incompatible changes needs a separate reviewed implementation.
- Never use **Re-run jobs** for this pipeline. Start a fresh run so its artifact set and identity are unambiguous.

## Release sequence

1. With no update, only discovery runs. For a new stable patch or minor, prepare a temporary branch off the current main commit with npm lifecycle scripts disabled. Increment the Paper patch and beta numbers and update the dependency pin, lock and attribution. Use the built-in token for that run.
2. Check out the exact candidate on Windows x64, both Mac architectures and Linux x64. Run clean installs, unit tests, native desktop checks, the complete Windows regression suite, packaging and payload or native staging checks. The pretest step initializes Electron once before parallel tests so two cold processes cannot extract it into the same directory. The build jobs cannot request a signing identity or write releases.
3. The isolated authorization job verifies all four raw package downloads and uses a short-lived GitHub identity to request a signature. The signer checks GitHub's run, build results, current main, deployed workflow pins, candidate and artifact metadata independently. Its signature must validate against locally recomputed package hashes. The Ed25519 key stays off GitHub.
4. A separate write job verifies the same signature, stages six assets in a draft and checks GitHub's SHA-256 digests. Only then does it push the tested commit to main and create its version tag atomically. It publishes the draft in the existing release channel. No personal access token or repository signing secret is required.
5. Installed browsers use their existing startup and hourly preferences. Hourly discovery offers an update. Automatic installation occurs at startup when enabled. Mac and Linux installations older than Beta 141 need a manual upgrade once to gain this capability.

## Alerts and phone notifications

Set the repository Actions variable `PAPER_RUNTIME_ASSIGNEE` to one assignable GitHub username without the @ sign. Scheduled and manual release runs assign that account a public issue when a new Electron major needs review or the release pipeline fails. Assignments are visible on GitHub. They do not grant approval rights.

Paper keeps one open review issue per Electron major and one open failure issue. Repeated checks reuse that issue without commenting or reassigning the same account. If the configured assignee is missing, the workflow adds them without removing other assignees. Close each alert after resolving it so a future incident can trigger a new assignment. Checks and rehearsals never open alerts.

For phone alerts, allow notifications from GitHub in your phone settings. In GitHub Mobile, open **Profile → Settings → Notifications** (Android uses **Configure Notifications**) and turn on issue assignments. Review **Working Hours** if you want alerts outside office hours. [GitHub Mobile notification settings](https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications#managing-your-notification-settings-with-github-mobile)

## Recovery

A failed scheduled or release run opens a tracking issue unless one is already open. Inspect the failed job and any draft before retrying. A failed build does not advance main. If the tag and main were promoted but publishing failed, compare the draft, commit and six digests to the run and finish publishing that verified draft manually. A stale temporary branch left by cancellation can be removed after verifying its run and commit. Changes to pinned automation files require reviewed signer redeployment. Do not weaken the checks to get a release through.

[GitHub schedules](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [GitHub OIDC](https://docs.github.com/en/actions/reference/security/oidc) · [Electron release policy](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)
