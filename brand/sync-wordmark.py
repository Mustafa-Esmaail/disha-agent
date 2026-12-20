"""Copy brand-wordmark.svg into the sprite in index.html (and its size onto the <svg> that use it)."""
import re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent / "app" / "public"
svg = (root / "brand-wordmark.svg").read_text(encoding="utf-8")
vb = re.search(r'viewBox="([^"]+)"', svg).group(1)
inner = svg[svg.index(">") + 1 : svg.rindex("</svg>")]
p = root / "index.html"
s = p.read_text(encoding="utf-8")
s = re.sub(r'<symbol id="desha-word".*?</symbol>', lambda m: f'<symbol id="desha-word" viewBox="{vb}">{inner}</symbol>', s, flags=re.S)
w, h = vb.split()[2:]  # the <use> fills the outer box from 0,0, so it gets the size only
s = re.sub(r'<svg class="(brand-word|welcome-word)"[^>]*>', lambda m: f'<svg class="{m.group(1)}" viewBox="0 0 {w} {h}" role="img" aria-label="DESHA">', s)
p.write_text(s, encoding="utf-8")
print("synced", vb)
