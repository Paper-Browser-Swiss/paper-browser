# Paper Windows build record

## 0.4.5-beta.36 Compact icon

Built for Windows x64 on 12 December 2026. This release includes the changes tested in Betas 32 through 35.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.4.5-beta.36-x64.exe` |
| Bytes | 127,399,717 |
| SHA-256 | `c28cb0d7c22b1138c7b8a035f4b9e28e8172851180757fff75421e9190b6101e` |

The Compact plane replaces the original geometry in all ten logos, all ten tab icons and all seven Windows icon frames. At 16 and 24 pixels the sum of pixel alpha values increased by factors of 2.44 and 2.53 respectively. Windows returned the same blue and cyan icon from the browser executable, installer and updater at 16 and 32 pixels. The packaged browser launched with an isolated pink dark profile, displayed the blue Compact mark on the Windows taskbar and exited cleanly.

The unit tests, Windows and Linux interaction and desktop suites, theme screenshots and icon checks passed. The Windows build contains the tested icons. The update manifest signature, byte count and installer digest verified against the Beta 31 update path.

## 0.4.4-beta.35 Tab closing and About Paper

Built for Windows x64 on 12 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.4.4-beta.35-x64.exe` |
| Bytes | 127,542,812 |
| SHA-256 | `f69e6727db9db36b13dfec61b5f6e3220fee65f20120509f136d08b59c2a3363` |

- Beta 32 documents the per-task patch and beta increments.
- Beta 33 keeps earlier tabs anchored as the remaining tabs slide in from the right. Before the fix, closing the second of three tabs scrolled the strip by 200 pixels. After the fix, the first tab held its position while the third moved from 400 to 200 pixels. Tests also covered repeated closes, middle-clicks, narrow windows and reduced motion.
- Beta 34 adds the open-source project description and a link to the public GitHub repository.
- Beta 35 routes the About Paper menu item to `paper://settings/about`. It reuses the Settings tab, clears any active search and shows the Chromium and Electron versions alongside the Paper version. Regular and private windows both opened the project in a new tab and returned to About when that tab closed.

All 29 Windows unit tests passed. The Windows and Linux interaction and desktop suites passed, including the three-tab regression test. The packaged Windows files matched the tested sources. Paper's Beta 31 update verifier accepted the signed manifest, and the installer size and SHA-256 matched.

## 0.4.0-beta.31 Sign-in windows, tab previews and address selection

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.4.0-beta.31-x64.exe` |
| Bytes | 127,542,977 |
| SHA-256 | `b9b15dacecc5f9a60f6726f11e2eabe877405024fd9972104d4393aadc5222b0` |

- Beta 29 clears the address selection when a webpage or Settings takes focus. The interaction test checks the full URL, an edited draft and an inline completion.
- Beta 30 keeps a tab preview visible while the pointer passes over the close or audio button or rests on an adjacent tab. The regression test reproduced the disappearing card before the fix.
- Beta 31 opens a separate native window for sign-in requests. On GeoGuessr, clicking the embedded Google button opened a 590 × 830 window at accounts.google.com with the email or phone field. Testing stopped before entering account details. Local tests verified a cross-origin callback, popup self-close, the per-site overrides and private-session isolation with cleanup on opener close.

All 29 unit tests passed on Windows. The Windows and Linux interaction suites passed. The packaged Windows browser loaded a local page and exited cleanly. The update signature, installer size and digest verified against the Beta 28 update path.

## 0.4.0-beta.28 Desktop builds and performance

Built for Windows x64 on 11 December 2026. The same source targets macOS on Apple silicon and Intel, and Linux x64. [Desktop builds and performance measurements](DESKTOP.md)

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.4.0-beta.28-x64.exe` |
| Bytes | 127,542,193 |
| SHA-256 | `fb056b17576b7696459bb7aa4839052fc3b16e26dc7633cac757ce3d6f5bc9ff` |

Restored windows load their selected page first. Paper reuses local search data, sends bookmark changes only when needed and renders large collections in batches. Protection data is prepared at build time. Windows update downloads stream to disk while Paper checks the size and digest.

All 29 unit tests, the Windows interaction suite and the desktop checks passed. Restoring 100 tabs created one live webpage. After 12 tab open and close cycles and window cleanup, the view count returned to baseline. The packaged filter worker loaded its rules and compiled a custom rule. The updater accepted the signed Beta 28 manifest from Beta 27 and verified the Windows installer size and SHA-256.

Each requested change gets its own version bump and commit. [Project rules](../AGENTS.md)

