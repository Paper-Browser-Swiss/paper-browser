"""Draw Paper's folded strip and export transparent PNG and Windows ICO files."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
SCALE = 10
CANVAS = (100 * SCALE, 100 * SCALE)
ICON_SIZES = (16, 24, 32, 48, 64, 128, 256)


def curve(start, first, second, end):
    points = []
    for step in range(1, 33):
        t = step / 32
        u = 1 - t
        points.append(tuple(
            u**3 * a + 3 * u**2 * t * b + 3 * u * t**2 * c + t**3 * d
            for a, b, c, d in zip(start, first, second, end)
        ))
    return points


def polygon(draw, points, fill):
    draw.polygon([(round(x * SCALE), round(y * SCALE)) for x, y in points], fill=fill)


def main():
    silhouette = [
        (11, 84), (23, 32),
        *curve((23, 32), (25, 23), (31, 18), (41, 15)),
        (56, 11),
        *curve((56, 11), (75, 6), (89, 15), (92, 31)),
        *curve((92, 31), (96, 50), (85, 64), (67, 69)),
        (42, 75), (40, 84),
        *curve((40, 84), (39, 88), (37, 90), (33, 91)),
        (17, 95),
        *curve((17, 95), (12, 96), (10, 90), (11, 84)),
    ]
    opening = [
        (50, 37), (63, 33),
        *curve((63, 33), (69, 31), (74, 34), (74, 39)),
        *curve((74, 39), (75, 44), (71, 48), (64, 50)),
        (46, 55),
    ]
    alpha = Image.new("L", CANVAS)
    stencil = ImageDraw.Draw(alpha)
    polygon(stencil, silhouette, 255)
    polygon(stencil, opening, 0)

    image = Image.new("RGBA", CANVAS, "#EB4D3D")  # Outside of the curl
    planes = ImageDraw.Draw(image)
    polygon(planes, [(0, 0), (69, 0), (57, 23), (46, 55), (42, 75), (0, 88)], "#FF805F")
    polygon(planes, [(46, 55), (86, 45), (100, 51), (100, 100), (0, 100), (0, 88), (42, 75)], "#BE3048")
    image.putalpha(alpha)

    image.save(ROOT / "assets" / "icon.ico", sizes=[(size, size) for size in ICON_SIZES])
    image.resize((512, 512), Image.Resampling.LANCZOS).save(ROOT / "src" / "ui" / "logo.png", optimize=True)


if __name__ == "__main__":
    main()
