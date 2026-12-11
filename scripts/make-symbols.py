"""Build Paper's local icon fallback with fonttools[woff] and lucide-static-0.577.0.tgz."""
import io
import json
import sys
import tarfile
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

# Match the codepoints used by the Windows toolbar and internal pages.
icons = {
    0xE70D: 'chevron-down', 0xE70E: 'chevron-up', 0xE70F: 'pencil',
    0xE710: 'plus', 0xE712: 'ellipsis', 0xE713: 'settings', 0xE718: 'pin',
    0xE71A: 'x', 0xE721: 'search', 0xE72A: 'arrow-right', 0xE72B: 'arrow-left',
    0xE72C: 'rotate-cw', 0xE734: 'star', 0xE735: 'bookmark-check',
    0xE73E: 'check', 0xE74F: 'volume-x', 0xE767: 'volume-2',
    0xE76B: 'chevron-left', 0xE76C: 'chevron-right', 0xE774: 'globe',
    0xE790: 'palette', 0xE823: 'history', 0xE841: 'pin-off', 0xE890: 'eye',
    0xE896: 'download', 0xE8A1: 'contact', 0xE8BB: 'x', 0xE8D7: 'key-round',
    0xE946: 'info', 0xEA18: 'shield', 0xEA86: 'puzzle',
}
with tarfile.open(sys.argv[1]) as archive:
    codes = json.load(archive.extractfile('package/font/codepoints.json'))
    font = TTFont(io.BytesIO(archive.extractfile('package/font/lucide.ttf').read()), recalcTimestamp=False)

names = font.getBestCmap()
remapped = {code: names[codes[icon]] for code, icon in icons.items()}
selection = subset.Subsetter()
selection.populate(glyphs=list(remapped.values()))
selection.subset(font)
for table in font['cmap'].tables:
    if table.isUnicode():
        table.cmap = remapped.copy()
font.flavor = 'woff2'
font.save(Path(__file__).resolve().parents[1] / 'src/ui/fonts/PaperSymbols.woff2')
