#!/usr/bin/env python3
"""Make the app icons readable when BMW's menu focuses them (dial hover).

BMW draws its own thin orange outline at the edge of the icon picture; apps can't
supply a second 'focused' picture. A full-bleed tile put that outline on the art's
own edge (often orange or bright), so it vanished. Fix: the icon is a smaller tile
inside a transparent margin, with a light rim, so the outline stands clear on the
menu's dark background.

  focus_icons.py icons       write apps/aref_*/icon.png from tools/icons_src/*.png
  focus_icons.py sheet OUT   contact sheet: focus simulation, current vs options
  focus_icons.py docs        rewrite docs/app-icons.png
Run with the finance venv python (PIL, numpy)."""
import glob, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(R, 'tools', 'icons_src')
N = 140
BG = (14, 20, 34)          # BMW menu background, dark blue-black
ORANGE = (255, 106, 0)


def sources():
    return sorted(glob.glob(os.path.join(SRC, 'aref_*.png')))


def current(p):
    return Image.open(p).convert('RGBA')


def inset(src, size=108, rim=3):
    """Option A: the same tile, smaller, in a transparent margin, with a light rim."""
    S = 4
    t = src.resize((size * S, size * S), Image.LANCZOS)
    n = N * S
    out = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    o = (n - size * S) // 2
    out.alpha_composite(t, (o, o))
    a = out.getchannel('A')
    inner = a.filter(ImageFilter.MinFilter(rim * S * 2 + 1))
    ring = ImageChops.subtract(a, inner)                  # rim band at the tile edge
    white = Image.new('RGBA', (n, n), (255, 255, 255, 255))
    white.putalpha(ring.point(lambda v: int(v * .85)))
    out.alpha_composite(white)
    return out.resize((N, N), Image.LANCZOS)


