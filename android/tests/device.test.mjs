/**
 * The app on a real Android, used the way a person would: the very APK that is published, on
 * the device adb finds.
 *
 *   PORE_APK=Pore.apk PORE_SHOTS=shots node --test android/tests/device.test.mjs
 *
 * The device must run a system made for development, like the emulator's google_apis images:
 * there a WebView can be looked into even when its app does not allow it. What is in the app
 * on that device is lost.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';
import { _android } from 'playwright-core';
import { epub, litSentence } from '../../desktop/tests/book.mjs';

const APP = 'app.pore.notes';
const APK = process.env.PORE_APK || 'Pore.apk';
const SHOTS = process.env.PORE_SHOTS || '';
/** How many times slower than usual this device may be. */
const PATIENCE = Number(process.env.PORE_PATIENCE) || 1;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const adb = async (...args) => (await promisify(execFile)('adb', args, { maxBuffer: 1 << 28, encoding: 'buffer' })).stdout;
const shell = async (command) => String(await adb('shell', command)).trim();
const press = (key) => shell(`input keyevent KEYCODE_${key}`);
const airplane = (change) => shell(`cmd connectivity airplane-mode ${change}`);

/** Waits for something to be so. What it saw last is told when it never is. */
async function until(what, look, seconds = 20) {
  const end = Date.now() + seconds * 1000 * PATIENCE;
  let seen;
  do {
    try {
      seen = await look();
      if (seen) return seen;
    } catch (e) {
      seen = e;
    }
    await wait(250);
  } while (Date.now() < end);
  return assert.fail(`${what}: it never was so (${seen instanceof Error ? seen.message : JSON.stringify(seen)})`);
}

/** The share of its time that the device's processor spends on nothing. */
const idle = async () => {
  const look = async () => (await shell('head -n 1 /proc/stat')).split(/\s+/).slice(1).map(Number);
  const from = await look();
  await wait(5000);
  const spent = (await look()).map((n, i) => n - from[i]);
  return spent[3] / spent.reduce((a, b) => a + b);
};

/** What gets the touches: the app, or something that Android put on top of it. */
const front = () => shell('dumpsys window | grep mCurrentFocus || true');

/** Android asks what to do about its own apps that choke while it starts. A person tells it to wait. */
const isInFront = async () => {
  const dump = '/data/local/tmp/screen.xml';
  const window = await front();
  if (!window.includes('Application Not Responding')) return window.includes(`${APP}/`) || assert.fail(window);
  const screen = await shell(`uiautomator dump ${dump} > /dev/null && cat ${dump}`);
  const [, left, top, right, bottom] = /id\/aerr_wait"[^>]*? bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(screen).map(Number);
  await shell(`input tap ${(left + right) / 2} ${(top + bottom) / 2}`);
  return false;
};

