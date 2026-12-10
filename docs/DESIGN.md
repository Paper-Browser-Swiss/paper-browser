# Design and assets

Paper's 34-pixel tab strip runs along the window's top edge and shares the row with the Windows caption buttons. The active tab uses the same surface as the 42-pixel address row below. A single separator divides neighboring inactive tabs, and a hairline separates the address row from the page. The address field uses a tint with a focus outline, and the shield and reload controls sit inside it. The start page keeps the wordmark and search field.

The start-page wordmark and artwork resist selection or dragging. The search field keeps normal typing and text selection. Settings uses a local page with a search-provider picker and a clear-data control. The address-bar lock and About Paper open compact panels layered inside the main window. Tabs and visited favorites show site icons.

Favorites appear as compact tiles below the search field. Each tile opens the saved site and has an edit control. The suggestions list opens at the active input and uses a star for a favorite, a globe for a visited site, and a clock for a past search. The input selects only the inline completion in blue so the next keystroke can replace it.

The start page centers the Paper wordmark, search field, and favorites. A palette-tinted treatment keeps the folded-paper artwork visible at the edges. Settings offers four palettes named Paper, Linen, Forest, and Dusk. Each works in System, Light, and Dark mode. Windows determines the mode when System is selected. Paper saves both preferences locally, and its toolbar, start page, settings, suggestions, and dialogs share the colors in `src/ui/themes.css`.

Apple's Liquid Glass guidance inspired the translucent controls, bright edges, and press feedback. Zen Browser's compact mode informed the space given to browsing content. Paper uses its own layout, icon, palette, and start page. Light and dark appearances follow Windows. Reduced-motion and forced-color preferences are supported. [Apple Materials](https://developer.apple.com/design/human-interface-guidelines/materials) · [Apple WWDC design system](https://developer.apple.com/videos/play/wwdc2025/356/) · [Zen Compact Mode](https://docs.zen-browser.app/user-manual/compact-mode).

- `assets/icon.ico` and `src/ui/logo.png` share the temporary folded-sheet mark. Run `python scripts/make-icon.py` with Pillow to regenerate both. The icon embeds common Windows resolutions.
- `src/ui/folds.webp` is an original wallpaper from the built-in image generation tool, encoded locally as WebP and bundled with the installer. The dark appearance layers a gradient over the same artwork.

## Wallpaper prompt

> Create one original wide 16:9 3D-rendered desktop new-tab wallpaper for an elegant minimalist web browser, with no interface and absolutely no text. Inspired by paper sculpture and the color and translucency of glass. Quiet empty pale ice-blue and cool lavender space on the left (especially 0–55% width) and pale background continuing through the top; gently lit crystalline origami: a small number of oversized sweeping folded translucent sheets and arcs, their edges pearl white and lavender, a little cobalt at the lower right. The sculpture enters from the right and rests at the lower-right corner, with a deep periwinkle undertone and soft diffused light, paper-scale edges, fine delicate material, slightly tactile, restrained high-end editorial art direction. Wide crop with breathing room, near-white upper left, some quiet subtle background grain. No hard floor line, people, objects other than folded sheets, frames, device mockups, text, letters, symbols or logos.
