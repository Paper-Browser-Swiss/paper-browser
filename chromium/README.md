# Paper on Chromium

**Development only.** Paper follows the desktop Chromium browser source. The first baseline is [159.0.8154.58](https://chromium.googlesource.com/chromium/src/+/dddaafb376caed960222ec039fe068737c3bb2db), a [desktop stable release](https://chromereleases.googleblog.com/2026/12/) from 8 December 2026. The [lock file](upstream.json) records the exact source commit and depot_tools revision. This pin is a starting point for development, with no claim that it remains current or is safe for everyday browsing.

The full upstream checkout belongs outside the Paper repository. Keep Paper code, small upstream patches, test fixtures and build instructions here. This keeps the fork reviewable as Chromium changes. It follows the general approach documented in [Brave’s patching guide](https://github.com/brave/brave-core/blob/master/docs/patching_and_chromium_src.md). Upstream Chromium is available under its [own license](https://chromium.googlesource.com/chromium/src/+/dddaafb376caed960222ec039fe068737c3bb2db/LICENSE). Preserve notices, licenses and source obligations for upstream, every bundled dependency and Paper’s GPL-3.0-only additions. Review redistribution before shipping.

## Current implementation

| Patch | What changes | What still needs work |
| --- | --- | --- |
| [Identity](patches/01-identity.patch) | Paper Dev product strings, English and German About labels, separate desktop profile paths, Mac bundle ID and preliminary Windows identifiers. The build helper copies the [Windows icon](../assets/icon.ico). | Additional upstream strings, platform icons and installer identities remain. Never register the development build as a default browser or install it over Chromium or Paper. |
| [Privacy defaults](patches/02-private-defaults.patch) | Register remote search suggestions and page preloading as disabled for new profiles. Users and managed policy can still change the preferences. | Verify actual network behavior. This does not disable all Chromium services, implement ad blocking or imply that typing is completely private. |
| [Local New Tab branding](patches/03-local-new-tab.patch) | Bundle the [Paper plane](../src/ui/logo.png) in Chromium’s New Tab resources, display the wordmark locally, skip the logo component’s doodle request and hide the One Google Bar. Keep the native search box and shortcut handling. | Other providers, extension overrides, private tabs and enterprise policies can use other pages. The rest of Home and its privacy review are pending. |

The [build driver](paper.py) verifies the source commit, replays the patches on pristine Git contents in a temporary directory, and preflights all 17 destinations before writing. It accepts matching files, refuses unexpected edits and only replaces affected files. File writes are atomic individually. After an interruption rerun the same command to complete any remaining replacements. Keep edits in this repository, since independent source checkouts are disposable.

**Validation so far.** The Linux x64 component build generated successfully. The four affected Linux C++ objects, branded strings and New Tab assets compiled. The packaged wordmark, both JavaScript bundles and English and German strings were checked. Patch replay and conflict tests passed on Linux and Windows. Full browser launch, runtime network behavior, Windows compilation and both Mac builds are unverified. No user profile or production release is involved.

See the [build guide](BUILD.md) for exact commands, recovery and the scope of the tests.

## Decisions

| Area | Implementation direction | Acceptance evidence |
| --- | --- | --- |
| Desktop | Keep Chromium’s multiprocess model, sandbox, browser services, accessibility tree and GPU pipeline. Use C++ and [Views](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/ui/views/) for browser controls. | Test on Windows x64, Linux x64 and both Mac architectures with the sandbox enabled. |
| Tabs and navigation | Start with native tab dragging, window management, history, omnibox, downloads and permissions. Port Paper’s changes as small policy and Views changes. Retain native popups, fullscreen and DevTools. | Drag playback between windows, move the last tab, reopen at the old index, test partial wheel ticks, display scale and keyboard-only use. |
| Internal UI | Use [WebUI](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/ui/webui/) with bundled HTML, TypeScript, CSS and narrowly scoped Mojo interfaces. Add Paper routes only after testing exact origin checks. | Keep Settings search, keyboard focus, localization, light and dark palettes, private appearance and [design rules](../docs/DESIGN.md). Keep imported HTML outside privileged contexts. |
| Privacy | Make remote suggestions and page preloading opt-in. Inventory remaining background contacts on a clean profile. Preserve secure browsing checks. Port [Paper’s privacy guarantees](../PRIVACY.md) one at a time. | Compare network logs for idle, typing, submission, sign-in, extensions and updates on synthetic sites. Verify private cleanup and existing opt-outs. |
| Blocking | Evaluate adblock-rust with a narrow native interface. Compile immutable local rules off the request thread. Enforce site exceptions, redirects and worker policy. Implement cosmetic rules and element hiding separately. | Compare against [current blocking behavior](../src/privacy.cjs) with identical lists and server-side request logs. Test false positives, offline start and list rollback. |
| Extensions | Retain the Chromium extension service, toolbar actions, permission prompts and incognito controls. Verify permitted store access before promising compatibility. | Test MV3 worker, popup, pinning, permissions increases, update, uninstall and private isolation. Google’s [private service restrictions](https://blog.chromium.org/2021/01/limiting-private-api-availability-in.html) apply. |
| Build | Use Chromium’s GN build graph, depot_tools and local Ninja-compatible build driver. Plan cached builders on each platform. | Reproduce a clean build with the pin and a test-only profile. Run browser tests with and without GPU acceleration and record the runtime identity. |

## Delivery sequence

1. **Source and identity.** Lock an upstream release, verify its commit and build environment, establish separate profile locations and brand a regular New Tab page. Make the first privacy defaults testable. Keep development runs isolated from installed browsers.
2. **Single-platform shell.** Build and launch the actual browser. Verify address entry, browser menus, local Home, focus handling and default profile isolation. Compare cold startup and complete process-tree memory against the Electron version with identical sites. Trace idle requests with synthetic profiles. Fix or document each unexpected connection.
3. **Feature parity.** Port the home library, settings, protection, permissions, session restore and update UI. Reuse Chromium services for tab audio, certificate details, form handling and downloads. Preserve [existing test scenarios](../scripts/regression-smoke.cjs) with new browser tests. Exercise 100 lazy tabs, media pause behavior, keyboard navigation, tab transfers and long-running memory use.
4. **Profile transition.** Test the read-only importer described below, then rehearse rollback with interrupted imports, full disks and keyring denial. Only opt-in testers should run a preview.
5. **Desktop packaging.** Give the preview separate protocols, app identity, icons, shortcuts, update feed and uninstall records on each OS. Verify Windows registration and signing, macOS helpers and notarization, Linux sandboxing and AppImage support. Measure the actual packages against the [200 MiB client limit](../src/updates.cjs) and [manifest limit](../src/release-files.cjs). Check codec and DRM distribution rights independently.
6. **Independent release review.** Require a privacy audit, four tested builds, verified upgrades and two successful upstream rebases before proposing a channel switch. Keep Electron users on their existing updates until an explicit decision.

## Profile transition

Use Chromium’s native profile stores for bookmarks, history, credentials and permissions. Maintain independent Paper data for Home favorites, counters, theme preferences and feature-specific state. Neither browser may open the other’s profile. Never point an experimental build at a real user-data directory.

- Offer an import preview with per-category consent. Read only from a stable, closed source. Stage into a new disposable profile, track source IDs and validate counts, order, URLs, exact origin permissions and exclusions before activation. Use an atomic completion marker. Retrying must not duplicate records.
- In [library.json](../src/library.cjs), the legacy favorites field holds bookmarks. Preserve duplicates and folder order. Only copy them to Home when homeFavorites is absent. An explicitly empty list stays empty. Preserve manual entries, the ten-distinct-tab rule and three-calendar-month expiry of automatic favorites. Import hidden suggestions separately.
- Keep imported downloads as history. Never resume or open them automatically. Optional regular session restore uses approved web addresses. Skip cookies, Chromium databases, private state, transient update snapshots, extension code and tokens. Explain that websites may require sign-in again.
- Require an explicit user-approved transfer through supported OS-backed credential APIs or manual re-entry. Never invent a plaintext fallback or copy Electron vault files into Chromium. Test locked providers and cross-origin refusals with synthetic logins only.
- Keep Electron and its original profile intact. Failed validation prevents activation. Offer recovery through the old installation. Changes made in a preview stay separate unless deliberately exported.

## Upstream maintenance

The [existing hourly workflow](../docs/RUNTIME.md) remains dedicated to Electron. A future independent discovery job would check stable desktop tags hourly, identify applicable security advisories and pin a new exact source revision plus tools. The [two-week Chrome release cadence](https://developer.chrome.com/blog/chrome-two-week-start) makes small, independently reviewable patches important. A tag alone cannot prove coverage of a specific fix.

Use a new checkout for every proposed rebase. Verify each patch, inspect conflicts and require human review on a milestone change, failed checks or new upstream service behavior. Build on unprivileged workers. Compare complete package identities, test retrieval and offline launch, and send deduplicated maintainer alerts on missed schedules, unresolved security updates or failures. Record elapsed time from upstream release to all four verified artifacts.

Use a separate rehearsal key and isolated draft distribution. Production would require a new review of [signer policy](../ops/runtime/policy.cjs), immutable build inputs, package verification and client update authority. Never authorize a development branch to sign production updates. Test wrong digests, replay, interrupted replacement, incompatible profiles and rollback to a known-good build. Keep browser update checks distinct from upstream discovery.

## Budget and stopping conditions

Allow roughly 12–24 months for one experienced full-time engineer to approach four-platform parity, subject to actual build costs, staffing and rebase results. This is a planning estimate. Reassess after a working prototype and two rebases. Stop expansion if Paper cannot sustain security releases, maintain data isolation or provide a measurable benefit to users. A large patch set that repeatedly conflicts with upstream security work is a reason to simplify the design.