/** What Android itself says about the reading. */
const player = async () => {
  const session = (await shell('dumpsys media_session')).split(/\n(?=\s*\S+ app\.pore\.notes\/)/).find((s) => /^\s*PoreListen /.test(s)) ?? '';
  return {
    state: /state=(?:PlaybackState \{state=)?(\w+)/.exec(session)?.[1] ?? 'none',
    service: (await shell(`dumpsys activity services ${APP}`)).includes('.PoreSpeechService'),
    notification: /NotificationRecord\(\S+ pkg=app\.pore\.notes .*id=7301 /.test(await shell('dumpsys notification')),
  };
};
const isPlaying = (p) => /^(3|PLAYING)/.test(p.state) && p.service && p.notification;

/**
 * When the last word of the line being read lights up, and when the voice falls silent in its
 * sound, which the app keeps meanwhile. Nothing if the line was over too soon. Runs in the page.
 */
async function lastWord(folder) {
  const { duration, words } = window.told.filter((e) => e.type === 'line').at(-1);
  for (let i = 0; i < 40; i++) {
    const file = await fetch(`/_capacitor_file_${folder}/line-${i}.wav`);
    if (!file.ok) continue;
    const bytes = await file.arrayBuffer();
    const rate = new DataView(bytes).getUint32(24, true);
    const sound = new Int16Array(bytes, 44);
    if (Math.abs((sound.length / rate) * 1000 - duration) > 5) continue;
    const loudest = sound.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    return { rate, duration, words, lit: words.at(-1), silent: Math.round((sound.findLastIndex((v) => Math.abs(v) > loudest / 20) / rate) * 1000) };
  }
  return null;
}

/** Whether what is lit as being said cuts none of the words of its sentence. */
const isWhole = ({ text, word }) => {
  const plain = (s) => ` ${s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  return !plain(word).trim() || plain(text).includes(plain(word));
};

describe('The app on an Android', () => {
  let device;
  let page;
  /** Where the page begins on the glass, how many of the glass's dots make one of its own, and its height then. */
  let glass;
  /** After how long a touch was a long press on this device, before the tests. */
  let pressed = '';
  const errors = [];

  const shoot = async (name) => {
    if (SHOTS) writeFileSync(path.join(SHOTS, `${name}.png`), await adb('exec-out', 'screencap', '-p'));
  };
  /** What there was to see when a step failed, on the glass and behind it. */
  const keep = async (name) => {
    if (!SHOTS) return;
    await shoot(`falhou ${name}`);
    const words = page?.evaluate(() => [window.touches?.join('\n'), JSON.stringify(window.told), document.body.innerText].join('\n\n')).catch(String);
    const system = `dumpsys activity services ${APP}; dumpsys media_session; dumpsys notification | grep -A 9 pkg=${APP} || true`;
    const seen = [await front(), await Promise.race([words, wait(10_000)]), await shell(system)];
    writeFileSync(path.join(SHOTS, `falhou ${name}.txt`), seen.join('\n\n'));
  };

  /**
   * Each step begins where the one before it left the app. When one fails, those after it are
   * passed over, up to the next that can begin `anew`.
   */
  let broken = '';
  const step = (name, run, { seconds = 90, anew = false } = {}) =>
    it(name, { timeout: (seconds * PATIENCE + 120) * 1000 }, async (t) => {
      if (broken && !anew) return t.skip(`after "${broken}" failed`);
      const late = new Promise((_, fail) => setTimeout(() => fail(new Error('it took too long')), seconds * 1000 * PATIENCE).unref());
      try {
        await Promise.race([broken ? end().then(open).then(() => run(t)) : run(t), late]);
        assert.deepEqual(errors.splice(0), []);
        broken = '';
      } catch (e) {
        broken = name;
        await keep(name).catch((why) => t.diagnostic(`nothing was kept: ${why}`));
        throw e;
      }
    });

  /** Waits until the app draws nothing more. With nobody touching it, to go on would only eat the battery. */
  const rest = async () => {
    let [seen, since] = [-1, 0];
    await until('the screen comes to rest', async () => {
      const said = await shell(`dumpsys gfxinfo ${APP}`);
      const drawn = Number(/Total frames rendered: (\d+)/.exec(said)?.[1] ?? assert.fail(said.slice(0, 200)));
      if (drawn !== seen) [seen, since] = [drawn, Date.now()];
      return Date.now() - since > 1000 * PATIENCE;
    }, 30);
  };
  /**
   * A finger on the glass, that goes from one of these dots to the next.
   *
   * `input tap` and `input swipe` are no finger. They wait for the app to take each part of the
   * gesture before they send the next, so on a phone that is busy drawing a tap lasts as long as
   * a long press, and a swipe skips its way and is a tap where it ends. Here nothing waits: a
   * busy app finds it all in line, as it does with a person. How long a tap lasts is still up to
   * when Android gets to each part, so before the app starts it is told that this finger is slow.
   */
  const finger = (...dots) => {
    const parts = [['DOWN', dots[0]], ...dots.slice(1).map((dot) => ['MOVE', dot]), ['UP', dots.at(-1)]];
    return touch(parts, dots.length > 1 ? 0.04 : 0.08);
  };
  /**
   * Those parts one by one, for a finger that stays on the glass between two of them.
   *
   * Each is a process of its own, and on a busy phone one can overtake another. A finger lifted
   * before it came down would stay on the glass, and the next touches be refused: it is lifted
   * again when all is through. When it is up already Android refuses that, which changes nothing
   * but its log: there an "Inconsistent event" with an UP ends every touch.
   */
  const touch = (parts, pause = 0.04) => {
    const [last, end] = parts.at(-1);
    const sent = parts.map(([part, dot]) => `input motionevent ${part} ${dot} & sleep ${pause};`);
    return shell(`${sent.join(' ')} wait${last === 'UP' ? `; input motionevent UP ${end} || true` : ''}`);
  };
  /** Writes down the touches as the page gets them. A book's page is a document of its own. */
  const listen = () => page.evaluate(() => {
    const touches = (window.touches ??= []);
    for (const view of [window, ...Array.from(document.querySelectorAll('iframe'), (frame) => frame.contentWindow)]) {
      if (view.listened) continue;
      view.listened = true;
      const tell = (e) => {
        const { screenX, screenY } = e.changedTouches?.[0] ?? e;
        const late = Math.round(view.performance.now() - e.timeStamp);
        touches.push(`${new Date().toISOString().slice(11, 23)} ${e.type} ${Math.round(screenX)},${Math.round(screenY)}, ${late} ms late`);
        if (touches.length > 80) touches.shift();
      };
      for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'contextmenu', 'click']) {
        view.addEventListener(type, tell, { capture: true, passive: true });
      }
    }
  });

  /** A touch that the app does not get to hear tells where its page lies. */
  const measure = async () => {
    await page.evaluate(() => {
      window.touched = null;
      const types = ['pointerdown', 'touchstart', 'touchend', 'pointerup', 'click'];
      // A book's page is a document of its own, that would keep the touch to itself.
      const cover = document.body.appendChild(document.createElement('div'));
      cover.style.cssText = 'position: fixed; inset: 0; z-index: 2147483647';
      const take = (e) => {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (e.type !== 'pointerdown') return;
        setTimeout(() => {
          for (const type of types) window.removeEventListener(type, take, { capture: true });
          cover.remove();
          window.touched = [e.clientX, e.clientY, devicePixelRatio, innerHeight];
        }, 800);
      };
      for (const type of types) window.addEventListener(type, take, { capture: true, passive: false });
    });
    await finger('500 900');
    const [x, y, scale, height] = await until('a touch gets to the page', () => page.evaluate(() => window.touched));
    glass = { x: 500 - x * scale, y: 900 - y * scale, scale, height };
  };

  /** Opens the app from the launcher, and looks into the page it shows. Tells how long it took. */
  const open = async () => {
    const began = Date.now();
    const said = await shell(`am start -W -n ${APP}/.MainActivity`);
    assert.match(said, /Status: ok/);
    const view = await until('its WebView can be reached', async () => {
      const pid = Number(await shell(`pidof ${APP}`));
      return device.webViews().find((v) => v.pid() === pid);
    });
    page = await view.page();
    page.setDefaultTimeout(15000 * PATIENCE);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.locator('.mobile-bottom-nav, .book-page').first().waitFor({ timeout: 45000 * PATIENCE });
    const took = Date.now() - began;
    await page.evaluate(litSentence);
    glass = null;
    await aim();
    return `open in ${(took / 1000).toFixed(1)} s`;
  };
  /** The page's size, once it is in front. Android's own bars come and go, and the page moves with them. */
  const aim = async () => {
    await until('the app is in front', isInFront);
    await listen();
    const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    if (size.height !== glass?.height) await measure();
    return size;
  };
  const onGlass = (x, y) => `${Math.round(glass.x + x * glass.scale)} ${Math.round(glass.y + y * glass.scale)}`;
  /** A finger where the app shows something. Whatever Android had on top would get it instead. */
  const tap = async (target) => {
    await aim();
    // There, still, and not under anything else of the page.
    await target.click({ trial: true });
    const { x, y, width, height } = await target.boundingBox();
    await finger(onGlass(x + width / 2, y + height / 2));
  };
  /** The finger goes across the middle of the page, from one share of its width to another. */
  const swipe = async (from, to) => {
    const { width, height } = await aim();
    const way = [0, 0.25, 0.5, 0.75, 1].map((part) => from + (to - from) * part);
    await finger(...way.map((share) => onGlass(width * share, height / 2)));
  };
  /** Leaves the app, and then Android ends it, as when it needs the memory. */
  const end = async () => {
    await press('HOME');
    await wait(2500 * PATIENCE);
    await shell(`am force-stop ${APP}`);
    await until('it is gone', async () => !(await shell(`pidof ${APP} || true`)));
  };
  /** What is on the glass: its size and the color of each of its dots. */
  const glance = async () => {
    const raw = await adb('exec-out', 'screencap');
    const wide = raw.readUInt32LE(0);
    const tall = raw.readUInt32LE(4);
    const dots = raw.subarray(raw.length - wide * tall * 4);
    return { wide, tall, color: (x, y) => [...dots.subarray((Math.round(y) * wide + Math.round(x)) * 4).subarray(0, 3)] };
  };
  const apart = (a, b) => Math.max(...a.map((n, i) => Math.abs(n - b[i])));
  /** Whether something is written on the glass. The page may know it all, and Android not have drawn it yet. */
  const isDrawn = async () => {
    const { wide, tall, color } = await glance();
    const paper = color(12, tall / 2);
    for (let y = tall * 0.2; y < tall * 0.6; y += 3) for (let x = 40; x < wide / 2; x += 3) if (apart(color(x, y), paper) > 110) return true;
    return false;
  };
  /**
   * Whether the page seems to go on to the edges of the glass, and the clock, when it is there,
   * shows. Says what is wrong, or nothing.
   */
  const seam = async ({ clock = true } = {}) => {
    const { height } = await aim();
    const { wide, tall, color } = await glance();
    const top = Math.round(glass.y);
    const bottom = Math.round(glass.y + height * glass.scale);
    for (const [edge, inside] of [[4, top + 4], [tall - 4, Math.min(bottom, tall) - 4]]) {
      const [around, within] = [color(12, edge), color(12, inside)];
      if (apart(around, within) > 3) return `at ${edge} it is ${around}, and the page ${within}`;
    }
    if (!clock) return '';
    let most = 0;
    for (let y = 40; y < 100; y += 2) for (let x = 30; x < wide / 3; x += 2) most = Math.max(most, apart(color(x, y), color(12, 4)));
    return most > 110 ? '' : `the clock is only ${most} away from ${color(12, 4)}`;
  };
  const fits = (what, options) =>
    until(what, async () => {
      const wrong = await seam(options);
      if (wrong) throw new Error(wrong);
      return true;
    });

  const command = async (words, label) => {
    await tap(page.getByRole('button', { name: 'Pesquisar páginas e comandos' }));
    await page.locator('.palette-dialog input').fill(words);
    await tap(page.locator('.palette-dialog').getByText(label).first());
    await page.locator('.palette-dialog').waitFor({ state: 'detached' });
  };

  const panel = () => page.getByRole('dialog', { name: 'Leitura em voz alta' });
  const capsule = () => page.locator('.book-listen');
  const lit = () => page.evaluate(() => window.lit());
  /** The number of the paragraph being read, once it is in sight. */
  const paragraph = async () => {
    const { text, seen } = await lit();
    return seen ? Number(/^Trecho 1\.(\d+) /.exec(text)?.[1] ?? 0) : 0;
  };
  /** A tap in the middle of the page brings the bars, and sends them away. */
  const bars = async (shown) => {
    const wanted = page.locator(shown ? '.book-page:not(.is-immersive)' : '.book-page.is-immersive');
    if (await wanted.count()) return;
    const { width, height } = await aim();
    await finger(onGlass(width / 2, height / 2));
    await wanted.waitFor();
  };
  /** Where the reader is, as the foot of the page tells when the bars are away. */
  const place = async () => {
    await bars(false);
    return page.locator('.book-running-foot').innerText();
  };

  /** Its sentences are short: here the app's voice may take five times as long to make one as to say it. */
  const takeBook = async () => {
    await command('abrir livros', 'Abrir Livros');
    await page.locator('.books-screen-wrap input[type=file]').setInputFiles({ name: 'papel.epub', mimeType: 'application/epub+zip', buffer: epub(4, 80) });
    await page.locator('.book-frame-wrap.is-ready').waitFor();
    // The bars a book opens with leave by themselves.
    await page.locator('.book-page.is-immersive').waitFor();
  };

  /** Waits until Android is done with its own errands: those of its first start, or of a new app. */
  const calm = async (since) => {
    const began = Date.now();
    let rest = await idle();
    while (rest < 0.7 && Date.now() - began < 300_000) rest = await idle();
    console.log(`${Math.round((Date.now() - began) / 1000)} s after ${since}, the device is ${Math.round(rest * 100)}% idle`);
  };

  before(async () => {
    if (SHOTS) mkdirSync(SHOTS, { recursive: true });
    [device] = await _android.devices();
    assert.ok(device, 'adb finds no device');
    // In the minutes after its first start every app crawls, Android's own too. With an app to
    // take in besides, and told below to close what is stuck, it closed its own and fell.
    await calm('its start');
    await shell(`pm uninstall ${APP} || true`);
    // Its screen only goes off when it is told to.
    await shell('settings put system screen_off_timeout 1800000');
    await airplane('disable');
    await shell('cmd uimode night no');
    // One of Android's own settings, for whoever cannot let go of the glass in time.
    pressed = await shell('settings get secure long_press_timeout');
    await shell('settings put secure long_press_timeout 3000');
    // While Android itself is stuck, it asks what to do about it over the app every few seconds,
    // and the touches go there. Told not to ask, it closes any app that is, so this one fails.
    await shell('settings put global hide_error_dialogs 1');
    await shell('logcat -c || true');
    // With -g, it may show notifications without asking first.
    assert.match(String(await adb('install', '-g', APK)), /Success/);
    await calm('the app came');
  }, { timeout: 900_000 * PATIENCE });
  after(async () => {
    try {
      if (SHOTS) writeFileSync(path.join(SHOTS, 'logcat.txt'), await adb('logcat', '-d'));
      await airplane('disable');
      await shell(/^\d+$/.test(pressed) ? `settings put secure long_press_timeout ${pressed}` : 'settings delete secure long_press_timeout');
      await shell('settings delete global hide_error_dialogs');
    } finally {
      // While it holds on to the device this process does not end, nor tells what failed.
      await device?.close();
    }
  }, { timeout: 60_000 * PATIENCE });

  step('opens, and takes what is typed', async (t) => {
    t.diagnostic(await open());
    await tap(page.getByRole('button', { name: 'Criar nova página ou usar modelo' }));
    await tap(page.locator('.page-type-card', { hasText: 'Nota' }).first());
    const title = page.locator('.title-input').first();
    await until('it is a new note', async () => (await title.inputValue()) === '');
    await tap(title);
    // Nobody types before the keyboard is up. When it takes 2.5 s to take a key, Android gives that
    // key to the page as well, and the letter is there twice. The app's own bar makes way for it.
    await page.locator('.mobile-bottom-nav').waitFor({ state: 'detached' });
    // Through the phone's own input, not the page's, and a word at a time: Android throws away
    // keys that have waited for ten seconds.
    let typed = '';
    for (const word of ['Escrito', ' no', ' telefone']) {
      typed += word;
      await shell(`input text ${word.replace(' ', '%s')}`);
      await until(`"${typed}" is there`, async () => {
        assert.equal(await title.inputValue(), typed);
        return true;
      });
    }
    await shoot('1-nota');
  });

  step('keeps the note after Android ends the app', async (t) => {
    await end();
    t.diagnostic(await open());
    await until('the note is there', async () => (await page.locator('.title-input').first().inputValue()) === 'Escrito no telefone');
  });

  step('prints a page through Android, that can also save it as PDF', async () => {
    await command('bem-vindo', 'Bem-vindo ao pore.');
    await command('exportar imprimir', 'Exportar nota como PDF (Imprimir)');
    await until('the print window is open', async () => (await front()).includes('com.android.printspooler') || assert.fail(await front()), 40);
    await shoot('2-imprimir');
    await press('BACK');
    await until('the app is back', isInFront);
  }, { anew: true });

  step('opens each of its places, and rests there', async () => {
    for (const [words, label, place] of [
      // With an animated emoji in its text.
      ['bem-vindo', 'Bem-vindo ao pore.', '.animated-emoji--ready'],
      ['abrir meu dia', 'Abrir Meu Dia', '.myday-view'],
      ['abrir galeria', 'Abrir Galeria', '.library-screen'],
      ['abrir arquivos', 'Abrir Arquivos', '.library-screen'],
      ['abrir livros', 'Abrir Livros', '.books-screen'],
      // Nobody is signed in: it says what it does, and waits.
      ['abrir emails', 'Abrir E-mails', '.mail-off'],
    ]) {
      await command(words, label);
      await page.locator(place).first().waitFor();
      await rest();
      await shoot(`2-${words.replaceAll(' ', '-')}`);
    }
  }, { seconds: 150, anew: true });

  step('looks whole on a phone by day and by night, light or dark itself', async () => {
    const phone = async (night) => {
      await shell(`cmd uimode night ${night ? 'yes' : 'no'}`);
      // The news takes a moment to reach the app.
      await wait(2000 * PATIENCE);
    };
    const turn = async (words, label, theme) => {
      await command(words, label);
      await until(`the app is ${theme}`, async () => (await page.evaluate(() => document.documentElement.dataset.theme)) === theme);
    };
    await fits('a light app by day');
    await phone(true);
    await fits('a light app by night');
    await shoot('2-claro-de-noite');
    await turn('modo escuro', 'Ativar modo escuro', 'dark');
    await fits('a dark app by night');
    await phone(false);
    await fits('a dark app by day');
    await shoot('2-escuro-de-dia');
    await turn('modo claro', 'Ativar modo claro', 'light');
  }, { anew: true });

  step('takes a book in, and turns its pages', async () => {
    await takeBook();
    // On the page alone, a swipe of the finger turns it, and another brings it back.
    const first = await place();
    await swipe(0.85, 0.2);
    await until('the page turned', async () => (await place()) !== first);
    await swipe(0.2, 0.85);
    await until('and came back', async () => (await place()) === first);
    await fits('the page of the book goes on to the edges', { clock: false });
    await shoot('3-livro');
  }, { anew: true });

  step('folds its pages over like leaves of paper, for who wants that', async (t) => {
    // Pages slide until one asks for leaves.
    const turns = async (name) => {
      await bars(true);
      await tap(page.getByRole('button', { name: 'Ajustes' }));
      const settings = page.getByRole('dialog', { name: 'Temas e ajustes' });
      await tap(settings.getByRole('radio', { name, exact: true }));
      await press('BACK');
      await settings.waitFor({ state: 'detached' });
      await bars(false);
    };
    // Two pages of the book, as they lie there one after the other.
    const first = await place();
    await rest();
    const one = await glance();
    await swipe(0.85, 0.2);
    await until('the page turned', async () => (await place()) !== first);
    await rest();
    const two = await glance();
    await swipe(0.2, 0.85);
    await until('and came back', async () => (await place()) === first);

    await turns('Folhear');
    await until('the chapter is laid out a second time, for the page under the leaf', () => page.evaluate(() => {
      const [now, copy] = ['.is-current', '.is-current + .is-double'].map((kind) =>
        document.querySelector(`.book-sheet${kind} iframe`)?.contentDocument?.scrollingElement?.scrollWidth);
      return now > 0 && now === copy;
    }));
    // The app has folded one by then, out of sight, for the phone to have learnt how.
    await rest();
    const { width, height } = await aim();
    const at = (share) => onGlass(width * share, height * 0.7);
    /** How much of the glass is not as it should be, between two shares of the page's width. */
    const wrong = (seen, should, from, to) => {
      let [all, odd] = [0, 0];
      for (let y = height * 0.5; y < height * 0.86; y++) {
        for (let x = width * from; x < width * to; x++) {
          const dot = [glass.x + x * glass.scale, glass.y + y * glass.scale];
          all++;
          if (apart(seen.color(...dot), should(...dot)) > 110) odd++;
        }
      }
      return odd / all;
    };
    const blank = () => one.color(12, one.tall / 2);
    const parts = [['the page', one.color, 0.04, 0.16], ['the back of the leaf', blank, 0.38, 0.54], ['the next page', two.color, 0.74, 0.95]];
    const words = [wrong(one, blank, 0.04, 0.16), wrong(one, blank, 0.38, 0.54), wrong(one, two.color, 0.74, 0.95)];
    assert.ok(Math.min(...words) > 0.01, `the page has words in each part, and the next one has others: ${words}`);

    // The finger stops on its way, and the leaf with it. There it is, between the two pages.
    // It waits for the leaf each time: a page that takes a second to answer a touch loses the finger,
    // and drawing the first leaves takes twice that where there is no graphics chip.
    await touch([['DOWN', at(0.85)], ['MOVE', at(0.6)]]);
    for (const share of [0.35, 0.1]) {
      await rest();
      await touch([['MOVE', at(share)]]);
    }
    try {
      await until('the leaf is folded over', async () => {
        const seen = await glance();
        const odd = parts.map(([what, should, from, to]) => [what, wrong(seen, should, from, to)]);
        return odd.every(([, share]) => share < 0.005) || assert.fail(JSON.stringify(odd));
      });
    } finally {
      await shoot('3-folha');
      await touch([['UP', at(0.1)]]);
    }
    await until('the page turned', async () => (await place()) !== first);
    await until('and lies there whole', async () => wrong(await glance(), two.color, 0.04, 0.95) < 0.005);

    // A tap turns one back by itself, and it is seen on its way however busy the phone is.
    await page.evaluate(() => {
      window.leaves = 0;
      const look = () => {
        window.looking = requestAnimationFrame(look);
        window.leaves += document.querySelectorAll('.book-frame-wrap[data-fold]').length;
      };
      look();
    });
    await finger(at(0.12));
    await until('the page came back', async () => (await place()) === first);
    await page.locator('.book-frame-wrap[data-fold]').waitFor({ state: 'detached' });
    const leaves = await page.evaluate(() => {
      cancelAnimationFrame(window.looking);
      return window.leaves;
    });
    t.diagnostic(`a leaf that turns by itself is seen in ${leaves} frames`);
    assert.ok(leaves > 5, `seen in ${leaves} frames`);
    await turns('Deslizar');
  });

  step('downloads a voice of its own', async (t) => {
    if (!(await page.locator('.book-page').count())) await takeBook();
    // Everything the voice tells the page, as it comes, and each word that lights up.
    await page.evaluate(() => {
      window.told = [];
      window.words = [];
      setInterval(() => {
        const { text, word } = window.lit();
        if (word && word !== window.words.at(-1)?.word) window.words.push({ text, word });
      }, 100);
      return window.Capacitor.Plugins.PoreSpeech.addListener('speech', (e) => window.told.push(e));
    });
    await bars(true);
    await tap(page.getByRole('button', { name: 'Ouvir o livro' }));
    // With no voice on the phone, where to get one opens by itself. With one, it is reading.
    const reading = capsule().getByText('Falta');
    await panel().or(reading).first().waitFor();
    if (await reading.count()) {
      await until('it gets past the title', paragraph, 60);
      const last = await until('a line is heard', () => page.evaluate(lastWord, `/data/user/0/${APP}/cache/listen`), 60);
      await tap(capsule().getByRole('button', { name: 'Pausar leitura' }));
      // Where each word is, and when it is said, a real engine tells in its own way.
      t.diagnostic(`the phone's own voice: ${JSON.stringify(last)}`);
      const words = await page.evaluate(() => window.words);
      assert.ok(words.length > 0 && words.every(isWhole), JSON.stringify(words));
      assert.ok(last.lit > last.silent * 0.6 && last.lit < last.silent, 'the last word lights up near the end of the sound');
      await tap(capsule().locator('.book-listen-info'));
    }
    const row = panel().locator('.book-pack', { hasText: 'Faber' });
    const faber = panel().getByRole('radiogroup', { name: 'Voz do narrador' }).getByRole('radio', { name: 'Faber' });
    await tap(row.getByRole('button', { name: 'Baixar: Faber' }));
    await until('it is on its way', async () => (await faber.count()) || /de 63 MB|Conferindo/.test(await row.innerText()));
    await shoot('4-baixando');
    // Its files, its fingerprint and a trial: only then it is one of the voices.
    const failed = row.getByRole('button', { name: 'Tentar de novo: Faber' });
    const end = await until('it arrived', async () => ((await faber.count()) ? 'ready' : (await failed.count()) && row.innerText()), 240);
    assert.equal(end, 'ready');
    // How well it does here is told where it was downloaded, which closes by itself when all is well.
    if (!(await row.count())) await tap(panel().getByRole('button', { name: 'Vozes naturais' }));
    const said = (await row.innerText()).replace(/\s*\n\s*/g, ' | ');
    const { packs } = await page.evaluate(() => window.Capacitor.Plugins.PoreSpeech.packs());
    t.diagnostic(`${said}. It makes ${packs.find((p) => p.id === 'faber').speed.toFixed(2)} s of voice in a second`);
    // It is chosen by itself, unless this device cannot make voice as fast as it is heard.
    if (/Lenta/.test(said)) await tap(faber);
    await until('it is the one that reads', async () => (await faber.getAttribute('aria-checked')) === 'true');
    await shoot('5-pronta');
    await press('BACK');
    await panel().waitFor({ state: 'detached' });
    // The system's back closed the panel, and not the book.
    assert.equal(await page.locator('.book-page').count(), 1);
    if (await capsule().count()) await tap(capsule().getByRole('button', { name: 'Encerrar leitura em voz alta' }));
    await capsule().waitFor({ state: 'detached' });
  }, { seconds: 320, anew: true });

  step('reads the book aloud without the internet, lighting what it says', async (t) => {
    await airplane('enable');
    // The reading before this one was closed, and Android may still be about to say so.
    const before = await page.evaluate(() => {
      const last = window.told.at(-1)?.reading ?? 0;
      window.told = [];
      return last;
    });
    await bars(true);
    await tap(page.getByRole('button', { name: 'Ouvir o livro' }));
    // From the title, or from where the phone's own voice stopped.
    await until('a line is read', async () => (await lit()).seen, 60);
    const from = await paragraph();
    await until('then the next ones', async () => (await paragraph()) >= from + 2, 60);
    await shoot('6-lendo');
    const now = await player();
    assert.ok(isPlaying(now), JSON.stringify(now));
    // The app's voice makes each line, and knows how long it is before it is heard.
    const told = (await page.evaluate(() => window.told)).filter((e) => e.reading > before);
    assert.deepEqual(told.filter((e) => e.type === 'fallback' || e.type === 'quiet'), []);
    const lines = told.filter((e) => e.type === 'line');
    assert.ok(lines.length >= 3 && lines.every((e) => e.duration > 300), JSON.stringify(lines));
    t.diagnostic(`lines, in ms: ${lines.map((e) => e.duration).join(', ')}`);
  }, { seconds: 150 });

  step('goes on with the screen off, however deep the phone sleeps', async (t) => {
    const from = await paragraph();
    await press('SLEEP');
    await until('it sleeps', async () => /mWakefulness=(Asleep|Dozing)/.test(await shell('dumpsys power')));
    // As after an hour on the table, when Android lets almost nothing run.
    await shell('dumpsys deviceidle enable deep');
    assert.match(await shell('dumpsys deviceidle force-idle'), /Now forced in to deep idle/);
    await wait(20_000 * PATIENCE);
    const asleep = await player();
    assert.ok(isPlaying(asleep), JSON.stringify(asleep));
    // An emulator's processor never stops. A phone's would, if Android did not honour this.
    assert.match(await shell('dumpsys power'), /PARTIAL_WAKE_LOCK\s+'pore:listen'(?! DISABLED)/);
    await shell('dumpsys deviceidle unforce');
    await press('WAKEUP');
    await shell('wm dismiss-keyguard');
    // The page catches up with the voice, and is there to be seen.
    const woke = Date.now();
    const to = await until('the page is where the voice is', async () => (await paragraph()) > from + 1 && paragraph());
    await until('it is drawn again', async () => (await isInFront()) && isDrawn());
    t.diagnostic(`paragraph ${from} when it went off, ${to} when it came back, drawn within ${((Date.now() - woke) / 1000).toFixed(1)} s`);
    await shoot('7-tela-de-volta');
  }, { seconds: 120 });

  step("obeys the lock screen's and the headphones' buttons", async () => {
    const button = (name) => shell(`cmd media_session dispatch ${name}`);
    await button('pause');
    await capsule().getByRole('button', { name: 'Continuar leitura' }).waitFor();
    assert.match((await player()).state, /^(2|PAUSED)/);
    const at = await paragraph();
    await button('next');
    await until('a paragraph on', async () => (await paragraph()) === at + 1);
    await button('play');
    await capsule().getByRole('button', { name: 'Pausar leitura' }).waitFor();
    await until('it goes on from there', async () => (await paragraph()) > at + 1, 60);
    await shell('cmd statusbar expand-notifications');
    await wait(1500 * PATIENCE);
    await shoot('8-notificacao');
    await shell('cmd statusbar collapse');
  });

  step('stops when it is told to, and leaves nothing behind', async () => {
    await tap(capsule().getByRole('button', { name: 'Encerrar leitura em voz alta' }));
    await capsule().waitFor({ state: 'detached' });
    await until('Android has it no more', async () => {
      const now = await player();
      return !now.service && !now.notification;
    });
  });

  step('comes back to the same page of the book, with the voice still there', async () => {
    const before = await place();
    await end();
    await open();
    await page.locator('.book-frame-wrap.is-ready').waitFor();
    // The bars a book opens with leave by themselves.
    await page.locator('.book-page.is-immersive').waitFor();
    assert.equal(await place(), before);
    await bars(true);
    await tap(page.getByRole('button', { name: 'Ouvir o livro' }));
    await until('and the voice reads from there', async () => (await paragraph()) > 0, 60);
    await tap(capsule().locator('.book-listen-info'));
    await panel().getByRole('radio', { name: 'Faber', checked: true }).waitFor();
    await press('BACK');
    await panel().waitFor({ state: 'detached' });
    await tap(capsule().getByRole('button', { name: 'Encerrar leitura em voz alta' }));
  }, { seconds: 120 });

  // This Android has no Google account, and Google may not know the APK: it opens its window, or says no.
  step('asks Google to sign in, and goes on when nothing comes of it', async (t) => {
    await airplane('disable');
    // The app opens in the book, with nothing before it for Android's back to go to.
    await page.locator('.book-frame-wrap.is-ready, .mobile-bottom-nav').first().waitFor();
    if (await page.locator('.book-page').count()) {
      await bars(true);
      await tap(page.locator('.book-bar').getByRole('button', { name: 'Voltar', exact: true }));
    }
    await command('entrar com o google', 'Entrar com o Google');
    const drive = page.locator('.drive-panel');
    const button = drive.getByRole('button', { name: 'Entrar com o Google' });
    const why = drive.locator('[role=alert], .google-registration > strong').first();
    const theirs = async () => /com\.google\.[^\s}]+/.exec(await front())?.[0];
    await tap(button);
    const answer = await until('Google answers', async () => (await theirs()) || ((await why.count()) && 'no window'), 90);
    if (answer !== 'no window') {
      await wait(4000 * PATIENCE);
      await shoot('9-janela-do-google');
    }
    await until('the app tells what came of it', async () => {
      // Leaving one page of that window may end it all, seconds later. A back in the meantime would be the app's.
      if (await theirs()) await press('BACK');
      await why.waitFor({ timeout: 15_000 * PATIENCE });
      return true;
    }, 60);
    const said = await why.innerText();
    t.diagnostic(`${answer}: ${said}`);
    await shoot('9-sem-conta-do-google');
    if (answer !== 'no window') assert.equal(said, 'Você saiu da janela do Google antes de entrar.');
    await button.and(drive.locator(':enabled')).waitFor();
    await until('the app is in front', isInFront);
    await press('BACK');
    await drive.waitFor({ state: 'detached' });
  }, { seconds: 240, anew: true });

  step('leaves a copy of everything in the documents of the phone, and opens it again', async () => {
    const folder = '/sdcard/Documents/Pore';
    const there = async () => (await shell(`ls ${folder} 2> /dev/null || true`)).split('\n').filter((name) => name.startsWith('pore-copia-'));
    await command('configuracoes preferencias', 'Configurações globais do pore.');
    await tap(page.getByRole('button', { name: 'Dados & nuvem' }));
    const card = page.locator('.copies-card');
    const before = await there();
    await tap(card.getByRole('button', { name: 'Copiar agora' }));
    // It may be the second one of the day, which takes the place of the first. Past midnight that one stays.
    const dayOf = (name) => name.slice(0, 'pore-copia-2027-01-31'.length);
    const name = await until('the copy is there', async () => {
      const now = await there();
      const [made, ...others] = now.filter((one) => !before.includes(one));
      return made && !others.length && now.filter((one) => dayOf(one) === dayOf(made)).length === 1 && made;
    }, 40);
    const files = unzipSync(await adb('exec-out', 'cat', `${folder}/${name}`));
    assert.ok(JSON.parse(strFromU8(files['workspace.json'])).notes.some((note) => note.title === 'Escrito no telefone'));
    await tap(card.getByRole('button', { name: 'Voltar para uma cópia' }));
    await shoot('10-copias');
    await tap(card.getByRole('button', { name: /^Restaurar a cópia/ }).first());
    const ask = page.getByRole('dialog').filter({ hasText: 'substituirá o espaço atual' });
    await ask.waitFor();
    // The settings have made way for the question.
    await card.waitFor({ state: 'detached' });
    await tap(ask.getByRole('button', { name: 'Cancelar' }));
    await ask.waitFor({ state: 'detached' });
  }, { seconds: 150, anew: true });

  // Only a launcher can place a widget. Its window is opened as a touch on one does: by who may, here the system itself.
  step('takes down an expense and an income from the home screen, and has them in the app', async () => {
    const known = await shell('dumpsys appwidget');
    for (const name of ['MyDay', 'QuickCapture', 'Event', 'Bills', 'Balance', 'Expense', 'Income', 'Subscriptions']) {
      assert.ok(known.includes(`${APP}.Pore${name}WidgetProvider`), `Android does not offer the widget ${name}`);
    }
    const kept = () => shell(`su 0 cat /data/data/${APP}/shared_prefs/pore_widgets_v1.xml`);
    await until('the app has left the days ready', async () => (await kept()).includes('spentCents'));
    const write = async (digits, sum, flow = 'expense', category = 'alimentacao') => {
      await shell(`su 0 am start -W -n ${APP}/.PoreQuickExpenseActivity --es flow ${flow} --es category ${category}`);
      await until('its window is in front', async () => (await front()).includes('PoreQuickExpenseActivity'));
      await shell(`input text ${digits}`);
      const dump = '/data/local/tmp/screen.xml';
      const save = await until('the sum is written', async () => {
        const screen = await shell(`uiautomator dump ${dump} > /dev/null && cat ${dump}`);
        return screen.includes(sum) && /id\/expense_save"[^>]*? bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(screen);
      });
      await shoot(`11-${flow === 'income' ? 'entrada' : 'gasto'}-${digits}`);
      const [left, top, right, bottom] = save.slice(1).map(Number);
      await finger(`${Math.round((left + right) / 2)} ${Math.round((top + bottom) / 2)}`);
      await until('its window leaves', async () => !(await front()).includes('PoreQuickExpenseActivity'));
    };
    // In the pages, on the disk, and no more in the line of what waits.
    const has = (sum, cents) => until(`the widgets have ${cents} from the app`, async () => {
      const now = await kept();
      return now.includes(`${sum}&quot;:${cents}`) && /name="inbox">\[\]</.test(now);
    });
    await press('HOME');
    await until('the app is away', async () => !(await front()).includes(`${APP}/`));
    await write('2590', '25,90');
    await shell(`am start -W -n ${APP}/.MainActivity`);
    await until('the app is in front', isInFront);
    await has('spentCents', 2590);
    // With the app in sight behind that window, it never leaves the screen nor comes back to it.
    const told = page.getByText('1 gasto da tela inicial em Finanças').first();
    await told.waitFor({ state: 'detached' });
    await Promise.all([told.waitFor(), write('1000', '10,00')]);
    await has('spentCents', 3590);
    await Promise.all([page.getByText('1 entrada da tela inicial em Finanças').first().waitFor(), write('50000', '500,00', 'income', 'freelance')]);
    await has('earnedCents', 50000);
  }, { seconds: 240, anew: true });

  // Whatever happened before.
  it('never crashed nor froze', async () => {
    assert.equal(await shell(`logcat -b crash -d | grep -F ${APP} || true`), '');
    assert.equal(await shell(`logcat -d | grep -F 'ANR in ${APP}' || true`), '');
  });
});
