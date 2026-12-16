"""Draws the launcher icons: webOS's icons and splash screen into
assets/icons/, and the Android wrapper's launcher icons and Android TV
banner into android/app/src/main/res/.

Run from the project root:  python3 scripts/make-icons.py   (or: npm run icons)
Needs Pillow, and npm install (the banner uses the app's display font).

The icon is an original drawing, not the PeerTube logo: a rounded "screen"
holding a play triangle, with three linked dots in the corner standing for
the network of instances. It is drawn large and scaled down, which
antialiases the edges.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path("assets/icons")
ANDROID_RES = Path("android/app/src/main/res")
# Bricolage Grotesque Bold, as on the app's sidebar (WOFF, which Pillow reads).
BANNER_FONT = Path("node_modules/@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-700-normal.woff")
# Android launcher icon sizes per screen density.
ANDROID_ICON_SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
BG = (22, 18, 15)          # --bg in src/styles/app.css
ACCENT = (241, 104, 13)    # --accent
CREAM = (246, 239, 231)    # --text
SCALE = 8                  # drawing resolution = size × SCALE


def draw_mark(size, background=BG):
    """The icon at `size`×`size` pixels (on a transparent square when `background` is None)."""
    s = size * SCALE
    im = Image.new("RGBA", (s, s), background + (255,) if background else (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    def box(x0, y0, x1, y1):
        return [x0 * s, y0 * s, x1 * s, y1 * s]

    # Screen: an orange rounded rectangle.
    d.rounded_rectangle(box(0.12, 0.2, 0.88, 0.76), radius=0.1 * s, fill=ACCENT)
    # Play triangle, slightly right of centre so it looks centred.
    d.polygon([(0.42 * s, 0.33 * s), (0.42 * s, 0.63 * s), (0.66 * s, 0.48 * s)], fill=CREAM)
    # Network: three linked dots under the screen.
    dots = [(0.3, 0.86), (0.5, 0.86), (0.7, 0.86)]
    d.line([(dots[0][0] * s, dots[0][1] * s), (dots[2][0] * s, dots[2][1] * s)], fill=CREAM, width=int(0.02 * s))
    r = 0.045
    for x, y in dots:
        d.ellipse(box(x - r, y - r, x + r, y + r), fill=CREAM)
    im = im.resize((size, size), Image.LANCZOS)
    return im.convert("RGB") if background else im


def splash():
    """Full-screen splash: the mark centred on the app's background."""
    im = Image.new("RGB", (1920, 1080), BG)
    mark = draw_mark(360)
    im.paste(mark, ((1920 - 360) // 2, (1080 - 360) // 2))
    return im


def banner():
    """Android TV launcher banner (320×180 at xhdpi): the mark and the name."""
    w, h = 320, 180
    im = Image.new("RGB", (w * 2, h * 2), BG)
    mark = draw_mark(200)
    im.paste(mark, (40, (h * 2 - 200) // 2))
    d = ImageDraw.Draw(im)
    font = ImageFont.truetype(str(BANNER_FONT), 76)
    left, top, right, bottom = d.textbbox((0, 0), "PeerTube", font=font)
    d.text((262, (h * 2 - (bottom - top)) // 2 - top), "PeerTube", font=font, fill=CREAM)
    return im.resize((w, h), Image.LANCZOS)


def legacy_icon(size):
    """Launcher icon for Android 7 and older: the mark on a rounded square, with a margin."""
    s = size * SCALE
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    margin = int(s * 0.06)
    ImageDraw.Draw(im).rounded_rectangle([margin, margin, s - margin, s - margin], radius=int(s * 0.18), fill=BG + (255,))
    mark = draw_mark(size, background=None).resize((s - 2 * margin, s - 2 * margin), Image.LANCZOS)
    im.alpha_composite(mark, (margin, margin))
    return im.resize((size, size), Image.LANCZOS)


def adaptive_foreground(size):
    """Foreground of the adaptive icon (Android 8+): 108dp, the mark in the 66dp safe zone."""
    canvas = round(size * 108 / 48)
    inner = round(size * 66 / 48)
    im = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    im.alpha_composite(draw_mark(inner, background=None), ((canvas - inner) // 2, (canvas - inner) // 2))
    return im


def monochrome_foreground(size):
    """Themed icon (Android 13+): one colour, so the play triangle is cut out of the screen."""
    canvas = round(size * 108 / 48)
    inner = round(size * 66 / 48)
    s = inner * SCALE
    mask = Image.new("L", (s, s), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0.12 * s, 0.2 * s, 0.88 * s, 0.76 * s], radius=0.1 * s, fill=255)
    d.polygon([(0.42 * s, 0.33 * s), (0.42 * s, 0.63 * s), (0.66 * s, 0.48 * s)], fill=0)
    d.line([(0.3 * s, 0.86 * s), (0.7 * s, 0.86 * s)], fill=255, width=int(0.02 * s))
    r = 0.045
    for x in (0.3, 0.5, 0.7):
        d.ellipse([(x - r) * s, (0.86 - r) * s, (x + r) * s, (0.86 + r) * s], fill=255)
    mark = Image.new("RGBA", (inner, inner), (255, 255, 255, 0))
    mark.putalpha(mask.resize((inner, inner), Image.LANCZOS))
    im = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    im.alpha_composite(mark, ((canvas - inner) // 2, (canvas - inner) // 2))
    return im


def android_icons():
    """Launcher icons for each density (legacy and adaptive), and the TV banner."""
    for density, size in ANDROID_ICON_SIZES.items():
        folder = ANDROID_RES / f"mipmap-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        legacy_icon(size).save(folder / "ic_launcher.png")
        adaptive_foreground(size).save(folder / "ic_launcher_foreground.png")
        monochrome_foreground(size).save(folder / "ic_launcher_monochrome.png")
    folder = ANDROID_RES / "drawable-xhdpi"
    folder.mkdir(parents=True, exist_ok=True)
    banner().save(folder / "banner.png")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "source").mkdir(exist_ok=True)
    draw_mark(80).save(OUT / "icon.png")
    draw_mark(130).save(OUT / "largeIcon.png")
    # A large copy for the Homebrew Channel listing (iconUri).
    draw_mark(512).save(OUT / "source" / "icon-512.png")
    splash().save(OUT / "splash.png")
    android_icons()
    print("icons written to", OUT, "and", ANDROID_RES)
