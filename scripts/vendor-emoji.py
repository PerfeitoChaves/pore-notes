"""Downloads the animated emoji the app offers (the codes in src/data/mediaCatalog.ts) from
Google's Noto Animated Emoji and re-encodes them small into public/emoji, so they play
offline and without asking Google. Run again only when the list changes:
    python3 scripts/vendor-emoji.py
Needs Pillow with WebP support. 96 px covers the sizes the app draws them at (up to
48 px on a 2x screen); the Pillow encoder keeps only what changes between frames.
"""
import os
import re
import sys
import urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'emoji')
SIZE, QUALITY, ALPHA_QUALITY = 96, 60, 40

catalog = open(os.path.join(ROOT, 'src', 'data', 'mediaCatalog.ts'), encoding='utf-8').read()
codes = sorted(set(re.findall(r"code: '([0-9a-f_]+)'", catalog)) | set(re.findall(r'notoemoji/latest/([0-9a-f_]+)/', catalog)))
os.makedirs(OUT, exist_ok=True)
for name in os.listdir(OUT):
    if name.endswith('.webp'):
        os.remove(os.path.join(OUT, name))

total = 0
for code in codes:
    with urllib.request.urlopen(f'https://fonts.gstatic.com/s/e/notoemoji/latest/{code}/512.webp') as res:
        source = Image.open(__import__('io').BytesIO(res.read()))
    frames, durations = [], []
    for i in range(getattr(source, 'n_frames', 1)):
        source.seek(i)
        frames.append(source.convert('RGBA').resize((SIZE, SIZE), Image.LANCZOS))
        durations.append(source.info.get('duration', 30))
    target = os.path.join(OUT, f'{code}.webp')
    frames[0].save(target, save_all=True, append_images=frames[1:], duration=durations, loop=0,
                   quality=QUALITY, alpha_quality=ALPHA_QUALITY, method=6, minimize_size=True, allow_mixed=True)
    total += os.path.getsize(target)
print(f'{len(codes)} emoji, {round(total / 1024)} KB in public/emoji', file=sys.stderr)
