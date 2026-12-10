# Paper 0.1.0 Windows build

Built on 10 December 2026 with Node.js 24.18.0, npm 11.16.0, Electron 45.7.0, and electron-builder 26.18.0. The Windows x64 build uses the per-user NSIS target. The installer is unsigned.

| Artifact | Value |
| --- | --- |
| Installer | `Paper-Setup-0.1.0-x64.exe` |
| Bytes | 124,843,212 |
| SHA-256 | `f36122da21066965bbdbcce279f78a95fb4b16d12d5e397aa3d4ac6f8d6c3a8b` |
| Installation path | `%LOCALAPPDATA%\Programs\paper-browser\Paper.exe` |

## Build and install

```powershell
npm ci
npm test
npm run test:smoke
npm run dist
.\dist\Paper-Setup-0.1.0-x64.exe
```

The installer can also run with `/S` for a silent install. Both the Start menu and desktop shortcuts point to the installed executable. The uninstaller is available under Windows Installed apps.

## Results

- The five unit tests passed, including snapshot checksum validation.
- Chromium smoke checks passed for tab creation and closing, navigation, redirects, back and forward, a file download, guest isolation, denied website permissions, and the GPC header. The two test requests reached the local fixture server only when the site's exception was active. Both themes were captured and inspected.
- The package was inspected for the compiled rules, source lists, and included notices. The packaged app launched and rendered its start page from the installed ASAR. The Windows app registration showed version 0.1.0, and both installed shortcuts resolved to the installed executable. Interactive verification of navigation used the Chromium smoke test.
- `npm audit --omit=dev` reported no advisories for npm runtime dependencies at build time. The audit including development dependencies reported 11 moderate advisories in the packaging toolchain. The Windows runtime is tracked through Electron releases.
