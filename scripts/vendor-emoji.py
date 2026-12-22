"""Downloads the animated emoji the app offers (the codes in src/data/mediaCatalog.ts) from
Google's Noto Animated Emoji and re-encodes them small into public/emoji, so they play
offline and without asking Google. Run again only when the list changes:
    python3 scripts/vendor-emoji.py
Needs Pillow with WebP support. 96 px covers the sizes the app draws them at (up to
48 px on a 2x screen); the Pillow encoder keeps only what changes between frames.

Google's never stop, and a phone draws the screen again for each of their frames. These play
for some five seconds and rest. A few of Google's begin and end on an empty picture, so
here each begins and ends on the frame that looks most like the emoji standing still.
"""
import io
import os
import re
import sys
import urllib.request
from concurrent.futures import ProcessPoolExecutor

from PIL import Image, ImageChops, ImageStat

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'emoji')
SIZE, QUALITY, ALPHA_QUALITY = 96, 60, 40
PLAY_MS = 5000


def fetch(code, name):
    with urllib.request.urlopen(f'https://fonts.gstatic.com/s/e/notoemoji/latest/{code}/{name}') as res:
        return Image.open(io.BytesIO(res.read()))


def small(image):
    return image.convert('RGBA').resize((SIZE, SIZE), Image.LANCZOS)


def on_grey(image):
    return Image.alpha_composite(Image.new('RGBA', image.size, (128, 128, 128, 255)), image).convert('RGB')


def vendor(code):
    source = fetch(code, '512.webp')
    frames, durations = [], []
    for i in range(getattr(source, 'n_frames', 1)):
        source.seek(i)
        frames.append(small(source))
        durations.append(source.info.get('duration', 30))
    still = on_grey(small(fetch(code, '512.png')))
    apart = [sum(ImageStat.Stat(ImageChops.difference(on_grey(frame), still)).sum2) for frame in frames]
    rest = apart.index(min(apart))
    # It goes round, so it may begin anywhere: at its rest, and back to it.
    frames = frames[rest:] + frames[:rest] + [frames[rest]]
    durations = durations[rest:] + durations[:rest] + [durations[rest]]
    target = os.path.join(OUT, f'{code}.webp')
    frames[0].save(target, save_all=True, append_images=frames[1:], duration=durations,
                   loop=max(1, PLAY_MS // sum(durations)), quality=QUALITY, alpha_quality=ALPHA_QUALITY,
                   method=6, minimize_size=True, allow_mixed=True)
    return os.path.getsize(target)


if __name__ == '__main__':
    catalog = open(os.path.join(ROOT, 'src', 'data', 'mediaCatalog.ts'), encoding='utf-8').read()
    codes = sorted(set(re.findall(r"code: '([0-9a-f_]+)'", catalog)) | set(re.findall(r'notoemoji/latest/([0-9a-f_]+)/', catalog)))
    os.makedirs(OUT, exist_ok=True)
    for name in os.listdir(OUT):
        if name.endswith('.webp'):
            os.remove(os.path.join(OUT, name))
    with ProcessPoolExecutor() as pool:
        total = sum(pool.map(vendor, codes))
    print(f'{len(codes)} emoji, {round(total / 1024)} KB in public/emoji', file=sys.stderr)
