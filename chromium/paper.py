"""Prepare a pinned Chromium checkout and build Paper without touching Electron."""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
PIN = json.loads((HERE / "upstream.json").read_text(encoding="utf-8"))
PATCHES = sorted((HERE / "patches").glob("*.patch"))
ICON = "chrome/app/theme/chromium/win/chromium.ico"
MARK = "chrome/browser/resources/new_tab_page/paper-mark.png"
ASSETS = {ICON: HERE.parent / "assets/icon.ico", MARK: HERE.parent / "src/ui/logo.png"}
TOOLS = "https://chromium.googlesource.com/chromium/tools/depot_tools.git"
OUT = "out/Paper"
LINUX_CHECKS = [
    "chrome/app:branded_strings",
    "chrome/browser/resources/new_tab_page:resources",
    "obj/chrome/browser/preloading/prefs/preloading_prefs.o",
    "obj/chrome/browser/profiles/profile/profile.o",
    "obj/chrome/browser/ui/webui/new_tab_page/core/ntp_load_time_data.o",
    "obj/chrome/common/constants/chrome_paths_linux.o",
]


def run(root, *args, capture=False, env=None):
    return subprocess.run(
        args, cwd=root, check=True, env=env,
        stdout=subprocess.PIPE if capture else None,
    ).stdout


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def check_pin(path, expected):
    top = run(path, "git", "rev-parse", "--show-toplevel", capture=True).decode().strip()
    require(Path(top).resolve() == path, f"Expected an independent checkout at {path}")
    head = run(path, "git", "rev-parse", "HEAD", capture=True).decode().strip()
    require(head == expected, f"{path} is at {head}, expected {expected}")


def checkout(path, url, revision):
    if not path.exists():
        path.mkdir()
        run(path, "git", "init", "--quiet")
        run(path, "git", "config", "core.autocrlf", "false")
        if os.name == "nt":
            run(path, "git", "config", "core.longpaths", "true")
        run(path, "git", "remote", "add", "origin", url)
        run(path, "git", "fetch", "--depth=1", "--no-tags", "origin", revision)
        run(path, "git", "checkout", "--quiet", "--detach", revision)
    check_pin(path, revision)


def build_env(root):
    tools = root / "depot_tools"
    check_pin(tools, PIN["depot_tools"])
    return dict(os.environ, PATH=str(tools) + os.pathsep + os.environ["PATH"],
                DEPOT_TOOLS_UPDATE="0", DEPOT_TOOLS_WIN_TOOLCHAIN="0")


def tool(env, name):
    exe = shutil.which(name, path=env["PATH"])
    require(exe and Path(exe).resolve().is_relative_to(
        Path(env["PATH"].split(os.pathsep)[0]).resolve()), f"Missing pinned {name}")
    return exe


def sync(root, jobs):
    root.mkdir(parents=True, exist_ok=True)
    if not (root / ".gclient").exists():
        require(all(p.name in {"src", "depot_tools"} for p in root.iterdir()),
                "Use an empty workspace or a dedicated Chromium checkout")
    checkout(root / "depot_tools", TOOLS, PIN["depot_tools"])
    checkout(root / "src", PIN["repository"], PIN["revision"])
    env = build_env(root)
    if os.name != "nt":
        run(root, root / "depot_tools/ensure_bootstrap", env=env)
    else:
        run(root, root / "depot_tools/bootstrap/win_tools.bat", env=env)
    gclient = tool(env, "gclient")
    if not (root / ".gclient").exists():
        run(root, gclient, "config", "--unmanaged", PIN["repository"], env=env)
    run(root, gclient, "sync", "--revision", "src@" + PIN["revision"],
        "--no-history", "--nohooks", "-j", str(jobs), env=env)
    run(root, gclient, "runhooks", env=env)
    check_pin(root / "src", PIN["revision"])


