# Release notes template

Use this template for each new release. Fill in the version and tested platforms. Record the actual signature status after inspecting the final files. Never describe an unsigned build as Foundation signed.

---

Paper is a Chromium desktop browser with local history, site permissions and built-in content filtering. This beta may contain bugs. Save your work before restarting.

## Changes

- Replace this line with the user-visible changes and known limitations.

## Downloads

- **Windows x64** — the setup program installs for the current user. The updater checks Paper's signed manifest. The installer has no Windows Authenticode signature.
- **macOS** — choose the arm64 or x64 disk image. The builds use ad hoc signatures and are not notarized.
- **Linux x86-64** — make the AppImage executable to run it.

Use the source archive attached to this release to build the same version. See the [build and uninstall instructions](https://github.com/Paper-Browser-Swiss/paper-browser/blob/main/docs/DESKTOP.md#build-and-run), [license](https://github.com/Paper-Browser-Swiss/paper-browser/blob/main/LICENSE), [Code signing policy](https://github.com/Paper-Browser-Swiss/paper-browser/blob/main/CODE_SIGNING.md), [privacy policy](https://github.com/Paper-Browser-Swiss/paper-browser/blob/main/PRIVACY.md) and [security reporting](https://github.com/Paper-Browser-Swiss/paper-browser/security/policy).