## 0.3.0-beta.27 Toolbar popup backgrounds

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.27-x64.exe` |
| Bytes | 127,382,186 |
| SHA-256 | `5d97abdccb47e194dfe289e94d47284d97f8a1c458c4dd396f4238bf28cfdef2` |

Opening a toolbar popup now changes the button background alone. The expanded button uses a light or dark shade from the current palette. Windows contrast themes use a blend of the system button foreground and background. Keyboard focus keeps its own outline.

All 26 unit tests and the Chromium smoke suite passed. Tests opened Site Controls, Extensions, and the Paper menu from the packaged interface in all ten palettes and with Windows forced colors emulated. They checked the original icon colors, distinct hover and open fills, the hand cursor, and second-click dismissal. Tab and Enter verified keyboard focus and activation. The installer digest and the update manifest’s Ed25519 signature matched.

## 0.3.0-beta.26 Tab details and toolbar feedback

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.26-x64.exe` |
| Bytes | 127,382,471 |
| SHA-256 | `6439980df8dab8d161f07c6b9e77d6348be9101e60b3050b745dc681afc35af4` |

Toolbar buttons retain an accent fill, inset edge, and hand cursor while their popup is expanded. A Windows mouse test compared screenshots before and after opening Site Controls and Options, moved into each popup, and clicked the original button to close it. Windows reported the hand cursor with the pointer held still. The same test middle-clicked a saved bookmark and closed a background tab while its neighbor moved underneath the pointer.

The Chromium checks exercised middle-clicks in all three bookmark surfaces, a background tab title longer than 256 characters, live RAM measurements, and focus and dismissal for the hover card. New Tab stayed at 100% with a legacy zoom preference, Ctrl+wheel, keyboard zoom, and the Page menu. Websites and Settings retained their adjustable zoom.

All 26 unit tests and the Chromium smoke suite passed. The extended run also covered password suggestions and native Windows tab detaching and rejoining. The update manifest’s Ed25519 signature and installer digest were verified. The installed app archive matched the build, and the regular window reopened with its tabs and selection restored.

## 0.3.0-beta.25 Visible page zoom

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.25-x64.exe` |
| Bytes | 127,380,011 |
| SHA-256 | `30f0d2e1341fb5ab30500ce6b4917acdf0d195ac38a64e131021fa7dac75907a` |

Beta 24 accepted the wheel gesture and saved the new percentage. Its manual zoom mode left webpage and Settings content at the default size. Earlier wheel tests checked the reported level and the toolbar indicator. Beta 25 uses isolated Chromium zoom for both views.

A Windows test sent Ctrl+wheel to a packaged Paper window and measured a 200-pixel strip on the screen. At 110% and 90% the strip stayed 200 pixels wide in Beta 24. In Beta 25 it measured 220 and 180 pixels respectively. Ctrl+0 restored 200 pixels, and ordinary scrolling moved the page at the same zoom. The Chromium regression suite checks painted pixels on a webpage and the Settings layout viewport.

The tab strip and navigation toolbar now suppress text selection on their controls. The address field keeps its editable selection.

## 0.3.0-beta.24 Zoom across Paper pages

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.24-x64.exe` |
| Bytes | 127,379,863 |
| SHA-256 | `bbdafc2adae5cf08659975674a4b0f40b05a76f7c097b33e3bc90327e87120a0` |

Native Windows input in the packaged app verified both directions over New Tab, Settings, the live YouTube page, the address bar, and the open zoom panel. Chromium smoke checks also exercised address suggestions, embedded frames, keyboard shortcuts, and the zoom icon disappearing at 100%. Zoom preferences remain independent across websites and Paper’s internal pages. The packaged files and signed update manifest match the tested build.

## 0.3.0-beta.23 Ctrl+wheel on Windows

Built for Windows x64 and installed on the development PC on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.23-x64.exe` |
| Bytes | 127,379,771 |
| SHA-256 | `40947f489b2b75dbe515332dc5539721f25a60d2e3a212f2f3887026c09d8fb0` |

All 26 unit tests and the Chromium smoke suite passed, including the password checks. Beta 22 skipped isolated partial wheel ticks and ignored Ctrl+wheel over the address bar. The installed Beta 23 build was tested on both monitors with full, half, and quarter Windows wheel ticks in both directions over a webpage and the address bar. Returning to 100% hid the zoom icon in every case. The installed archive and signed update manifest match the verified build.

## 0.3.0-beta.22 Page zoom

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.22-x64.exe` |
| Bytes | 127,379,932 |
| SHA-256 | `abcf32cc358521357a27509bbb71f2b111b51bb94235a3a42749c37a875cc6a6` |

