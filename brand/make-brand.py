"""Build the DESHA brand files from the Reem Kufi font.

Needs: pip install fonttools uharfbuzz brotli pillow
Writes app/public/brand-wordmark.svg (letters + the node alif), the app icons
(app/build/icon.png, icon.ico, app/public/favicon.ico, logo.png), then run sync-wordmark.py.
"""
import pathlib, tempfile
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.basePen import BasePen
from PIL import Image, ImageDraw, ImageChops

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONT = ROOT / "app" / "public" / "fonts" / "reem-kufi-arabic-700-normal.woff2"
TEXT = "ديــشــ"  # the alif is drawn by hand at the end of the last stretch
INK = (14, 26, 33, 255); CREAM = (236, 232, 220, 255); GOLD = (226, 179, 76, 255); LAPIS = (127, 166, 255, 255)

f = TTFont(FONT); f.flavor = None
ttf = pathlib.Path(tempfile.gettempdir()) / "desha-reemkufi.ttf"; f.save(ttf)
gs = f.getGlyphSet(); order = f.getGlyphOrder()
font = hb.Font(hb.Face(hb.Blob.from_file_path(str(ttf))))
buf = hb.Buffer(); buf.add_str(TEXT); buf.guess_segment_properties(); hb.shape(font, buf)

def draw_letters(pen):
    x = 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        gs[order[info.codepoint]].draw(TransformPen(pen, (1, 0, 0, -1, x + pos.x_offset, -pos.y_offset)))
        x += pos.x_advance
    return x

# the node alif, in font units (y down)
S, A = 140, -20; CX = A + S / 2
STEM = (A, -700, A + S, 0)
LINK = [(CX, -680), (CX, -870), (CX - 240, -1060)]; LINK_W = 44
NODE = (CX, -870, 96); SAT = (CX - 240, -1060, 58)

svg_pen = SVGPathPen(gs); width = draw_letters(svg_pen)
minx, miny, maxx, maxy = SAT[0] - SAT[2] - 20, -1150, width + 20, 240
vb = f"{minx:g} {miny} {maxx - minx:g} {maxy - miny}"
pts = " ".join(f"{x:g} {y:g}" for x, y in LINK)
(ROOT / "app" / "public" / "brand-wordmark.svg").write_text(
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="DESHA ديشا">'
    f'<path d="{svg_pen.getCommands()}" fill="currentColor"/>'
    f'<path d="M{STEM[0]:g} 0H{STEM[2]:g}V{STEM[1]}H{STEM[0]:g}Z" fill="currentColor"/>'
    f'<path d="M{pts}" fill="none" stroke="currentColor" stroke-width="{LINK_W}" stroke-linecap="round" stroke-linejoin="round"/>'
    f'<circle cx="{NODE[0]:g}" cy="{NODE[1]}" r="{NODE[2]}" fill="#E2B34C"/>'
    f'<circle cx="{SAT[0]:g}" cy="{SAT[1]}" r="{SAT[2]}" fill="#7FA6FF"/></svg>', encoding="utf-8")

class PolyPen(BasePen):
    """Flattens glyph outlines into polygons for Pillow."""
    def __init__(self, gs): super().__init__(gs); self.polys = []; self.cur = []
    def _moveTo(self, p): self.cur = [p]
    def _lineTo(self, p): self.cur.append(p)
    def _curveToOne(self, a, b, c):
        p0 = self.cur[-1]
        for i in range(1, 13):
            t = i / 12; u = 1 - t
            self.cur.append((u**3*p0[0] + 3*u*u*t*a[0] + 3*u*t*t*b[0] + t**3*c[0], u**3*p0[1] + 3*u*u*t*a[1] + 3*u*t*t*b[1] + t**3*c[1]))
    def _qCurveToOne(self, a, b):
        p0 = self.cur[-1]
        for i in range(1, 9):
            t = i / 8; u = 1 - t
            self.cur.append((u*u*p0[0] + 2*u*t*a[0] + t*t*b[0], u*u*p0[1] + 2*u*t*a[1] + t*t*b[1]))
    def _closePath(self): self.polys.append(self.cur); self.cur = []
    _endPath = _closePath

# one PolyPen per glyph: counters inside a glyph cut out (even-odd), glyphs that overlap join up
glyphs = []
x = 0
for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
    pp = PolyPen(gs); gs[order[info.codepoint]].draw(TransformPen(pp, (1, 0, 0, -1, x + pos.x_offset, -pos.y_offset)))
    glyphs.append(pp.polys); x += pos.x_advance

def icon(size, ss=6):
    s = size * ss; pad = s * 0.09
    scale = (s - 2 * pad) / (maxx - minx)
    oy = (s - (maxy - miny) * scale) / 2
    T = lambda x, y: ((x - minx) * scale + pad, (y - miny) * scale + oy)
    mask = Image.new("1", (s, s), 0)
    for polys in glyphs:
        g = Image.new("1", (s, s), 0)
        for c in polys:
            m = Image.new("1", (s, s), 0); ImageDraw.Draw(m).polygon([T(*p) for p in c], fill=1)
            g = ImageChops.logical_xor(g, m)
        mask = ImageChops.logical_or(mask, g)
    mask = mask.convert("L")
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=s * 0.25, fill=INK)
    im.paste(Image.new("RGBA", (s, s), CREAM), (0, 0), mask)
    d.rectangle([*T(STEM[0], STEM[1]), *T(STEM[2], STEM[3])], fill=CREAM)
    d.line([T(*p) for p in LINK], fill=CREAM, width=max(1, round(LINK_W * scale)), joint="curve")
    for x, y, r in (NODE, SAT):
        (x0, y0), (x1, y1) = T(x - r, y - r), T(x + r, y + r)
        d.ellipse([x0, y0, x1, y1], fill=GOLD if r == NODE[2] else LAPIS)
    return im.resize((size, size), Image.LANCZOS)

app = ROOT / "app"
icon(512).save(app / "build" / "icon.png")
big = icon(256)
big.save(app / "build" / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
big.save(app / "public" / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
icon(128).save(app / "public" / "logo.png")
print("brand built", vb)
