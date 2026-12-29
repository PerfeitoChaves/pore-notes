"""Generates studio-unified offline vector SVG brand icons (80) and credit card artworks (28)
for the Finanças module into public/finance/brands/*.svg and public/finance/cards/*.svg.

Usage:
    python3 scripts/vendor-finance-assets.py
    python3 scripts/vendor-finance-assets.py --only-cards
    python3 scripts/vendor-finance-assets.py --only-brands

Every emitted SVG is pure, self-contained, borderless vector markup (no scripts, no external
hrefs, no baked-in iOS bezels or opaque white squares). Brand marks are normalized inside a
64x64 viewBox with uniform optical padding so they sit natively inside Pore's .fin-badge tiles.
Credit cards are rendered upright in ISO 7810 ID-1 (640x404) with zero fake names or numbers.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRANDS_OUT = os.path.join(ROOT, 'public', 'finance', 'brands')
CARDS_OUT = os.path.join(ROOT, 'public', 'finance', 'cards')

UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

# Target icon span inside the 64x64 transparent brand frame.
ICON_SIZE = 64
DEFAULT_BOX = 42  # ~66% span -> ~17% breathing margin per side
WIDE_BOX = 48     # For wide horizontal wordmarks/emblems (e.g. appletv, aws, hbo, max, prime)

# Verified exact-match external vector sources.
# Format: brand_id -> (url, mode, target_span)
# mode: 'mono:<hex>' replaces fill/currentColor | 'raw' preserves official multicolor
REMOTE_BRAND_SOURCES: dict[str, tuple[str, str, int]] = {
    # Streaming & Mídia
    'appletv': ('https://api.iconify.design/simple-icons/appletv.svg?color=%23ffffff', 'raw', 48),
    'spotify': ('https://api.iconify.design/simple-icons/spotify.svg?color=%23ffffff', 'raw', 42),
    'youtube': ('https://api.iconify.design/simple-icons/youtube.svg?color=%23ffffff', 'raw', 44),
    'youtubemusic': ('https://api.iconify.design/simple-icons/youtubemusic.svg?color=%23ffffff', 'raw', 42),
    'apple': ('https://api.iconify.design/simple-icons/apple.svg?color=%23ffffff', 'raw', 40),
    'prime': ('https://api.iconify.design/cbi/prime-video.svg?color=%23ffffff', 'raw', 48),
    'disney': ('https://api.iconify.design/cbi/disney-plus.svg?color=%23ffffff', 'raw', 46),
    'max': ('https://api.iconify.design/thesvg/hbo-max.svg?color=%23ffffff', 'raw', 48),
    'paramount': ('https://api.iconify.design/simple-icons/paramountplus.svg?color=%23ffffff', 'raw', 42),
    'crunchyroll': ('https://api.iconify.design/simple-icons/crunchyroll.svg?color=%23ffffff', 'raw', 42),
    'deezer': ('https://api.iconify.design/simple-icons/deezer.svg?color=%23ffffff', 'raw', 42),
    'tidal': ('https://api.iconify.design/simple-icons/tidal.svg?color=%23ffffff', 'raw', 42),
    'twitch': ('https://api.iconify.design/simple-icons/twitch.svg?color=%23ffffff', 'raw', 40),
    'audible': ('https://api.iconify.design/simple-icons/audible.svg?color=%23ffffff', 'raw', 44),

    # IA & Apps
    'chatgpt': ('https://api.iconify.design/simple-icons/openai.svg?color=%23ffffff', 'raw', 42),
    'claude': ('https://api.iconify.design/simple-icons/claude.svg?color=%23ffffff', 'raw', 42),
    'gemini': ('https://api.iconify.design/logos/google-gemini-icon.svg', 'raw', 42),
    'icloud': ('https://api.iconify.design/simple-icons/icloud.svg?color=%23007aff', 'raw', 44),
    'google': ('https://api.iconify.design/logos/google-one.svg', 'raw', 42),
    'notion': ('https://api.iconify.design/simple-icons/notion.svg?color=%23ffffff', 'raw', 40),
    'figma': ('https://api.iconify.design/logos/figma.svg', 'raw', 40),
    'github': ('https://api.iconify.design/simple-icons/github.svg?color=%23ffffff', 'raw', 42),
    'cursor': ('https://api.iconify.design/simple-icons/cursor.svg?color=%23ffffff', 'raw', 42),
    'dropbox': ('https://api.iconify.design/simple-icons/dropbox.svg?color=%23ffffff', 'raw', 42),
    'canva': ('https://api.iconify.design/simple-icons/canva.svg?color=%23ffffff', 'raw', 46),
    'adobe': ('https://api.iconify.design/simple-icons/adobe.svg?color=%23ffffff', 'raw', 40),
    'microsoft': ('https://api.iconify.design/logos/microsoft-icon.svg', 'raw', 38),
    'onepassword': ('https://api.iconify.design/simple-icons/1password.svg?color=%23ffffff', 'raw', 42),
    'bitwarden': ('https://api.iconify.design/simple-icons/bitwarden.svg?color=%23ffffff', 'raw', 40),
    'proton': ('https://api.iconify.design/simple-icons/proton.svg?color=%23ffffff', 'raw', 40),
    'nordvpn': ('https://api.iconify.design/simple-icons/nordvpn.svg?color=%23ffffff', 'raw', 42),
    'vercel': ('https://api.iconify.design/simple-icons/vercel.svg?color=%23ffffff', 'raw', 36),
    'supabase': ('https://api.iconify.design/simple-icons/supabase.svg?color=%233ecf8e', 'raw', 40),
    'aws': ('https://api.iconify.design/simple-icons/amazonaws.svg?color=%23ff9900', 'raw', 46),
    'cloudflare': ('https://api.iconify.design/simple-icons/cloudflare.svg?color=%23ffffff', 'raw', 46),
    'linear': ('https://api.iconify.design/simple-icons/linear.svg?color=%23ffffff', 'raw', 40),
    'slack': ('https://api.iconify.design/logos/slack-icon.svg', 'raw', 40),
    'zoom': ('https://api.iconify.design/simple-icons/zoom.svg?color=%23ffffff', 'raw', 48),
    'linkedin': ('https://api.iconify.design/simple-icons/linkedin.svg?color=%23ffffff', 'raw', 40),
    'x': ('https://api.iconify.design/simple-icons/x.svg?color=%23ffffff', 'raw', 36),
    'duolingo': ('https://api.iconify.design/simple-icons/duolingo.svg?color=%23ffffff', 'raw', 44),

    # Games
    'playstation': ('https://api.iconify.design/simple-icons/playstation.svg?color=%23ffffff', 'raw', 44),
    'xbox': ('https://api.iconify.design/simple-icons/xbox.svg?color=%23ffffff', 'raw', 40),
    'nintendo': ('https://api.iconify.design/simple-icons/nintendoswitch.svg?color=%23ffffff', 'raw', 40),
    'steam': ('https://api.iconify.design/simple-icons/steam.svg?color=%23ffffff', 'raw', 42),
    'discord': ('https://api.iconify.design/simple-icons/discord.svg?color=%23ffffff', 'raw', 42),

    # Delivery & Compras
    'ifood': ('https://api.iconify.design/simple-icons/ifood.svg?color=%23ffffff', 'raw', 46),
    'uber': ('https://api.iconify.design/simple-icons/uber.svg?color=%23ffffff', 'raw', 48),
    'mercadolivre': ('https://api.iconify.design/thesvg-color/mercado-libre.svg', 'raw', 46),
    'amazon': ('https://api.iconify.design/simple-icons/amazon.svg?color=%23ff9900', 'raw', 42),
    'shopee': ('https://api.iconify.design/simple-icons/shopee.svg?color=%23ffffff', 'raw', 40),
    'airbnb': ('https://api.iconify.design/simple-icons/airbnb.svg?color=%23ffffff', 'raw', 40),

    # Bancos & Fitness (verified exact matches ONLY)
    'nubank': ('https://api.iconify.design/simple-icons/nubank.svg?color=%23ffffff', 'raw', 44),
    'picpay': ('https://api.iconify.design/simple-icons/picpay.svg?color=%23ffffff', 'raw', 40),
    'mercadopago': ('https://api.iconify.design/simple-icons/mercadopago.svg?color=%23ffffff', 'raw', 44),
    'wise': ('https://api.iconify.design/simple-icons/wise.svg?color=%23163300', 'raw', 40),
    'strava': ('https://api.iconify.design/simple-icons/strava.svg?color=%23ffffff', 'raw', 38),
}

# Extra remote marks used inside credit card SVGs (networks, etc.)
CARD_NETWORK_SOURCES: dict[str, str] = {
    'visa_white': 'https://api.iconify.design/logos/visa.svg',
    'mastercard': 'https://api.iconify.design/logos/mastercard.svg',
    'elo': 'https://api.iconify.design/logos/elo.svg',
}


def fetch_text(url: str, timeout: int = 12) -> str:
    import time
    for attempt in range(4):
        req = urllib.request.Request(url, headers={'User-Agent': UA})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return res.read().decode('utf-8', 'ignore')
        except urllib.error.HTTPError as exc:
            if exc.code in (429, 502, 503, 504) and attempt < 3:
                time.sleep(0.8 * (attempt + 1))
                continue
            raise
    raise RuntimeError(f'Failed to fetch {url}')


def sanitize_svg_inner(raw: str, id_prefix: str) -> tuple[str, list[float]]:
    """Extracts viewBox & safe inner vector markup; prefixes IDs to avoid collisions."""
    raw = re.sub(r'<\?xml[^>]*\?>', '', raw, flags=re.IGNORECASE)
    raw = re.sub(r'<!--.*?-->', '', raw, flags=re.DOTALL)
    raw = re.sub(r'<script\b[^>]*>.*?</script>', '', raw, flags=re.IGNORECASE | re.DOTALL)
    raw = re.sub(r'\son[a-z]+\s*=\s*"[^"]*"', '', raw, flags=re.IGNORECASE)
    raw = re.sub(r"\son[a-z]+\s*=\s*'[^']*'", '', raw, flags=re.IGNORECASE)
    raw = re.sub(r'\s(?:xlink:)?href\s*=\s*"https?:[^"]*"', '', raw, flags=re.IGNORECASE)
    raw = re.sub(r'<title\b[^>]*>.*?</title>', '', raw, flags=re.IGNORECASE | re.DOTALL)

    vb_match = re.search(r'viewBox\s*=\s*["\']([^"\']+)["\']', raw)
    if vb_match:
        vb = [float(x) for x in re.split(r'[\s,]+', vb_match.group(1).strip()) if x]
    else:
        vb = [0.0, 0.0, 24.0, 24.0]

    # Strip outer <svg ...> and </svg>
    inner_m = re.search(r'<svg\b[^>]*>(.*)</svg>', raw, flags=re.DOTALL | re.IGNORECASE)
    inner = inner_m.group(1).strip() if inner_m else raw.strip()

    # Namespace internal IDs so multiple SVGs or embedded card logos never collide
    ids = set(re.findall(r'\bid\s*=\s*"([^"]+)"', inner))
    for old_id in sorted(ids, key=len, reverse=True):
        new_id = f'{id_prefix}_{old_id}'
        inner = inner.replace(f'id="{old_id}"', f'id="{new_id}"')
        inner = inner.replace(f'url(#{old_id})', f'url(#{new_id})')
        inner = inner.replace(f'href="#{old_id}"', f'href="#{new_id}"')

    return inner, vb


def fit_inner_in_square(inner: str, vb: list[float], target_span: float, box: int = ICON_SIZE) -> str:
    """Places inner SVG markup centered inside a box x box canvas with uniform optical margin."""
    vx, vy, vw, vh = vb
    if vw <= 0 or vh <= 0:
        vx, vy, vw, vh = 0.0, 0.0, 24.0, 24.0
    scale = min(target_span / vw, target_span / vh)
    tx = (box - vw * scale) / 2.0 - vx * scale
    ty = (box - vh * scale) / 2.0 - vy * scale
    return f'<g transform="translate({tx:.2f} {ty:.2f}) scale({scale:.4f})">{inner}</g>'


def wrap_brand_svg(body: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{ICON_SIZE}" height="{ICON_SIZE}" '
        f'viewBox="0 0 {ICON_SIZE} {ICON_SIZE}" fill="none" role="img">\n'
        f'  {body}\n'
        f'</svg>\n'
    )


def build_special_remote_brands(probe_dir: str | None = None) -> dict[str, tuple[str, str]]:
    """Extracts clean isolated emblems from official multi-part SVGs.
    Returns mapping id -> (svg_file_content, card_inner_svg_normalized_in_64x64).
    """
    def load_source(name: str, url: str) -> str:
        if probe_dir:
            local = os.path.join(probe_dir, name)
            if os.path.isfile(local):
                return open(local, encoding='utf-8').read()
        return fetch_text(url)

    out: dict[str, tuple[str, str]] = {}

    # 1. Santander: isolate pure flame emblem (subpath 0 before 'm94.387')
    san_raw = load_source('santander.svg', 'https://api.iconify.design/thesvg-color/santander.svg')
    d_match = re.search(r'\bd="([^"]+)"', san_raw)
    if d_match:
        flame_d = d_match.group(1).split('m94.387')[0].strip()
        flame_inner = f'<path fill="#FFFFFF" d="{flame_d}"/>'
        body = fit_inner_in_square(flame_inner, [6, 3, 86, 82], 44)
        out['santander'] = (wrap_brand_svg(body), body)

    # 2. Bradesco: clip strictly to the tree emblem on the left (x <= 24.5) and paint crisp white
    bra_raw = load_source('bradesco.svg', 'https://api.iconify.design/thesvg-color/bradesco.svg')
    bra_d = re.search(r'\bd="([^"]+)"', bra_raw)
    if bra_d:
        emblem = (
            '<defs><clipPath id="bradesco_emblem_clip"><rect x="0" y="0" width="24.8" height="23.2"/></clipPath></defs>'
            f'<g clip-path="url(#bradesco_emblem_clip)"><path fill="#FFFFFF" d="{bra_d.group(1)}"/></g>'
        )
        body = fit_inner_in_square(emblem, [0, 0, 24.8, 23.2], 44)
        out['bradesco'] = (wrap_brand_svg(body), body)

    # 3. Itaú: official rounded navy squircle with crisp white "itaú" letters
    itau_raw = load_source('itau.svg', 'https://api.iconify.design/thesvg-color/itau.svg')
    itau_inner, itau_vb = sanitize_svg_inner(itau_raw, 'itau')
    itau_modern = itau_inner.replace('#1a5493', '#001F60').replace('#fff212', '#FFFFFF')
    body = fit_inner_in_square(itau_modern, itau_vb, 44)
    out['itau'] = (wrap_brand_svg(body), body)

    # 4. TIM: official 3-bar icon painted authentic vibrant red on navy tile
    tim_raw = load_source('tim.svg', 'https://api.iconify.design/cbi/tim-logo.svg')
    tim_inner, tim_vb = sanitize_svg_inner(tim_raw, 'tim')
    tim_colored = tim_inner.replace('currentColor', '#FF2430')
    body = fit_inner_in_square(tim_colored, tim_vb, 40)
    out['tim'] = (wrap_brand_svg(body), body)

    return out


# Handcrafted, crisp geometric vector marks for brands without clean square official SVGs.
# Each entry is inner SVG markup positioned on a 64x64 transparent canvas.
CRAFTED_BRANDS: dict[str, str] = {
    # Authentic two-tone Netflix folded N ribbon
    'netflix': (
        '<path fill="#B20710" d="M18 11h8.8v42H18z"/>'
        '<path fill="#B20710" d="M37.2 11H46v42h-8.8z"/>'
        '<path fill="#E50914" d="M18 11h8.8L46 53h-8.8z"/>'
    ),
    # Apple Music clean white double-beamed music note (no baked rounded square)
    'applemusic': (
        '<path fill="#FFFFFF" d="M44.5 14.2 24.8 18.2c-1.4.3-2.3 1.4-2.3 2.8v18.4c-.9-.4-2-.6-3.2-.4-3.2.5-5.6 2.9-5.3 5.7.3 2.6 2.7 4.4 5.8 4.1 3.3-.4 5.7-2.6 5.7-5.6V26.6l16.2-3.2v12.8c-.9-.4-2-.6-3.2-.4-3.2.5-5.6 2.9-5.3 5.7.3 2.6 2.7 4.4 5.8 4.1 3.3-.4 5.7-2.6 5.7-5.6V16.6c0-1.5-1.2-2.7-2.6-2.4z"/>'
    ),
    # Globoplay bold crisp typographic wordmark emblem
    'globoplay': (
        '<text x="32" y="30" text-anchor="middle" fill="#FFFFFF" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="14" letter-spacing="-0.6">globo</text>'
        '<text x="32" y="45" text-anchor="middle" fill="#FFFFFF" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="700" font-size="15.5" letter-spacing="-0.5">play</text>'
    ),
    # Kindle open book + iconic amber smile arc
    'kindle': (
        '<path stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" d="M32 20c-3.8-2.6-8.4-3.6-14-3.6v20.4c5.6 0 10.2 1 14 3.6 3.8-2.6 8.4-3.6 14-3.6V16.4c-5.6 0-10.2 1-14 3.6zm0 0v20.4"/>'
        '<path stroke="#FF9900" stroke-width="3.2" stroke-linecap="round" d="M18 46.2c8.6 5 19.4 5 28 0"/>'
        '<path stroke="#FF9900" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" d="M43 44.2l4.2 1.2-1.4 4"/>'
    ),
    # Banco do Brasil interlocking diagonal diamond monogram (#0038A8 on #F7D100 yellow)
    'bb': (
        '<g stroke="#0038A8" stroke-width="4.6" stroke-linejoin="miter" stroke-linecap="square" fill="none">'
        '<path d="M22.5 23.5 32 17l9.5 6.5L23.5 36l8.5 5.8 9.5-6.5"/>'
        '<path d="M41.5 40.5 32 47l-9.5-6.5L40.5 28 32 22.2l-9.5 6.5"/>'
        '<path d="M16 28.2l4.8-3.3M48 35.8l-4.8 3.3"/>'
        '</g>'
    ),
    # Caixa Econômica Federal iconic interlocking blue/orange X
    'caixa': (
        '<path fill="#FFFFFF" d="M16.5 16h12.2l11.2 13.8-6.4 5.2L16.5 16z"/>'
        '<path fill="#FFFFFF" d="M47.5 48H35.3L24.1 34.2l6.4-5.2L47.5 48z"/>'
        '<path fill="#F37021" d="M35.3 16h12.2L28.7 48H16.5L35.3 16z"/>'
    ),
    # Banco Inter iconic rising 5-ray sunburst + bold "inter" (cleanly separated)
    'inter': (
        '<g fill="#FFFFFF">'
        '<path d="M8.5 38.6h5.2a5.2 5.2 0 0 0-5.2-5.2v5.2z"/>'
        '<path d="M8.5 25.4l1.5 7 1.4-.3-1-7.1z"/>'
        '<path d="M12.9 26.2l-.9 6.6 1.3.4 1.8-6.4z"/>'
        '<path d="M16.7 28.7l-2.8 5.2 1.1.8 3.5-4.7z"/>'
        '<path d="M19.4 32.3l-4.2 3.3.8 1.1 4.6-2.8z"/>'
        '<text x="41" y="38.2" text-anchor="middle" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="800" font-size="14.5" letter-spacing="-0.7">inter</text>'
        '</g>'
    ),
    # BTG Pactual iconic orbital ring + crisp wordmark
    'btg': (
        '<circle cx="32" cy="32" r="20.5" stroke="#FFFFFF" stroke-width="1.9" stroke-opacity="0.88"/>'
        '<path d="M16 19.5c5.5-5.6 14.5-7.6 22.5-4.8" stroke="#60A5FA" stroke-width="1.9" stroke-linecap="round" opacity="0.7"/>'
        '<text x="32" y="36.8" text-anchor="middle" fill="#FFFFFF" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="700" font-size="15.5" letter-spacing="-0.4">btg</text>'
    ),
    # C6 Bank bold crisp geometric monogram
    'c6': (
        '<text x="32" y="40.5" text-anchor="middle" fill="#FFFFFF" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="900" font-size="25.5" letter-spacing="-1.6">C6</text>'
    ),
    # XP Investimentos bold crisp geometric XP + signature yellow vertical accent bar
    'xp': (
        '<text x="29.5" y="40" text-anchor="middle" fill="#FFFFFF" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="900" font-size="23" letter-spacing="-1.4">XP</text>'
        '<rect x="47.5" y="21" width="3.6" height="22" rx="1.8" fill="#F5C400"/>'
    ),
    # Nomad Global Bank bold 3-bar stylized geometric N (#141416 on #FFD41F)
    'nomad': (
        '<rect x="16" y="16" width="6.6" height="32" rx="3.3" fill="#141416"/>'
        '<rect x="41.4" y="16" width="6.6" height="32" rx="3.3" fill="#141416"/>'
        '<path d="M19.3 19.2 44.7 44.8" stroke="#141416" stroke-width="6.6" stroke-linecap="round"/>'
    ),
    # Sicredi iconic 8-blade botanical pinwheel
    'sicredi': (
        '<g transform="translate(32 32)">'
        '<path fill="#FFFFFF" d="M0-20c4.8 4.4 6.2 11 2.2 15.8C-.6-1.2-2.2-1.2-3.4-2.4-6.4-6.2-5.6-14.6 0-20z" transform="rotate(0)"/>'
        '<path fill="#D9F99D" d="M0-20c4.8 4.4 6.2 11 2.2 15.8C-.6-1.2-2.2-1.2-3.4-2.4-6.4-6.2-5.6-14.6 0-20z" transform="rotate(45)"/>'
        '<path fill="#FFFFFF" d="M0-20c4.8 4.4 6.2 11 2.2 15.8C-.6-1.2-2.2-1.2-3.4-2.4-6.4-6.2-5.6-14.6 0-20z" transform="rotate(90)"/>'
        '<path fill="#D9F99D" d="M0-20c4.8 4.4 6.2 11 2.2 15.8C-.6-1.2-2.2-1.2-3.4-2.4-6.4-6.2-5.6-14.6 0-20z" transform="rotate(135)"/>'
        '<path fill="#FFFFFF" d="M0-20c4.8 4.4 6.2 11 2.2 15.8C-.6-1.2-2.2-1.2-3.4-2.4-6.4-6.2-5.6-14.6 0-20z" transform="rotate(180)"/>'
        '<path fill="#D9F99D" d="M0-20c4.8 4.4 6.2 11 2.2 15.8C-.6-1.2-2.2-1.2-3.4-2.4-6.4-6.2-5.6-14.6 0-20z" transform="rotate(225)"/>'
        '<path fill="#FFFFFF" d="M0-20c4.8 4.4 6.2 11 2.2 15.8C-.6-1.2-2.2-1.2-3.4-2.4-6.4-6.2-5.6-14.6 0-20z" transform="rotate(270)"/>'
        '<path fill="#D9F99D" d="M0-20c4.8 4.4 6.2 11 2.2 15.8C-.6-1.2-2.2-1.2-3.4-2.4-6.4-6.2-5.6-14.6 0-20z" transform="rotate(315)"/>'
        '<circle r="4.8" fill="#2A7B1E"/>'
        '</g>'
    ),
    # Vivo Telefônica friendly silhouette mascot in crisp white
    'vivo': (
        '<circle cx="32" cy="18.2" r="6.2" fill="#FFFFFF"/>'
        '<path d="M18.2 28.4c4.5 1.8 9 2.6 13.8 2.6s9.3-.8 13.8-2.6M32 31v9.4M24.2 49.4 32 40.2l7.8 9.2" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
    ),
    # Claro circle + 3 iconic sun rays
    'claro': (
        '<circle cx="28" cy="36" r="10.2" stroke="#FFFFFF" stroke-width="5.6" fill="none"/>'
        '<g stroke="#FFFFFF" stroke-width="4.4" stroke-linecap="round">'
        '<line x1="28" y1="18.5" x2="28" y2="12"/>'
        '<line x1="40.5" y1="23.5" x2="46.2" y2="17.8"/>'
        '<line x1="45.2" y1="36" x2="51.8" y2="36"/>'
        '</g>'
    ),
    # Rappi iconic wide curved mustache
    'rappi': (
        '<path fill="#FFFFFF" d="M32 30.2c-2.8-5.4-10.2-6.8-15.4-2.8-3.4 2.6-5.2 7.2-4.2 10.6.4 1.3 1.4 1.7 2.4 1 2.2-1.5 4.4-1.7 6.8-.9 3.6 1.2 7.2 1 10.4-1.6 3.2 2.6 6.8 2.8 10.4 1.6 2.4-.8 4.6-.6 6.8.9 1 .7 2 .3 2.4-1 1-3.4-.8-8-4.2-10.6-5.2-4-12.6-2.6-15.4 2.8z"/>'
    ),
    # 99 bold twin geometric numerals
    'ninety9': (
        '<text x="32" y="42.5" text-anchor="middle" fill="#141416" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="900" font-size="30" letter-spacing="-2.4">99</text>'
    ),
    # Sem Parar bold dynamic up-arrow emblem + toll wave arc
    'semparar': (
        '<path d="M21 17.5a15 15 0 0 1 22 0" stroke="#FFFFFF" stroke-width="3.6" stroke-linecap="round" fill="none" opacity="0.88"/>'
        '<path fill="#FFFFFF" d="M32 20.5 46.5 36.2h-8.8V51H26.3V36.2h-8.8L32 20.5z"/>'
    ),
    # Smart Fit bold wordmark + energetic smile arc
    'smartfit': (
        '<text x="32" y="34" text-anchor="middle" fill="#141416" font-family="Inter, -apple-system, BlinkMacSystemFont, sans-serif" font-weight="900" font-size="14.5" letter-spacing="-0.6">smart</text>'
        '<path d="M16 40.5c9.6 5.6 22.4 5.6 32 0" stroke="#141416" stroke-width="4.2" stroke-linecap="round" fill="none"/>'
    ),
    # Wellhub iconic 7-petal wellness bloom
    'wellhub': (
        '<g transform="translate(32 32)" fill="#FFFFFF">'
        '<ellipse cx="0" cy="-12" rx="4.2" ry="8.4" transform="rotate(0)"/>'
        '<ellipse cx="0" cy="-12" rx="4.2" ry="8.4" transform="rotate(51.4)"/>'
        '<ellipse cx="0" cy="-12" rx="4.2" ry="8.4" transform="rotate(102.8)"/>'
        '<ellipse cx="0" cy="-12" rx="4.2" ry="8.4" transform="rotate(154.3)"/>'
        '<ellipse cx="0" cy="-12" rx="4.2" ry="8.4" transform="rotate(205.7)"/>'
        '<ellipse cx="0" cy="-12" rx="4.2" ry="8.4" transform="rotate(257.1)"/>'
        '<ellipse cx="0" cy="-12" rx="4.2" ry="8.4" transform="rotate(308.6)"/>'
        '<circle r="4.2" fill="#DB2B53"/>'
        '</g>'
    ),
}


# ──────────────────── Credit Card Artwork Primitives (640 x 404) ────────────────────

def svg_emv_chip(x: float = 52, y: float = 152, tone: str = 'silver') -> str:
    palettes = {
        'silver': ('#F1F5F9', '#CBD5E1', '#94A3B8', '#475569'),
        'gold': ('#FEF08A', '#E5B94C', '#B78428', '#78500F'),
        'gunmetal': ('#94A3B8', '#64748B', '#475569', '#1E293B'),
    }
    c1, c2, c3, stroke = palettes.get(tone, palettes['silver'])
    gid = f'chip_{tone}_{int(x)}_{int(y)}'
    return (
        f'<defs><linearGradient id="{gid}" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0%" stop-color="{c1}"/><stop offset="52%" stop-color="{c2}"/><stop offset="100%" stop-color="{c3}"/>'
        f'</linearGradient></defs>'
        f'<g transform="translate({x} {y})">'
        f'<rect width="74" height="54" rx="10" fill="url(#{gid})" stroke="{stroke}" stroke-opacity="0.45" stroke-width="1.2"/>'
        f'<path d="M0 18h26M0 36h26M48 18h26M48 36h26M26 0v54M48 0v54M26 27h22" stroke="{stroke}" stroke-opacity="0.48" stroke-width="1.35" fill="none"/>'
        f'<rect x="26" y="14" width="22" height="26" rx="5" fill="none" stroke="{stroke}" stroke-opacity="0.48" stroke-width="1.3"/>'
        f'</g>'
    )


def svg_nfc(x: float, y: float, color: str = '#FFFFFF', opacity: float = 0.85, scale: float = 1.0) -> str:
    return (
        f'<g transform="translate({x} {y}) scale({scale})" fill="none" stroke="{color}" '
        f'stroke-opacity="{opacity}" stroke-width="3.2" stroke-linecap="round">'
        '<path d="M6 12a9 9 0 0 1 0 14"/>'
        '<path d="M13.5 7.5a16 16 0 0 1 0 23"/>'
        '<path d="M21 3a23 23 0 0 1 0 32"/>'
        '</g>'
    )


def svg_mastercard(x: float, y: float, style: str = 'color', label_color: str = '#FFFFFF') -> str:
    if style == 'silver':
        return (
            f'<g transform="translate({x} {y})">'
            '<circle cx="28" cy="24" r="22" fill="#94A3B8" fill-opacity="0.88"/>'
            '<circle cx="56" cy="24" r="22" fill="#E2E8F0" fill-opacity="0.82"/>'
            '<path d="M42 6.8a22 22 0 0 1 0 34.4a22 22 0 0 1 0-34.4z" fill="#CBD5E1" fill-opacity="0.9"/>'
            f'<text x="42" y="61" text-anchor="middle" fill="{label_color}" fill-opacity="0.72" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="11.5" letter-spacing="0.4">mastercard</text>'
            '</g>'
        )
    return (
        f'<g transform="translate({x} {y})">'
        '<circle cx="28" cy="24" r="22" fill="#EB001B"/>'
        '<circle cx="56" cy="24" r="22" fill="#F79E1B"/>'
        '<path d="M42 6.8a22 22 0 0 1 0 34.4a22 22 0 0 1 0-34.4z" fill="#FF5F00"/>'
        f'<text x="42" y="61" text-anchor="middle" fill="{label_color}" fill-opacity="0.85" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="11.5" letter-spacing="0.4">mastercard</text>'
        '</g>'
    )


def svg_visa(x: float, y: float, color: str = '#FFFFFF', tier: str | None = None) -> str:
    tier_el = ''
    if tier:
        tier_el = (
            f'<text x="96" y="48" text-anchor="end" fill="{color}" fill-opacity="0.78" '
            f'font-family="Inter, -apple-system, sans-serif" font-weight="500" font-size="14" letter-spacing="1.6">{tier}</text>'
        )
    return (
        f'<g transform="translate({x} {y})">'
        f'<text x="96" y="30" text-anchor="end" fill="{color}" font-family="Inter, -apple-system, sans-serif" font-weight="900" font-style="italic" font-size="38" letter-spacing="-1.6">VISA</text>'
        f'{tier_el}'
        '</g>'
    )


def svg_elo(x: float, y: float) -> str:
    return (
        f'<g transform="translate({x} {y})">'
        '<path d="M22 4a18 18 0 0 1 17 12l-7.2 2.4a10.5 10.5 0 0 0-10-6.8z" fill="#EF4123"/>'
        '<path d="M39.5 18a18 18 0 0 1-8.5 21.5l-4-6.4a10.5 10.5 0 0 0 5.1-12.5z" fill="#00A4E0"/>'
        '<path d="M29 40.5A18 18 0 0 1 4 23l7.5-1.2a10.5 10.5 0 0 0 14.3 12z" fill="#FFCB05"/>'
        '<text x="48" y="32" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="34" letter-spacing="-1.5">elo</text>'
        '</g>'
    )


def build_card_svg(card_id: str, bank_marks: dict[str, str]) -> str:
    """Renders an upright, ultra-crisp 640x404 vector credit card for one of the 28 presets."""
    gloss = (
        '<linearGradient id="cg_sheen" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.16"/>'
        '<stop offset="38%" stop-color="#FFFFFF" stop-opacity="0.03"/>'
        '<stop offset="68%" stop-color="#000000" stop-opacity="0"/>'
        '<stop offset="100%" stop-color="#000000" stop-opacity="0.22"/>'
        '</linearGradient>'
    )
    sheen_rect = '<rect width="640" height="404" fill="url(#cg_sheen)"/>'

    def put_brand(bid: str, x: float, y: float, scale: float) -> str:
        mark = bank_marks.get(bid, '')
        if not mark:
            return ''
        return f'<g transform="translate({x} {y}) scale({scale})">{mark}</g>'

    def card_shell(defs_extra: str, bg: str, content: str, show_sheen: bool = True) -> str:
        raw = (
            '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="404" viewBox="0 0 640 404" fill="none" role="img">\n'
            f'  <defs>{gloss}{defs_extra}</defs>\n'
            f'  {bg}\n'
            f'  {content}\n'
            f'  {sheen_rect if show_sheen else ""}\n'
            '</svg>\n'
        )
        prefix = card_id.replace('-', '_')
        ids = sorted(set(re.findall(r'\bid="([^"]+)"', raw)), key=len, reverse=True)
        for old_id in ids:
            new_id = f'{prefix}_{old_id}'
            raw = raw.replace(f'id="{old_id}"', f'id="{new_id}"')
            raw = raw.replace(f'url(#{old_id})', f'url(#{new_id})')
            raw = raw.replace(f'href="#{old_id}"', f'href="#{new_id}"')
        return raw

    # ── Nubank (3) ──
    if card_id == 'nubank':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#9B26E8"/><stop offset="52%" stop-color="#7B0DC6"/><stop offset="100%" stop-color="#53068F"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="540" cy="40" r="210" fill="#B55CF5" fill-opacity="0.16"/>'
        return card_shell(defs, bg, (
            put_brand('nubank', 488, 34, 1.55)
            + svg_emv_chip(52, 160, 'silver')
            + svg_nfc(142, 168, '#FFFFFF', 0.85, 1.0)
            + svg_mastercard(502, 294, 'color')
            + '<text x="54" y="346" fill="#FFFFFF" fill-opacity="0.82" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="16" letter-spacing="1.2">GOLD · PLATINUM</text>'
        ))
    if card_id == 'nubank-ultravioleta':
        defs = (
            '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3B1A6E"/><stop offset="46%" stop-color="#1E0E38"/><stop offset="100%" stop-color="#0A0612"/></linearGradient>'
            '<linearGradient id="uv_bar" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#A78BFA" stop-opacity="0.9"/><stop offset="100%" stop-color="#C4B5FD" stop-opacity="0.2"/></linearGradient>'
        )
        bg = '<rect width="640" height="404" fill="url(#bg)"/><ellipse cx="180" cy="70" rx="280" ry="180" fill="#7C3AED" fill-opacity="0.24"/><rect x="52" y="302" width="140" height="1.6" fill="url(#uv_bar)"/>'
        nu_silver = bank_marks.get('nubank', '').replace('#ffffff', '#D8D4E6').replace('#FFFFFF', '#D8D4E6')
        return card_shell(defs, bg, (
            f'<g transform="translate(488 34) scale(1.55)">{nu_silver}</g>'
            + svg_emv_chip(52, 158, 'gunmetal')
            + svg_nfc(142, 166, '#E2E8F0', 0.72, 1.0)
            + '<text x="52" y="336" fill="#E9D5FF" fill-opacity="0.9" font-family="Inter, -apple-system, sans-serif" font-weight="500" font-size="22" letter-spacing="0.4">ultravioleta</text>'
            + '<text x="52" y="356" fill="#C4B5FD" fill-opacity="0.62" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="11.5" letter-spacing="2.2">METAL · BLACK</text>'
            + svg_mastercard(502, 294, 'silver')
        ))
    if card_id == 'nubank-croma':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#E7E0D4"/><stop offset="48%" stop-color="#C9BDA8"/><stop offset="100%" stop-color="#9A8E7B"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="520" cy="340" r="240" fill="#FFFFFF" fill-opacity="0.2"/>'
        nu_dark = bank_marks.get('nubank', '').replace('#ffffff', '#4C1D95').replace('#FFFFFF', '#4C1D95')
        return card_shell(defs, bg, (
            f'<g transform="translate(488 34) scale(1.55)">{nu_dark}</g>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#3B1A6E', 0.72, 1.0)
            + '<text x="52" y="346" fill="#3B1A6E" fill-opacity="0.78" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="15" letter-spacing="2.4">CROMA · PLATINUM</text>'
            + svg_mastercard(502, 294, 'color', '#2E1065')
        ))

    # ── Inter (2) ──
    if card_id == 'inter':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FF9A2E"/><stop offset="52%" stop-color="#FF7A00"/><stop offset="100%" stop-color="#E65100"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="110" cy="370" r="220" fill="#FFB347" fill-opacity="0.22"/>'
        return card_shell(defs, bg, (
            '<text x="590" y="78" text-anchor="end" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="38" letter-spacing="-1.6">inter</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#FFFFFF', 0.85, 1.0)
            + '<text x="52" y="346" fill="#FFFFFF" fill-opacity="0.86" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="15" letter-spacing="1.6">GOLD · PLATINUM</text>'
            + svg_mastercard(502, 294, 'color')
        ))
    if card_id == 'inter-black':
        defs = (
            '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#27272A"/><stop offset="55%" stop-color="#141416"/><stop offset="100%" stop-color="#09090B"/></linearGradient>'
            '<pattern id="hatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><line x1="0" y1="0" x2="0" y2="12" stroke="#FFFFFF" stroke-opacity="0.035" stroke-width="2"/></pattern>'
        )
        bg = '<rect width="640" height="404" fill="url(#bg)"/><rect width="640" height="404" fill="url(#hatch)"/>'
        return card_shell(defs, bg, (
            '<text x="590" y="76" text-anchor="end" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="36" letter-spacing="-1.5">inter</text>'
            + '<text x="590" y="100" text-anchor="end" fill="#FF7A00" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="16" letter-spacing="1.6">prime</text>'
            + svg_emv_chip(52, 158, 'gunmetal')
            + svg_nfc(142, 166, '#E4E4E7', 0.72, 1.0)
            + '<text x="52" y="346" fill="#A1A1AA" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="13" letter-spacing="2.4">MASTERCARD BLACK</text>'
            + svg_mastercard(502, 294, 'silver')
        ))

    # ── Itaú (3) ──
    if card_id == 'itau':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FF8C1A"/><stop offset="52%" stop-color="#EC7000"/><stop offset="100%" stop-color="#C85300"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="520" cy="360" r="210" fill="#FFB347" fill-opacity="0.18"/>'
        return card_shell(defs, bg, (
            put_brand('itau', 494, 34, 1.5)
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#FFFFFF', 0.85, 1.0)
            + '<text x="52" y="346" fill="#FFFFFF" fill-opacity="0.9" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="16" letter-spacing="1.8">PLATINUM</text>'
            + svg_mastercard(502, 294, 'color')
        ))
    if card_id == 'itau-uniclass':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1E293B"/><stop offset="50%" stop-color="#0F172A"/><stop offset="100%" stop-color="#05070C"/></linearGradient>'
        bg = (
            '<rect width="640" height="404" fill="url(#bg)"/>'
            '<rect x="360" y="60" width="220" height="220" rx="44" fill="none" stroke="#FFFFFF" stroke-opacity="0.05" stroke-width="2"/>'
            '<rect x="400" y="100" width="220" height="220" rx="44" fill="none" stroke="#FFFFFF" stroke-opacity="0.04" stroke-width="2"/>'
        )
        return card_shell(defs, bg, (
            '<text x="52" y="72" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="25" letter-spacing="-0.6">Itaú <tspan font-weight="400" fill="#CBD5E1">Uniclass</tspan></text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(550, 48, '#FFFFFF', 0.72, 0.92)
            + '<text x="52" y="346" fill="#94A3B8" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="15" letter-spacing="2.4">BLACK</text>'
            + svg_mastercard(502, 294, 'silver')
        ))
    if card_id == 'itau-personnalite':
        defs = (
            '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#181920"/><stop offset="52%" stop-color="#0D0E12"/><stop offset="100%" stop-color="#060709"/></linearGradient>'
            '<pattern id="flute" width="12" height="12" patternUnits="userSpaceOnUse"><line x1="6" y1="0" x2="6" y2="12" stroke="#D6B97A" stroke-opacity="0.07" stroke-width="1.5"/></pattern>'
        )
        bg = '<rect width="640" height="404" fill="url(#bg)"/><rect width="640" height="404" fill="url(#flute)"/><rect x="0" y="0" width="8" height="404" fill="#C9A255" fill-opacity="0.85"/>'
        return card_shell(defs, bg, (
            '<text x="52" y="68" fill="#E6CFA0" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="26" letter-spacing="-0.6">Itaú</text>'
            + '<text x="52" y="92" fill="#E6CFA0" fill-opacity="0.82" font-family="Inter, -apple-system, sans-serif" font-weight="400" font-size="18" letter-spacing="0.4">Personnalité</text>'
            + svg_emv_chip(52, 162, 'gold')
            + svg_nfc(550, 48, '#E6CFA0', 0.72, 0.92)
            + '<text x="52" y="346" fill="#C9A255" fill-opacity="0.82" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="13" letter-spacing="2.6">MASTERCARD BLACK</text>'
            + svg_mastercard(502, 294, 'silver')
        ))

    # ── Bradesco (2) ──
    if card_id == 'bradesco':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#D90B32"/><stop offset="55%" stop-color="#9E0622"/><stop offset="100%" stop-color="#450A14"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><polygon points="340,0 640,0 640,260 480,404" fill="#FFFFFF" fill-opacity="0.06"/>'
        return card_shell(defs, bg, (
            put_brand('bradesco', 46, 36, 1.05)
            + '<text x="116" y="79" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="25" letter-spacing="-0.6">bradesco</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#FFFFFF', 0.8, 1.0)
            + svg_visa(492, 318, '#FFFFFF', 'INFINITE')
        ))
    if card_id == 'bradesco-black':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#232327"/><stop offset="55%" stop-color="#111114"/><stop offset="100%" stop-color="#050507"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><rect x="0" y="396" width="640" height="8" fill="#CC092F" fill-opacity="0.88"/>'
        return card_shell(defs, bg, (
            put_brand('bradesco', 46, 36, 1.05)
            + '<text x="116" y="79" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="25" letter-spacing="-0.6">bradesco</text>'
            + '<text x="588" y="72" text-anchor="end" fill="#E4E4E7" fill-opacity="0.8" font-family="Inter, -apple-system, sans-serif" font-weight="500" font-size="16" letter-spacing="2.2">BLACK</text>'
            + svg_emv_chip(52, 158, 'gunmetal')
            + svg_nfc(142, 166, '#D4D4D8', 0.72, 1.0)
            + svg_mastercard(502, 294, 'silver')
        ))

    # ── Santander (2) ──
    if card_id == 'santander':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#EC0000"/><stop offset="56%" stop-color="#B80000"/><stop offset="100%" stop-color="#690000"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="560" cy="40" r="240" fill="#FF4D4D" fill-opacity="0.16"/>'
        return card_shell(defs, bg, (
            put_brand('santander', 46, 38, 0.95)
            + '<text x="108" y="79" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="24" letter-spacing="-0.4">Santander</text>'
            + '<text x="588" y="72" text-anchor="end" fill="#FFFFFF" fill-opacity="0.88" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="15" letter-spacing="2.6">ELITE</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#FFFFFF', 0.82, 1.0)
            + svg_mastercard(502, 294, 'color')
        ))
    if card_id == 'santander-unique':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#29171A"/><stop offset="52%" stop-color="#140D0E"/><stop offset="100%" stop-color="#070506"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><line x1="0" y1="290" x2="640" y2="90" stroke="#EC0000" stroke-opacity="0.22" stroke-width="1.8"/>'
        return card_shell(defs, bg, (
            put_brand('santander', 46, 38, 0.95)
            + '<text x="108" y="79" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="24" letter-spacing="-0.4">Santander</text>'
            + '<text x="588" y="74" text-anchor="end" fill="#F8FAFC" fill-opacity="0.85" font-family="Inter, -apple-system, sans-serif" font-weight="400" font-size="17" letter-spacing="4.6">UNIQUE</text>'
            + svg_emv_chip(52, 158, 'gunmetal')
            + svg_nfc(142, 166, '#E2E8F0', 0.72, 1.0)
            + svg_mastercard(502, 294, 'silver')
        ))

    # ── Banco do Brasil (2) ──
    if card_id == 'bb':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#FFEE38"/><stop offset="56%" stop-color="#F7D100"/><stop offset="100%" stop-color="#E6BA00"/></linearGradient>'
        bg = (
            '<rect width="640" height="404" fill="url(#bg)"/>'
            '<path d="M290 0L460 170L290 340L120 170Z" fill="none" stroke="#0038A8" stroke-opacity="0.06" stroke-width="18"/>'
        )
        return card_shell(defs, bg, (
            put_brand('bb', 42, 30, 1.35)
            + '<text x="588" y="72" text-anchor="end" fill="#0038A8" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="28" letter-spacing="-0.8">ourocard</text>'
            + '<text x="588" y="96" text-anchor="end" fill="#0038A8" fill-opacity="0.8" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="15">Fácil</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#0038A8', 0.78, 1.0)
            + svg_visa(492, 318, '#0038A8')
        ))
    if card_id == 'bb-infinite':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1E2028"/><stop offset="55%" stop-color="#0E0F14"/><stop offset="100%" stop-color="#06070A"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><path d="M380 0L640 260M300 404L540 164" stroke="#D4AF37" stroke-opacity="0.34" stroke-width="1.6"/>'
        bb_gold = bank_marks.get('bb', '').replace('#0038A8', '#E2BF59')
        return card_shell(defs, bg, (
            f'<g transform="translate(42 30) scale(1.35)">{bb_gold}</g>'
            + '<text x="588" y="72" text-anchor="end" fill="#E2BF59" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="24" letter-spacing="0.4">ourocard</text>'
            + svg_emv_chip(52, 158, 'gold')
            + svg_nfc(142, 166, '#E2BF59', 0.78, 1.0)
            + svg_visa(492, 318, '#E2BF59', 'INFINITE')
        ))

    # ── Caixa (2) ──
    if card_id == 'caixa':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0072CE"/><stop offset="55%" stop-color="#0055A4"/><stop offset="100%" stop-color="#00356B"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="580" cy="40" r="200" fill="#F37021" fill-opacity="0.18"/>'
        return card_shell(defs, bg, (
            put_brand('caixa', 42, 34, 1.15)
            + '<text x="114" y="80" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="26" letter-spacing="1.2">CAIXA</text>'
            + '<text x="588" y="76" text-anchor="end" fill="#FFFFFF" fill-opacity="0.88" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-style="italic" font-size="26">Sim</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#FFFFFF', 0.85, 1.0)
            + svg_elo(482, 316)
        ))
    if card_id == 'caixa-black':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1E2430"/><stop offset="52%" stop-color="#0B0F18"/><stop offset="100%" stop-color="#05070B"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="120" cy="390" r="220" fill="#0072CE" fill-opacity="0.16"/>'
        return card_shell(defs, bg, (
            put_brand('caixa', 42, 34, 1.15)
            + '<text x="114" y="80" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="25" letter-spacing="1.2">CAIXA</text>'
            + '<text x="588" y="74" text-anchor="end" fill="#CBD5E1" font-family="Inter, -apple-system, sans-serif" font-weight="500" font-size="16" letter-spacing="2.8">BLACK</text>'
            + svg_emv_chip(52, 158, 'gunmetal')
            + svg_nfc(142, 166, '#CBD5E1', 0.72, 1.0)
            + svg_mastercard(502, 294, 'silver')
        ))

    # ── BTG Pactual (2) ──
    if card_id == 'btg':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#092954"/><stop offset="56%" stop-color="#04152E"/><stop offset="100%" stop-color="#020A17"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="430" cy="196" r="140" fill="none" stroke="#60A5FA" stroke-opacity="0.18" stroke-width="1.6"/>'
        return card_shell(defs, bg, (
            '<text x="430" y="204" text-anchor="middle" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="26" letter-spacing="-0.4">btg <tspan font-weight="300" fill="#BFDBFE">pactual</tspan></text>'
            + svg_emv_chip(52, 166, 'silver')
            + svg_nfc(142, 174, '#BFDBFE', 0.78, 1.0)
            + svg_mastercard(502, 294, 'silver')
        ))
    if card_id == 'btg-platinum':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#64748B"/><stop offset="54%" stop-color="#475569"/><stop offset="100%" stop-color="#1E293B"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="430" cy="196" r="140" fill="none" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="1.6"/>'
        return card_shell(defs, bg, (
            '<text x="430" y="204" text-anchor="middle" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="26" letter-spacing="-0.4">btg <tspan font-weight="300" fill="#E2E8F0">pactual</tspan></text>'
            + svg_emv_chip(52, 166, 'silver')
            + svg_nfc(142, 174, '#FFFFFF', 0.78, 1.0)
            + '<text x="52" y="346" fill="#E2E8F0" fill-opacity="0.86" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="14" letter-spacing="2.2">PLATINUM</text>'
            + svg_mastercard(502, 294, 'color')
        ))

    # ── C6 Bank (2) ──
    if card_id == 'c6':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F1F5F9"/><stop offset="52%" stop-color="#CBD5E1"/><stop offset="100%" stop-color="#94A3B8"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/>'
        return card_shell(defs, bg, (
            '<text x="588" y="76" text-anchor="end" fill="#18181B" font-family="Inter, -apple-system, sans-serif" font-weight="900" font-size="30" letter-spacing="-1">C6 <tspan font-weight="300" letter-spacing="1.6">BANK</tspan></text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#18181B', 0.65, 1.0)
            + '<text x="52" y="346" fill="#1E293B" fill-opacity="0.78" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="15" letter-spacing="2">PLATINUM</text>'
            + svg_mastercard(502, 294, 'color', '#0F172A')
        ))
    if card_id == 'c6-carbon':
        defs = (
            '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1C1C1F"/><stop offset="56%" stop-color="#111114"/><stop offset="100%" stop-color="#070709"/></linearGradient>'
            '<pattern id="carbon" width="12" height="12" patternUnits="userSpaceOnUse">'
            '<rect width="12" height="12" fill="#111114"/>'
            '<path d="M0 0h6v6H0zM6 6h6v6H6z" fill="#232329" fill-opacity="0.65"/>'
            '<path d="M0 6h6v6H0zM6 0h6v6H6z" fill="#18181D" fill-opacity="0.8"/>'
            '</pattern>'
        )
        bg = '<rect width="640" height="404" fill="url(#carbon)"/><rect width="640" height="404" fill="url(#bg)" fill-opacity="0.45"/>'
        return card_shell(defs, bg, (
            '<text x="588" y="76" text-anchor="end" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="900" font-size="30" letter-spacing="-1">C6 <tspan font-weight="300" letter-spacing="1.6">BANK</tspan></text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#E4E4E7', 0.72, 1.0)
            + '<text x="52" y="346" fill="#D4D4D8" font-family="Inter, -apple-system, sans-serif" font-weight="500" font-size="18" letter-spacing="2.8">carbon</text>'
            + svg_mastercard(502, 294, 'silver')
        ))

    # ── PicPay (2) ──
    if card_id == 'picpay':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#31D66F"/><stop offset="52%" stop-color="#19B555"/><stop offset="100%" stop-color="#0C8239"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="520" cy="360" r="220" fill="#86EFAC" fill-opacity="0.18"/>'
        return card_shell(defs, bg, (
            '<text x="52" y="76" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="32" letter-spacing="-1">PicPay</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#FFFFFF', 0.85, 1.0)
            + svg_mastercard(502, 294, 'color')
        ))
    if card_id == 'picpay-black':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#22252A"/><stop offset="54%" stop-color="#111316"/><stop offset="100%" stop-color="#07080A"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="140" cy="370" r="200" fill="#21C25E" fill-opacity="0.14"/>'
        return card_shell(defs, bg, (
            '<text x="52" y="76" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="31" letter-spacing="-1">PicPay</text>'
            + '<text x="52" y="346" fill="#4ADE80" fill-opacity="0.88" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="15" letter-spacing="2.6">BLACK</text>'
            + svg_emv_chip(52, 158, 'gunmetal')
            + svg_nfc(142, 166, '#4ADE80', 0.85, 1.0)
            + svg_mastercard(502, 294, 'silver')
        ))

    # ── Mercado Pago (1) ──
    if card_id == 'mercadopago':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#22324A"/><stop offset="52%" stop-color="#142033"/><stop offset="100%" stop-color="#090F1A"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="520" cy="80" r="220" fill="#009EE3" fill-opacity="0.22"/>'
        return card_shell(defs, bg, (
            put_brand('mercadopago', 42, 34, 1.1)
            + '<text x="116" y="76" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="22" letter-spacing="-0.4">mercado pago</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#7DD3FC', 0.82, 1.0)
            + svg_visa(492, 318, '#FFFFFF', 'GOLD')
        ))

    # ── XP (1) ──
    if card_id == 'xp':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#252529"/><stop offset="54%" stop-color="#121215"/><stop offset="100%" stop-color="#060608"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><rect x="580" y="38" width="5" height="66" rx="2.5" fill="#F5C400"/>'
        return card_shell(defs, bg, (
            '<rect x="498" y="36" width="70" height="70" rx="14" fill="#F4F4F5"/>'
            '<text x="533" y="81" text-anchor="middle" fill="#111114" font-family="Inter, -apple-system, sans-serif" font-weight="900" font-size="30" letter-spacing="-1.6">XP</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#E4E4E7', 0.78, 1.0)
            + svg_visa(492, 318, '#E4E4E7', 'INFINITE')
        ))

    # ── Wise (1) ──
    if card_id == 'wise':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#B0F280"/><stop offset="52%" stop-color="#9FE870"/><stop offset="100%" stop-color="#76CF45"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/>'
        return card_shell(defs, bg, (
            put_brand('wise', 442, 32, 1.05)
            + '<text x="506" y="76" fill="#163300" font-family="Inter, -apple-system, sans-serif" font-weight="900" font-size="28" letter-spacing="-0.6">WISE</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#163300', 0.8, 1.0)
            + svg_visa(492, 318, '#163300', 'DEBIT')
        ))

    # ── Nomad (1) ──
    if card_id == 'nomad':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3E2822"/><stop offset="52%" stop-color="#211514"/><stop offset="100%" stop-color="#0E0A0A"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="520" cy="40" r="220" fill="#D4AF37" fill-opacity="0.14"/>'
        nomad_gold = bank_marks.get('nomad', '').replace('#141416', '#E5C66B')
        return card_shell(defs, bg, (
            f'<g transform="translate(46 34) scale(1.0)">{nomad_gold}</g>'
            + '<text x="114" y="77" fill="#E5C66B" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="23" letter-spacing="3.8">NOMAD</text>'
            + svg_emv_chip(52, 158, 'gold')
            + svg_nfc(142, 166, '#E5C66B', 0.78, 1.0)
            + '<text x="52" y="346" fill="#D4AF37" fill-opacity="0.72" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="13" letter-spacing="2.4">EXPLORER</text>'
            + svg_visa(492, 318, '#E5C66B', 'INFINITE')
        ))

    # ── Sicredi (2) ──
    if card_id == 'sicredi':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F8FAFC"/><stop offset="52%" stop-color="#DCE3EA"/><stop offset="100%" stop-color="#B8C4D0"/></linearGradient>'
        bg = (
            '<rect width="640" height="404" fill="url(#bg)"/>'
            '<path d="M-20 260C180 180 420 330 660 210" stroke="#3FA110" stroke-opacity="0.22" stroke-width="2" fill="none"/>'
            '<path d="M-20 285C180 205 420 355 660 235" stroke="#3FA110" stroke-opacity="0.16" stroke-width="1.6" fill="none"/>'
        )
        sic_green = bank_marks.get('sicredi', '').replace('#FFFFFF', '#3FA110').replace('#D9F99D', '#65C52F').replace('#2A7B1E', '#E2E8F0')
        return card_shell(defs, bg, (
            f'<g transform="translate(42 30) scale(1.1)">{sic_green}</g>'
            + '<text x="116" y="76" fill="#14532D" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="27" letter-spacing="-0.6">Sicredi</text>'
            + '<text x="588" y="72" text-anchor="end" fill="#334155" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="14" letter-spacing="1.8">PLATINUM</text>'
            + svg_emv_chip(52, 158, 'silver')
            + svg_nfc(142, 166, '#14532D', 0.65, 1.0)
            + svg_mastercard(502, 294, 'color', '#1E293B')
        ))
    if card_id == 'sicredi-black':
        defs = '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1A261E"/><stop offset="56%" stop-color="#0D120F"/><stop offset="100%" stop-color="#050706"/></linearGradient>'
        bg = '<rect width="640" height="404" fill="url(#bg)"/><circle cx="520" cy="360" r="220" fill="#3FA110" fill-opacity="0.16"/>'
        return card_shell(defs, bg, (
            put_brand('sicredi', 42, 30, 1.1)
            + '<text x="116" y="76" fill="#FFFFFF" font-family="Inter, -apple-system, sans-serif" font-weight="800" font-size="27" letter-spacing="-0.6">Sicredi</text>'
            + '<text x="588" y="72" text-anchor="end" fill="#86EFAC" font-family="Inter, -apple-system, sans-serif" font-weight="600" font-size="14" letter-spacing="2.6">BLACK</text>'
            + svg_emv_chip(52, 158, 'gunmetal')
            + svg_nfc(142, 166, '#86EFAC', 0.78, 1.0)
            + svg_mastercard(502, 294, 'silver')
        ))

    raise ValueError(f'Unknown card preset: {card_id}')


CARD_IDS: list[str] = [
    'nubank', 'nubank-ultravioleta', 'nubank-croma',
    'inter', 'inter-black',
    'itau', 'itau-uniclass', 'itau-personnalite',
    'bradesco', 'bradesco-black',
    'santander', 'santander-unique',
    'bb', 'bb-infinite',
    'caixa', 'caixa-black',
    'btg', 'btg-platinum',
    'c6', 'c6-carbon',
    'picpay', 'picpay-black',
    'mercadopago', 'xp', 'wise', 'nomad',
    'sicredi', 'sicredi-black',
]


def remove_old_webp(folder: str) -> int:
    removed = 0
    if not os.path.isdir(folder):
        return 0
    for name in os.listdir(folder):
        if name.endswith('.webp'):
            os.remove(os.path.join(folder, name))
            removed += 1
    return removed


def generate_brands(reuse_existing: bool = False, probe_dir: str | None = None) -> dict[str, str]:
    os.makedirs(BRANDS_OUT, exist_ok=True)
    removed = remove_old_webp(BRANDS_OUT)
    card_marks: dict[str, str] = {}

    # 1. Remote exact-match official vector marks (parallel fetch)
    def fetch_one(item: tuple[str, tuple[str, str, int]]) -> tuple[str, str, str]:
        bid, (url, _mode, span) = item
        out_path = os.path.join(BRANDS_OUT, f'{bid}.svg')
        if reuse_existing and os.path.isfile(out_path):
            txt = open(out_path, encoding='utf-8').read()
            m = re.search(r'<svg\b[^>]*>(.*)</svg>', txt, flags=re.DOTALL)
            return bid, txt, (m.group(1).strip() if m else '')
        raw = fetch_text(url)
        inner, vb = sanitize_svg_inner(raw, f'b_{bid}')
        body = fit_inner_in_square(inner, vb, span)
        return bid, wrap_brand_svg(body), body

    errors: list[str] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futs = [pool.submit(fetch_one, it) for it in REMOTE_BRAND_SOURCES.items()]
        for fut in concurrent.futures.as_completed(futs):
            try:
                bid, svg_doc, body = fut.result()
                out_path = os.path.join(BRANDS_OUT, f'{bid}.svg')
                if not (reuse_existing and os.path.isfile(out_path)):
                    with open(out_path, 'w', encoding='utf-8') as f:
                        f.write(svg_doc)
                card_marks[bid] = body
            except Exception as exc:
                errors.append(str(exc))

    if errors:
        print('Brand fetch errors:', errors, file=sys.stderr)
        sys.exit(1)

    # 2. Special emblem-extracted official brands
    special = build_special_remote_brands(probe_dir=probe_dir)
    for bid, (svg_doc, body) in special.items():
        with open(os.path.join(BRANDS_OUT, f'{bid}.svg'), 'w', encoding='utf-8') as f:
            f.write(svg_doc)
        card_marks[bid] = body

    # 3. Handcrafted studio geometric brands
    for bid, body in CRAFTED_BRANDS.items():
        with open(os.path.join(BRANDS_OUT, f'{bid}.svg'), 'w', encoding='utf-8') as f:
            f.write(wrap_brand_svg(body))
        card_marks[bid] = body

    print(f'Brands: {len(card_marks)} SVGs generated (removed {removed} old .webp files)')
    return card_marks


def generate_cards(bank_marks: dict[str, str]) -> None:
    os.makedirs(CARDS_OUT, exist_ok=True)
    removed = remove_old_webp(CARDS_OUT)
    for cid in CARD_IDS:
        svg_doc = build_card_svg(cid, bank_marks)
        with open(os.path.join(CARDS_OUT, f'{cid}.svg'), 'w', encoding='utf-8') as f:
            f.write(svg_doc)
    print(f'Cards: {len(CARD_IDS)} SVGs generated (removed {removed} old .webp files)')


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--only-brands', action='store_true')
    parser.add_argument('--only-cards', action='store_true')
    parser.add_argument('--reuse-existing', action='store_true')
    parser.add_argument('--probe-dir', default=None)
    args = parser.parse_args()

    marks: dict[str, str] = {}
    if not args.only_cards:
        marks = generate_brands(reuse_existing=args.reuse_existing, probe_dir=args.probe_dir)
    if not args.only_brands:
        if not marks:
            for name in os.listdir(BRANDS_OUT):
                if name.endswith('.svg'):
                    bid = name[:-4]
                    txt = open(os.path.join(BRANDS_OUT, name), encoding='utf-8').read()
                    m = re.search(r'<svg\b[^>]*>(.*)</svg>', txt, flags=re.DOTALL)
                    if m:
                        marks[bid] = m.group(1).strip()
        generate_cards(marks)


if __name__ == '__main__':
    main()
