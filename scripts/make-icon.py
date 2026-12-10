from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

root = Path(__file__).resolve().parents[1]
size = 768
image = Image.new("RGBA", (size, size))
mask = Image.new("L", image.size)
ImageDraw.Draw(mask).rounded_rectangle((42, 42, 726, 726), radius=158, fill=255)

gradient = Image.new("RGBA", image.size)
draw = ImageDraw.Draw(gradient)
for y in range(size):
    t = y / (size - 1)
    color = tuple(round(a + (b - a) * t) for a, b in zip((128, 155, 255), (65, 46, 171)))
    draw.line((0, y, size, y), fill=(*color, 255))
image.paste(gradient, (0, 0), mask)
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((47, 47, 721, 721), radius=154, outline=(183, 198, 255), width=5)

shadow = Image.new("RGBA", image.size)
ImageDraw.Draw(shadow).polygon([(220, 228), (484, 164), (562, 322), (552, 523), (269, 622)], fill=(30, 20, 110, 145))
image.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(23)))
draw = ImageDraw.Draw(image)
draw.polygon([(209, 209), (461, 156), (560, 252), (560, 531), (263, 610)], fill=(205, 216, 255))
draw.polygon([(209, 209), (461, 156), (505, 503), (263, 566)], fill=(247, 249, 255))
draw.polygon([(461, 156), (560, 252), (495, 293)], fill=(168, 184, 253))
draw.polygon([(495, 293), (560, 252), (560, 531), (505, 503)], fill=(224, 232, 255))
draw.line([(214, 210), (459, 161), (491, 291)], fill=(255, 255, 255), width=5)
image.save(root / "assets" / "icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
image.resize((192, 192), Image.Resampling.LANCZOS).save(root / "src" / "ui" / "logo.png", optimize=True)
