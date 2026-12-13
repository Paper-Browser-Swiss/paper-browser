# Design and assets

Paper's 34-pixel tab strip runs along the window's top edge and shares the row with the Windows caption buttons. The active tab uses the same surface as the 42-pixel address row below. A single separator divides neighboring inactive tabs, and a hairline separates the address row from the page. Back, Forward, and Reload sit together to the left of the address field. Site controls use Lucide's two-slider icon at 20 pixels, with the button inset by 3 pixels inside the tinted address field. The shield sits on the right. The start page keeps the wordmark and search field. [Lucide settings-2](https://lucide.dev/icons/settings-2)

The tab strip and navigation toolbar suppress text selection across tab titles, icons, and counters. The address and search fields support normal text selection. Use the muted theme color for the scheme of an unfocused HTTP, HTTPS or Paper address. Keep the hostname at full contrast. The whole address uses normal text color during editing or in forced colors. A primary press selects the tab before dragging begins. The strip keeps pointer focus during a drag. Releasing the tab focuses its page and leaves it selected. Middle-click, mute and close controls leave background tabs unselected. Buttons support keyboard focus and activation.

After a short hover, a card below the tab displays its full title and memory use. The card uses the current theme and leaves focus on the page. Moving between tabs updates the card. A middle-click closes a tab, and the neighboring tab keeps the hand cursor as it slides under a stationary pointer.

The start-page wordmark and artwork resist selection or dragging. Site controls open below their address-bar button with the connection status, certificate details when available, and a link to the site's settings. The About Paper menu item goes straight to `paper://settings/about` and reuses the existing Settings tab. Show the version, beta status, Chromium and Electron versions, project link and available update controls together. The Paper and protection menus open leftward from their buttons inside the window. Rows fill the panel width and share a left inset. Submenus use the same panel, and long menus scroll. [Chromium site controls icon](https://blog.chromium.org/2023/05/an-update-on-lock-icon.html)

