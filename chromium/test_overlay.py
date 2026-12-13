"""Exercise patch replay against the real pinned Git blobs without editing src."""

from contextlib import redirect_stdout
import io
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch

import paper


def exercise(src):
    paper.check_pin(src, paper.PIN["revision"])
    originals, expected = paper.expected_files(src)
    with tempfile.TemporaryDirectory(prefix="paper-rehearsal-") as directory:
        root = Path(directory).resolve()
        for name, contents in {**originals, "chrome/VERSION": (src / "chrome/VERSION").read_bytes()}.items():
            path = root / name
            path.parent.mkdir(exist_ok=True, parents=True)
            if contents is not None:
                path.write_bytes(contents)

        def snapshot():
            return {name: (root / name).read_bytes() if (root / name).exists() else None
                    for name in originals}

        # Only the source lookup is mocked. Never run apply on the supplied checkout.
        with patch.object(paper, "check_pin"), patch.object(
                paper, "expected_files", return_value=(originals, expected)):
            paper.prepare(root, "check")
            paper.require(snapshot() == originals, "check altered pristine sources")
            page = root / paper.MARK
            page.write_bytes(b"local edit")
            before = snapshot()
            try:
                paper.prepare(root, "apply")
            except ValueError as error:
                paper.require(paper.MARK in str(error), "Unexpected refusal")
            else:
                raise AssertionError("Replaced an untracked local file")
            paper.require(snapshot() == before, "Mutated files before detecting conflict")
            page.unlink()
            paper.prepare(root, "apply")
            paper.require(snapshot() == expected, "Unexpected first application")
            before = {n: (root / n).stat().st_mtime_ns for n in originals}
            with redirect_stdout(io.StringIO()):
                paper.prepare(root, "apply")
            paper.require(before == {n: (root / n).stat().st_mtime_ns for n in originals},
                          "Second application modified files")
            paper.prepare(root, "verify")
            paper.require((root / paper.ICON).read_bytes() == paper.ASSETS[paper.ICON].read_bytes(),
                          "Wrong Windows icon")
            paper.require(page.read_bytes() == paper.ASSETS[paper.MARK].read_bytes(),
                          "Wrong New Tab mark")
            profile = (root / "chrome/browser/profiles/profile.cc").read_text(encoding="utf-8")
            preload = (root / "chrome/browser/preloading/preloading_prefs.cc").read_text(encoding="utf-8")
            paper.require("prefs::kSearchSuggestEnabled,\n      false," in profile,
                          "Suggestions should require opt-in")
            paper.require("static_cast<int>(NetworkPredictionOptions::kDisabled)" in preload,
                          "Preloading should require opt-in")
    print("Passed clean replay, conflict protection, idempotence, identity and privacy checks")


if __name__ == "__main__":
    exercise(Path(sys.argv[1]).resolve() / "src")
