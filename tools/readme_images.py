#!/usr/bin/env python3
"""The README's pictures (docs/readme/): the banner, and each app's screenshot in a rounded frame on a clear background.
Run tools/screens.js first. Needs Pillow."""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); S = R + '/docs/screenshots/'; O = R + '/docs/readme/'
SHOTS = {'hub': 'aref_hub/tiles.png', 'eta': 'aref_eta/cluster.png', 'lyrics': 'aref_carlyrics/lyrics-side-glass.png', 'light': 'aref_ambient/colour.png',
         'climate': 'aref_startclimate/warm.png', 'watch': 'aref_misfire/overview.png', 'hud': 'aref_hud/main.png', 'leaving': 'aref_leaving/main.png',
         'care': 'aref_carcare/items.png', 'tires': 'aref_tires/status.png', 'apps': 'aref_apps/main.png'}


def rounded(size, r):
    m = Image.new('L', (size[0] * 2, size[1] * 2), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] * 2 - 1, size[1] * 2 - 1), r * 2, fill=255)
    return m.resize(size, Image.LANCZOS)


def frame(src, dst, w=1280):
    im = Image.open(S + src).convert('RGB')
    if dst == 'light': im = im.crop((0, 0, 745, 440)); w = 745      # the colours; the right side needs the car's lights
    im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    b = 12; out = Image.new('RGBA', (im.width + 2 * b, im.height + 2 * b), (0, 0, 0, 0))
    out.paste(Image.new('RGB', out.size, '#2a2d36'), (0, 0), rounded(out.size, 34)); out.paste(im, (b, b), rounded(im.size, 24))
    out.save(O + dst + '.png', optimize=True)


# icons for the pages of Car Hub that have none of their own yet: a glyph on a gradient tile, as tools made the others
def icon(name, top, low, glyph):
    n = 560; t = Image.new('RGB', (n, n)); d = ImageDraw.Draw(t)
    for y in range(n): d.line((0, y, n, y), fill=tuple(round(a + (b - a) * y / n) for a, b in zip(top, low)))
    sh = Image.new('L', (n, n), 0); ImageDraw.Draw(sh).ellipse((-n * .3, -n * .75, n * 1.3, n * .42), fill=46); t.paste('white', (0, 0), sh)
    g = Image.new('L', (n, n), 0); glyph(ImageDraw.Draw(g)); s = Image.new('L', (n, n), 0); s.paste(g, (0, 10)); s = s.filter(ImageFilter.GaussianBlur(12)).point(lambda v: v * 0.35)
    t.paste('black', (0, 0), s); t.paste('white', (0, 0), g); o = Image.new('RGBA', (n, n), (0, 0, 0, 0)); o.paste(t, (0, 0), rounded((n, n), 126)); o.resize((140, 140), Image.LANCZOS).save(O + 'icon-%s.png' % name, optimize=True)


def g_hub(d):
    for x in (140, 300):
        for y in (140, 300): d.rounded_rectangle((x, y, x + 120, y + 120), 32, fill=255)


def g_leaving(d):
    d.rounded_rectangle((170, 120, 390, 440), 26, outline=255, width=30); d.polygon([(200, 150), (330, 200), (330, 455), (200, 410)], fill=255); d.ellipse((290, 300, 316, 326), fill=0)


def g_replay(d):
    d.line([(150, 420), (150, 330), (290, 330), (290, 210), (410, 210)], fill=255, width=34, joint='curve'); d.ellipse((112, 382, 188, 458), fill=255); d.ellipse((350, 110, 470, 230), fill=255); d.polygon([(362, 200), (458, 200), (410, 290)], fill=255); d.ellipse((388, 148, 432, 192), fill=0)


def g_touch(d):
    d.ellipse((110, 110, 450, 450), outline=255, width=30); d.line((280, 215, 280, 345), fill=255, width=30); d.polygon([(280, 160), (225, 235), (335, 235)], fill=255); d.polygon([(280, 400), (225, 325), (335, 325)], fill=255)


OWN = {'hub': ((90, 200, 250), (0, 90, 220), g_hub), 'leaving': ((255, 120, 110), (214, 30, 40), g_leaving), 'replay': ((110, 220, 240), (20, 120, 190), g_replay), 'touchpad': ((150, 145, 255), (70, 60, 200), g_touch)}


def banner():
    W, H = 1600, 460; im = Image.new('RGB', (W, H), '#0b0d13'); glow = Image.new('RGB', (W, H), '#0b0d13'); d = ImageDraw.Draw(glow)
    d.ellipse((-200, -260, 620, 380), fill='#143a78'); d.ellipse((980, 120, 1900, 760), fill='#5a2410'); im = glow.filter(ImageFilter.GaussianBlur(130)); d = ImageDraw.Draw(im)
    f = lambda n, s: ImageFont.truetype(os.environ.get('README_FONTS', '/opt/ai-stack/cluster_design') + '/' + n, s)
    d.text((80, 84), 'Apps for BMW iDrive 7', font=f('InterDisplay-Bold.ttf', 84), fill='white')
    d.text((84, 196), 'Lyrics, arrival times, ambient light and car health, on the screens your car already has.', font=f('Inter-Medium.ttf', 32), fill='#b7bdcb')
    ids = ['hub', 'carlyrics', 'eta', 'ambient', 'startclimate', 'carwatch', 'hud', 'leaving', 'replay', 'carcare', 'tires', 'apps', 'explorer']; n = 92; gap = (W - 160 - n * len(ids)) / (len(ids) - 1)
    for i, a in enumerate(ids):
        ic = Image.open(O + 'icon-%s.png' % a if a in OWN else R + '/apps/aref_%s/icon.png' % a).convert('RGBA').resize((n, n), Image.LANCZOS); im.paste(ic, (round(80 + i * (n + gap)), 300), ic)
    for x, c in ((80, '#4aa3ff'), (150, '#1c4fa3'), (220, '#e0352b')): d.rounded_rectangle((x, 56, x + 58, 64), 4, fill=c)
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0)); out.paste(im, (0, 0), rounded((W, H), 40)); out.save(O + 'banner.png', optimize=True)


os.makedirs(O, exist_ok=True)
for k, v in OWN.items(): icon(k, *v)
banner()
for k, v in SHOTS.items(): frame(v, k)
