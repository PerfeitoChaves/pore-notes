// Redraws the installer's pictures from art.html, at the sizes Inno Setup asks for at
// 100%, 150% and 250% DPI. Run it after changing art.html:
//   CHROME_BIN=/path/to/chrome node desktop/installer/art/render.mjs
// The PNGs are committed; desktop/installer/make-art.mjs turns them into BMPs at build time.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!chrome) throw new Error('Set CHROME_BIN');

const { chromium } = await import('playwright-core');
const browser = await chromium.launch({ executablePath: chrome, headless: true });
const page = (kind) => pathToFileURL(join(here, 'art.html')).href + (kind === 'small' ? '#small' : '');
const jobs = [['wizard', 202, 386], ['wizard', 336, 643], ['wizard', 551, 1055], ['small', 58, 58], ['small', 97, 97], ['small', 159, 159]];
for (const [kind, width, height] of jobs) {
  const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await tab.goto(page(kind));
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: join(here, `${kind}-${width}.png`) });
  await tab.close();
}
await browser.close();