All 26 unit tests and the Chromium smoke suite passed, including the password checks. Native Windows input verified Ctrl+wheel in both directions at the desktop’s display scale and over a cross-site frame. The address-bar icon and zoom panel were inspected in blue, dark blue, and dark pink. The packaged files match the tested source, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.21 Site controls icon

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.21-x64.exe` |
| Bytes | 127,378,165 |
| SHA-256 | `a3c0e1cdff334bea52840897e0b20e68dcce82baffef65a3b4207155ce2ff361` |

All 26 unit tests and the Chromium smoke suite passed at the default scale. The Lucide toolbar icon was visually checked in light and dark at 100% and 125% scaling. The package contains the upstream SVG and license, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.20 Site controls and passwords

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.20-x64.exe` |
| Bytes | 127,376,909 |
| SHA-256 | `a17cf161c23c33abd6a7a83752f40cd33addb0d2c6e87a632ff493ae19a2cbd1` |

All 26 unit tests and the Chromium smoke suite passed. Browser checks verified Reload placement, the exact site settings link, default and allowed pop-up behavior, permission persistence and reset, and HTTPS certificate details in the dropdown. Synthetic password checks verified manual add, saved camera, microphone, and notification decisions, and successful and rejected JavaScript sign-ins modeled on Lumen's live login flow. The packaged files match the tested source, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.19 Tab handoff and address suggestions

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.19-x64.exe` |
| Bytes | 127,374,446 |
| SHA-256 | `83bd2b03a4f472bc3aa6bf5171285d41a44af76f841d799da54b7b3592af07af` |

All 25 unit tests and the Chromium smoke suite passed. Windows mouse input verified that the floating window stays at the join point until it hides, and Chromium checked the arriving tab's first position. Browser checks verified dynamic search prompts, full-width address suggestions, individual dismissal with the X, and dismissal before an outside mouse press reaches the webpage. The packaged files match the tested source, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.18 Tab strip motion

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.18-x64.exe` |
| Bytes | 127,372,698 |
| SHA-256 | `65d855a64a06b72ecbbfe5a61d3ac41e5587d9f6a4500ccc6b94555f1d267112` |

All 25 unit tests and the Chromium smoke suite passed. Browser checks covered the 55% swap in both directions, DOM order during the drag preview, the new-tab button returning after settling, and continuous edge scrolling. Native Windows pointer checks covered whole-window movement and tearing out and rejoining a live tab. The packaged files match the tested source, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.17 Detached tab movement and reordering

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.17-x64.exe` |
| Bytes | 127,372,669 |
| SHA-256 | `a14d1ef955e209293511078230f3fe7bb1a018d63fc2f3177f346bc7f4fad59b` |

All 25 unit tests and the Chromium smoke suite passed. Real Windows mouse input verified native movement after a tab tears out and reinsertion while the button is still held. Chromium checked the 70% reorder threshold in both directions and that the new-tab button hides during the drag and returns on release. The packaged files match the tested source, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.16 Tab dragging

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.16-x64.exe` |
| Bytes | 127,372,015 |
| SHA-256 | `eeb030d960eb1f0cb6784e29c4c7bcff519e401a33dfb6e62a5b69468d06ea94` |

All 25 unit tests and the Chromium smoke suite passed. A Windows mouse check verified that grabbing the only tab uses native window movement and that hovering over another Paper window joins the tab before release. Chromium also verified dragging up to the caption buttons, restoring a maximized window under the pointer, and pulling a held tab out and joining it again without reloading its page. The packaged files match the tested source, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.15 Settings and Developer Tools

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.15-x64.exe` |
| Bytes | 127,370,706 |
| SHA-256 | `2526e3a2ed7dc85818296b4dd5f68d1b693f27a6461aff7f712cd25e74576f55` |

All 25 unit tests and the Chromium smoke suite passed. Browser checks covered direct dropdown hover, text-input rows, keyboard focus, and dark Developer Tools docked on the right through both the shortcut and Inspect. The packaged files match the tested source, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.14 Developer Tools and browser menus

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.14-x64.exe` |
| Bytes | 127,369,416 |
| SHA-256 | `e72e61828564d90af4fbf25ca11c33bf59e6b04d2f58434c937244d1882b0574` |

All 25 unit tests and the Chromium smoke suite passed. Browser checks covered docked Developer Tools, Inspect, webpage context actions, the main menu dividers, and Exit. The packaged files matched the tested source, and the signed update manifest matched the installer.

## 0.3.0-beta.13 Protection and start page

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.13-x64.exe` |
| Bytes | 127,368,088 |
| SHA-256 | `4d081bd0eb8e0d32b7834140bcb95f74a4fb1cda92115ee555c6b2204f7f9dfa` |

All 25 unit tests and the Chromium smoke suite passed. Browser checks verified the in-window shield switch, the saved blocked-request total and its display setting, private-window exclusion, start-page search suggestions, and Settings hover, keyboard focus, and busy cursors. The 19 changed runtime files matched the packaged app, and the Ed25519 update manifest matched the installer.

## 0.3.0-beta.12 Windows browsing shortcuts

Built for Windows x64 on 11 December 2026.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.12-x64.exe` |
| Bytes | 127,366,775 |
| SHA-256 | `370ef1e36af2018cda93250f7ca1118d96141ad7303cdfab50b03bba4739de8e` |

