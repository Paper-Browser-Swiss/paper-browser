# Architecture and privacy

## Browser shell

Paper 0.1.3 uses Electron 45.7.0 and Chromium 156.0.8078.129. Electron supplies the renderer, compositor, JavaScript engine, network stack, storage, and operating-system integration. The browser interface uses local HTML, CSS, and JavaScript.

- `src/main.cjs` owns the window, tab lifecycle, navigation, shortcuts, and menus. A tab allocates a `WebContentsView` when first navigated. Only the active page view is attached to the window.
- `src/ui/` contains the toolbar, start page, and error screen. `src/preload.cjs` exposes a small IPC bridge. The main process verifies the sender, frame, and URL before accepting actions. A Content Security Policy and a dedicated session keep the interface local.
- Websites run with a Chromium sandbox, context isolation, site isolation, and no Node integration or Paper preload. Paper accepts HTTP and HTTPS at the top level, starts typed hostnames over HTTPS, and rejects certificate failures.
- The browsing session saves cookies, site storage, and caches in the local Paper profile. `settings.json` stores the search provider and site exceptions. Tabs and per-tab back/forward history start fresh on each launch. **Clear browsing data** in Settings clears browser storage while retaining preferences.
- `src/certificate.cjs` reads Chromium's document security details through Electron's in-process debugging transport. It checks the active top-level frame, document loader, and origin before rendering certificate and protocol information. Chromium handles certificate validation. [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger) · [Chromium Network SecurityDetails](https://chromedevtools.github.io/devtools-protocol/tot/Network/#type-SecurityDetails).
- Paper denies website permissions such as location, notifications, camera, microphone, and display capture. Links that request a new tab can open in a separate tab. Other popup windows are denied. Chromium handles downloads through its native save flow.
- The packaged app disables Node-mode launch, debugging flags, and Node options via Electron fuses. It loads the application from an integrity-checked ASAR archive.

## Ad and tracker blocking

Brave Shields integrates a native Rust filter engine and uses community lists alongside its own rules. Its standard setting focuses on third-party requests to reduce site breakage. Paper follows that default policy at the Electron session layer. [Brave blocking policy](https://brave.com/privacy-updates/9-web-compat-blocking/) · [Brave native engine](https://brave.com/privacy-updates/36-adblock-memory-reduction/).

1. `npm run filters:compile` serializes the network rules from the EasyList and EasyPrivacy snapshots. The installer includes the compiled file and original snapshots.
2. Before Chromium sends a request, Paper finds its top-level site and compares registrable domains using the Public Suffix List, including private suffixes. It applies Ghostery network matching to cross-site subrequests, with filter exceptions, domain and resource-type constraints, and rule precedence.
3. Paper cancels matching requests locally. The shield counts cancellations on the current page and resets on a full navigation. Requests attributed only to a background origin can be filtered without adding to a tab's count.
4. The shield can pause filtering for a top-level site's registrable domain. Paper writes the exception to the local profile and reloads the page.

Use `npm run filters:refresh` to fetch the upstream lists and regenerate their SHA-256 manifest. Check in the updated snapshots, run the tests, and rebuild. Installed copies use the bundled snapshots.

## Network and release behavior

Paper adds the `Sec-GPC: 1` privacy preference header to web requests. It has no app telemetry, account service, remote suggestions, or remote start page. Pages contact the site and any third parties allowed by the filter. Searches send the query to the chosen engine. The default is Google.

Paper covers third-party network filtering. Cosmetic element hiding, scriptlet rules, blanket third-party cookie blocking, fingerprint randomization, a Safe Browsing feed, and automatic security and list updates are outside this version's scope. Websites can still observe the usual Chromium browser characteristics. Sites and resources allowed by the filter use Chromium's normal cookie rules. Updating Chromium or the shipped filter lists requires a new installer. The Windows installer is unsigned.

## Verification

`npm test` checks address handling, site comparisons, filter exceptions, the snapshot manifest, and representative tracker and ad requests. `npm run test:smoke` opens Paper with an isolated profile and loopback HTTP fixtures. It checks navigation, redirects, history, downloads, tab controls, guest isolation, the permission policy, the GPC header, and both themes. The test checks that blocked ad and tracker requests never arrive at the server, that both arrive after enabling a site exception, and that removing the exception restores blocking.

The smoke test checks Settings, saving the search provider, the HTTP connection indicator, and closing the last tab. Set `PAPER_SMOKE_HTTPS_URL` to a reachable trusted HTTPS page, such as `https://example.com/`, to test certificate details as well.
