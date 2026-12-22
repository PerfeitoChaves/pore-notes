// Reading a book the way a person does: it goes in through the shelf, pages turn under
// the finger and across the book's files, and the place survives larger letters and leaving.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { strToU8, zipSync } from 'fflate';

const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')].find(existsSync);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

/** A made-up book: two chapters in the first file, one in the second, a short last one. */
function epub() {
  const words = 'o vento passa devagar pela janela aberta e leva o papel da mesa para o jardim onde ninguém o procura'.split(' ');
  const paragraph = (chapter, n) => `<p>Trecho ${chapter}.${n} ${Array.from({ length: 60 }, (_, i) => words[(i * 7 + n) % words.length]).join(' ')}.</p>`;
  const chapter = (n, title, count, extra = '') => `<h2 id="c${n}">${title}</h2>${Array.from({ length: count }, (_, i) => paragraph(n, i + 1)).join('')}${extra}`;
  const page = (body) => strToU8(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="pt"><head><title>x</title></head><body>${body}</body></html>`);
  const files = {
    'a.xhtml': page(chapter(1, 'A partida', 16) + chapter(2, 'O rio', 9)),
    'b.xhtml': page(chapter(3, 'A volta', 9, '<p>Então Capitú apareceu na ponte.</p>')),
    'c.xhtml': page('<h2 id="c4">Fim</h2><p>Acabou.</p>'),
  };
  const ids = Object.keys(files);
  return Buffer.from(zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'book.opf': strToU8(`<?xml version="1.0"?><package version="3.0" unique-identifier="i" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>O papel no jardim</dc:title><dc:creator>Alguém</dc:creator><dc:language>pt</dc:language><dc:identifier id="i">teste</dc:identifier></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${ids.map((f, i) => `<item id="f${i}" href="${f}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${ids.map((_, i) => `<itemref idref="f${i}"/>`).join('')}</spine></package>`),
    'nav.xhtml': strToU8('<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml#c1">A partida</a></li><li><a href="a.xhtml#c2">O rio</a></li><li><a href="b.xhtml#c3">A volta</a></li><li><a href="c.xhtml">Fim</a></li></ol></nav></body></html>'),
    ...files,
  }));
}

/** This Chrome has no voices: one that only writes down what it is given, at `cps` letters a second. */
function pretendVoice() {
  const said = [];
  const voice = { cps: 30 };
  let timers = [];
  class Utterance {
    constructor(text) { this.text = text; this.rate = 1; this.pitch = 1; }
  }
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => [{ name: 'Teste', lang: 'pt-BR', voiceURI: 'teste', localService: true, default: true }],
    speak(u) {
      said.push(u.text);
      const at = (letters) => (letters / voice.cps) * 1000;
      for (const m of u.text.matchAll(/\S+/g)) {
        timers.push(setTimeout(() => u.onboundary?.({ name: 'word', charIndex: m.index, charLength: m[0].length }), at(m.index)));
      }
      timers.push(setTimeout(() => u.onend?.({}), at(u.text.length)));
    },
    cancel() { timers.forEach(clearTimeout); timers = []; },
    pause() {},
    resume() {},
  });
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = Utterance;
  window.pretend = { said, voice };
}