All 25 unit tests and the Chromium smoke suite passed. The browser checks confirmed cache-bypass request headers, tab duplication and movement, the MHTML save, read-only HTML source, and hiding an address suggestion while retaining its bookmark. A native Windows Ctrl+wheel check zoomed from 100% to 110% and back to 100%. The packaged app contains the tested changes, and the Ed25519 update manifest matches the installer.

## 0.3.0-beta.11 visible Windows updater

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.11-x64.exe` |
| Bytes | 127,365,252 |
| SHA-256 | `4f42a92aae13913014f1af5e6239f33fa9ecf63988001d250d2c4c08b6860767` |

All 25 unit tests and the Chromium smoke suite passed. The updater tests covered byte progress, signature and size checks, a corrupt download, and a failed handoff. A native Windows fixture verified the visible download and install stages, digest validation, an installer process handoff, and waiting for the reopened window. An actual Beta 10 to Beta 11 install showed the installer-stage window and closed it after Paper reopened. The installed executable, archive, and native module matched the build. All three tabs and the active tab were restored, and the vault checksums and session restore preference matched their values before installing.

## 0.3.0-beta.10 start page wallpapers and independent theme modes

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.10-x64.exe` |
| Bytes | 127,280,457 |
| SHA-256 | `aea9a370adc73df7c74346d9ca09a6daf937d2d991650d919bfd488847a98720` |

All 25 unit tests and the Chromium smoke suite passed. The tests checked all ten mode and color combinations, their wordmark and favicon assets, migration of older themes, and the independent website theme preference. Wallpaper tests exercised file selection, preview and rendering, invalid-image handling, loading the saved copy after removing the original, isolation from browsing sessions, and reset. The Appearance layout and start page were inspected in Windows with a local JPEG, including the minimum window size. The installed executable, archive, and native module matched the build. Paper reopened all three tabs, including the blank tab, with the previously active tab selected. The session restore preference and encrypted vaults were preserved.

## 0.3.0-beta.9 paper-plane branding and extension pins

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.9-x64.exe` |
| Bytes | 127,184,196 |
| SHA-256 | `3742ce63fd8e86b7472db5336f42c091abb3d2a1304bbad04489272109d2b7f9` |

All 25 unit tests and the Chromium smoke suite passed. Chromium checked the start-page wordmark and Paper tab favicons in all six themes and retained the website favicon on a normal tab. The extension fixtures verified declared action artwork, the name-initial fallback, pinning and unpinning in the open menu, pinning from Settings, and direct popup access through the pinned button. A signed Chrome Web Store extension was installed, pinned with its icon, opened, and removed. uBlock Origin Lite’s background worker reported an unavailable Electron commands API.

Windows screenshots were used to check the logo at start-page and tab sizes and the outlined and filled pins in the menu. The icon extracted from the installed executable showed the approved blue plane. The installed executable, archive, and native module matched the build. Paper launched with the existing theme, pin preferences, and vaults preserved.

## 0.3.0-beta.8 password management, tab shortcuts, and notifications

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.8-x64.exe` |
| Bytes | 127,085,484 |
| SHA-256 | `b810a3c46917cb3430d9ad367767cb91b55d70e07feb52673b6e47129e9f94b5` |

All 25 unit tests and the Chromium smoke suite passed. A synthetic HTTPS sign-in verified that the suggestion moves with a focused email field as its container scrolls, hides when clipped, and fills after the field returns. Passwords Settings tests verified filtering, masking, revealing, cancellation, editing the same record, duplicate-account handling, and removal. The suite checked numeric and directional tab shortcuts, including switching from a web page, as well as notice placement, sizing, and dismissal. The password list, editor, and dark and pink notices were inspected in the Windows app. The installed executable, archive, and native module matched the build. Paper reopened the existing tab and the password and Autofill vault checksums matched their pre-install values.

## 0.3.0-beta.7 login saving, Autofill editing, and browser controls

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.7-x64.exe` |
| Bytes | 127,081,890 |
| SHA-256 | `3557447d15e7b3a6116bb728b63ba336f261e35490a4c25f1621568007c890fb` |

All 25 unit tests and the Chromium smoke suite with the password and Chrome Web Store checks passed. The smoke tests covered repeat address-bar focus, local favicons in history, extension icons and persisted pins, a failed sign-in, a successful POST with a redirect, and a JavaScript sign-in. They verified editing and masking in the normal save prompt and the credential-free notification in automatic mode. Autofill tests reopened and edited the encrypted profile, cleared one field independently, and verified that the detached Settings view cleared its inputs. The installed files matched the build, Paper reopened both tabs, and the existing Autofill vault matched its pre-install checksum.

## 0.3.0-beta.6 extension controls and the Stencil P

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.6-x64.exe` |
| Bytes | 127,077,826 |
| SHA-256 | `eb3152d617a31efef64a5bfe673f93b94e0d281a8285b670a0352f3cb7b1f0a9` |

