"""Draws the webOS launcher icons and splash screen into assets/icons/.

Run from the project root:  python3 scripts/make-icons.py   (or: npm run icons)
Needs Pillow.

The icon is an original drawing, not the PeerTube logo: a rounded "screen"
holding a play triangle, with three linked dots in the corner standing for
the network of instances. It is drawn large and scaled down, which
antialiases the edges.
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path("assets/icons")
BG = (22, 18, 15)          # --bg in src/styles/app.css
ACCENT = (241, 104, 13)    # --accent
CREAM = (246, 239, 231)    # --text
SCALE = 8                  # drawing resolution = size × SCALE


def draw_mark(size):
    """The icon at `size`×`size` pixels."""
    s = size * SCALE
    im = Image.new("RGB", (s, s), BG)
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
    return im.resize((size, size), Image.LANCZOS)


def splash():
    """Full-screen splash: the mark centred on the app's background."""
    im = Image.new("RGB", (1920, 1080), BG)
    mark = draw_mark(360)
    im.paste(mark, ((1920 - 360) // 2, (1080 - 360) // 2))
    return im


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "source").mkdir(exist_ok=True)
    draw_mark(80).save(OUT / "icon.png")
    draw_mark(130).save(OUT / "largeIcon.png")
    # A large copy for the Homebrew Channel listing (iconUri).
    draw_mark(512).save(OUT / "source" / "icon-512.png")
    splash().save(OUT / "splash.png")
    print("icons written to", OUT)