test('Reading a book', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 180000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const { chromium, devices } = await import('playwright-core');
  const outDir = mkdtempSync(join(tmpdir(), 'pore-reader-'));
  await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(outDir, path);
    if (!file.startsWith(outDir) || !existsSync(file) || /[\\/]$/.test(path)) file = join(outDir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  t.after(async () => {
    await browser.close();
    server.close();
    server.closeAllConnections();
    await rm(outDir, { recursive: true, force: true });
  });

  /** Opens the app and puts the book in, through the shelf. */
  const start = async (options, init) => {
    const page = await (await browser.newContext({ locale: 'pt-BR', ...options })).newPage();
    if (init) await page.addInitScript(init);
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.locator('.title-input').first().waitFor({ timeout: 30000 });
    await page.keyboard.press('Control+k');
    await page.locator('.palette-dialog input').fill('abrir livros');
    await page.locator('.palette-dialog').getByText('Abrir Livros').first().waitFor();
    await page.keyboard.press('Enter');
    await page.locator('.books-screen-wrap input[type=file]').setInputFiles({ name: 'papel.epub', mimeType: 'application/epub+zip', buffer: epub() });
    await page.locator('.book-frame-wrap.is-ready').waitFor();
    return { page, errors };
  };

  /** What is on the page: its chapter and number, the first words, and whether it sits square. */
  const look = (page) => page.evaluate(() => {
    const frame = document.querySelector('.book-sheet.is-current iframe');
    const doc = frame.contentDocument;
    const at = doc.scrollingElement.scrollLeft / frame.clientWidth;
    let first = '';
    for (const p of doc.querySelectorAll('h2, p')) {
      const box = [...p.getClientRects()].find((r) => r.left >= 0 && r.right <= frame.clientWidth + 1 && r.width > 0);
      if (box) { first = p.textContent.slice(0, 14); break; }
    }
    return {
      chapter: document.querySelector('.book-running-head')?.innerText.trim(),
      foot: document.querySelector('.book-running-foot')?.innerText.trim(),
      page: Math.round(at), square: Math.abs(at - Math.round(at)) < 0.01, first,
      // From one file to the next the sheets themselves slide.
      sliding: Boolean(document.querySelector('.book-sheet.is-current').style.transform),
    };
  });
  /** Waits for the page to stop, then looks. */
  const rested = async (page) => {
    for (let same = 0, last = ''; same < 3;) {
      await page.waitForTimeout(60);
      const seen = await look(page);
      const now = JSON.stringify(seen);
      same = now === last && !seen.sliding ? same + 1 : 0;
      last = now;
    }
    return look(page);
  };

  /** On a phone the bars a book opens with leave by themselves; then only the page is left. */
  const quiet = async (page) => {
    await page.locator('.book-page.is-immersive').waitFor();
    return rested(page);
  };

  await Promise.all([
    t.test('on a phone', async () => {
      const { page, errors } = await start(devices['Pixel 7']);
      const { width, height } = page.viewportSize();
      const touch = await page.context().newCDPSession(page);
      const finger = (type, x) => touch.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: height / 2 }],
      });
      const pull = async (from, to, lift = true) => {
        await finger('touchStart', from);
        for (let i = 1; i <= 8; i++) {
          await finger('touchMove', from + ((to - from) * i) / 8);
          await page.waitForTimeout(12);
        }
        if (lift) await finger('touchEnd');
      };
      const tapNext = () => page.touchscreen.tap(width * 0.93, height / 2);
      const back = () => page.evaluate(() => !window.dispatchEvent(new CustomEvent('pore:android-back', { cancelable: true })));

      // Only the book is on the screen: the app's own bars are gone.
      assert.equal(await page.locator('.mobile-bottom-nav:visible, .topbar:visible').count(), 0);
      let now = await quiet(page);
      assert.equal(now.chapter, 'A partida');
      assert.equal(now.page, 0);

      // The page follows the finger, and goes back if let go near where it was.
      await pull(width * 0.9, width * 0.9 - 120, false);
      await page.waitForTimeout(200);
      const held = await look(page);
      assert.equal(held.square, false, 'the page is under the finger');
      await finger('touchMove', width * 0.9 - 20);
      await page.waitForTimeout(150);
      await finger('touchEnd');
      assert.equal((await rested(page)).page, 0, 'given up half way');
      await pull(width * 0.9, width * 0.3);
      now = await rested(page);
      assert.deepEqual([now.page, now.square], [1, true]);

      // Taps faster than the turn all count, right after a flick too.
      for (let i = 0; i < 3; i++) await tapNext();
      now = await rested(page);
      assert.deepEqual([now.page, now.square], [4, true]);

      // On through both chapters of the file and into the next file, every page square on.
      const chapters = [now.chapter];
      for (let i = 0; i < 40 && now.chapter !== 'A volta'; i++) {
        await tapNext();
        now = await rested(page);
        assert.equal(now.square, true, JSON.stringify(now));
        assert.notEqual(now.first, '', `blank page: ${JSON.stringify(now)}`);
        if (chapters.at(-1) !== now.chapter) chapters.push(now.chapter);
      }
      assert.deepEqual(chapters, ['A partida', 'O rio', 'A volta']);
      assert.match(now.foot, /^1 de \d+ no capítulo$/);
      // And back over the edge between files, to the last page of the one before.
      await pull(width * 0.2, width * 0.8);
      now = await rested(page);
      assert.deepEqual([now.chapter, now.foot], ['O rio', 'Última página do capítulo']);

      // Bars come with a tap in the middle; back closes a panel before leaving the book.
      await page.touchscreen.tap(width / 2, height / 2);
      await page.locator('.book-page:not(.is-immersive)').waitFor();
      await page.locator('.book-page').getByRole('button', { name: /Buscar/ }).first().click();
      await page.locator('.book-panel input').fill('entao capitu');
      await page.locator('.book-panel mark, .book-panel .book-search-hit').first().waitFor();
      assert.equal(await back(), true);
      await page.locator('.book-panel').waitFor({ state: 'detached' });
      assert.equal(await page.locator('.book-page').count(), 1);

      // Leaving and coming back lands on the same words.
      await page.touchscreen.tap(width / 2, height / 2);
      const before = await quiet(page);
      await page.waitForTimeout(900);
      assert.equal(await back(), true);
      await page.locator('.book-page').waitFor({ state: 'detached' });
      await page.locator('.books-screen-wrap').waitFor();
      await page.getByRole('button', { name: 'Abrir O papel no jardim' }).first().click();
      await page.locator('.book-frame-wrap.is-ready').waitFor();
      const again = await quiet(page);
      assert.deepEqual([again.chapter, again.page, again.first], [before.chapter, before.page, before.first]);
      assert.deepEqual(errors, []);
    }),

    t.test('on a computer', async () => {
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 } });
      const press = async (key) => { await page.keyboard.press(key); return rested(page); };
      // Here the bars stay until the first page is turned.
      await rested(page);
      assert.equal((await press('ArrowRight')).chapter, 'A partida');

      // Chapters, not files: the second one is in the same file as the first.
      assert.equal((await press(']')).chapter, 'O rio');
      assert.equal((await press(']')).chapter, 'A volta');
      assert.equal((await press('[')).chapter, 'O rio');

      // Larger letters keep the words that were at the top on the page.
      await press('ArrowRight');
      const before = await press('ArrowRight');
      await page.keyboard.press('Control+=');
      await page.keyboard.press('Control+=');
      const words = before.first;
      await rested(page);
      const seen = await page.evaluate((text) => {
        const frame = document.querySelector('.book-sheet.is-current iframe');
        const p = [...frame.contentDocument.querySelectorAll('h2, p')].find((el) => el.textContent.startsWith(text));
        return [...p.getClientRects()].some((r) => r.right > 0 && r.left < frame.clientWidth);
      }, words);
      assert.equal(seen, true, `${words} is still on the page`);

      // The last page leads to the end of the book, once, and it counts as read.
      await press(']');
      await press(']');
      for (let i = 0; i < 6 && !(await page.locator('.book-end').count()); i++) await press('ArrowRight');
      await page.locator('.book-end-title', { hasText: 'O papel no jardim' }).waitFor();
      await page.locator('.book-end').getByRole('button', { name: 'Fechar' }).click();
      await page.locator('.book-end').waitFor({ state: 'detached' });
      assert.equal((await rested(page)).chapter, 'Fim');
      assert.deepEqual(errors, []);
    }),

    t.test('aloud', async () => {
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 } }, pretendVoice);
      const speed = (cps) => page.evaluate((n) => { window.pretend.voice.cps = n; }, cps);
      const said = () => page.evaluate(() => window.pretend.said);
      /** The sentence lit on the page: its words, and whether they are in view. */
      const lit = () => page.evaluate(() => {
        const frame = document.querySelector('.book-sheet.is-current iframe');
        const range = [...(frame.contentWindow.CSS.highlights.get('pore-voice') ?? [])][0];
        const box = range?.getClientRects()[0];
        return { text: range?.toString() ?? '', seen: Boolean(box) && box.left >= 0 && box.left < frame.clientWidth };
      });
      const capsule = page.locator('.book-listen');
      const until = (what, check) => page.waitForFunction(check).catch(() => assert.fail(what));
      await rested(page);

      await page.keyboard.press('l');
      await capsule.waitFor();
      assert.equal((await said())[0], 'A partida');
      assert.deepEqual(await lit(), { text: 'A partida', seen: true });

      // The page turns by itself, and what is being said is on it.
      await speed(4000);
      await until('the page follows the voice', () => {
        const frame = document.querySelector('.book-sheet.is-current iframe');
        return frame.contentDocument.scrollingElement.scrollLeft >= frame.clientWidth;
      });
      await speed(30);
      const there = await rested(page);
      assert.equal(there.square, true);
      assert.equal((await lit()).seen, true);

      // Whoever turns back is left alone there, until they ask for the voice.
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowLeft');
      await capsule.getByRole('button', { name: 'Voltar à voz' }).waitFor();
      const back = await rested(page);
      assert.notDeepEqual([back.page, back.first], [there.page, there.first]);
      await capsule.getByRole('button', { name: 'Voltar à voz' }).click();
      await capsule.getByRole('button', { name: 'Avançar um parágrafo' }).waitFor();
      await rested(page);
      assert.equal((await lit()).seen, true);

      // Space holds it, and picks the sentence up from its start.
      await page.keyboard.press(' ');
      const held = (await said()).length;
      await speed(4000);
      await page.waitForTimeout(400);
      assert.equal((await said()).length, held);
      await speed(30);
      await page.keyboard.press(' ');
      await page.waitForFunction((n) => window.pretend.said.length > n, held);
      assert.equal((await said())[held], (await said())[held - 1]);

      // From another chapter, and through the last one to the end of the book.
      await page.keyboard.press(']');
      await page.keyboard.press(']');
      await rested(page);
      await capsule.getByRole('button', { name: 'Ouvir daqui' }).click();
      await page.waitForFunction(() => window.pretend.said.at(-1) === 'A volta');
      const on = capsule.getByRole('button', { name: 'Avançar um parágrafo' });
      for (let i = 0; i < 12 && (await said()).at(-1) !== 'Fim'; i++) await on.click();
      assert.equal((await said()).at(-1), 'Fim');
      assert.equal((await rested(page)).chapter, 'Fim');
      assert.equal((await lit()).seen, true);
      await speed(6000);
      await page.locator('.book-end-title', { hasText: 'O papel no jardim' }).waitFor();
      assert.equal((await said()).at(-1), 'Acabou.');
      assert.equal(await capsule.count(), 0);
      assert.deepEqual(errors, []);
    }),
  ]);
});