def expected_files(src):
    """Replay on pristine Git blobs, independent of the current working tree."""
    require(len(PATCHES) == 3, "Incomplete patch series")
    paths = {m for patch in PATCHES for m in re.findall(
        r"^\+\+\+ b/([^\n]+)$", patch.read_text(encoding="utf-8"), re.M)}
    require(all(re.fullmatch(r"chrome/[\w./-]+", p) and ".." not in p
                for p in paths), "Invalid patch path")
    original = {name: run(src, "git", "show", "HEAD:" + name, capture=True)
                for name in sorted(paths | {ICON})}
    original[MARK] = None
    with tempfile.TemporaryDirectory(prefix="paper-patches-") as tmp:
        for name in paths:
            path = Path(tmp) / name
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(original[name])
        # Keep LF from Chromium's Git blobs even with Windows global autocrlf.
        run(tmp, "git", "-c", "core.autocrlf=false", "apply", "--whitespace=error", *PATCHES)
        expected = {name: (Path(tmp) / name).read_bytes() for name in paths}
    expected.update({name: path.read_bytes() for name, path in ASSETS.items()})
    return original, expected


def prepare(src, mode):
    check_pin(src, PIN["revision"])
    version = (src / "chrome/VERSION").read_text().splitlines()
    require(".".join(v.split("=")[1] for v in version) == PIN["version"],
            "Unexpected chrome/VERSION")
    original, expected = expected_files(src)
    pending = []
    for name, data in expected.items():
        path = src / name
        require(path.resolve() == path and not path.is_symlink(),
                f"Refusing redirected path {name}")
        actual = path.read_bytes() if path.exists() else None
        if actual == data:
            continue
        require(actual == original[name], f"Preserve local edits in {name} first")
        pending.append(name)
    if mode == "apply":
        for name in pending:
            path = src / name
            require((path.read_bytes() if path.exists() else None) == original[name],
                    f"File changed while applying patches to {name}")
            with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
                out.write(expected[name])
            tmp = Path(out.name)
            try:
                if path.exists():
                    shutil.copymode(path, tmp)
                else:
                    tmp.chmod(0o644)
                os.replace(tmp, path)
            finally:
                tmp.unlink(missing_ok=True)
        require(all((src / n).read_bytes() == b for n, b in expected.items()),
                "Patch verification failed")
        print(f"Applied {len(pending)} files")
    elif mode != "check":
        require(not pending, "Run apply first. Missing changes in " + ", ".join(pending))
    print(f"Verified Chromium {PIN['version']} and {len(expected)} fork inputs")


def build(root, jobs, smoke):
    src = root / "src"
    env = build_env(root)
    require(not smoke or sys.platform.startswith("linux"), "Smoke targets require Linux")
    args = (HERE / "dev.gn").read_text().strip()
    existing = src / OUT / "args.gn"
    if existing.exists():
        require(existing.read_text().strip() == args, "Refusing to replace custom GN arguments")
    run(src, "git", "diff", "--check", "--", "chrome")
    run(src, tool(env, "gn"), "gen", OUT, "--args=" + " ".join(args.splitlines()), env=env)
    targets = LINUX_CHECKS if smoke else ["chrome"]
    run(src, tool(env, "autoninja"), "-C", OUT, "-j", str(jobs), *targets, env=env)
    if smoke:
        run(src, sys.executable, "-B", HERE / "check_resources.py", env=env)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["sync", "check", "apply", "verify", "smoke", "build"])
    parser.add_argument("workspace", type=Path, help="Dedicated parent of src and depot_tools")
    parser.add_argument("-j", "--jobs", type=int, default=5)
    args = parser.parse_args()
    require(args.jobs > 0, "Specify a positive job count")
    root = args.workspace.resolve()
    require(not root.is_relative_to(HERE.parent) and not HERE.is_relative_to(root),
            "Choose a separate Chromium workspace outside the Paper checkout")
    if args.action == "sync":
        sync(root, args.jobs)
        return
    prepare(root / "src", args.action)
    if args.action in ("smoke", "build"):
        build(root, args.jobs, args.action == "smoke")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"Paper build stopped. {error}")