The page zoom magnifier appears at the right end of the address field when zoom differs from 100%. It opens an anchored panel with the current percentage, minus and plus buttons, and Reset. Escape and an outside click dismiss the panel. Returning to 100% removes both the panel and the magnifier. [Firefox page zoom](https://support.mozilla.org/en-US/kb/font-size-and-zoom-increase-size-of-web-pages) · [Chrome page zoom](https://support.google.com/chrome/answer/96810)

Site settings list open sites and sites with saved preferences. Each site has its own settings page with permission defaults, overrides, a reset, and a clear-site-data action. Sensitive capabilities display Allow only for HTTPS origins. Screen sharing offers the default source picker or Block. [Chrome site settings](https://support.google.com/chrome/answer/114662) · [Firefox Page Info](https://support.mozilla.org/en-US/kb/firefox-page-info-window)

## Popup dismissal

Clicking or tapping outside an in-window popup or pressing Escape dismisses the popup. An outside click only dismisses it. For a form such as the bookmark editor, dismissal discards unsaved edits. Save applies the edits. [HTML dialog dismissal](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog#closedby)

Fade Site information, Extensions and the Paper menu in over 105 ms and out over 80 ms. Keep menu actions immediate. Refreshing a menu in place does not restart the animation. Skip both fades when the system requests reduced motion.

Indicate an open toolbar popup with a subtle change to the button’s background alone. Darken it slightly in light themes and lighten it in dark themes. Keep the icon in its usual color. Reserve the outline for keyboard focus. The background stays visible while the pointer is in the popup, and clicking the button again closes it. Keep the hand cursor over the button and expose its state with `aria-expanded`.

`paper://settings/` opens a dedicated settings tab. The sidebar keeps preferences and browser tools in view. Grouped controls, quiet separators, and a stronger heading help readers scan each section. The workspace uses the current Paper theme and its own layout and typography. [Brave Settings addresses](https://brave.com/whats-new/customize-appearance/) · [Apple Materials](https://developer.apple.com/design/human-interface-guidelines/materials)

A window with one tab uses native Windows movement when dragged by its tab. Dragging a maximized window restores its previous size under the pointer. Inside the strip, the tab follows the pointer and neighboring tabs spring aside at about 55% overlap. The new-tab button stays hidden until the released tabs settle. The drag area includes the empty part of the strip up to the caption buttons. Pulling a tab past the strip opens a window under the held pointer and hands its movement to Windows. Hovering over another eligible tab strip immediately moves the live page into that window, where the held tab can still move along the strip or be pulled out again. [Chromium tab dragging](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/views/tabs/dragging/) · [Windows native window movement](https://learn.microsoft.com/en-us/windows/win32/winmsg/wm-entersizemove) · [Apple Designing Fluid Interfaces](https://developer.apple.com/videos/play/wwdc2018/803/)

Keep at least 40 px of draggable title bar after the new-tab button, even when tabs overflow. This space belongs to the window and can still accept a dragged tab.

When a tab closes, keep earlier tabs anchored and slide the tabs to its right into the gap. Let the new-tab button follow the last tab. Wait for the slide to finish before scrolling to reveal the active tab. Skip the slide when reduced motion is enabled.

The bookmarks bar slides from under the address row, with the page edge following it. Bookmarks and tabs show saved site icons. Right-click a bookmark to edit, duplicate, or delete it. The system reduced-motion preference skips the tab spring and the bookmarks bar slide.

Favorites appear as compact tiles below the search field. Each tile opens the saved site and has an edit control. The address bar names the selected built-in provider and uses a generic prompt for a custom provider. Its suggestions span the full bar and use a star for a favorite, a globe for a visited site, and a clock for a past search. Clicking the empty address bar opens recent items with the field blank. The X beside a suggestion or Shift+Delete on the highlighted row hides that suggestion while retaining the bookmark or history entry. Pressing outside the dropdown dismisses it immediately. While typing, the input selects the suggested suffix in blue so the next keystroke can replace it.

Bookmark bar items share a height, inset, gap, and icon box. Labels use their natural width up to the item limit, and longer labels truncate. With multiple items in the bar, dragging shows an insertion marker and saves the order on drop. A focused bookmark can also be moved with Shift+Left or Shift+Right.

The start page centers the Paper wordmark, search field, and favorites. Light and Dark modes each offer Default, Pink, Blue, Red, and Green. Default uses neutral surfaces and monochrome artwork. Colored dark palettes use tinted surfaces and pale accents. The toolbar, start page, Settings, suggestions, and dialogs share these colors. Existing color selections retain their light palette. Previous Dark and Light selections use Default in their corresponding mode.

The Wallpaper control directly below Theme previews the current background. A custom image fills the start page below the toolbar and crops to fit. A soft, theme-colored gradient behind the wordmark and controls keeps them legible over bright and dark regions. Show **Use theme background** while a custom image is active.

Apple's Liquid Glass guidance inspired the translucent controls, bright edges, and press feedback. Zen Browser's compact mode informed the space given to browsing content. Paper uses its own layout, icon, palette, and start page. Reduced-motion and forced-color preferences are supported. [Apple Materials](https://developer.apple.com/design/human-interface-guidelines/materials) · [Apple WWDC design system](https://developer.apple.com/videos/play/wwdc2025/356/) · [Zen Compact Mode](https://docs.zen-browser.app/user-manual/compact-mode).

## Dependent settings

Show a dependent control in its section only while the feature that uses it is enabled. Preserve its saved value when the feature is turned off. Include hidden controls in Settings search and explain how to enable them. A search result opens the real control, where the user can save a value for later. The value takes effect when the feature is enabled. For example, choosing Custom reveals the custom search URL and keyword. A search for “custom search” can reveal either setting while another engine is selected.

## Keyboard focus

Treat the Settings sidebar as navigation. Disable text selection and native dragging for its labels, icons and logo. Keep links clickable, keyboard accessible and visibly marked when active. Leave text selection and editing available in the settings content.

Show a visible focus ring when someone navigates Paper controls with the keyboard, including the start-page search, address bar, and Settings. Keep the ring hidden when a mouse click or tap focuses a control, including text fields and selects. Preserve the caret, normal text selection, and each control's selected state. Use the system highlight color for the keyboard ring in Windows high contrast mode.

## Hover and cursors

Choose the cursor for each control in its normal, disabled, and pending states. Use a pointer on enabled buttons, links, switches, selects, and the labels that activate them. In Settings, give toggle rows and theme choices a subtle theme-aware hover tint. Keep text-input rows visually steady on hover and limit select hover feedback to the select itself. Use the text cursor over editable or selectable text, the default cursor over static labels, and the not-allowed cursor over unavailable actions. Use the progress cursor on the control whose operation is pending and leave other usable controls available. Reserve the wait cursor for a surface that genuinely cannot accept input during the operation. Use the grabbing cursor while dragging a tab or bookmark. Keep hover feedback free of focus rings and preserve the visible keyboard focus cue.

## Notifications

Place temporary browser notifications in the bottom-left corner of the window. Pair a concise message with the theme’s paper plane and a quiet dismiss control. Use a near-neutral surface with a fine edge and enough shadow to separate it from the page. The card enters and exits along the same short path and uses a cross-fade when reduced motion is enabled. Keep the address bar clear and preserve the current keyboard focus when a notice appears. [Apple notification guidance](https://developer.apple.com/design/human-interface-guidelines/notifications/) · [Windows notification anatomy](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/app-notifications/app-notifications-content)

## Icon alignment

Inspect every new or changed icon by eye at its shipped size, inside its actual control and alongside neighboring icons. Check light and dark surfaces, the relevant Windows display scales, and every distinct state, including selected, disabled, muted, and fallback icons. Use the visible shape and its visual weight to judge the center. Use image bounds and font metrics as a starting point. Adjust the glyph inside its box and keep the control, hit target, and focus ring in place. Check website favicons in their display frame and preserve the site's artwork. [Segoe Fluent Icons](https://learn.microsoft.com/en-us/windows/apps/design/iconography/segoe-fluent-icons-font)

Menus open with focus on the menu itself. Pointer hover highlights only the row under the pointer. The first Down or Up key selects the first or last enabled command, respectively. Preserve keyboard focus when refreshing a pinned extension.

Use concise command labels and progress messages without trailing ellipses. An ellipsis is appropriate for a command that explicitly asks for a destination, such as **Save image as…**. Keep automatic truncation for long titles and URLs.

Only Paper’s own tab strip can initiate a window drag. Override website drag regions even when protection is disabled, including headers directly under the bookmarks bar.

“Report issue” in the main menu and About Paper opens the project’s GitHub Issues page in a new tab. Never attach browsing history, logs or diagnostics automatically.

## Interface language

Settings → General → Language offers English (the default) and Deutsch. Changes apply immediately across regular and private windows. Paper stores the choice locally in settings.json. Website language preferences, addresses, page content and user-entered text stay unchanged. Settings search accepts both English and German labels. Use the shared language catalog for Paper controls and accessible labels, and keep untrusted text separate from translation keys.

## Performance

Hardware acceleration defaults to on. The graphics status reports the current process. Restart Paper appears only when the saved choice differs from the setting used at launch. A restart reopens regular tabs once, even when automatic session restore is off. Private windows and unsaved edits are excluded.

Memory Saver is opt-in. Once a minute, Paper checks regular background tabs that have been inactive for at least 30 minutes. It keeps active tabs, edited documents, submissions, media, calls, downloads, sign-in popups, developer tools and private sessions live. A page can veto unloading. Selecting a suspended tab restores its in-memory navigation history and reloads its current page. JavaScript state may reset.

Energy Saver is opt-in. While on battery it skips browser animations and defers automatic filter refreshes. A pending refresh resumes on AC power or when Energy Saver is turned off. Manual refreshes and protection stay available.

Preload pages defaults to off. A 350 ms mouse hover over a bookmark or start-page favorite can fetch its HTTPS document without credentials. This exposes the visit to the destination. Paper skips private windows, Energy Saver, query strings, known harmful destinations and common action links. It allows one request per five seconds, stops after four seconds or 1 MiB, and leaves caching to Chromium. It does not execute the page or follow redirects.

Private windows mix each theme with violet, use a dark tab strip and mark the selected tab with a colored top edge. Keep the eye-off symbol and the word “Private” visible beside the address field so recognition does not depend on color.

## Windows taskbar

The packaged app registers New Window, New Private Window and up to five recently closed web tabs or windows. Windows shows hostnames and tab counts. Shortcut arguments contain random IDs. The corresponding URLs use Windows local encryption and expire after 15 minutes. Paper refreshes the list on launch, while running, on history clearing and at shutdown. Windows may display cached entries until the next launch. Expired IDs cannot restore tabs. Private pages never enter the list.

## Images

Put **Open image in new tab** first, even when the image is a link. Keep the current page selected. Web images open at their own URL. For embedded images, blob URLs and canvases, open a local PNG preview using the conversion limits below. This avoids navigating to arbitrary embedded documents.

Keep the original image save command directly below **Save webpage**. For PNG and JPEG files show **Save image as…**. For other formats add a full-contrast “Convert image as” label with PNG and JPG buttons. Only the format buttons are interactive. Conversion is local, uses the original image dimensions and saves a single frame. PNG preserves transparency and JPG uses a white background. Conversion is limited to 32 MiB of source data and 32 megapixels. A protected canvas may prevent export.

## Windows updater

Draw the 58 × 52 paper plane directly from the two Compact paths in `assets/PaperUpdateWindow.cs`. Keep the paths and ten palettes in sync with `scripts/make-icon.py`. Apply the shadow to the background alone so the artwork and type remain sharp. Size the card to its contents, with about 20 pixels below the status text at 100% display scaling. Let errors wrap and expand the card for the Close button.

Use the theme accent for the progress bar and a rotating ring next to the current step. Honor Windows high contrast colors and keep the ring still when animations are disabled. Stop and hide both indicators on failure.

To check the window on Windows, run `node scripts/build-update-window.cjs` and then `.\scripts\update-window-smoke.ps1` in Windows PowerShell from the repository root. The test lays out the compiled window offscreen for every theme in English and German, with simulated progress, verification and failure. It never starts an installer.

## Mark and type

Paper’s Compact mark is an upward-right plane with a broad fold. The larger filled silhouette keeps the two wings distinct at taskbar sizes. The Windows executable, installer, shortcuts and running windows always use the blue body (`#2878F1`) and cyan upper wing (`#80CCFF`), even after a theme change. The start page pairs the themed mark with the upright Paper wordmark. Settings, Paper’s own tabs and notices use the themed plane alone. [Windows app icons](https://learn.microsoft.com/en-us/windows/apps/design/style/iconography/app-icon-design)

Run `python scripts/make-icon.py` with Pillow to regenerate the ten 512 × 512 transparent plane marks, the ten 32 × 32 tab assets and the blue `assets/icon.ico`. The generator renders the same two paths separately at 16, 24, 32, 48, 64, 128 and 256 pixels for the ICO. Check the three smallest sizes against a dark taskbar and compare their visual alignment with the larger sizes.

The start-page wordmark uses Segoe UI Variable Display on Windows, with the bundled Inter as a fallback. The rest of the interface loads Inter Variable 4.1 locally. Windows provides the symbol glyphs and fallback text. [Inter](https://rsms.me/inter/) · [Segoe UI Variable](https://learn.microsoft.com/en-us/windows/apps/design/signature-experiences/typography)

`src/ui/folds.webp` is an original wallpaper from the built-in image generation tool, encoded locally as WebP and bundled with the installer. The dark appearance layers a gradient over the same artwork.

## Wallpaper prompt

> Create one original wide 16:9 3D-rendered desktop new-tab wallpaper for an elegant minimalist web browser, with no interface and absolutely no text. Inspired by paper sculpture and the color and translucency of glass. Quiet empty pale ice-blue and cool lavender space on the left (especially 0–55% width) and pale background continuing through the top; gently lit crystalline origami: a small number of oversized sweeping folded translucent sheets and arcs, their edges pearl white and lavender, a little cobalt at the lower right. The sculpture enters from the right and rests at the lower-right corner, with a deep periwinkle undertone and soft diffused light, paper-scale edges, fine delicate material, slightly tactile, restrained high-end editorial art direction. Wide crop with breathing room, near-white upper left, some quiet subtle background grain. No hard floor line, people, objects other than folded sheets, frames, device mockups, text, letters, symbols or logos.
