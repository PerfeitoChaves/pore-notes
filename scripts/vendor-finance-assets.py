"""Downloads real brand/bank app icons and physical credit card images for the Finanças module
and saves optimized offline WebP copies into public/finance/brands/ and public/finance/cards/.

Run again only when adding or updating a brand or card preset:
    python3 scripts/vendor-finance-assets.py
    python3 scripts/vendor-finance-assets.py --sheets /path/to/scratch/dir
    python3 scripts/vendor-finance-assets.py --only netflix,nubank

Needs Pillow with WebP support.
"""
import argparse
import io
import json
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRANDS_OUT = os.path.join(ROOT, 'public', 'finance', 'brands')
CARDS_OUT = os.path.join(ROOT, 'public', 'finance', 'cards')

BRAND_SIZE = 128
BRAND_QUALITY = 90
CARD_SIZE = (480, 304)  # ISO 7810 ID-1 (1.58:1)
CARD_QUALITY = 88

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

# Official iOS App Store IDs (country=br) or direct verified official URLs.
# Format: brand_id -> ('itunes', track_id) | ('url', url, optional_pad_bg_rgba_or_None)
BRAND_SOURCES: dict[str, tuple] = {
    # Streaming & Mídia (18)
    'appletv': ('itunes', '1174078549'),
    'netflix': ('itunes', '363590051'),
    'spotify': ('itunes', '324684580'),
    'youtube': ('itunes', '544007664'),
    'youtubemusic': ('itunes', '1017492454'),
    'applemusic': ('itunes', '1108187390'),
    'apple': ('url', 'https://avatars.githubusercontent.com/u/10639145?s=256', (255, 255, 255, 255)),
    'prime': ('itunes', '545519333'),
    'disney': ('itunes', '1446075923'),
    'max': ('itunes', '1666653815'),
    'globoplay': ('itunes', '536321738'),
    'paramount': ('itunes', '1340650234'),
    'crunchyroll': ('itunes', '329913454'),
    'deezer': ('itunes', '292738169'),
    'tidal': ('itunes', '913943275'),
    'twitch': ('itunes', '460177396'),
    'audible': ('itunes', '379693831'),
    'kindle': ('itunes', '302584613'),

    # IA & Apps (27)
    'chatgpt': ('itunes', '6448311069'),
    'claude': ('itunes', '6473753684'),
    'gemini': ('itunes', '6477489729'),
    'icloud': ('url', 'https://www.google.com/s2/favicons?domain=icloud.com&sz=256', (255, 255, 255, 255)),
    'google': ('itunes', '1451784328'),
    'notion': ('itunes', '1232780281'),
    'figma': ('itunes', '1152747299'),
    'github': ('itunes', '1477376905'),
    'cursor': ('url', 'https://www.cursor.com/apple-touch-icon.png', (12, 12, 14, 255)),
    'dropbox': ('itunes', '327630330'),
    'canva': ('itunes', '897446215'),
    'adobe': ('url', 'https://avatars.githubusercontent.com/u/476009?s=256', (255, 255, 255, 255)),
    'microsoft': ('url', 'https://avatars.githubusercontent.com/u/6154722?s=256', (255, 255, 255, 255)),
    'onepassword': ('itunes', '1511601750'),
    'bitwarden': ('itunes', '1137397744'),
    'proton': ('itunes', '979659905'),
    'nordvpn': ('itunes', '905953485'),
    'vercel': ('url', 'https://avatars.githubusercontent.com/u/14985020?s=256', None),
    'supabase': ('url', 'https://avatars.githubusercontent.com/u/54469796?s=256', None),
    'aws': ('itunes', '580990573'),
    'cloudflare': ('url', 'https://avatars.githubusercontent.com/u/314135?s=256', None),
    'linear': ('itunes', '1645587184'),
    'slack': ('itunes', '618783545'),
    'zoom': ('itunes', '546505307'),
    'linkedin': ('itunes', '288429040'),
    'x': ('itunes', '333903271'),
    'duolingo': ('itunes', '570060128'),

    # Games (5)
    'playstation': ('itunes', '410896080'),
    'xbox': ('itunes', '736179781'),
    'nintendo': ('itunes', '1234806557'),
    'steam': ('itunes', '495369748'),
    'discord': ('itunes', '985746746'),

    # Delivery, Transporte & Compras (9)
    'ifood': ('itunes', '483017239'),
    'uber': ('itunes', '368677368'),
    'rappi': ('url', 'https://images.seeklogo.com/logo-png/39/1/rappi-logo-png_seeklogo-397799.png', (255, 255, 255, 255)),
    'ninety9': ('itunes', '553663691'),
    'mercadolivre': ('itunes', '463624852'),
    'amazon': ('itunes', '297606951'),
    'shopee': ('itunes', '1481812175'),
    'airbnb': ('itunes', '401626263'),
    'semparar': ('url', 'https://images.seeklogo.com/logo-png/36/1/sem-parar-logo-png_seeklogo-369391.png', (255, 255, 255, 255)),

    # Bancos (15)
    'nubank': ('itunes', '814456780'),
    'inter': ('url', 'https://images.seeklogo.com/logo-png/51/1/banco-inter-logo-png_seeklogo-516118.png', (255, 255, 255, 255)),
    'itau': ('itunes', '474505665'),
    'bradesco': ('itunes', '336954985'),
    'santander': ('url', 'https://www.google.com/s2/favicons?domain=santander.com&sz=256', (255, 255, 255, 255)),
    'bb': ('itunes', '330984271'),
    'caixa': ('itunes', '490813624'),
    'btg': ('itunes', '1467956990'),
    'c6': ('itunes', '1463463143'),
    'picpay': ('itunes', '561524792'),
    'mercadopago': ('itunes', '925436649'),
    'xp': ('itunes', '1300713021'),
    'wise': ('itunes', '612261027'),
    'nomad': ('itunes', '1485257309'),
    'sicredi': ('itunes', '1041468908'),

    # Telecom & Fitness (6)
    'vivo': ('itunes', '475915064'),
    'claro': ('url', 'https://www.google.com/s2/favicons?domain=claro.com.br&sz=256', (255, 255, 255, 255)),
    'tim': ('itunes', '668591218'),
    'smartfit': ('itunes', '1308265270'),
    'wellhub': ('itunes', '703761434'),
    'strava': ('itunes', '426826309'),
}