def glyph(src, size=112):
    """Option B: only the white glyph, free standing on transparent ground (like BMW's
    own icons), with a thin tile-coloured halo so it holds its identity."""
    a = np.array(src).astype(float)
    m = a[..., :3].min(axis=2)
    g = np.clip((m - 215) / 30, 0, 1) * (a[..., 3] / 255)
    # drop the soft top sheen: keep only the connected strong core
    g = np.where(g > .5, g, g * .0)
    ys, xs = np.where(g > .5)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    mask = Image.fromarray((g * 255).astype('uint8')).crop((x0, y0, x1 + 1, y1 + 1))
    k = size / max(mask.size)
    mask = mask.resize((round(mask.width * k), round(mask.height * k)), Image.LANCZOS)
    mid = tuple(int(v) for v in np.array(src)[N // 2, 6, :3])   # tile colour near the left edge
    S = 4; n = N * S
    big = mask.resize((mask.width * S, mask.height * S), Image.LANCZOS)
    full = Image.new('L', (n, n), 0)
    full.paste(big, ((n - big.width) // 2, (n - big.height) // 2))
    halo = full.filter(ImageFilter.MaxFilter(5 * S // 2 * 2 + 1)).filter(ImageFilter.GaussianBlur(S))
    out = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    h = Image.new('RGBA', (n, n), mid + (255,)); h.putalpha(halo.point(lambda v: int(v * .95)))
    out.alpha_composite(h)
    w = Image.new('RGBA', (n, n), (255, 255, 255, 255)); w.putalpha(full)
    out.alpha_composite(w)
    return out.resize((N, N), Image.LANCZOS)


OPTIONS = {'inset': inset, 'glyph': glyph}


def focus(icon, scale=1, on=True):
    """One menu cell: icon on BMW's background, focused = thin orange outline at the
    picture's edge plus a faint glow (what BMW draws; assumed at the 140 box edge)."""
    s = scale; n = N * s; pad = 14 * s
    cell = Image.new('RGBA', (n + 2 * pad, n + 2 * pad), BG + (255,))
    ic = icon.resize((n, n), Image.LANCZOS) if s != 1 else icon
    if on:
        gl = Image.new('RGBA', cell.size, (0, 0, 0, 0)); d = ImageDraw.Draw(gl)
        d.rounded_rectangle((pad - s, pad - s, pad + n + s, pad + n + s), 20 * s, outline=ORANGE + (170,), width=5 * s)
        cell.alpha_composite(gl.filter(ImageFilter.GaussianBlur(4 * s)))
    cell.alpha_composite(ic, (pad, pad))
    if on:
        ring = Image.new('RGBA', cell.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ring)
        d.rounded_rectangle((pad, pad, pad + n - 1, pad + n - 1), 18 * s, outline=ORANGE + (255,), width=2 * s)
        cell.alpha_composite(ring)
    return cell


def lum(c):
    c = np.array(c[:3], float) / 255
    c = np.where(c <= .03928, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]


def edge_contrast(icon):
    """Worst-case contrast ratio between the outline colour and the pixels right
    inside it, on a slightly blurred focused cell (arm's length). Outside the outline is
    the dark background for every option, so the inside is what differs."""
    cell = focus(icon, 1, True).filter(ImageFilter.GaussianBlur(1.2)).convert('RGB')
    pad = 14; a = np.array(cell).astype(float)
    ol = lum(ORANGE)
    vals = []
    for t in np.linspace(pad + 20, pad + N - 20, 40):      # sample along the four sides
        for (x, y) in ((t, pad + 5), (t, pad + N - 6), (pad + 5, t), (pad + N - 6, t)):
            vals.append(a[int(y), int(x)])
    ins = np.array(vals)
    r = []
    for v in ins:
        l = lum(v); r.append((max(ol, l) + .05) / (min(ol, l) + .05))
    return float(np.percentile(r, 10)), float(np.mean(r))


def sheet(out):
    srcs = sources()
    rows = [('current', lambda s: s)] + [(k, f) for k, f in OPTIONS.items()]
    from PIL import ImageFont
    f = ImageFont.load_default()
    cw = (N + 28)
    W = 150 + len(srcs) * cw
    H = 0
    parts = []
    for name, fn in rows:
        icons = [fn(current(p)) for p in srcs]
        r1 = Image.new('RGBA', (W, cw * 2), BG + (255,))
        ImageDraw.Draw(r1).text((8, 8), name + '\n(top: not focused\nbottom: focused)', fill=(200, 200, 210), font=f)
        for i, ic in enumerate(icons):
            r1.paste(focus(ic, 1, False), (150 + i * cw, 0)); r1.paste(focus(ic, 1, True), (150 + i * cw, cw))
        parts.append(r1)
        # 2x row: every 3rd icon, focused beside unfocused, to keep the sheet a sane size
        pick = icons[::3]
        c2 = (N * 2 + 28)
        r2 = Image.new('RGBA', (W, c2), BG + (255,))
        ImageDraw.Draw(r2).text((8, 8), name + ' 2x', fill=(200, 200, 210), font=f)
        x = 150
        for ic in pick:
            if x + 2 * c2 > W: break
            r2.paste(focus(ic, 2, False), (x, 0)); r2.paste(focus(ic, 2, True), (x + c2, 0)); x += 2 * c2
        parts.append(r2)
    sh = Image.new('RGBA', (W, sum(p.height for p in parts)), BG + (255,))
    y = 0
    for p in parts: sh.paste(p, (0, y)); y += p.height
    sh.convert('RGB').save(out)
    for name, fn in rows:
        vs = [edge_contrast(fn(current(p))) for p in srcs]
        print('%-8s outline vs inside: worst-10pct %.2f  mean %.2f  (min over apps %.2f)' % (
            name, np.mean([v[0] for v in vs]), np.mean([v[1] for v in vs]), min(v[0] for v in vs)))


def write_icons(kind):
    for p in sources():
        app = os.path.basename(p)[:-4]
        OPTIONS[kind](current(p)).save(os.path.join(R, 'apps', app, 'icon.png'), optimize=True)


def docs():
    ps = [p for p in sources()]
    n = 140; gap = 20
    im = Image.new('RGBA', (len(ps) * (n + gap) + gap, n + 2 * gap), (0, 0, 0, 0))
    bg = Image.new('RGBA', im.size, (28, 30, 36, 255)); bg.alpha_composite(im); im = bg
    for i, p in enumerate(ps):
        ic = Image.open(os.path.join(R, 'apps', os.path.basename(p)[:-4], 'icon.png')).convert('RGBA')
        im.alpha_composite(ic, (gap + i * (n + gap), gap))
    im.save(os.path.join(R, 'docs', 'app-icons.png'), optimize=True)


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'sheet': sheet(sys.argv[2] if len(sys.argv) > 2 else '/tmp/icons_focus.png')
    elif cmd == 'icons': write_icons(sys.argv[2] if len(sys.argv) > 2 else 'inset')
    elif cmd == 'docs': docs()
    else: sys.exit(__doc__)
