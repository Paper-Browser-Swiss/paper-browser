# Paper

> [!WARNING]
> **The Electron version of Paper is no longer maintained.** It will receive no further security updates. Stop using it for browsing and move to a supported browser. This notice applies to the Electron releases for Windows, macOS and Linux.

Every launch offers **Exit** by default. Choose **Open anyway** only if you need to recover your data. The warning appears again the next time you start Paper.

**[Release archive](https://github.com/Paper-Browser-Swiss/paper-browser/releases)** · [paper-browser.com](https://paper-browser.com/) · [Installation details](docs/DESKTOP.md#build-and-run)

[Code signing policy](CODE_SIGNING.md) · [Privacy policy](PRIVACY.md) · [Report a security problem](SECURITY.md)

**Automatic security updates.** Paper’s release workflow checks for stable Electron updates every hour. It automatically tests and ships patch and minor updates across all four desktop builds, including Chromium security fixes bundled with Electron. Major upgrades require review. [How automatic updates work](docs/RUNTIME.md)

Paper verifies a signed update manifest for each desktop build. Current Windows installers have no Authenticode signature. SignPath Foundation sponsorship is still in preparation.

## Screenshots

![Paper on Windows with the blue theme, three tabs and five sample favorites on the start page](docs/screenshots/start-page.png)

<p align="center">
  <a href="docs/screenshots/appearance.png"><img src="docs/screenshots/appearance.png" width="49%" alt="Appearance settings in dark mode with the green theme selected"></a>
  <a href="docs/screenshots/private-window.png"><img src="docs/screenshots/private-window.png" width="49%" alt="A pink private browsing window with the Private badge beside the address bar"></a>
</p>

## Use Paper

- Choose the Windows x64 installer, the macOS disk image for Apple silicon or Intel, or the Linux x64 AppImage.
- Type a website or search into either address field. Google is the default. Change it in **Paper menu → Settings** to DuckDuckGo, Brave Search, or Bing.
- Open `paper://settings/` from the address bar or press **Ctrl+,**. The sidebar brings together browser preferences, bookmarks, history, downloads, and extensions. You can open any section directly, such as `paper://settings/bookmarks`.
- Use **Search settings** to find controls across sections, including settings for features that are turned off. Paper keeps those values for the next time you enable the feature.
- Hover over a tab to read its full title and estimated memory use. Middle-click a tab to close it. Drag a tab along the strip to reorder it or between windows to move it. Dragging the only tab moves its window. Select **+** to open a tab.
- Open **Settings → Appearance → Theme** to choose Light or Dark mode and a color independently. **Default** uses the neutral palette. Under **Wallpaper**, choose a PNG, JPEG, or WebP for new tabs, or return to the theme background. Websites have their own appearance preference.
- On supported [desktop installations](docs/DESKTOP.md), Paper checks GitHub Releases at startup and hourly while browsing. The orange **⋯ Update** menu opens a confirmation before downloading and restarting. Both hourly checks and automatic installation at startup have separate switches in **About Paper**. If the feed is unavailable, Paper opens normally. For older Mac and Linux builds or read-only installations, use **View releases** in About.
- Closing the last tab closes Paper.
- When a download starts, a toolbar arrow appears next to the menu. Its ring shows combined progress by size and spins for transfers of unknown size. Select the arrow for downloads from this session, click a finished file to open it or choose **All downloads**. Private windows have a separate temporary list that disappears when you close the last window sharing that private session.
- An amber **!** marks a download that needs review. Choose **Cancel download** or **Keep download** in the dropdown or Downloads page. Closing the dropdown leaves the decision pending. Keep opens the system file picker. Pick a new filename if a file already exists. Paper asks separately before opening executable files.
- Open **Downloads** with **Ctrl+J** (Mac **Cmd+J**). Search by filename, select a completed file to open it or choose **Show in folder**. The trash icon asks before moving the file to the system trash. The **×** removes only the history entry. **Clear download history** keeps local files and active transfers. Paper keeps up to 100 finished entries in the regular profile.
- Select the site controls icon on the left of the address field to view the connection and certificate details. A toolbar button stays highlighted while its popup is open. Click the button again or press Escape to dismiss it.
- Clicking a sign-in button can open a separate window. Check the website address in its title bar. To change the rule for a site, open **Site controls → Site settings → Pop-up windows**.
- Select the shield to see how many requests Paper blocked on the current page. Use the switch to pause or resume blocking for that site.
- Right-click a webpage for Save, Print, View page source, and Inspect. DevTools opens on the right with its own dark default. On protected sites, **Hide an element** lets you pick an element to hide. Use the shield to restore hidden elements.
- The three-dot menu uses dividers between groups. Choose **Exit** at the bottom to close Paper.
- The start page shows the total ad and tracker requests blocked on this device. Hide it under **Settings → Appearance → Start page → Show blocked requests**.
- Select the star in the address bar to save or remove a bookmark. Use **Ctrl+Shift+B** to show the bar. Middle-click a bookmark in the bar, the manager, or the start page to open it in a background tab. Drag bar items to reorder them, or right-click one to edit, duplicate, or delete it. **⋯ → Bookmarks** opens the manager for organizing, importing, and exporting.
- Click the empty address bar to see recent searches, visited sites, and favorites from this device. Use the arrow keys and Enter to open a suggestion, or click it.
- Click the empty start-page search field to see your recent searches. Typing narrows the list. Favorites are available below the field.
- As you type in the address bar, Paper can complete a visited website, favorite, or previous search. The start-page field completes past searches. Paper selects the suggested text in blue so you can type over it. Press Enter to accept, or use the arrow keys to choose another match.
- Type two or more characters in either field to find pages by title, site or path in your local browsing history. For example, after visiting this repository, type `paper` or `github swiss` and click its title to return to the page. You can also select it with the arrow keys and Enter.
- After you visit Google Maps, type `maps` in the address bar to complete `maps.google.com`. Press Enter to open Maps or keep typing to replace the highlighted suffix. This also works after visiting `google.com/maps`.
- Open **⋯ → Extensions → Open Chrome Web Store**. On an extension listing, select **Add to Paper** and review the requested access. The installed extension uses the Chrome extension APIs Electron supports. [Electron extension compatibility](https://www.electronjs.org/docs/latest/api/extensions)
- Use the pin at the right of each row in the toolbar’s **Extensions** menu. The same control unpins it, and the menu stays open so you can adjust several extensions at once.
- Open **Settings → Extensions → Details** to inspect requested permissions, visit the store listing, check for updates or reload an unpacked extension. You can [allow compatible page scripts and styles in private tabs](docs/PAPER-0.2.md#passwords-autofill-and-extensions). Private access is off by default.
- Open **⋯ → Search history** to repeat or remove a search. **Clear search history** also clears the visited sites used for suggestions.
- Double-click a video player that supports fullscreen. Press Esc to return to the browser.
- Select **Clear browsing data** in Settings to close open tabs and erase search history, visited-site suggestions, cookies, site storage, and cached data.

### Saved passwords

Enter your login on a supported HTTPS sign-in page, then choose **⋯ → Passwords → Save login from this page** and confirm. To fill it later, select the suggested account beneath the email or password field or choose it under **⋯ → Passwords**. Open **Settings → Passwords** to find, view, edit, or remove a saved login. Use the eye button to reveal the password in the editor. Future fills use the latest saved edits.

Paper fills visible top-level sign-in forms whose controls submit by POST to the same HTTPS origin. You can review the form before submitting it.

Hold **Ctrl** and scroll over a webpage, Settings, or the address bar to change the active page’s zoom. At levels other than 100%, the address bar shows a magnifier with controls to adjust or reset zoom. Paper remembers zoom for each website and for Settings. New Tab always displays at 100%.

| Shortcut | Action |
| --- | --- |
| Ctrl+L | Focus the address bar and show recent suggestions if it is empty |
| Ctrl+T | Open a tab |
| Ctrl+W | Close the active tab |
| Ctrl+Shift+T | Reopen the last closed tab in its previous position and focus it |
| Ctrl+1 through Ctrl+8 | Select that tab from the left |
| Ctrl+9 | Select the rightmost tab |
| Alt+Left / Alt+Right | Switch to the previous or next tab, wrapping at the ends |
| Ctrl+D | Duplicate the current tab |
| Ctrl+Shift+Page Up / Page Down | Move the current tab left or right |
| Ctrl+Shift+B | Toggle the bookmarks bar |
| Ctrl+Shift+O | Open Bookmarks |
| Ctrl+H | Open search history |
| Ctrl+, | Open Settings |
| Ctrl+Tab / Ctrl+Shift+Tab | Switch tabs |
| Ctrl+R or F5 | Reload or stop loading |
| F12 or Ctrl+Shift+I | Toggle Developer Tools on a regular webpage |
| Ctrl+Shift+R or Shift+F5 | Reload and bypass the cache |
| Shift+Delete | Hide the highlighted address-bar suggestion |
| Ctrl+S | Save the current webpage as an MHTML archive |
| Ctrl+U | Open the current webpage’s HTML source in a new tab |
| Ctrl+mouse wheel | Zoom the webpage |

## Develop and build

Give each requested change its own commit and increment the patch number. During beta, also increment the beta counter. [Project rules](AGENTS.md)

Use Git, Node.js 24 and npm on the target operating system. The first setup downloads Electron and the build tools. Install dependencies separately on each machine.

~~~sh
git clone https://github.com/Paper-Browser-Swiss/paper-browser.git
cd paper-browser
npm ci
npm start
~~~

Close the development window before running the verification and packaging commands.

~~~sh
npm test
npm run test:smoke
npm run dist
~~~

The same source builds a per-user Windows x64 installer, a macOS disk image for the build machine’s architecture, or a Linux AppImage in `dist`. The development and build commands compile the checked-in protection lists before launch or packaging. See [desktop builds and performance measurements](docs/DESKTOP.md) for requirements and test coverage.

See the [Paper 0.2 feature and release guide](docs/PAPER-0.2.md), [architecture and privacy](docs/ARCHITECTURE.md), [design and assets](docs/DESIGN.md), [third-party notices](docs/THIRD-PARTY.md), and the [Windows build and verification record](docs/BUILD-RECORD.md).

## License and source

Copyright © 2026 Paper contributors. Starting with 0.4.96-beta.127, Paper's original code, artwork and documentation are available under the [GNU General Public License version 3 only](LICENSE) (`GPL-3.0-only`). You may copy, modify and redistribute Paper under that license. Paper comes without warranty. Bundled third-party materials retain [their own notices and terms](docs/THIRD-PARTY.md).

For the matching source, choose the tag for your version on [Releases](https://github.com/Paper-Browser-Swiss/paper-browser/releases) and download the source archive. It includes the build scripts, dependency lockfile, original filter snapshots and [build instructions](docs/DESKTOP.md#build-and-run). Use the checked-in lists when reproducing a release. The installation also includes the license and third-party notices in the app's resources folder.
