# Paper

Paper is a small Windows browser built on Chromium via Electron. Version 0.1.1 puts navigation, the address field, the privacy shield, and the tabs menu in one bar. The local start page uses an original folded-paper wallpaper and follows the Windows light or dark theme.

## Use Paper

- Open the Windows x64 installer and launch **Paper** from its Start menu or desktop shortcut.
- Type a website or search into either address field. Paper uses DuckDuckGo for searches.
- Open the stacked-squares button to switch tabs, create a tab, or close the current one.
- Select the shield to see how many requests Paper blocked on the current page. Its checkbox pauses or resumes blocking for that site.
- Select **Clear browsing data** from the same tabs menu to close open tabs and erase cookies, site storage, and cached data.

| Shortcut | Action |
| --- | --- |
| Ctrl+L | Focus the address bar |
| Ctrl+T | Open a tab |
| Ctrl+W | Close the active tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Switch tabs |
| Ctrl+R or F5 | Reload or stop loading |
| Alt+Left / Alt+Right | Go back or forward |

## Develop and build on Windows

Use Windows x64, Git, and Node.js 24 with npm. The first setup downloads Electron and build tools.

```powershell
git clone https://github.com/lhauri/paper.git
cd paper
npm ci
npm start
```

```powershell
npm test
npm run test:smoke
npm run dist
```

The installer is written to `dist/Paper-Setup-0.1.1-x64.exe`. It installs for the current Windows user. To remove it, open **Settings → Apps → Installed apps → Paper**. The development and build commands compile the checked-in filter lists before launching or packaging.

See [architecture and privacy](docs/ARCHITECTURE.md), [design and assets](docs/DESIGN.md), [third-party notices](docs/THIRD-PARTY.md), and the [Windows build and verification record](docs/BUILD-RECORD.md).
