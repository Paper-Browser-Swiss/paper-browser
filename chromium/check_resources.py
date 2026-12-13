"""Check the actual Chromium Linux output, including the final GRIT packs."""

import sys
from pathlib import Path

from paper import ASSETS, LINUX_CHECKS, MARK, OUT, require

src = Path.cwd()
sys.path.insert(0, str(src / "tools/grit"))
from grit.format import data_pack

output = src / OUT
gen = output / "gen/chrome"


def resources(name):
    pack = gen / f"{name}.pak"
    ids = {}
    for line in Path(str(pack) + ".info").read_text(encoding="utf-8").splitlines():
        key, value, _ = line.split(",", 2)
        ids[key] = int(value)
    contents = data_pack.ReadDataPack(str(pack)).resources
    return {key: contents[value] for key, value in ids.items()}


for locale, about in (("en-US", "About &Paper Dev"), ("de", "Über &Paper Dev")):
    messages = resources("branded_strings_" + locale)
    for key in ("IDS_PRODUCT_NAME", "IDS_SHORT_PRODUCT_NAME"):
        require(messages[key] == b"Paper Dev", f"Unexpected {key} in {locale}")
    require(messages["IDS_ABOUT"].decode() == about, f"Unexpected About text in {locale}")

page = resources("new_tab_page_resources")
require(page["IDR_NEW_TAB_PAGE_PAPER_MARK_PNG"] == ASSETS[MARK].read_bytes(),
        "Wrong or stale New Tab artwork")
for script in ("new_tab_page_eager.rollup.js", "minified/new_tab_page.rollup.js"):
    bundle = (gen / "browser/resources/new_tab_page" / script).read_bytes()
    require(b"paper-mark.png" in bundle and b"Paper" in bundle, f"Missing wordmark in {script}")
for name in LINUX_CHECKS:
    if name.endswith(".o"):
        with (output / name).open("rb") as obj:
            require(obj.read(4) == b"\x7fELF", f"Missing native Linux object {name}")
print("Verified English and German packs, local plane, both New Tab bundles and Linux objects")
