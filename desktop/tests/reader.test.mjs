// Reading a book the way a person does: it goes in through the shelf, pages turn under
// the finger and across the book's files, and the place survives larger letters and leaving.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';
import { epub, litSentence } from './book.mjs';

/** This Chrome has no voices: one that only writes down what it is given, at `cps` letters a second,
    unless it is not `installed`, and as many better ones as there are of `google`. */
function pretendVoice() {
  const said = [];
  const voice = { cps: 30, installed: true, google: 0 };
  let timers = [];
  class Utterance {
    constructor(text) { this.text = text; this.rate = 1; this.pitch = 1; }
  }
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => [
      ...(voice.installed ? [{ name: 'Teste', lang: 'pt-BR', voiceURI: 'teste', localService: true, default: true }] : []),
      ...Array.from({ length: voice.google }, (_, i) => ({ name: `Google ${i}`, lang: 'pt-BR', voiceURI: `google${i}`, localService: false, default: false })),
    ],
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

/** What the app's own server would answer: one voice, that is there after a few looks. */
function pretendServer() {
  const voice = { id: 'pore|faber/faber', name: 'Faber', lang: 'pt-BR', engine: 'Faber', online: false, quality: 85 };
  const pack = { id: 'faber', name: 'Faber', about: 'A mais leve', license: '', voice: voice.id, bytes: 63e6, done: 0, fits: true, speed: 0, error: '', state: 'absent' };
  const server = { said: [], atOnce: 0, broken: false, looks: 0, speed: 0.5, takes: 60 };
  // A second of a low hum: 16-bit mono at 22050 Hz.
  const sound = Buffer.alloc(44 + 44100);
  sound.write('RIFF', 0);
  sound.writeUInt32LE(sound.length - 8, 4);
  sound.write('WAVEfmt ', 8);
  [[16, 16, 4], [1, 20, 2], [1, 22, 2], [22050, 24, 4], [44100, 28, 4], [2, 32, 2], [16, 34, 2], [44100, 40, 4]].forEach(([value, at, size]) => sound.writeUIntLE(value, at, size));
  sound.write('data', 36);
  for (let i = 0; i < 22050; i++) sound.writeInt16LE(Math.round(Math.sin(i / 25) * 6000), 44 + i * 2);
  let saying = 0;
  server.answer = async (route) => {
    const request = route.request();
    const what = new URL(request.url()).pathname.split('/').pop();
    if (what === 'say') {
      server.said.push(request.postDataJSON().text);
      server.atOnce = Math.max(server.atOnce, ++saying);
      await new Promise((resolve) => setTimeout(resolve, server.takes));
      saying--;
      return route.fulfill(server.broken ? { status: 503, json: { ok: false } } : { contentType: 'audio/wav', body: sound });
    }
    if (what === 'install') pack.state = 'downloading';
    else if (what === 'remove') pack.state = 'absent';
    else server.looks++;
    if (what === 'packs' && pack.state === 'downloading') {
      pack.done += 25e6;
      if (pack.done > pack.bytes) Object.assign(pack, { state: 'ready', done: 0, speed: server.speed });
    }
    // As the server does: one that is too slow counts for less than the better ones of others.
    return route.fulfill({ json: { ok: true, packs: [pack], voices: pack.state === 'ready' ? [{ ...voice, quality: pack.speed < 1.3 ? 45 : 85 }] : [] } });
  };
  return server;
}

// Two readers at a time: more would only wait for each other on the two cores the CI has.
test('Reading a book', { skip, timeout: 180000, concurrency: 2 }, async (t) => {
  const { devices } = await import('playwright-core');
  const { browser, url } = await openApp(t);

  /** Opens the app and puts the book in, through the shelf. */
  const start = async (options, ...scripts) => {
    const page = await (await browser.newContext({ locale: 'pt-BR', ...options })).newPage();
    for (const script of scripts) await page.addInitScript(script);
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

  /** What is on the page: its chapter and number, the first words, and whether it sits square.
      Nothing yet while the next file of the book is still being loaded. */
  const look = (page) => page.evaluate(() => {
    const frame = document.querySelector('.book-sheet.is-current iframe');
    const doc = frame?.contentDocument;
    if (!doc?.scrollingElement) return null;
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
    let same = 0;
    let last = '';
    for (;;) {
      await page.waitForTimeout(60);
      const seen = await look(page);
      const now = JSON.stringify(seen);
      same = seen && now === last && !seen.sliding ? same + 1 : 0;
      if (same === 3) return seen;
      last = now;
    }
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
      const finger = (type, x, y = height / 2) => touch.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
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
      // A busy phone tells of a whole flick in one move: it counts as much as one told step by step.
      const flick = async (from, to) => {
        await finger('touchStart', from);
        await finger('touchMove', to);
        await finger('touchEnd');
      };
      await flick(width * 0.9, width * 0.3);
      assert.equal((await rested(page)).page, 2, 'turned by a flick told all at once');
      await flick(width * 0.3, width * 0.9);
      assert.equal((await rested(page)).page, 1, 'and turned back');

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
      // So does a pull on its top. Told in one late move, both how far and how fast it went still count.
      await page.locator('.book-page').getByRole('button', { name: /Buscar/ }).first().click();
      const sheet = await page.locator('.book-panel').evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((a) => a.finished));
        return el.getBoundingClientRect().toJSON();
      });
      await finger('touchStart', width / 2, sheet.top + 14);
      await page.waitForTimeout(250);
      await finger('touchMove', width / 2, sheet.top + 14 + sheet.height * 0.38);
      await finger('touchEnd');
      await page.locator('.book-panel').waitFor({ state: 'detached', timeout: 3000 });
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
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 } }, pretendVoice, litSentence);
      const speed = (cps) => page.evaluate((n) => { window.pretend.voice.cps = n; }, cps);
      const said = () => page.evaluate(() => window.pretend.said);
      const capsule = page.locator('.book-listen');
      const until = (what, check) => page.waitForFunction(check).catch(() => assert.fail(what));
      // The voice is given its sentence first; the page lights it when it next draws.
      const onThePage = () => until('what is being said is on the page', () => window.lit().seen);
      await rested(page);

      await page.keyboard.press('l');
      await capsule.waitFor();
      await onThePage();
      assert.equal((await said())[0], 'A partida');
      assert.equal(await page.evaluate(() => window.lit().text), 'A partida');

      // The page turns by itself, and what is being said is on it.
      await speed(4000);
      await until('the page follows the voice', () => {
        const frame = document.querySelector('.book-sheet.is-current iframe');
        return frame.contentDocument.scrollingElement.scrollLeft >= frame.clientWidth;
      });
      await speed(30);
      const there = await rested(page);
      assert.equal(there.square, true);
      await onThePage();
      await until('and so is the word', () => {
        const { text, word } = window.lit();
        return word && text.split(' ').includes(word);
      });

      // Whoever turns back is left alone there, until they ask for the voice.
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowLeft');
      await capsule.getByRole('button', { name: 'Voltar à voz' }).waitFor();
      const back = await rested(page);
      assert.notDeepEqual([back.page, back.first], [there.page, there.first]);
      await capsule.getByRole('button', { name: 'Voltar à voz' }).click();
      await capsule.getByRole('button', { name: 'Avançar um parágrafo' }).waitFor();
      await rested(page);
      await onThePage();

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
      // Held at each line, so that only the presses move it on, however slow this machine is.
      await speed(0.05);
      const on = capsule.getByRole('button', { name: 'Avançar um parágrafo' });
      for (let i = 0; i < 12 && (await said()).at(-1) !== 'Fim'; i++) await on.click();
      assert.equal((await said()).at(-1), 'Fim');
      await until('the page gets there too', () => window.lit().text === 'Fim' && window.lit().seen);
      assert.equal((await rested(page)).chapter, 'Fim');
      // Stopped and let go, it says the line again and goes on to the end.
      await speed(6000);
      await page.keyboard.press(' ');
      await page.keyboard.press(' ');
      await page.locator('.book-end-title', { hasText: 'O papel no jardim' }).waitFor();
      assert.equal((await said()).at(-1), 'Acabou.');
      assert.equal(await capsule.count(), 0);
      assert.deepEqual(errors, []);
    }),

    t.test('aloud, to a reader who turns pages too', async () => {
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 }, hasTouch: true }, pretendVoice, litSentence, () => {
        /** The page on screen, or nothing while it is on its way. */
        const place = () => {
          const sheet = document.querySelector('.book-sheet.is-current');
          const frame = sheet.querySelector('iframe');
          const at = frame.contentDocument.scrollingElement.scrollLeft / frame.clientWidth;
          return Number.isInteger(at) && !sheet.style.transform ? at : null;
        };
        window.listen = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true }));
        window.askBack = () => document.querySelector('.book-listen-astray button').click();
        /** A finger that catches the page, puts it back where it came from and rests there before it lifts. */
        window.holdBack = async () => {
          const { contentDocument: doc, contentWindow: win } = document.querySelector('.book-sheet.is-current iframe');
          const tell = (type, x) => {
            const finger = new win.Touch({ identifier: 1, target: doc.body, screenX: x, screenY: 300, clientX: x, clientY: 300 });
            doc.body.dispatchEvent(new win.TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [finger], changedTouches: [finger] }));
          };
          tell('touchstart', 500);
          tell('touchmove', 540);
          tell('touchmove', 620);
          await new Promise((rest) => setTimeout(rest, 120));
          tell('touchend', 620);
        };
        /** Does one of those on the first frame that finds the page on its way. */
        window.midTurn = (what) => new Promise((resolve) => {
          const look = () => {
            if (place() !== null) return requestAnimationFrame(look);
            resolve(window[what]());
          };
          look();
        });
        /** Writes down every page it rests on. */
        window.follow = () => {
          window.pages = [];
          const look = () => {
            const at = place();
            if (at !== null && at !== window.pages.at(-1)) window.pages.push(at);
            requestAnimationFrame(look);
          };
          look();
        };
      });
      const speed = (cps) => page.evaluate((n) => { window.pretend.voice.cps = n; }, cps);
      const capsule = page.locator('.book-listen');
      const on = capsule.getByRole('button', { name: 'Avançar um parágrafo' });
      const back = capsule.getByRole('button', { name: 'Voltar à voz' });
      const until = (what, check, arg) => page.waitForFunction(check, arg).catch(() => assert.fail(what));
      const together = async () => {
        await until('what is being said is on the page', () => window.lit().seen);
        assert.equal((await rested(page)).square, true);
        assert.equal(await back.count(), 0);
      };
      // Held at the start of each sentence, so that only the reader moves things on.
      const HELD = 0.05;
      await rested(page);
      await speed(HELD);
      await page.keyboard.press('l');
      await together();

      // Turned a little ahead, in the middle of a sentence that runs over the page, it stays turned.
      for (let i = 0; i < 14 && !(await page.evaluate(() => window.lit().over)); i++) {
        await on.click();
        await together();
      }
      assert.equal(await page.evaluate(() => window.lit().over), true);
      const { page: here } = await rested(page);
      await page.evaluate(() => window.follow());
      await page.keyboard.press('ArrowRight');
      await back.waitFor();
      assert.equal((await rested(page)).page, here + 1);
      // Once the voice gets there they go on together. (Held and let go, it says its sentence again.)
      await speed(900);
      await page.keyboard.press(' ');
      await page.keyboard.press(' ');
      await until('the voice turns the next page', (n) => window.pages.at(-1) >= n, here + 2);
      const pages = await page.evaluate(() => window.pages);
      assert.deepEqual(pages, [...new Set(pages)].sort((a, b) => a - b), 'the page never went back');
      assert.equal(await back.count(), 0);

      // Presses faster than pages turn: the page gets to where the last one led, and none of
      // them is ever taken for leaving the voice. (That would swap the buttons under the finger.)
      await speed(HELD);
      await on.click();
      await together();
      await page.evaluate(() => {
        window.strayed = false;
        new MutationObserver(() => { window.strayed ||= Boolean(document.querySelector('.book-listen-astray')); })
          .observe(document.querySelector('.book-listen'), { childList: true, subtree: true });
      });
      const { x, y, width, height } = await on.boundingBox();
      for (let i = 0; i < 9; i++) await page.mouse.click(x + width / 2, y + height / 2);
      await together();
      assert.equal(await page.evaluate(() => window.strayed), false);

      // Asked for while a page is still turning, the voice gets it all the same.
      await page.keyboard.press('ArrowLeft');
      await back.waitFor();
      await rested(page);
      const asked = page.evaluate(() => window.midTurn('askBack'));
      await page.keyboard.press('ArrowLeft');
      await asked;
      await on.waitFor();
      await together();

      // A finger that holds its turn back keeps the page where it is.
      let caught = null;
      void page.evaluate(() => window.midTurn('holdBack')).then(() => { caught = true; });
      let before = await rested(page);
      for (let i = 0; i < 8 && !caught; i++) {
        before = await rested(page);
        await on.click();
        await rested(page);
      }
      await back.waitFor();
      assert.deepEqual(await rested(page), before);
      await back.click();
      await together();

      // And asked to read then, it reads from the page turned to: just as when one waits for it.
      const stop = async () => {
        await capsule.getByRole('button', { name: 'Encerrar leitura em voz alta' }).click();
        await capsule.waitFor({ state: 'detached' });
      };
      await stop();
      const { first } = await rested(page);
      const reads = async (rushed) => {
        for (let i = 0; i < 4 && (await rested(page)).first !== first; i++) await page.keyboard.press('ArrowLeft');
        assert.equal((await rested(page)).first, first);
        const pressed = rushed ? page.evaluate(() => window.midTurn('listen')) : null;
        await page.keyboard.press('ArrowRight');
        await (pressed ?? rested(page).then(() => page.evaluate(() => window.listen())));
        await until('it reads', () => window.lit().text);
        await together();
        const heard = [(await rested(page)).page, await page.evaluate(() => window.lit().text)];
        await stop();
        return heard;
      };
      // In this order: a reading leaves its place behind, and would take the next one up from there.
      const rushed = await reads(true);
      assert.deepEqual(rushed, await reads(false));
      assert.deepEqual(errors, []);
    }),

    t.test('aloud, in a book that scrolls', async () => {
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 } }, pretendVoice, litSentence, () => {
        localStorage.setItem('pore.reader.prefs.v1', JSON.stringify({ layout: 'scroll' }));
        // How far into the book the paragraph being said is.
        window.saying = () => {
          const [, chapter, n] = /^Trecho (\d+)\.(\d+) /.exec(window.lit().paragraph) ?? [0, 0, 0];
          return Number(chapter) * 100 + Number(n);
        };
      });
      const speed = (cps) => page.evaluate((n) => { window.pretend.voice.cps = n; }, cps);
      const capsule = page.locator('.book-listen');
      const on = capsule.getByRole('button', { name: 'Avançar um parágrafo' });
      const back = capsule.getByRole('button', { name: 'Voltar à voz' });
      const until = (what, check, arg) => page.waitForFunction(check, arg).catch(() => assert.fail(what));
      const seenFrom = (what, n) => until(what, (least) => window.lit().seen && window.saying() >= least, n);
      // Held at the start of each sentence: as a voice that never tells its words.
      const HELD = 0.05;
      await speed(HELD);
      await page.keyboard.press('l');
      await until('what is being said is on the page', () => window.lit().seen);
      for (let i = 0; i < 7; i++) await on.click();
      await seenFrom('the page goes along with the presses', 107);
      assert.equal(await back.count(), 0);

      // Scrolled ahead by hand it is left there; the voice, once it gets there, is followed again.
      // (Chrome drops a turn of the wheel that comes while the page still scrolls by itself.)
      await page.evaluate(() => new Promise((resolve) => {
        const { scrollingElement } = document.querySelector('.book-sheet.is-current iframe').contentDocument;
        let last = -1;
        let same = 0;
        const look = () => {
          same = scrollingElement.scrollTop === last ? same + 1 : 0;
          last = scrollingElement.scrollTop;
          if (same < 20) requestAnimationFrame(look);
          else resolve();
        };
        look();
      }));
      await page.mouse.move(640, 300);
      await page.mouse.wheel(0, 700);
      await back.waitFor();
      await speed(1500);
      await page.keyboard.press(' ');
      await page.keyboard.press(' ');
      await on.waitFor();
      await speed(HELD);
      await seenFrom('they go on together', 108);
      assert.equal(await back.count(), 0);

      // A mouse that wanders over the page holds it for that long, and is no goodbye to the voice.
      await speed(600);
      await on.click();
      await page.evaluate(() => new Promise((resolve) => {
        const doc = document.querySelector('.book-sheet.is-current iframe').contentDocument;
        const wander = () => {
          doc.dispatchEvent(new MouseEvent('mousemove', { clientX: 400, clientY: 300 }));
          if (window.lit().seen) requestAnimationFrame(wander);
          else resolve();
        };
        wander();
      }));
      await speed(HELD);
      const left = await page.evaluate(() => window.saying());
      await seenFrom('the page goes on after it', left);
      assert.equal(await back.count(), 0);
      assert.deepEqual(errors, []);
    }),

    t.test('aloud, with a voice of the app', async () => {
      const { page, errors } = await start({ viewport: { width: 1280, height: 800 } }, pretendVoice, litSentence, () => {
        window.pretend.voice.installed = false;
        const play = HTMLMediaElement.prototype.play;
        window.speeds = [];
        HTMLMediaElement.prototype.play = function () {
          window.speeds.push(this.playbackRate);
          window.player = this;
          return play.call(this);
        };
        window.mediaKeys = {};
        MediaSession.prototype.setActionHandler = (key, act) => { window.mediaKeys[key] = act; };
      });
      const server = pretendServer();
      await page.route('**/__pore_voice/*', server.answer);
      const until = (what, check, arg) => page.waitForFunction(check, arg).catch(() => assert.fail(what));
      const panel = page.getByRole('dialog', { name: 'Leitura em voz alta' });
      const capsule = page.locator('.book-listen');
      await rested(page);

      // Without any voice there is nothing to read with, but there is one to be had.
      await page.keyboard.press('l');
      await panel.getByText('Nenhuma voz no idioma deste livro').waitFor();
      assert.equal(await capsule.count(), 0);
      const download = async () => {
        await panel.getByRole('button', { name: 'Baixar: Faber' }).click();
        await panel.getByRole('progressbar', { name: 'Baixando Faber' }).waitFor();
      };
      // One too slow for this device is not chosen, and it says why. It is there to be chosen
      // all the same, however many others there are.
      await page.evaluate(() => { window.pretend.voice.google = 9; });
      await download();
      await panel.getByText('Lenta neste aparelho').waitFor();
      await panel.getByRole('radiogroup', { name: 'Voz do narrador' }).getByRole('radio', { name: 'Faber', checked: false }).waitFor();
      assert.equal(await page.evaluate(() => window.speeds.length), 0);
      await page.evaluate(() => { window.pretend.voice.google = 0; });
      await panel.getByRole('button', { name: 'Remover: Faber' }).click();
      await panel.getByRole('button', { name: 'Remover mesmo?: Faber' }).click();
      // Any other is chosen as it arrives, and lets itself be heard.
      server.speed = 6;
      await download();
      await panel.getByRole('radio', { name: 'Faber', checked: true }).waitFor();
      await until('a sample is heard', () => window.speeds.length === 1);
      assert.equal(server.said.length, 1);
      const { looks } = server;
      await panel.getByRole('button', { name: 'Fechar' }).click();

      // It reads line after line, with the next ones made one at a time.
      await page.keyboard.press('l');
      await until('the title is read', () => window.lit().text === 'A partida' && window.lit().seen);
      await until('the next line comes by itself', () => window.lit().text.startsWith('Trecho 1.1') && window.lit().seen);
      assert.equal(server.said[1], 'A partida');
      assert.equal(server.atOnce, 1);
      assert.equal(server.looks, looks, 'nobody goes on asking about a voice that arrived');

      // Another speed is up to the player: no line is made twice for it.
      await capsule.getByRole('button', { name: /Faltam?/ }).click();
      for (let i = 0; i < 5; i++) await panel.getByRole('button', { name: 'Mais rápido' }).click();
      await until('it plays faster', () => window.speeds.at(-1) > 1.4);
      assert.equal(new Set(server.said).size, server.said.length, 'every line is made once');
      await panel.getByRole('button', { name: 'Fechar' }).click();

      // A media key in the silence after a paragraph goes to the very next one.
      const nth = (paragraph) => Number(/^Trecho 1\.(\d+) /.exec(paragraph)[1]);
      const before = await page.evaluate(() => new Promise((resolve) => {
        window.player.addEventListener('ended', function press() {
          const { text, paragraph } = window.lit();
          if (!paragraph.endsWith(text)) return;
          window.player.removeEventListener('ended', press);
          resolve(paragraph);
          window.mediaKeys.nexttrack();
        });
      }));
      const after = await page.waitForFunction((was) => window.lit().paragraph !== was && window.lit().paragraph, before);
      assert.equal(nth(await after.jsonValue()), nth(before) + 1);

      // Each press goes a paragraph on, and the page along, even while a line is still being made.
      server.takes = 4000;
      const on = capsule.getByRole('button', { name: 'Avançar um parágrafo' });
      const from = nth(await page.evaluate(() => window.lit().paragraph));
      for (let i = 0; i < 9; i++) await on.click();
      await until('nine paragraphs on', (n) => Number(/^Trecho 1\.(\d+) /.exec(window.lit().paragraph)[1]) >= n && window.lit().seen, from + 9);
      server.takes = 60;

      // When it fails, the browser's goes on from the same place, and the reader is told.
      await page.evaluate(() => { window.pretend.voice.installed = true; });
      server.broken = true;
      const told = page.getByText('A voz falhou: usando a do aparelho').waitFor({ timeout: 30000 });
      for (let i = 0; i < 12 && !(await page.evaluate(() => window.pretend.said.length)); i++) await on.click();
      await told;
      await until('the browser says the line on the page', () => {
        const { text, seen } = window.lit();
        return seen && window.pretend.said.at(-1)?.startsWith(text.slice(0, 12));
      });
      assert.deepEqual(errors, []);
    }),
  ]);
});
