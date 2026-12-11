"""Draw the approved paper plane and export Paper's themed marks and Windows icon."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
SCALE = 8
ICON_SIZES = (16, 24, 32, 48, 64, 128, 256)
PALETTES = {
    "blue": ("#153994", "#134ebe"),
    "pink": ("#88144f", "#c52077"),
    "red": ("#9d1d34", "#d13945"),
    "green": ("#0d563e", "#137c54"),
    "light": ("#333b50", "#596982"),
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


NOSE = (592, 357)
TAIL = (122, 694)
WING = [(219, 516), NOSE, (384, 511), *curve((384, 511), (379, 515), (375, 516), (368, 516))]
FOLD = [NOSE, (465, 615), (439, 559)]
SWEEP = [
    *FOLD,
    *curve((439, 559), (367, 625), (242, 677), TAIL),
    *curve(TAIL, (255, 655), (356, 600), (439, 508)),
    *curve((439, 508), (495, 454), (551, 398), NOSE),
]
SMALL_TAIL = (137, 694)
SMALL_WING = [(206, 520), NOSE, (371, 509), (354, 520)]
SMALL_SWEEP = [
    *FOLD,
    *curve((439, 559), (363, 630), (243, 681), SMALL_TAIL),
    *curve(SMALL_TAIL, (252, 650), (347, 583), (432, 501)),
    *curve((432, 501), (496, 439), (557, 387), NOSE),
]


def render(size, palette, compact=False):
    resolution = size * SCALE
    image = Image.new("RGBA", (resolution, resolution))
    draw = ImageDraw.Draw(image)
    scale = resolution * .88 / (NOSE[0] - TAIL[0])
    # The tapered tail carries less visual weight than the fold and nose.
    x_offset = resolution * .017
    y_offset = resolution * .196
    shapes = (SMALL_WING, SMALL_SWEEP) if compact else (WING, SWEEP)
    for shape, ink in zip(shapes, palette):
        draw.polygon([
            (round(x_offset + (x - TAIL[0]) * scale), round(y_offset + (y - NOSE[1]) * scale))
            for x, y in shape
        ], fill=ink)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def main():
    ui = ROOT / "src" / "ui"
    for theme, palette in PALETTES.items():
        suffix = "" if theme == "blue" else f"-{theme}"
        render(512, palette).save(ui / f"logo{suffix}.png", optimize=True)
        render(32, palette, compact=True).save(ui / f"favicon{suffix}.png", optimize=True)
    sizes = [(size, size) for size in ICON_SIZES]
    frames = [render(size, PALETTES["blue"], compact=size <= 24) for size in ICON_SIZES]
    frames[-1].save(ROOT / "assets" / "icon.ico", sizes=sizes, append_images=frames[:-1])


if __name__ == "__main__":
    main()
