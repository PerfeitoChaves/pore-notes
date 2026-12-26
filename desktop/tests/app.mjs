// The app as its release build, served to a Chrome, for the tests that use it as a person does.
// It is built once and kept, and built again as soon as anything it is made of changes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, relative, sep } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')].find(existsSync);
/** For the options of a test that opens the app. */
export const skip = !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false;

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** Inside node_modules, so that new packages take the old builds away with them. */
const BUILDS = join(ROOT, 'node_modules/.cache/pore-tests');
/** What stands at the top of the project and goes into the app. */
const SOURCES = /^(src|public|index\.html|package(-lock)?\.json|tsconfig\.json|vite\.config\.ts|\.env.*)$/;

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.woff2': 'font/woff2',
};

/** The name of the build these very sources make. Reading them all takes some 20 ms. */
function fingerprint() {
  const hash = createHash('sha256');
  const add = (path) => {
    if (statSync(path).isDirectory()) for (const name of readdirSync(path).sort()) add(join(path, name));
    else hash.update(`${relative(ROOT, path)}\0`).update(readFileSync(path)).update('\0');
  };
  for (const name of readdirSync(ROOT).sort()) if (SOURCES.test(name)) add(join(ROOT, name));
  for (const [name, value] of Object.entries(process.env).sort()) {
    if (/^(VITE_|PORE_TARGET$)/.test(name)) hash.update(`${name}=${value}\0`);
  }
  return hash.digest('hex').slice(0, 16);
}

/** A file the fingerprint does not look at could change and leave the tests on an old build. */
const onlyFromSources = {
  name: 'pore-only-from-sources',
  generateBundle() {
    for (const id of this.getModuleIds()) {
      if (id.startsWith('\0') || id.includes('/node_modules/')) continue;
      const [top] = relative(ROOT, id.split('?')[0]).split(sep);
      if (!SOURCES.test(top)) this.error(`${id} goes into the app: add it to SOURCES in desktop/tests/app.mjs`);
    }
  },
};

/** Builds the app, unless there is a build of these same sources, and tells its folder. */
export async function buildApp() {
  for (;;) {
    const made = fingerprint();
    const dir = join(BUILDS, made);
    if (existsSync(dir)) {
      utimesSync(dir, new Date(), new Date());
      return dir;
    }
    // Test files run side by side: each builds in a folder of its own, and the first to end is everyone's.
    const mine = join(BUILDS, `making-${process.pid}`);
    await build({ logLevel: 'error', plugins: [onlyFromSources], build: { outDir: mine, emptyOutDir: true } });
    // Edited while it was being built, so it is of neither version.
    if (fingerprint() !== made) continue;
    try {
      renameSync(mine, dir);
    } catch (error) {
      if (!existsSync(dir)) throw error;
      rmSync(mine, { recursive: true, force: true });
    }
    // What no test has opened for an hour was made of sources that are gone.
    for (const name of readdirSync(BUILDS)) {
      const other = join(BUILDS, name);
      if (Date.now() - statSync(other, { throwIfNoEntry: false })?.mtimeMs > 3_600_000) {
        rmSync(other, { recursive: true, force: true });
      }
    }
    return dir;
  }
}

export async function launch() {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');
  return chromium.launch({ executablePath: chrome, headless: true });
}

/** A Chrome that writes to the disk what it does on a PC, in this folder. */
export async function launchKeeping(folder, options) {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium } = await import('playwright-core');
  return chromium.launchPersistentContext(folder, { executablePath: chrome, headless: true, ...options });
}

/** A Chrome and the address the app is at. Both go away with the test. */
export async function openApp(t, options) {
  const browser = await launch();
  t.after(() => browser.close());
  return { browser, url: await serveApp(t, options) };
}

/** The address the app is at. `local` answers for the PC's local server, and says whether it did. */
export async function serveApp(t, { local } = {}) {
  const dir = await buildApp();
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    // Paths of the PC's local server: they answer 404, as anywhere but the desktop app.
    if (/^[/\\]__/.test(path)) return local?.(req, res) || res.writeHead(404).end();
    let file = join(dir, path);
    if (!file.startsWith(dir) || !existsSync(file) || /[\\/]$/.test(path)) file = join(dir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}/`;
}

/** Counts the pictures a Chrome draws of the screen: with nobody touching it, the app draws none. */
export async function watchScreen(browser) {
  const tracing = await browser.newBrowserCDPSession();
  /** How many times Chrome drew the screen in half a second. */
  const drawn = async () => {
    const events = [];
    const take = ({ value }) => events.push(...value);
    tracing.on('Tracing.dataCollected', take);
    await tracing.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['viz'] } });
    await wait(500);
    const told = new Promise((resolve) => tracing.once('Tracing.tracingComplete', resolve));
    await tracing.send('Tracing.end');
    await told;
    tracing.off('Tracing.dataCollected', take);
    return events.filter((e) => e.name === 'Display::DrawAndSwap' && e.ph !== 'E').length;
  };
  /** Waits for a whole second in which nothing was drawn. */
  const rests = async (what) => {
    const began = Date.now();
    for (let still = 0; still < 2; ) {
      const times = await drawn();
      still = times ? 0 : still + 1;
      assert.ok(still || Date.now() - began < 9000, `${what} is still drawn ${times * 2} times a second`);
    }
  };
  return { drawn, rests };
}