All 25 unit tests and the Chromium smoke suite passed. A test extension opened from the toolbar, communicated with its module background worker, and opened its options from Settings. The test dismissed the views with Escape and a backdrop click. A signed Chrome Web Store extension was installed, opened from the toolbar, and removed in an isolated profile. uBlock Origin Lite's background worker reported a missing Electron commands API. The start-page and Settings marks changed across all six themes, and a Windows check confirmed the open window received a new icon when the theme changed. The installed executable, archive, and native module matched the build.

## 0.3.0-beta.5 Autofill settings

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.5-x64.exe` |
| Bytes | 127,115,587 |
| SHA-256 | `7da0f7a5b01e96ddb09ed59412fa29c9947bba261b3dd73f8c343f667f2f6ab8` |

All 25 unit tests and the Chromium smoke suite with `PAPER_SMOKE_PASSWORDS=1` passed. The browser test saved a date of birth in Autofill, preserved an existing address and an invalid draft, checked the encrypted local vault, and filled the new fields in a loopback HTTPS form after confirmation. It also checked that the form stayed unsubmitted, the hidden field stayed empty, and Settings could remove the profile. The layout was inspected in Light and at the minimum window width in Dark. The installed files matched the build, and Paper reopened the previous tab.

## 0.3.0-beta.4 notifications and icon alignment

Built on 11 December 2026 as a per-user Windows x64 beta.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.4-x64.exe` |
| Bytes | 127,113,398 |
| SHA-256 | `02009885f663ea9f1c9299e2e37914515afcb5514ca49cc7fed9ea076cd35dc6` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 24 unit tests and the Chromium smoke suite passed. Window captures at 100% and 125% scaling covered the notice in all six themes and the icon states in the tab strip, toolbar, find bar, bookmarks, start page, error page, menus, suggestions, and Settings. The notice check confirmed bottom-left placement, retained focus, wrapping and resizing, and dismissal. The bookmark smoke check waits for the rendered order before reading the saved file to keep the test from locking it during the Windows rename. Paper's updater verifies the signed manifest and installer digest. The installer has no Windows Authenticode signature.

## 0.3.0-beta.3 bookmark bar spacing and reordering

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.3-x64.exe` |
| Bytes | 127,112,694 |
| SHA-256 | `53150173557fc3327af1b8ec9d5c68f601cb8f29c454979e6dc5076843d191a4` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 24 unit tests and the standard Chromium smoke suite passed. Chromium measured consistent bookmark heights, spacing, and icon insets and confirmed that long labels truncate. The browser test checked the insertion marker while dragging, confirmed that releasing the bookmark saves its new order without opening it, and moved it back with the keyboard shortcut. A separate Windows pointer test moved a bookmark between its neighbors and verified the saved order. The signed update manifest matched the installer. The installed files matched the build, and Paper reopened Settings.

## 0.3.0-beta.2 in-window popup dismissal

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.2-x64.exe` |
| Bytes | 127,111,679 |
| SHA-256 | `cb9a900dcb8763363f29efe6fb8c172a6f838ce63cdcfab2a74c03163ffc4442` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 24 unit tests and the standard Chromium smoke suite passed. The bookmark test opened **Edit** from the context menu and confirmed that clicking the tab strip or pressing Escape discarded unsaved changes. The explicit Save action still saved the edited bookmark. The optional tab-reinsertion smoke check timed out on both this build and the previous beta. The signed manifest matched the installer, and the installed executable, app archive, and Win32 binding matched the build.

## 0.3.0-beta.1 first public beta

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.3.0-beta.1-x64.exe` |
| Bytes | 127,111,350 |
| SHA-256 | `b7590a7f8bafc55e5bb1c9d00e61889475a03ed17caa6db8347a9f02a837a5c6` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 24 unit tests and the Chromium smoke suite passed. The browser checks covered reinserting a live tab, bookmark properties, duplication, deletion, and website appearance changes while a page was open. A real click on a Chrome Web Store listing opened the permission prompt. The signed package for uBlock Origin Lite installed and could be removed. Electron reported a background-worker error with that extension, so the test establishes the install flow. The signed update metadata matched the installer. The installed executable, app archive, and Win32 binding matched the build, and Paper reopened the tab that was open at restart.

## 0.2.11 drag a single-tab window

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.11-x64.exe` |
| Bytes | 127,108,271 |
| SHA-256 | `a7d7a69a6adc7f00afd0017d61860312a79bd4c7cf5456e278b90189a0e1f111` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 23 unit tests and the Chromium smoke suite passed with tab-motion checks enabled. Tests covered the drag threshold, tracking while held, releasing, and keeping the same live page in the window. A Windows pointer test verified the gesture in normal and maximized windows. The multi-tab checks verified spring settling and live detachment before mouse-up. The signed update manifest matched the installer. The installed executable, app archive, and native binding matched the build, and Paper reopened the tab that was open at restart.

