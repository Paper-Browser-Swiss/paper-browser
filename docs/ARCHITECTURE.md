# Architecture and privacy

## Browser shell

Paper 0.3.0-beta.6 uses Electron 45.7.0 and Chromium 156.0.8078.129. Electron supplies the renderer, compositor, JavaScript engine, network stack, storage, and operating-system integration. The browser interface uses local HTML, CSS, JavaScript, and a bundled font.

A single-tab drag moves the same `BrowserWindow` using the screen cursor and the original grab offset. When a maximized Windows window needs to restore its previous size during the drag, the main process calls Win32 `ShowWindow` with `SW_RESTORE` through Koffi. The page and tab stay attached to the window throughout the gesture. [Microsoft ShowWindow reference](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-showwindow)

During a drag across a window’s tab strip, the destination draws a marker at the insertion point. Dropping transfers the existing page view into that window. Paper only offers a drop between windows sharing the same Chromium session.

Paper’s palette controls its own interface. Website theme sets Chromium’s `prefers-color-scheme` preference separately, with Windows as the default. Changing it updates open pages that respond to the media query. [Electron native theme](https://www.electronjs.org/docs/latest/api/native-theme)

- `src/main.cjs` owns application startup, sessions, and routing for trusted IPC. `src/browser-window.cjs` owns each window’s tabs, navigation, shortcuts, and menus. A tab allocates a `WebContentsView` when first navigated. Only the active page view is attached to each window.
- `src/ui/` contains the toolbar, start page, and error screen. `src/preload.cjs` exposes a small IPC bridge. The main process verifies the sender, frame, and URL before accepting actions. A Content Security Policy and a dedicated session keep the interface local.
- `src/settings-pages.cjs` serves `paper://settings/` and its section URLs as a local HTML document in a separate in-memory session. It accepts a fixed list of routes and assets and applies a Content Security Policy. Only the active settings view’s main frame can invoke the settings bridge. Regular website sessions have no protocol handler for these pages. The address bar and tab show the current section, and the main process handles section Back and Forward within the settings tab. [Electron custom protocols and sessions](https://www.electronjs.org/docs/latest/api/protocol#using-protocol-with-a-custom-partition-or-session)
- Settings search indexes the labels of controls and sections available to the current profile. The renderer uses feature availability to hide dependent controls. Their saved values persist, and search can reveal an inactive control with its prerequisite. Temporary notifications use a local view positioned against the bottom-left of the window.
- The tab strip captures the pointer during a drag and springs neighboring tabs from their current positions. It commits the final order to the main process. Crossing the strip’s detach threshold transfers the existing view into a window under the desktop cursor while the drag is active. A detached private tab retains its in-memory session until the last window using that session closes. [Electron window positioning](https://www.electronjs.org/docs/latest/api/browser-window#winsetpositionx-y-animate) · [Electron screen coordinates](https://www.electronjs.org/docs/latest/api/screen#screengetcursorscreenpoint)
- The bookmark bar reports its animated height from the trusted renderer. The main process positions the page view to follow that edge. The bar and bookmark manager use the favicon already saved with the bookmark, with a globe for sites without one.
- Websites run with a Chromium sandbox, context isolation, site isolation, and no Node integration. A sandboxed preload handles password requests addressed to the active top-level frame. It exposes no API to site scripts. Paper accepts HTTP and HTTPS at the top level, starts typed hostnames over HTTPS, and rejects certificate failures.
- The regular browsing session saves cookies, site storage, and caches in the local Paper profile. `settings.json` stores settings and site exceptions. `session.json` stores the regular windows and tab URLs for session restore. **Clear browsing data** in Settings clears browser storage while retaining preferences.
- `src/certificate.cjs` reads Chromium's document security details through Electron's in-process debugging transport. It checks the active top-level frame, document loader, and origin before rendering certificate and protocol information. Chromium handles certificate validation. [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger) · [Chromium Network SecurityDetails](https://chromedevtools.github.io/devtools-protocol/tot/Network/#type-SecurityDetails).
- Paper-owned details and confirmations use a trusted local view layered inside the browser window. This applies to connection information, About Paper, password confirmations, and clearing data. The main process validates the dialog's frame and response before performing an action. Chromium's download flow uses the Windows save dialog.
- The active webpage can enter fullscreen after a user gesture. Paper grants Electron's HTML fullscreen request for that tab and expands the page over the toolbar. Chromium checks user activation and iframe permissions. Paper keeps automatic fullscreen denied. Esc exits fullscreen and restores the toolbar. [Electron session permissions](https://www.electronjs.org/docs/latest/api/session) · [Electron fullscreen handling](https://github.com/electron/electron/blob/v45.7.0/shell/browser/web_contents_permission_helper.cc#L240-L246).

## Site icons

Paper reads icon candidates from Chromium, accepts inline images and same-origin web URLs, and falls back to the site's `/favicon.ico`. Network icon requests omit credentials and refuse redirects. A separate sandboxed renderer decodes the bounded response in image mode and returns a static 32-pixel PNG. Tabs display that PNG, and visited favorites retain a copy for the start page. Icons that are unavailable use Paper's existing generic symbol or favorite initial. [Electron favicon event](https://www.electronjs.org/docs/latest/api/web-contents#event-page-favicon-updated) · [SVG image mode](https://developer.mozilla.org/en-US/docs/Web/SVG/Guides/SVG_as_an_image).
- Paper checks website permission requests against the current top-level HTTPS origin and asks before granting a new permission. Display capture also requires a user gesture and a selected source. Chromium handles download transfers and Windows save dialogs. Paper provides download history and controls.
- The packaged app disables Node-mode launch, debugging flags, and Node options via Electron fuses. It loads the application from an integrity-checked ASAR archive.

## Ad and tracker blocking

Brave Shields combines network filtering, cosmetic rules and site-specific scripts. Its standard mode focuses its network blocking on third-party requests to reduce site breakage. Paper uses the same broad approach with Ghostery's engine and bundled community filters. [Brave blocking policy](https://brave.com/privacy-updates/9-web-compat-blocking/) · [Brave scriptlets](https://brave.com/privacy-updates/32-custom-scriptlets/).

1. `npm run filters:compile` serializes EasyList, EasyPrivacy, and selected uBlock Origin rules and resources using Ghostery's engine. The installer includes the compiled engine data, the original snapshots, and the generated video preload.
2. Before Chromium sends a subrequest, Paper compares registrable domains using the Public Suffix List. It evaluates cross-site requests and also same-site requests on `youtube.com` and `youtube-nocookie.com`. Filter exceptions, resource types, and rule precedence apply. The shield counts cancellations and substitutions on the current page and resets on full navigation.
3. After the document is ready, Paper applies static ad-hiding styles matched to the page. At document start, a sandboxed preload applies selected upstream rules for ad fields on supported top-level HTTPS YouTube hosts. The preload asks the main process whether filtering is enabled for that navigation. It exposes no API to page scripts.
4. The shield can pause network, cosmetic, and player filtering for a site's registrable domain. Paper stores the exception locally and reloads the page.

Use `npm run filters:refresh` to fetch upstream lists and regenerate their SHA-256 manifest. The Ghostery mirror revision is pinned in `src/filter-sources.cjs`. When updating it, review the changes to lists and player resources, run the tests, and rebuild. Installed copies use the bundled snapshots and can refresh selected lists from Settings.

## Network and release behavior

Paper adds the `Sec-GPC: 1` privacy preference header to web requests. It has no app telemetry, account service, remote suggestions, or remote start page. Pages contact the site and any third parties allowed by the filter. Paper sends a search to the selected engine after submission. The default is Google.

YouTube ad delivery changes independently of Paper releases, so video ad coverage can vary. Paper can check for a signed update on GitHub Releases, with the current Windows installer available for manual installation. See the [release guide](PAPER-0.2.md) for the feed and signing process.

## Search history and favorites

Paper stores submitted search terms, visited websites, and bookmark URLs and titles in `library.json` in the local Windows profile. It remembers up to 300 distinct queries, 300 recently visited origins, and 2,500 page visits. Private windows skip these records. Clearing history erases the queries, origin records, and page visits while preserving favorites.

The main process ranks matches by title, URL, or query. Both inputs show up to six local matches and prefer a matching website for inline completion. A saved exact YouTube search can also suggest `youtube.com`. The renderer sets the input selection to the suffix so typing replaces it, following the Chromium omnibox interaction. A trusted view displays the dropdown over the page and keeps keyboard navigation in the input. [Chromium omnibox](https://chromium.googlesource.com/chromium/src/%2B/4e4cb2d/chrome/browser/ui/views/omnibox/omnibox_view_views.cc) · [Electron view stacking](https://www.electronjs.org/docs/latest/api/view#viewaddchildviewview-index).

Clicking the empty address bar, pressing Ctrl+L into an empty bar, or pressing Down while it is empty requests up to six suggestions from the local library. These combine recent searches, recently visited site origins, and favorites. The address stays blank until the user types or accepts a row. An empty library keeps the popup closed, including in private windows, which use their own empty library.

Paper focuses the address field when a window opens to a blank tab. The text the user typed stays in the field when a suggestion closes or focus moves away. While the address is being edited, page-driven URL updates leave the draft in place. Tab or panel changes and explicit browser navigation reset the address draft. When Enter arrives before the renderer displays a completion, the main process can accept the corresponding suggestion using the field, query, and edit number. Otherwise it can submit the text the user entered.

The address bar star saves or removes from the same local bookmark library used by the start page, bookmarks bar, and `paper://settings/bookmarks`. The toolbar menus use a trusted in-window view. They pass display data and action indexes to that view. Main-process callbacks stay bound to the current menu and session.

## Chrome Web Store

The Extensions panel opens the official store in a tab. An isolated preload adds **Add to Paper** to the exact HTTPS store listing. The main process checks that it matches the active top-level page before downloading the package from Google using a bounded HTTPS request. It verifies the CRX3 developer signature, the matching extension ID, and Chrome Web Store publisher signature against Chromium’s production key hash before opening the archive. Archive extraction limits file counts and total size and accepts regular files and directories inside a dedicated profile directory. The manifest’s developer key preserves the store ID when Electron loads the unpacked extension. [Chromium CRX3 format](https://chromium.googlesource.com/chromium/src/+/main/components/crx_file/crx3.proto) · [Chromium signature verifier](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/crx_file/crx_verifier.cc)

Paper shows the signed manifest’s requested access before it loads the extension. Installed paths persist in the normal profile and load at startup with file access disabled. Removing a store extension deletes its managed files. The Extensions panel also accepts an existing unpacked directory. Store extensions can be refreshed manually by removing and reinstalling them. Available APIs come from Electron. [Electron extension support](https://www.electronjs.org/docs/latest/api/extensions)

The toolbar shows Extensions when the regular profile has a loaded extension. Selecting an extension opens its manifest-declared popup or options page. The Extensions settings list also exposes the applicable Open and Options controls. A dedicated sandboxed view in the extension’s own browsing session displays the page inside the existing window. Paper binds its privileged navigation allowance to that specific view and extension ID. Press Escape or click the backdrop to dismiss it. Extension APIs and background features are subject to Electron’s support. [Extension actions](https://developer.chrome.com/docs/extensions/reference/api/action)

## Password storage and autofill

Paper stores usernames, exact HTTPS origins, and passwords in `passwords.bin` in its Windows user profile. Electron's asynchronous `safeStorage` encrypts the vault with keys protected by Windows DPAPI. A serialized read-and-write queue and atomic replacement protect concurrent saves. If encryption is unavailable or the vault is unreadable, password operations fail. DPAPI protects the vault from other Windows users. A process running as the same Windows user can potentially decrypt a copied vault. [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) · [Windows DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata).

The menu binds each action to the active top-level frame, full address, and navigation. Account lookup matches scheme, host, and port. The isolated preload checks the address again and limits capture and fill to visible fields in a same-origin POST form. It checks submit-control overrides and skips new-password fields. Site JavaScript can read a password after the user fills it. Paper never invokes form submission. Settings displays site and account names and supports removal.

Autofill stores one encrypted profile in the local `autofill.bin` vault. The Settings form groups personal information, contact details, address, and payment card fields. Saving replaces the fields entered and preserves the existing values for blank fields. **Remove saved profile** clears all groups. Birthday values are stored as ISO calendar dates and fill either a full-date field or separate day, month, and year controls when the site declares supported HTML autocomplete tokens. The same form and origin checks apply, and the site can read the values after the user confirms. [HTML autocomplete tokens](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/autocomplete)

## Verification

`npm test` checks address handling, site comparisons, filter exceptions, the snapshot manifest, and representative tracker and ad requests. `npm run test:smoke` opens Paper with an isolated profile and loopback HTTP fixtures. It checks navigation, redirects, history, downloads, tab controls, guest isolation, the permission policy, the GPC header, and both themes. The test checks that blocked ad and tracker requests never arrive at the server, that both arrive after enabling a site exception, and that removing the exception restores blocking.

The smoke test checks Settings, saving the search provider, the HTTP connection indicator, and closing the last tab. Set `PAPER_SMOKE_HTTPS_URL` to a reachable trusted HTTPS page, such as `https://example.com/`, to test certificate details as well.

The smoke test checks a same-origin fixture icon in the tab strip and on a saved favorite. Set `PAPER_SMOKE_EXPECT_FAVICON=1` alongside a live HTTPS fixture to test its icon too. Certificate information and About Paper are checked inside the existing browser window.

Set `PAPER_SMOKE_PASSWORDS=1` to run the password checks with synthetic logins. This extension uses OpenSSL from Git for Windows or the executable on PATH to generate a loopback certificate. Its exact fingerprint is trusted only in the isolated test session. Tests cover confirmation, encryption, explicit fill, origin and port isolation, unsafe forms, and removal.

Library smoke checks use an isolated profile and intercept synthetic searches before they leave the app. They exercise favorites, query history, empty address suggestions, inline selection, typing over the suffix, accepting a completion, keyboard and mouse selection, and clearing history. Appearance smoke checks verify that the bundled font loads in the browser interface, suggestions, and dialogs. Set `PAPER_SMOKE_LIBRARY_PREVIEW=1` to briefly show the isolated start page and suggestion panel for visual inspection.

Set `PAPER_SMOKE_WEB_STORE_ID` to a public extension ID to exercise the live Chrome Web Store listing, signed package download, permission prompt, installation, toolbar popup when present, and removal in an isolated profile.

Set `PAPER_SMOKE_TAB_MOTION=1` to run the visible drag fixture. It checks reordering while held, spring settling, and detaching a live page before release.

The smoke suite checks entering video fullscreen and restoring the toolbar with Esc. Set `PAPER_SMOKE_VIDEO_FIXTURE=1` to check the video preload and site exception with synthetic player data served over loopback HTTPS. Set `PAPER_SMOKE_YOUTUBE_URL` to a public YouTube watch URL to also try live playback and double-click fullscreen.
