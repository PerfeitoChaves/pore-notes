// Downloads the app's fonts from Google Fonts into public/fonts, so the app never asks
// Google for them and looks the same offline. Run again only to change the font list:
//   node scripts/vendor-fonts.mjs
// (behind a proxy: NODE_USE_ENV_PROXY=1 node scripts/vendor-fonts.mjs)
//
// Only the latin and latin-ext subsets are kept: they cover Portuguese and the other
// latin-script languages; other scripts fall back to the system fonts. The emoji font is kept
// whole: Windows draws its own emoji (and no flags), so without it the PC and the phone differ.
//
// To fetch one family again and leave the others as they are, name it:
//   node scripts/vendor-fonts.mjs noto-color-emoji
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'fonts');

// slug: file names and the reader's per-font stylesheet; query: Google Fonts css2 family
// spec; license: folder in github.com/google/fonts/tree/main/ofl; ui: used by the app shell.
const FAMILIES = [
  { slug: 'figtree', query: 'Figtree:ital,wght@0,400..700;1,400', license: 'figtree', ui: true },
  { slug: 'inter', query: 'Inter:wght@400..600', license: 'inter', ui: true },
  { slug: 'ibm-plex-sans', query: 'IBM+Plex+Sans:ital,wght@0,400..600;1,400', license: 'ibmplexsans', ui: true },
  { slug: 'space-grotesk', query: 'Space+Grotesk:wght@400..600', license: 'spacegrotesk', ui: true },
  { slug: 'lora', query: 'Lora:ital,wght@0,400..600;1,400', license: 'lora', ui: true },
  { slug: 'newsreader', query: 'Newsreader:ital,opsz,wght@0,6..72,400..600;1,6..72,400', license: 'newsreader', ui: true },
  { slug: 'caveat', query: 'Caveat:wght@400..600', license: 'caveat', ui: true },
  { slug: 'jetbrains-mono', query: 'JetBrains+Mono:wght@400..500', license: 'jetbrainsmono', ui: true },
  { slug: 'fira-code', query: 'Fira+Code:wght@400..500', license: 'firacode', ui: true },
  { slug: 'noto-color-emoji', query: 'Noto+Color+Emoji', license: 'notocoloremoji', ui: true, whole: true },
  { slug: 'literata', query: 'Literata:ital,opsz,wght@0,7..72,400..600;1,7..72,400', license: 'literata', ui: false },
  { slug: 'atkinson-hyperlegible', query: 'Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400', license: 'atkinsonhyperlegible', ui: false },
];
const KEEP = new Set(['latin', 'latin-ext']);
// Google serves woff2 only to browsers it recognises.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function get(url, as) {
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return as === 'text' ? res.text() : Buffer.from(await res.arrayBuffer());
}

const only = process.argv[2];
if (only && !FAMILIES.some((f) => f.slug === only)) throw new Error(`unknown family ${only}`);
if (!only) await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'licenses'), { recursive: true });
const uiCss = [];
let bytes = 0;
for (const family of FAMILIES) {
  if (only && family.slug !== only) {
    if (family.ui) uiCss.push(await readFile(join(out, `${family.slug}.css`), 'utf8'));
    continue;
  }
  const css = await get(`https://fonts.googleapis.com/css2?family=${family.query}&display=swap`, 'text');
  if (css.length > 256 * 1024 || !css.includes('@font-face')) {
    throw new Error(`unexpected stylesheet for ${family.slug}`);
  }
  const blocks = [...css.matchAll(/(?:\/\* ([a-z-]+) \*\/\s*)?(@font-face \{[^}]+\})/g)];
  const faces = [];
  for (const [i, [, named, block]] of blocks.entries()) {
    // Google cuts the emoji font in unnamed slices, each with its own range of characters.
    const subset = named ?? String(i);
    if (!family.whole && !KEEP.has(subset)) continue;
    const style = /font-style: (\w+)/.exec(block)[1];
    const weight = /font-weight: ([\d ]+);/.exec(block)[1].trim().replace(/ /g, '-');
    const url = /src: url\(([^)]+)\)/.exec(block)[1];
    const parsedFontUrl = new URL(url);
    if (parsedFontUrl.protocol !== 'https:' || parsedFontUrl.hostname !== 'fonts.gstatic.com') {
      throw new Error(`unexpected font origin: ${parsedFontUrl.origin}`);
    }
    if (![family.slug, style, weight, subset].every((part) => /^[a-z0-9-]+$/i.test(part))) {
      throw new Error(`unexpected font filename part for ${family.slug}`);
    }
    const file = `${family.slug}-${style}-${weight}-${subset}.woff2`;
    const font = await get(parsedFontUrl.href);
    const isWoff2 =
      font.length >= 4 &&
      font.length <= 30 * 1024 * 1024 &&
      font[0] === 0x77 &&
      font[1] === 0x4f &&
      font[2] === 0x46 &&
      font[3] === 0x32;
    if (!isWoff2) {
      throw new Error(`unexpected WOFF2 payload for ${file}`);
    }
    bytes += font.length;
    await writeFile(join(out, file), font);
    faces.push(block.replace(url, `./${file}`));
  }
  if (faces.length === 0) throw new Error(`no faces for ${family.slug}`);
  if (!/^[a-z0-9-]+$/i.test(family.slug) || !/^[a-z0-9]+$/i.test(family.license)) {
    throw new Error(`unexpected family identifier: ${family.slug}`);
  }
  const text = `/* ${family.query.split(':')[0].replace(/\+/g, ' ')}, SIL Open Font License 1.1 (licenses/${family.slug}-OFL.txt) */\n${faces.join('\n')}\n`;
  await writeFile(join(out, `${family.slug}.css`), text);
  if (family.ui) uiCss.push(text);
  const licenseBuf = await get(`https://raw.githubusercontent.com/google/fonts/main/ofl/${family.license}/OFL.txt`);
  const licenseText = licenseBuf.toString('utf8');
  if (licenseBuf.length > 100 * 1024 || !/SIL OPEN FONT LICENSE/i.test(licenseText)) {
    throw new Error(`unexpected license payload for ${family.slug}`);
  }
  await writeFile(join(out, 'licenses', `${family.slug}-OFL.txt`), licenseBuf);
  console.log(`${family.slug}: ${faces.length} faces`);
}
await writeFile(join(out, 'ui.css'), `/* The app's own fonts, served from the app (scripts/vendor-fonts.mjs). */\n${uiCss.join('\n')}`);
console.log(`${Math.round(bytes / 1024)} KB of fonts in public/fonts`);