## 0.2.10 keyboard focus in Settings

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.10-x64.exe` |
| Bytes | 126,631,745 |
| SHA-256 | `e5aaecd1201af1490c973888ed40994c83b0cdb36c43ed577a3ca390cdad0256` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 23 unit tests and the Chromium smoke suite passed. A mouse click left the search field and search engine select without a focus ring. Tab and Shift+Tab showed the ring when moving between the search field, select, and startup toggle. The installed executable and app archive matched the build. Paper reopened all three tabs in their original order, with automatic session restore still off.

## 0.2.9 Settings search and bottom-left notifications

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.9-x64.exe` |
| Bytes | 126,631,669 |
| SHA-256 | `1cbb8cbdc658c41b9a90f98fa604fdc37b41e8865800204da7e63848d7357764` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 23 unit tests and the Chromium smoke suite passed. Checks covered finding hidden settings from another section, showing prerequisites, saving inactive values, changing providers, and respecting private-window access. Notifications appeared at the bottom left in the browser and in Settings and could be dismissed. The signed manifest and installed binaries matched the build. The restart reopened all three tabs, including the Settings page.

## 0.2.8 addressable Settings and public repository

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.8-x64.exe` |
| Bytes | 126,629,074 |
| SHA-256 | `3ab4c81f4f02e6bcf34ac9fd4ed24f5247e895f57dee8df415523438d3896168` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 22 unit tests and the Chromium smoke suite passed. The tests opened an internal Settings URL directly, navigated sections back and forward, checked the minimum window width, and confirmed that the protocol is unavailable to website sessions. Private windows exposed General while withholding the regular bookmark library. Password management, bookmarks, local extension management, and all six themes passed their existing checks in the new workspace. The Windows Settings layout was also inspected on screen. The signed update manifest and installed binaries matched the build. The source and update feed use [Paper-Browser-Swiss/paper-browser](https://github.com/Paper-Browser-Swiss/paper-browser).

## 0.2.7 tab dragging and bookmark motion

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.7-x64.exe` |
| Bytes | 126,625,073 |
| SHA-256 | `43687a3ba473df1764385961526e3a2a1778dd49965d0d10e8944a6a66b45bc2` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 21 unit tests and the Chromium smoke suite passed. The browser checks verified the menu text inset, intermediate bookmark slide frames, favicons in both bookmark views, and live page transfer before mouse-up. A Windows desktop pointer check confirmed that the detached window followed the held pointer and stopped when released. The signed update manifest matched the installer, and the installed executable and app archive matched the build.

## 0.2.6 startup autocomplete, bookmarks, and the Chrome Web Store

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.6-x64.exe` |
| Bytes | 126,622,199 |
| SHA-256 | `edf989922fc19302f23db0fc3faca54aaee5956353fca965b0b886eb434df476` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 21 unit tests and the Chromium smoke suite passed. Checks confirmed startup address focus, immediate Enter on a remembered YouTube prefix, bookmark creation from the address bar, bookmarks bar toggling, and menus within the window. The live Store test verified the official signed uBlock Origin Lite package, showed its requested access, installed it into the isolated profile, and removed the extension and its files. Reused package bytes with the wrong ID or altered archive contents were rejected. Electron emitted background-script fetch warnings for the test extension, so this check establishes the installation flow. The installed executable and app archive matched the build, and Paper reopened.

## 0.2.5 address bar spacing

Built and installed on 11 December 2026 as a per-user Windows x64 update.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.5-x64.exe` |
| Bytes | 126,599,058 |
| SHA-256 | `d429c7e1e4affb2bb4f3e727166527b9bae878f26759ca6563cf0550c4989f50` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 20 unit tests and the Chromium smoke suite passed. Chromium measured equal insets around the connection control on its left, top, and bottom, and confirmed that the adjacent Reload button refreshed the page. The signed update manifest matched the installer, the installed executable and app archive matched the build, and Paper reopened.

## 0.2.4 address suggestions, icon, and type

