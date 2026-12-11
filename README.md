# Paper

Paper is a small Windows browser built on Chromium via Electron. It has visible tabs, a compact address row, and a themed local start page. Paper is in beta.

## Use Paper

- Download the Windows x64 installer, then launch **Paper** from its Start menu or desktop shortcut. [Paper releases](https://github.com/Paper-Browser-Swiss/paper-browser/releases)
- Type a website or search into either address field. Google is the default. Change it in **Paper menu → Settings** to DuckDuckGo, Brave Search, or Bing.
- Open `paper://settings/` from the address bar or press **Ctrl+,**. The sidebar brings together browser preferences, bookmarks, history, downloads, and extensions. You can open any section directly, such as `paper://settings/bookmarks`.
- Use **Search settings** to find controls across sections, including settings for features that are turned off. Paper keeps those values for the next time you enable the feature.
- Use the top strip to switch or close tabs. Drag a tab along the strip to reorder it, pull it out into a window, or drop it onto another window’s tab strip where the insertion marker appears. Dragging the only tab moves its window. Titles include a site icon when available. Select **+** to open a tab.
- Open **Settings → Appearance → Theme** to choose Light or Dark mode and a color independently. **Default** uses the neutral palette. Under **Wallpaper**, choose a PNG, JPEG, or WebP for new tabs, or return to the theme background. Websites have their own appearance preference.
- Paper checks GitHub Releases for a signed update at startup. When an update is available, the Paper update window shows download progress and stays visible through installation and reopening. If the feed is unavailable, Paper opens normally. Settings can turn automatic installation off.
- Closing the last tab closes Paper.
- Select the lock in the address field to view the HTTPS certificate issuer, subject, validity, and connection details. For HTTP sites, the connection panel identifies the page as unencrypted. Connection details and **⋯ → About Paper** display inside the browser window.
- Select the shield to see how many requests Paper blocked on the current page. Use the switch to pause or resume blocking for that site.
- Right-click a webpage for Save, Print, View page source, and Inspect. DevTools opens on the right with its own dark default. On protected sites, **Hide an element…** lets you pick an element to hide. Use the shield to restore hidden elements.
- The three-dot menu uses dividers between groups. Choose **Exit** at the bottom to close Paper.
- The start page shows the total ad and tracker requests blocked on this device. Hide it under **Settings → Appearance → Start page → Show blocked requests**.
- Select the star in the address bar to save or remove a bookmark. Use **Ctrl+Shift+B** to show the bar. Drag bookmarks to reorder them, or right-click one to edit, duplicate, or delete it. **⋯ → Bookmarks** opens the manager for organizing, importing, and exporting.
- Click the empty address bar to see recent searches, visited sites, and favorites from this device. Use the arrow keys and Enter to open a suggestion, or click it.
- Click the empty start-page search field to see your recent searches. Typing narrows the list. Favorites are available below the field.
- As you type in the address bar, Paper can complete a visited website, favorite, or previous search. The start-page field completes past searches. Paper selects the suggested text in blue so you can type over it. Press Enter to accept, or use the arrow keys to choose another match.
- Open **⋯ → Extensions → Open Chrome Web Store**. On an extension listing, select **Add to Paper** and review the requested access. The installed extension uses the Chrome extension APIs Electron supports. [Electron extension compatibility](https://www.electronjs.org/docs/latest/api/extensions)
- Use the pin at the right of each row in the toolbar’s **Extensions** menu. The same control unpins it, and the menu stays open so you can adjust several extensions at once.
- Open **⋯ → Search history** to repeat or remove a search. **Clear search history** also clears the visited sites used for suggestions.
- Double-click a video player that supports fullscreen. Press Esc to return to the browser.
- Select **Clear browsing data** in Settings to close open tabs and erase search history, visited-site suggestions, cookies, site storage, and cached data.

### Saved passwords

Enter your login on a supported HTTPS sign-in page, then choose **⋯ → Passwords → Save login from this page** and confirm. To fill it later, select the suggested account beneath the email or password field or choose it under **⋯ → Passwords**. Open **Settings → Passwords** to find, view, edit, or remove a saved login. Use the eye button to reveal the password in the editor. Future fills use the latest saved edits.

Paper fills visible top-level sign-in forms whose controls submit by POST to the same HTTPS origin. You can review the form before submitting it.

Hold **Ctrl** and scroll over a webpage, New Tab, Settings, or the address bar to change the active page’s zoom. When zoom differs from 100%, the address bar shows a magnifier. Select it to see the current percentage, adjust zoom, or reset it to 100%. Paper remembers zoom separately for each website, New Tab, and Settings.

| Shortcut | Action |
| --- | --- |
| Ctrl+L | Focus the address bar and show recent suggestions if it is empty |
| Ctrl+T | Open a tab |
| Ctrl+W | Close the active tab |
| Ctrl+1 through Ctrl+8 | Select that tab from the left |
| Ctrl+9 | Select the rightmost tab |
| Ctrl+Left / Ctrl+Right | Switch to the previous or next tab, wrapping at the ends |
| Ctrl+D | Duplicate the current tab |
| Ctrl+Shift+Page Up / Page Down | Move the current tab left or right |
| Ctrl+Shift+B | Toggle the bookmarks bar |
| Ctrl+Shift+O | Open Bookmarks |
| Ctrl+H | Open search history |
| Ctrl+, | Open Settings |
| Ctrl+Tab / Ctrl+Shift+Tab | Switch tabs |
| Ctrl+R or F5 | Reload or stop loading |
| Ctrl+Shift+R or Shift+F5 | Reload and bypass the cache |
| Shift+Delete | Hide the highlighted address-bar suggestion |
| Ctrl+S | Save the current webpage as an MHTML archive |
| Ctrl+U | Open the current webpage’s HTML source in a new tab |
| Ctrl+mouse wheel | Zoom the webpage |
| Alt+Left / Alt+Right | Go back or forward |

## Develop and build on Windows

Use Windows x64, Git, and Node.js 24 with npm. The first setup downloads Electron and build tools.

```powershell
git clone https://github.com/Paper-Browser-Swiss/paper-browser.git
cd paper-browser
npm ci
npm start
```

```powershell
npm test
npm run test:smoke
npm run dist
```

The installer is written to `dist/Paper-Setup-<version>-x64.exe`. It installs for the current Windows user. To remove it, open **Settings → Apps → Installed apps → Paper**. The development and build commands compile the checked-in filter lists before launching or packaging.

See the [Paper 0.2 feature and release guide](docs/PAPER-0.2.md), [architecture and privacy](docs/ARCHITECTURE.md), [design and assets](docs/DESIGN.md), [third-party notices](docs/THIRD-PARTY.md), and the [Windows build and verification record](docs/BUILD-RECORD.md).
