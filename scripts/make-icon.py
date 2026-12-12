"""Render the two paths of Paper's Compact plane for the UI and Windows."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
ICON_SIZES = (16, 24, 32, 48, 64, 128, 256)
# Body, upper wing. The Windows icon always uses the blue pair.
PALETTES = {
    "blue": ("#2878f1", "#80ccff"),
    "pink": ("#c52077", "#ffb8dd"),
    "red": ("#d13945", "#ffb4ba"),
    "green": ("#137c54", "#a6eac4"),
    "light": ("#596982", "#c8d5e2"),
    "dark": ("#eef2ff", "#aabaff"),
    "pink-dark": ("#fff0f9", "#f694cf"),
    "blue-dark": ("#edf4ff", "#94b8ff"),
    "red-dark": ("#fff0f2", "#ff9da9"),
    "green-dark": ("#e9fff4", "#83dfac"),
}


def curve(start, first, second, end):
    points = []
    for step in range(1, 41):
        t = step / 40
        u = 1 - t
        points.append(tuple(
            u**3 * a + 3 * u**2 * t * b + 3 * u * t**2 * c + t**3 * d
            for a, b, c, d in zip(start, first, second, end)
        ))
    return points


# Compact, in the original 100 × 100 SVG coordinates. Draw the body last.
WING = [(5, 45), (94, 9), (56, 49), (42, 53)]
BODY = [
    (94, 9), (71, 87), (58, 65),
    *curve((58, 65), (43, 79), (26, 86), (6, 89)),
    *curve((6, 89), (25, 77), (42, 63), (55, 49)),
]


def render(size, palette):
    resolution = size * (32 if size <= 32 else 8)
    image = Image.new("RGBA", (resolution, resolution))
    draw = ImageDraw.Draw(image)
    # Leave a little more space on the right to balance the heavier body.
    scale = resolution * .95 / (94 - 5)
    x_offset = resolution * .01
    y_offset = resolution * .09
    body, wing = palette
    for shape, ink in ((WING, wing), (BODY, body)):
        draw.polygon([
            (round(x_offset + (x - 5) * scale), round(y_offset + (y - 9) * scale))
            for x, y in shape
        ], fill=ink)
    return image.resize((size, size), Image.Resampling.BOX)


def main():
    ui = ROOT / "src" / "ui"
    for theme, palette in PALETTES.items():
        suffix = "" if theme == "blue" else f"-{theme}"
        render(512, palette).save(ui / f"logo{suffix}.png", optimize=True)
        render(32, palette).save(ui / f"favicon{suffix}.png", optimize=True)
    sizes = [(size, size) for size in ICON_SIZES]
    frames = [render(size, PALETTES["blue"]) for size in ICON_SIZES]
    frames[-1].save(ROOT / "assets" / "icon.ico", sizes=sizes, append_images=frames[:-1])


if __name__ == "__main__":
    main()