Built and installed as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.4-x64.exe` |
| Bytes | 126,599,068 |
| SHA-256 | `3902defb516b143896ba4c624dfcf27ad899bdb4e0ca6357d19ab50f8c86fc59` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 20 unit tests and the Chromium smoke suite passed. The browser checks opened and dismissed the empty address suggestions, selected a previous search with the keyboard, and checked isolation in a private window. Appearance checks loaded the bundled font in the browser interface, suggestions, and dialogs. The new artwork was reviewed on light and dark start pages and at Windows icon sizes from 16 through 48 pixels. The signed update manifest matched the installer. The installed executable and app archive matched the build, and Paper opened successfully.

## 0.2.3 automatic startup updates

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.3-x64.exe` |
| Bytes | 126,263,178 |
| SHA-256 | `e29341e8fe61df800ff13609fcc4b1e144d33241e848f46062df3d9e64730641` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 20 unit tests and the Chromium smoke suite passed. Startup tests verified installation handoff for a signed newer fixture, fallback on an unreachable feed, an interrupted or corrupt download, and cancellation when a host stalled before completing TLS. The installed executable and app archive matched the build. With automatic updates enabled and the release endpoint returning 404, the installed app opened in 680 ms on this PC.

## 0.2.2 saturated themes

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.2-x64.exe` |
| Bytes | 126,262,755 |
| SHA-256 | `042524513b905d21beb2cfc8acfc58af2e1316ef44476f11615dd42a8fd7f15c` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 18 unit tests and the Chromium smoke suite passed. Appearance checks verified all six themes, migration of prior preferences, saved selections, and consistent colors in new private windows, suggestions, and dialogs. Reviewed start-page previews for all six themes. The installed executable and app archive matched the build, and Paper reopened with one saved browsing tab.

## 0.2.1 themes and start page

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.1-x64.exe` |
| Bytes | 126,263,101 |
| SHA-256 | `9115fb399acc4381cf3fae938565cb873e531587059614a9940d824361f1466a` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 17 unit tests and the Chromium smoke suite passed. Appearance checks verified four distinct palettes, light and dark rendering, saved settings, the theme in new private windows, and colors in suggestions and dialogs. The start page was checked at normal and minimum window sizes. The installed executable and app archive matched the build, and Paper opened successfully.

## 0.2.0 desktop browser features

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.2.0-x64.exe` |
| Bytes | 126,261,445 |
| SHA-256 | `b8632215fa92d314bd3850fa7b29d59c8d0b5d85fc063cb5649f9400bdb49d4c` |
| Update assets | `paper-update.json` and `paper-update.sig` |

All 17 unit tests passed. Chromium smoke checks verified find, zoom, download records, browsing history, PDF preview, moving an existing tab between windows, private-session isolation, closed-tab reopening, and an unpacked extension. Synthetic data exercised password save prompts, Windows encryption, address autofill, permission denial, and phishing protection. The YouTube filtering fixture and live GitHub certificate and favicon checks passed.

The installed executable and app archive matched the build. Paper launched and registered as a candidate for Windows’ HTTP and HTTPS defaults. The release manifest signature and installer hash were verified locally. The GitHub update endpoint had no public release assets at build time. See the [feature and release guide](PAPER-0.2.md) for the supported scope and publishing steps.

## 0.1.8 preserve typed search text

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.8-x64.exe` |
| Bytes | 125,860,265 |
| SHA-256 | `32f8bd082eb04b8e75860fc1a71ad72c841f4346702d382aa662e7ddf60bda13` |

All 12 unit tests passed. Chromium smoke checks covered preserving `y` in both fields when focus moves away, retaining a draft when the webpage changes its URL, typing over the selected completion, and submitting while the suggestions close. The installed executable and app archive matched the build, and the installed Paper window opened.

## 0.1.7 video fullscreen, inline autocomplete, and ad blocking

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.7-x64.exe` |
| Bytes | 125,861,188 |
| SHA-256 | `388b9f7424a887549a2c0d0d42561ba61edf1e53f84de803a1d7837d55f40c41` |

All 12 unit tests passed. Chromium smoke checks verified video fullscreen and Esc, blue inline selection, typing over the suggested suffix, accepting a site, and clearing local history. Blocking checks covered cosmetic hiding, YouTube same-site request rules, document-start player filtering, and the site exception. The password and live GitHub certificate and favicon checks also passed.

A public YouTube video played in the test profile, entered fullscreen on a double-click inside the picture, and returned to the toolbar with Esc. The ad checks used known rules and a local player fixture. Live ad coverage varies with the site's delivery. The installed executable and app archive matched the build, and the installed Paper window opened.

## 0.1.6 site icons and in-window dialogs

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.6-x64.exe` |
| Bytes | 124,861,601 |
| SHA-256 | `97d7084078712d4e7647556bfe133bdb9393e94f10ccedfdc3320fa63ec37bad` |

All eleven unit tests passed. The Chromium tests verified SVG icon rendering in tabs and saved favorites, a live GitHub favicon and certificate, and in-window presentation for About Paper and connection details. They also exercised password and history confirmations through the in-window controls. About Paper was visually checked over the active page. The installed executable and app archive matched the build, and Paper launched successfully.

