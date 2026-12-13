# Build Paper Dev from Chromium

[Design and current scope](README.md) · [Upstream lock](upstream.json) · [Build driver](paper.py) · [GN arguments](dev.gn)

Use Git, Python 3.10 or later and a dedicated, short workspace path outside the Paper repository. Run these commands from the root of this branch. Chromium’s checkout and build products can consume well over 100 GB. Reserve extra space for incremental builds. The scripts do not install system packages, touch Electron profiles, sign artifacts or publish releases.

## Platform setup

- **Linux x64.** Follow [Chromium’s Linux prerequisites](https://chromium.googlesource.com/chromium/src/+/dddaafb376caed960222ec039fe068737c3bb2db/docs/linux/build_instructions.md). On WSL2 place the build workspace on the Linux filesystem. A checkout under a mounted Windows drive is much slower for compilation. Use a graphical session to test the browser. A successful compilation does not test the sandbox or GPU.
- **Windows x64.** Use an NTFS workspace. This revision’s [Windows instructions](https://chromium.googlesource.com/chromium/src/+/dddaafb376caed960222ec039fe068737c3bb2db/docs/windows_build_instructions.md) specify Visual Studio 2026 desktop C++, MFC/ATL, Windows SDK 10.0.28000.2270 and debugging tools 10.0.26100.3323 or later. The script selects the local toolchain. Check the SDK before attempting compilation.
- **macOS.** Follow the [Mac instructions](https://chromium.googlesource.com/chromium/src/+/dddaafb376caed960222ec039fe068737c3bb2db/docs/mac_build_instructions.md) for Xcode, SDK and target support. Use separate workspaces for Intel and Apple silicon. Verify helper identities, architecture and signing independently. Mac support is a build target to validate.

## Prepare a clean checkout

The Linux examples use Bash. The pinned source and tools are shallow Git checkouts. The initial sync downloads both, resolves Chromium’s DEPS and runs the upstream hooks. Use a dedicated directory. Sync executes trusted build tools, including an existing workspace’s gclient configuration. Never reuse an unrelated or untrusted directory.

```bash
workspace="$HOME/paper-chromium"
python3 chromium/paper.py sync "$workspace" -j 6
python3 chromium/paper.py check "$workspace"
python3 -B chromium/test_overlay.py "$workspace"
python3 chromium/paper.py apply "$workspace"
python3 chromium/paper.py verify "$workspace"
```

For Windows PowerShell use a short path such as the following.

```powershell
$workspace = 'D:\PaperChromium'
python chromium/paper.py sync $workspace -j 6
python chromium/paper.py check $workspace
python -B chromium/test_overlay.py $workspace
python chromium/paper.py apply $workspace
python chromium/paper.py verify $workspace
```

The check command accepts untouched upstream files and already applied changes. Verify requires all destination bytes to match the current patch series. Both work on a source-only checkout before dependency sync. The [rehearsal](test_overlay.py) stages real upstream files in a temporary directory. It tests clean replay, conflict detection, repeated application without writes, identity and both preference defaults. It never applies changes to the supplied source tree.

## Compile and inspect

Run the focused build first on Linux. It exercises the native sources and WebUI pipeline with the checked-in [development settings](dev.gn). The full target may take hours. Use one build command at a time for each output directory.

```bash
python3 chromium/paper.py smoke "$workspace" -j 5
python3 chromium/paper.py build "$workspace" -j 5
```

The smoke command builds these specific targets and runs [resource validation](check_resources.py).

| Target | Check |
| --- | --- |
| `chrome/app:branded_strings` | Parse the actual English and German GRIT packs and compare title and About labels. |
| `chrome/browser/resources/new_tab_page:resources` | Compare the packed PNG byte for byte with the original and verify the mark is referenced in both generated JavaScript bundles. |
| `preloading_prefs.o` and `profile.o` | Compile the changed C++ preference registrations. |
| `chrome_paths_linux.o` and `ntp_load_time_data.o` | Compile Linux profile selection and the WebUI feature values. |

The build command asks GN to generate `out/Paper` and runs the full `chrome` target with local execution. The output is a developer component build with separate libraries and reduced debug symbols. Keep its output directory together. On Windows run `python chromium/paper.py build $workspace -j 5` after setup. The Linux-only smoke shortcut names Linux-specific object files.

After a successful full Linux build, use a temporary, empty test profile. Avoid signing in, browsing sensitive sites, using real passwords or accepting a default browser prompt.

```bash
profile="$(mktemp -d)" && "$workspace/src/out/Paper/chrome" \
  --user-data-dir="$profile" --no-first-run --no-default-browser-check
```

Inspect the displayed product and actual profile path in `chrome://version`. Verify About, the plane, keyboard navigation, search and autocomplete, incognito isolation and default performance settings. Use an isolated network test for typed prefixes, preloading and unexpected background traffic. Check sandbox status and GPU diagnostics. Stop if the sandbox is unavailable. Never disable it to force startup.

## Recovery and rebases

1. For an interrupted dependency sync, first confirm both Git checkouts have the expected HEAD. Retry sync with fewer jobs. A partial initial Git fetch with no valid HEAD should be retained for diagnosis or replaced with a fresh workspace. The driver will not reset an existing checkout.
2. After an interrupted compile, run verify and repeat the build command using the same output directory. Completed Ninja-compatible outputs can be reused. A different GN configuration requires its own output directory. Do not change a running build’s files.
3. For a patch conflict, preserve the developer’s edits. Inspect `git diff` and `git status` in the Chromium tree. Rebase one small patch at a time on a new, pinned checkout. Review the upstream code before refreshing context or reusing old assumptions. Update tests, provenance and dependencies in the same reviewed change.
4. Keep all Electron release jobs, tags, private credentials and update endpoints outside this workflow. No preview installer exists yet.
