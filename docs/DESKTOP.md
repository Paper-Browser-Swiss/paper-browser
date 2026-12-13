# Paper desktop builds

Paper builds Windows, macOS and Linux packages from the same Electron application. GitHub Actions keeps test artifacts for seven days. Published packages are available on the [releases page](https://github.com/Paper-Browser-Swiss/paper-browser/releases). [Native build workflow](../.github/workflows/desktop.yml)

## Build and run

For Windows builds, use Node.js 24 and the .NET Framework C# compiler included with Windows. The [helper build](../scripts/build-update-window.cjs) embeds the package version. The [Windows packaging hook](../scripts/windows-package.cjs) checks the app archive hash, aligns Paper.exe's product version with NSIS, and saves the generated uninstaller in `dist/windows-parts` for verification. Neither step grants a Windows signature. After packaging, run `pwsh -File scripts/check-windows.ps1` to check product metadata and license copies. All four executables use the full package version as the product string and the same four-part numeric version.

Run `npm ci` on the target system with Node.js 24. Use `npm start` for development and `npm run dist` for a package in `dist/`. The package command compiles the checked-in protection lists locally. Dependencies include platform-specific binaries, so install them on each host. [Packaging configuration](../electron-builder.yml)

| Platform | Package | Integration |
| --- | --- | --- |
| Windows x64 | Per-user NSIS installer | Windows window dragging, signed update manifest, progress helper and DPAPI |
| Apple silicon and Intel Macs | Separate arm64 and x64 DMGs | Native application menu, Command shortcuts, traffic lights, Keychain and web URL handling |
| Linux x64 | AppImage | Desktop web link handlers, portable window dragging and libsecret or KWallet |

On macOS, drag Paper from the mounted disk image into Applications. The Mac app uses an ad hoc signature. The workflow verifies its integrity with codesign. Runtime builds also mount the final DMG, stage an upgrade in a temporary folder and verify the installed executable with `lipo <executable> -verify_arch <architecture>`. Public distribution with a verified publisher requires Developer ID signing and notarization. On Linux, mark the AppImage executable and launch it from a graphical session. Use `APPIMAGE_EXTRACT_AND_RUN=1` on systems without FUSE. Password storage requires an unlocked, supported system keyring. Paper rejects the basic text fallback.

Windows x64, macOS and Linux share one signed manifest. Beta 141 adds native updates for user-owned Paper.app bundles in /Applications or ~/Applications and executable Linux x64 .AppImage files. Older Mac and Linux releases need a one-time manual upgrade. Unsupported locations such as mounted DMGs offer **Settings → About → View releases**. For automatic updates the parent directory must be writable by the user and must not be world writable.

Paper stages the signed package in a private folder on the same volume and rechecks its hash. On macOS it mounts the image read-only, copies Paper.app and checks codesign, the bundle ID and version. It exchanges the two copies atomically using renamex_np on macOS or renameat2 on Linux. It swaps back if queuing the relaunch fails. An unsupported filesystem aborts the exchange. A crash after a successful relaunch requires manual recovery. [Updater source](../src/desktop-update.cjs)

The Windows setup helper builds only on Windows. The local icon font supplies symbols on systems without the Windows font. To regenerate it, install fonttools with WOFF support, then run `npm pack lucide-static@0.577.0 --ignore-scripts` and `python scripts/make-symbols.py lucide-static-0.577.0.tgz`. [Font and icon credits](THIRD-PARTY.md)

### Installation choices and removal

On a fresh Windows profile, the interactive installer displays the [privacy policy](../PRIVACY.md) and two checkboxes. Turn off automatic updates or YouTube title lookups before the first launch. For a silent new install, `/S --offline-options` disables both. Automatic filter refresh and hover preloading are off by default. Existing settings and automatic upgrades skip the first-install page. Change these preferences later under Privacy and About Paper.

To uninstall, close Paper, then use Windows Settings → Apps → Installed apps, move the macOS application to the Trash or remove the Linux AppImage. Downloaded files remain. See [stored information and deletion](../PRIVACY.md#stored-information-and-deletion) for optional profile removal.

## Work avoided on the main thread

- The build prepares phishing and threat data alongside the network filters. A worker compiles refreshed and imported rules. Startup overlaps the Windows update check with local initialization. Paper streams installer bytes to a temporary file, checking the signed length and SHA-256 before handing the verified file to the installer helper.
- A restored window starts the selected page first. Background sites start when selected. Closing the last Settings tab frees its view. Idle auxiliary views for dialogs, notices and image decoding are released after 30 seconds. The Windows-specific mouse handling stays on Windows.
- Toolbar state sends bookmarks when they change. Settings refreshes library lists on changes and repopulates them on reload. The start page adds favorites in batches of 60 as the user scrolls. Address suggestions reuse normalized search terms and limit results while ranking.
- The desktop test opens the same local site in twelve temporary tabs. The scrolling check includes that automatic tile alongside 145 manual tiles. The separate library test starts with fresh automatic counts in its temporary profile.
- Paper groups frequent visit and favicon writes for up to 250 ms and schedules session snapshots at 300 ms intervals. Explicit library edits and normal shutdown flush pending changes. An abrupt process exit can lose the last unflushed batch.

## Reproduce the measurements

After `npm run filters:compile`, run `npx --no-install electron scripts/benchmark.cjs` five times in separate processes. For a comparison, copy the same script into the scripts directory of the baseline checkout and build its own filters first. Use the same machine and take the median of each field. The script uses Paper’s temporary smoke-test profile and a hidden window. [Benchmark](../scripts/benchmark.cjs)

The Windows development measurements below used the same workload on Beta 27 and the optimized build prepared for Beta 28. Times begin just before loading Paper’s main module. They exclude OS process creation and network update checks. The workload imports 2,000 bookmarks, provides 2,500 visits, warms suggestions once, runs five queries 20 times each, records 20 more visits and publishes 40 toolbar states. The last row includes all of that work through the renderer’s response to a script request.

| Metric | Beta 27 | Beta 28 workload |
| --- | ---: | ---: |
| Initial shell ready | 263 ms | 233 ms |
| 100 warm address suggestions | 260.1 ms | 19.8 ms |
| Main-thread time to record 20 visits | 37 ms | 1 ms |
| 40 toolbar publishes | 14 ms | 4.5 ms |
| Bookmark records in those messages | 80,000 | 2,000 |
| Elapsed through renderer response | 745 ms | 309 ms |

Visit timing measures the caller’s work. The queued disk write can finish later. Website response times, end-to-end update speed and long-running heap growth require separate measurements.

## Verification

Run `npm test` and `npm run test:smoke`. Set `PAPER_SMOKE_DESKTOP=1` for the desktop checks. On a headless Linux host with GTK, D-Bus and Xvfb, run `dbus-run-session -- xvfb-run -a env PAPER_SMOKE_DESKTOP=1 npm run test:smoke`. The native workflow runs the unit and desktop checks on each host before packaging.

Use `npm run test:regressions` to run [the browser regressions](../scripts/regression-smoke.cjs) on a desktop with a working system keyring. The runner launches one Electron process per case, isolates the profile in a temporary directory, and removes that directory after the process exits. Pass case numbers to repeat specific checks. For example, `npm run test:regressions -- 34 35 41` checks reopening, duplicating and restoring previews. The address parser cases run under `npm test`.

The desktop test restores 100 tabs, checks that one webpage is live initially, visits another restored tab and exercises repeated creation and closure of 12 tabs. It checks that closing the test window returns the live web contents count to baseline. It also checks history reload, a scrolling grid of 145 favorites, platform-specific update controls and a custom filter. The Windows and Ubuntu runs also passed the full interaction suite. A separate Ubuntu run launched the packaged AppImage with a temporary profile, verified a local HTTP request with the Global Privacy Control header and exited cleanly. [Desktop smoke test](../scripts/desktop-smoke.cjs)