## 0.1.5 search history, favorites, and suggestions

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.5-x64.exe` |
| Bytes | 124,856,211 |
| SHA-256 | `cb8e8502791d77b3d40a0e221bdfe478b3ca62be6b3add8455982e121364c070` |

Ten unit tests and the Chromium smoke suite passed, including the password and HTTPS certificate checks. Library checks covered saving favorites from a site and the start page, search-history recording and clearing, and choosing local suggestions with the keyboard and mouse. The smoke test intercepted synthetic searches so they stayed off the network. A visible preview confirmed that the suggestions panel appears below the input. The installed executable and archive matched the build, and the installed window opened.

## 0.1.4 password autofill

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.4-x64.exe` |
| Bytes | 124,850,033 |
| SHA-256 | `d8059613bf027c726f3cb5607b49acbc7490b906717dd0b06e291b18a990c510` |

Eight unit tests and the Chromium smoke suite passed. The password suite used synthetic credentials and checked save confirmation, encrypted file contents, deliberate fill without a form submission, hostname and port matching, refusal of HTTP and unsafe forms, iframe isolation, and removal. A fresh Electron process reopened the Windows-encrypted test vault and read the exact-origin record. Both the installed executable and app archive matched the final package, and the installed window opened.

## 0.1.3 settings and connection information

Built and installed on 10 December 2026 as an update to the per-user Windows x64 installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.3-x64.exe` |
| Bytes | 124,845,770 |
| SHA-256 | `fd6ca26004e1a88476d7c9ede12571f094eba28e80e5dea7b64d3721f9a0fcdf` |

All seven unit tests passed. The Chromium smoke test verified opening Settings, saving and reopening a search preference, preserving existing site exceptions, start-page selection behavior, the unencrypted HTTP indicator, closing the last tab, and certificate details from a fresh HTTPS tab on `example.com`. The installed executable matched the packaged executable, Windows registered version 0.1.3, and opening Settings in the installed app showed Google as the default.

## 0.1.2 edge-aligned tabs

Built and installed on 10 December 2026. The per-user installer updated Paper in place.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.2-x64.exe` |
| Bytes | 124,843,080 |
| SHA-256 | `6d1d1b7ad1d18671bde03e952dbbcc4bc8c6a185ae98ef9084bbddc20f7059ba` |

The unit and Chromium smoke suites passed. The smoke test verified the first tab touches the top and left edges, the toolbar has one bottom separator, and the new-tab button stays visible with six tabs at minimum window width. It also exercised switching, close buttons, and middle-click closing. Both themes were inspected. The installed executable matched the packaged executable, and the relaunched window exposed the tab strip, new-tab button, address field, and browser menu.

## 0.1.1 compact toolbar

Built and installed on 10 December 2026 using the same Windows x64 toolchain as 0.1.0. The installer updated the existing per-user installation.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.1-x64.exe` |
| Bytes | 124,842,592 |
| SHA-256 | `7c5c7d1d3383fd986ade34074bb9648b88cea61bddd3729e2715677e588143cd` |

The full unit and Chromium smoke suites passed. The smoke test exercised opening, selecting, and closing tabs through the new menu, checked the toolbar at the minimum window width, and verified web content begins immediately below the toolbar. Both themes were inspected. The installed executable matched the packaged executable, Windows registered version 0.1.1, and the relaunched window exposed the compact toolbar controls.

## 0.1.0 initial build

Built on 10 December 2026 with Node.js 24.18.0, npm 11.16.0, Electron 45.7.0, and electron-builder 26.18.0. The Windows x64 build uses the per-user NSIS target. The installer is unsigned.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.0-x64.exe` |
| Bytes | 124,843,212 |
| SHA-256 | `f36122da21066965bbdbcce279f78a95fb4b16d12d5e397aa3d4ac6f8d6c3a8b` |
| Installation path | `%LOCALAPPDATA%\Programs\paper-browser\Paper.exe` |

### Build and install

```powershell
npm ci
npm test
npm run test:smoke
npm run dist
.\dist\Paper-Setup-0.1.0-x64.exe
```

The installer can also run with `/S` for a silent install. Both the Start menu and desktop shortcuts point to the installed executable. The uninstaller is available under Windows Installed apps.

### Results

- The five unit tests passed, including snapshot checksum validation.
- Chromium smoke checks passed for tab creation and closing, navigation, redirects, back and forward, a file download, guest isolation, denied website permissions, and the GPC header. The two test requests reached the local fixture server only when the site's exception was active. Both themes were captured and inspected.
- The package was inspected for the compiled rules, source lists, and included notices. The packaged app launched and rendered its start page from the installed ASAR. The Windows app registration showed version 0.1.0, and both installed shortcuts resolved to the installed executable. Interactive verification of navigation used the Chromium smoke test.
- `npm audit --omit=dev` reported no advisories for npm runtime dependencies at build time. The audit including development dependencies reported 11 moderate advisories in the packaging toolchain. The Windows runtime is tracked through Electron releases.