# Real physical credit card images (28 presets across all 15 banks).
CARD_SOURCES: dict[str, str] = {
    'nubank': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/793e6d40749952ef40369609e0684bdc.png',
    'nubank-ultravioleta': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/41bd25520f2445222f4d0bb5daf72f83.png',
    'nubank-croma': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/25b9c68e6f3a7c6d526773f452925d8b.png',
    'inter': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/8414743bd7f14264e1815cbe7a3a2bc1.png',
    'inter-black': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/db716f2dcd4fe5005e16ed2642ff790b.png',
    'itau': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/4cfc42b508cb0a57db766c21a8afc1d2.png',
    'itau-uniclass': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/b7e167fcae0a9fd2566bc01bf62381b0.png',
    'itau-personnalite': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/9f34f628e0df3cbd0e036b36d4caa75e.png',
    'bradesco': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/78045f3a0254628b2b386cbf358789ee.png',
    'bradesco-black': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/e73df2b1dfdf94e25b8039ebfa37c1d1.png',
    'santander': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/17a503bfe64943ffa5df1303abf64fab.png',
    'santander-unique': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/02a828008706142a6db591350ccc1b1b.jpg',
    'bb': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/7ef67be320442d1df4d9a3e194ed70a8.jpg',
    'bb-infinite': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/dcc010686707c19bbd5ea59ec53f7fd5.png',
    'caixa': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/d04dbb74e6f6c2adc8649b5acf0cb39e.png',
    'caixa-black': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/3cb6fafaf627ab944c0e51f1a04547cf.jpg',
    'btg': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/5a59ace3ec852780a911e261ee385631.png',
    'btg-platinum': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/da9462bfae4e2a894367b0398ea6995b.png',
    'c6': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/021e61230d3900bea29dfc54c2443188.png',
    'c6-carbon': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/282f62376e7dee24e9b8036f0c53a697.jpg',
    'picpay': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/0ab772e022dc4c7eec97126512e0e3b9.png',
    'picpay-black': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/aed169be467523c68638dc45a8987c75.png',
    'mercadopago': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/82b4f9c6cdef71d6c3078f486aff8a85.png',
    'xp': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/9cec9f331bd29669c91e521df8eda121.png',
    'wise': 'https://d21buns5ku92am.cloudfront.net/69650/images/485520-Wise-card-687922-original-1684892467.png',
    'nomad': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/21db6082967433ce3ae5d7f38e5070d8.png',
    'sicredi': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/b55d8995911df1d65148fde9a178b516.png',
    'sicredi-black': 'https://imgmd.net/image/upload/c_limit,w_600/v1/cartoes/aa7351b83c2ae0dd34f36ba2ebfc3d69.png',
}


