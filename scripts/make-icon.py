"""Draw the selected Stencil P and export Paper's themed marks and Windows icon."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
SCALE = 12
CANVAS = (100 * SCALE, 100 * SCALE)
ICON_SIZES = (16, 24, 32, 48, 64, 128, 256)
PALETTES = {
    "pink": ("#6d1747", "#c42a79"),
    "blue": ("#172c70", "#2458d7"),
    "red": ("#6d2026", "#d43642"),
    "green": ("#104b38", "#167b56"),
    "dark": ("#f2eff4", "#aab7ff"),
    "light": ("#242630", "#666e83"),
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


def quadratic(start, control, end):
    first = tuple(a + (b - a) * 2 / 3 for a, b in zip(start, control))
    second = tuple(a + (b - a) * 2 / 3 for a, b in zip(end, control))
    return curve(start, first, second, end)


def polygon(draw, points, fill):
    draw.polygon([(round(x * SCALE), round(y * SCALE)) for x, y in points], fill=fill)


def main():
    stem = [(16, 34), (33, 19), (33, 86), (16, 86)]
    bowl = [
        (44, 13), (59, 13),
        *curve((59, 13), (76, 13), (85, 23), (85, 39)),
        *curve((85, 39), (85, 56), (74, 63), (58, 63)),
        (44, 63), (44, 46), (57, 46),
        *quadratic((57, 46), (68, 46), (68, 39)),
        *quadratic((68, 39), (68, 30), (58, 30)),
        (44, 30),
    ]
    dot = [(74, 76), (85, 76), (85, 87), (74, 87)]
    for theme, (ink, accent) in PALETTES.items():
        image = Image.new("RGBA", CANVAS)
        draw = ImageDraw.Draw(image)
        polygon(draw, stem, ink)
        polygon(draw, bowl, ink)
        polygon(draw, dot, accent)
        left, top, right, bottom = image.getbbox()
        aligned = Image.new("RGBA", CANVAS)
        aligned.paste(image, (round((CANVAS[0] - left - right) / 2), round((CANVAS[1] - top - bottom) / 2)))
        if theme == "blue":
            aligned.save(ROOT / "assets" / "icon.ico", sizes=[(size, size) for size in ICON_SIZES])
        name = "logo.png" if theme == "blue" else f"logo-{theme}.png"
        aligned.resize((512, 512), Image.Resampling.LANCZOS).save(ROOT / "src" / "ui" / name, optimize=True)


if __name__ == "__main__":
    main()
