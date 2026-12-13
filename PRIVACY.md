# Paper privacy policy

Effective 13 December 2026, starting with Paper 0.4.98-beta.129.

Paper has no browser account, cloud sync, built-in analytics or remote crash reporting service operated by the Paper project. Paper stores the browser profile on this device. Browsing and some browser features make network requests. A recipient can generally see your IP address, request time and the information needed to handle that request.

## Choices before the first launch

Windows setup installs Paper for your account, creates desktop and Start menu shortcuts and registers Paper as an available browser. You decide whether to make it the default. On a new interactive installation you can disable automatic updates and original YouTube title lookups before launch. Existing profiles and upgrades keep their settings. Silent installs may use --offline-options to disable both features on a new profile.

On Windows x64, writable Mac installations and supported Linux AppImages, Paper normally checks GitHub Releases at startup and once an hour while regular windows are open. The startup check can download and install a verified update automatically. The hourly check offers an update. These requests identify Paper and the requested release files. They do not include your browsing history, saved passwords or a Paper account identifier. Use Settings > About Paper to control each check separately. Choosing a manual update still contacts GitHub. Read-only installations offer the releases page instead.

With site protection on, Paper can request the original titles of current and visible recommended videos from YouTube. These requests send video IDs to YouTube without cookies or a referrer. Turn this off in Settings > Privacy and reload open YouTube tabs. The control does not change normal requests made by the website.

## Other network activity

- Websites and their allowed third parties receive page requests, cookies, form submissions and other information you share with them. Sites may receive requests for their icons. Opening Paper may reopen regular tabs and contact their sites. You can turn off session restore. Optional hover preloading can contact a site before you click. It is off by default.
- Address and home search suggestions use local information. Submitting a search sends the query to your chosen provider, Google by default. A custom provider receives queries under its own terms. Your device or selected DNS provider resolves domain names.
- Ad, tracker and phishing checks use local lists. Refreshing lists downloads EasyList, EasyPrivacy and PhishDestroy data from EasyList and GitHub. These requests do not send the sites being checked. Automatic refresh is off by default. Use Settings > Privacy to manage it.
- Installing or updating a store extension contacts Google's extension service with the extension ID and compatibility information. Extensions can read information and contact other services according to their permissions and code. Review them in Settings > Extensions. Private access requires separate approval.
- In About Paper, the website link opens [paper-browser.com](https://paper-browser.com/). The source, license, privacy and issue links open GitHub. Information you include in a public issue is public. Keep personal data, login details and private addresses out of reports.

## Stored information and deletion

Regular profiles may include settings, permissions, downloads, history, search terms, bookmarks, favorites, site data, cached files, icons, custom filters, wallpaper and local home pages. These are not all encrypted. The blocked-request counter stores a total. Automatic favorites use local site visits. Saved passwords and autofill details use operating-system protected storage when available. Websites can read data you fill. Treat exported files, especially password exports, as sensitive.

Regular session restore stores tab addresses. During an update Paper may temporarily save a protected snapshot of regular windows, tab state, scroll and media positions for restart. This does not preserve unsaved form fields. On Windows, recently closed regular pages may appear in the taskbar for up to 15 minutes. Someone with access to your account may see them.

Private windows use temporary site storage and do not add regular history or update-session entries. Closing a private session does not erase downloads or information shared with websites, networks, extensions or the operating system. Private browsing does not hide your IP address.

Use Settings > Privacy to clear browsing data or clear selected data on exit. Manage saved logins, autofill, extensions, bookmarks and favorites separately. Downloaded and exported files remain where you saved them. Uninstall Paper through Installed apps on Windows, remove Paper from Applications on macOS or remove the Linux AppImage. To erase remaining local profile data, quit Paper and remove only the Paper profile after backing up anything you wish to keep. The default directories are %APPDATA%\Paper, ~/Library/Application Support/Paper and ~/.config/Paper respectively.

## Policies and contact

Network services apply their own policies. Review [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement), [Google and YouTube](https://policies.google.com/privacy), [Bing](https://privacy.microsoft.com/privacystatement), [DuckDuckGo](https://duckduckgo.com/privacy), [Brave Search](https://search.brave.com/help/privacy-policy), [Cloudflare DNS](https://developers.cloudflare.com/1.1.1.1/privacy/public-dns-resolver/), [Quad9](https://quad9.net/privacy/policy/) and [EasyList](https://easylist.to/). Other websites and extensions have their own policies.

For general questions use the [Paper issue tracker](https://github.com/Paper-Browser-Swiss/paper-browser/issues). Use the [private reporting form](https://github.com/Paper-Browser-Swiss/paper-browser/security/advisories/new) for security problems. Do not include personal data in reports.