def fetch_bytes(url: str, timeout: int = 15) -> bytes:
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return res.read()


def resolve_itunes_urls(ids: list[str]) -> dict[str, str]:
    urls: dict[str, str] = {}
    chunk_size = 40
    for i in range(0, len(ids), chunk_size):
        chunk = ids[i:i + chunk_size]
        lookup_url = f"https://itunes.apple.com/lookup?country=br&id={','.join(chunk)}"
        data = json.loads(fetch_bytes(lookup_url, timeout=20))
        for item in data.get('results', []):
            tid = str(item.get('trackId', ''))
            art = item.get('artworkUrl512') or item.get('artworkUrl100')
            if tid and art:
                # Request PNG 256x256 when possible for cleaner edges
                if art.endswith('512x512bb.jpg'):
                    urls[tid] = art[:-len('512x512bb.jpg')] + '256x256bb.png'
                else:
                    urls[tid] = art
    return urls


def normalize_brand_icon(raw: bytes, pad_bg: tuple | None = None) -> Image.Image:
    im = Image.open(io.BytesIO(raw)).convert('RGBA')
    w, h = im.size
    side = max(w, h)

    # Check if image has meaningful transparency
    alpha = im.getchannel('A')
    alpha_min, _ = alpha.getextrema()

    if pad_bg is not None and alpha_min < 245:
        canvas = Image.new('RGBA', (side, side), pad_bg)
        # Add modest padding if logo touches borders on transparent icon
        inner = int(round(side * 0.86))
        scale = min(inner / w, inner / h)
        nw, nh = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
        resized = im.resize((nw, nh), Image.LANCZOS)
        canvas.alpha_composite(resized, ((side - nw) // 2, (side - nh) // 2))
        out = canvas.resize((BRAND_SIZE, BRAND_SIZE), Image.LANCZOS).convert('RGB')
        return out

    # Full-bleed square crop (for App Store icons & opaque avatars)
    if w != h:
        crop = min(w, h)
        left = (w - crop) // 2
        top = (h - crop) // 2
        im = im.crop((left, top, left + crop, top + crop))

    if alpha_min < 245:
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        im = bg

    return im.resize((BRAND_SIZE, BRAND_SIZE), Image.LANCZOS).convert('RGB')


def trim_card_image(im: Image.Image) -> Image.Image:
    im = im.convert('RGBA')
    alpha = im.getchannel('A')
    alpha_min, _ = alpha.getextrema()

    # Step 1: Trim transparent margins
    if alpha_min < 240:
        mask = alpha.point(lambda a: 255 if a > 16 else 0)
        bbox = mask.getbbox()
        if bbox:
            im = im.crop(bbox)

    # Step 2: Check if outer corners are uniform near-white (typical JPG border padding)
    w, h = im.size
    corners = [
        im.getpixel((0, 0)),
        im.getpixel((w - 1, 0)),
        im.getpixel((0, h - 1)),
        im.getpixel((w - 1, h - 1)),
    ]
    if all(c[3] > 240 and c[0] >= 244 and c[1] >= 244 and c[2] >= 244 for c in corners):
        rgb = im.convert('RGB')
        bg = Image.new('RGB', rgb.size, (255, 255, 255))
        diff = ImageChops.difference(rgb, bg).convert('L')
        mask = diff.point(lambda d: 255 if d > 10 else 0)
        bbox = mask.getbbox()
        if bbox:
            bw = bbox[2] - bbox[0]
            bh = bbox[3] - bbox[1]
            # Only crop if it looks like a real border (keeps at least 55% of both dims)
            if bw >= w * 0.55 and bh >= h * 0.55:
                im = im.crop(bbox)
    return im


def normalize_card_image(raw: bytes) -> Image.Image:
    im = Image.open(io.BytesIO(raw))
    im = trim_card_image(im)

    tw, th = CARD_SIZE
    target_ratio = tw / th
    w, h = im.size
    cur_ratio = w / h

    # Fit using center-crop ("cover") when close to 1.58:1 so the card fills edge-to-edge cleanly
    if cur_ratio > target_ratio:
        new_w = int(round(h * target_ratio))
        left = (w - new_w) // 2
        im = im.crop((left, 0, left + new_w, h))
    elif cur_ratio < target_ratio:
        new_h = int(round(w / target_ratio))
        top = (h - new_h) // 2
        im = im.crop((0, top, w, top + new_h))

    im = im.resize((tw, th), Image.LANCZOS)
    return im.convert('RGBA')


def save_brand(brand_id: str, url: str, pad_bg: tuple | None) -> tuple[str, int, str]:
    raw = fetch_bytes(url)
    img = normalize_brand_icon(raw, pad_bg)
    target = os.path.join(BRANDS_OUT, f'{brand_id}.webp')
    img.save(target, 'WEBP', quality=BRAND_QUALITY, method=6)
    return (brand_id, os.path.getsize(target), 'ok')


def crop_wise_carrier_card(raw: bytes) -> Image.Image:
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    w, h = im.size
    px = im.load()
    rows = [
        y
        for y in range(int(h * 0.35), int(h * 0.65))
        if sum(1 for x in range(int(w * 0.5), int(w * 0.72)) if px[x, y][1] > 120 and px[x, y][1] - px[x, y][2] > 60) > 200
    ]
    cols = [
        x
        for x in range(int(w * 0.5), int(w * 0.72))
        if sum(1 for y in range(rows[0], rows[-1] + 1) if px[x, y][1] > 120 and px[x, y][1] - px[x, y][2] > 60) > 120
    ]
    minx, maxx, miny, maxy = cols[0], cols[-1], rows[0], rows[-1]
    crop = im.crop((minx + 3, miny + 3, maxx - 10, maxy - 3))
    tw, th = CARD_SIZE
    return crop.resize((tw, th), Image.LANCZOS).convert('RGBA')


def save_card(card_id: str, url: str) -> tuple[str, int, str]:
    raw = fetch_bytes(url)
    img = crop_wise_carrier_card(raw) if card_id == 'wise' else normalize_card_image(raw)
    # Keep alpha only if the card genuinely has rounded transparent corners
    alpha_min, _ = img.getchannel('A').getextrema()
    target = os.path.join(CARDS_OUT, f'{card_id}.webp')
    if alpha_min < 250:
        img.save(target, 'WEBP', quality=CARD_QUALITY, method=6)
    else:
        img.convert('RGB').save(target, 'WEBP', quality=CARD_QUALITY, method=6)
    return (card_id, os.path.getsize(target), 'ok')


def make_brands_sheet(out_path: str) -> None:
    ids = sorted(BRAND_SOURCES.keys())
    cols = 10
    rows = (len(ids) + cols - 1) // cols
    cell_w, cell_h = 112, 128
    pad = 16
    sheet = Image.new('RGB', (cols * cell_w + pad * 2, rows * cell_h + pad * 2), (242, 243, 247))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 11)
    except Exception:
        font = ImageFont.load_default()

    for idx, bid in enumerate(ids):
        p = os.path.join(BRANDS_OUT, f'{bid}.webp')
        if not os.path.exists(p):
            continue
        r, c = divmod(idx, cols)
        x = pad + c * cell_w + (cell_w - 84) // 2
        y = pad + r * cell_h + 10
        icon = Image.open(p).convert('RGBA').resize((84, 84), Image.LANCZOS)
        # Draw subtle card frame
        draw.rounded_rectangle([x - 2, y - 2, x + 85, y + 85], radius=18, fill=(255, 255, 255), outline=(210, 214, 222))
        mask = Image.new('L', (84, 84), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, 83, 83], radius=16, fill=255)
        sheet.paste(icon.convert('RGB'), (x, y), mask)
        label = bid[:13]
        draw.text((pad + c * cell_w + 8, y + 92), label, fill=(24, 24, 27), font=font)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    sheet.save(out_path, 'PNG')


def make_cards_sheet(out_path: str) -> None:
    ids = sorted(CARD_SOURCES.keys())
    cols = 4
    rows = (len(ids) + cols - 1) // cols
    cw, ch = 260, 165
    cell_w, cell_h = cw + 24, ch + 38
    pad = 18
    sheet = Image.new('RGB', (cols * cell_w + pad * 2, rows * cell_h + pad * 2), (235, 238, 244))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 13)
    except Exception:
        font = ImageFont.load_default()

    for idx, cid in enumerate(ids):
        p = os.path.join(CARDS_OUT, f'{cid}.webp')
        if not os.path.exists(p):
            continue
        r, c = divmod(idx, cols)
        x = pad + c * cell_w + 12
        y = pad + r * cell_h + 10
        card = Image.open(p).convert('RGBA').resize((cw, ch), Image.LANCZOS)
        bg = Image.new('RGBA', (cw, ch), (235, 238, 244, 255))
        bg.alpha_composite(card)
        sheet.paste(bg.convert('RGB'), (x, y))
        draw.rectangle([x, y, x + cw - 1, y + ch - 1], outline=(200, 205, 214), width=1)
        draw.text((x, y + ch + 6), cid, fill=(24, 24, 27), font=font)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    sheet.save(out_path, 'PNG')


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--sheets', help='Directory to write brands_sheet.png and cards_sheet.png')
    parser.add_argument('--only', help='Comma-separated brand or card IDs to re-fetch')
    args = parser.parse_args()

    only = {s.strip() for s in args.only.split(',') if s.strip()} if args.only else None

    os.makedirs(BRANDS_OUT, exist_ok=True)
    os.makedirs(CARDS_OUT, exist_ok=True)

    selected_brands = {k: v for k, v in BRAND_SOURCES.items() if only is None or k in only}
    selected_cards = {k: v for k, v in CARD_SOURCES.items() if only is None or k in only}

    itunes_ids = [v[1] for v in selected_brands.values() if v[0] == 'itunes']
    itunes_urls = resolve_itunes_urls(itunes_ids) if itunes_ids else {}

    brand_tasks = []
    errors = []
    for bid, spec in selected_brands.items():
        if spec[0] == 'itunes':
            url = itunes_urls.get(spec[1])
            if not url:
                errors.append(f'brand {bid}: missing iTunes artwork for {spec[1]}')
                continue
            brand_tasks.append((bid, url, None))
        else:
            brand_tasks.append((bid, spec[1], spec[2] if len(spec) > 2 else None))

    brand_bytes = 0
    card_bytes = 0
    with ThreadPoolExecutor(max_workers=10) as pool:
        futs = {}
        for bid, url, pad_bg in brand_tasks:
            futs[pool.submit(save_brand, bid, url, pad_bg)] = ('brand', bid)
        for cid, url in selected_cards.items():
            futs[pool.submit(save_card, cid, url)] = ('card', cid)
        for fut in as_completed(futs):
            kind, name = futs[fut]
            try:
                _, size, _ = fut.result()
                if kind == 'brand':
                    brand_bytes += size
                else:
                    card_bytes += size
            except Exception as exc:
                errors.append(f'{kind} {name}: {exc}')

    print(
        f'Brands: {len(brand_tasks)} processed ({brand_bytes / 1024:.1f} KB), '
        f'Cards: {len(selected_cards)} processed ({card_bytes / 1024:.1f} KB), '
        f'Errors: {len(errors)}'
    )
    for err in errors:
        print('  ERR:', err, file=sys.stderr)

    if args.sheets:
        make_brands_sheet(os.path.join(args.sheets, 'brands_sheet.png'))
        make_cards_sheet(os.path.join(args.sheets, 'cards_sheet.png'))
        print(f'Wrote contact sheets to {args.sheets}')

    return 1 if errors else 0


if __name__ == '__main__':
    raise SystemExit(main())
