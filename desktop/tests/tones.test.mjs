// The background tones: in each of them, light and dark, everything that is written can be read. What the
// app explains still looks fainter than the text, as the text does beside a title, and what is written in a
// colour, or over one, is read whatever that colour is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ICON_ACCENT_OPTIONS, PAGE_THEME_OPTIONS, SURFACE_THEME_OPTIONS } from '../../src/data/appearanceCatalog.ts';
import { TEXT_COLORS } from '../../src/data/mediaCatalog.ts';
import { openApp, skip } from './app.mjs';
import { openBook } from './book.mjs';
import { EVENT_VIEWS, FINANCE_VIEWS, HUBS_NOW, openHubs, openView } from './hubs.mjs';
import { newPage } from './new-page.mjs';

/** Every tone, light and dark, and every theme that a page can have of its own, in a light and in a dark app. */
const TONES = ['light', 'dark'].flatMap((theme) => SURFACE_THEME_OPTIONS.map(({ id: surface }) => ({ theme, surface })));
const PAGES = ['light', 'dark'].flatMap((theme) => PAGE_THEME_OPTIONS.filter(({ id }) => id !== 'system')
  .map(({ id: pageTheme }) => ({ theme, surface: 'jabuticaba', pageTheme })));
/** Every accent, and colours that a person can choose for what is theirs and that are hard to write in, or over. */
const HARD = ['#ffffff', '#ffe600', '#00ff60', '#ff0000', '#777777', '#757575', '#0000ff', '#000000'].map((color) => ({ iconAccent: 'custom', color }));
const ACCENTS = [...ICON_ACCENT_OPTIONS.map(({ id: iconAccent }) => ({ iconAccent })), ...HARD];
const wearing = (looks, accents) => looks.flatMap((look) => accents.map((accent) => ({ ...look, ...accent })));
/** Each accent, in the tone that the app comes with. */
const ACCENTED = wearing(TONES.filter(({ surface }) => surface === 'jabuticaba'), ACCENTS);
/** The tones as they come and with an accent without a colour, and each accent. */
const DRESSED = [...TONES, ...wearing(TONES, [{ iconAccent: 'mono' }]), ...ACCENTED];

const PAGE = `Uma parte em {cor:laranja}laranja{/cor}, outra em {cor:amarelo}amarelo{/cor}.

- [x] Entregar o ==[amarelo]relatório== de química

\`\`\`js
// soma as provas
const total = 2 + 3;
\`\`\``;

/** For the functions below, in the page. */
function meter() {
  const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const paint = (color, opacity) => {
    pixel.globalAlpha = opacity;
    pixel.fillStyle = color;
    pixel.fillRect(0, 0, 1, 1);
  };
  const light = () => {
    const [r, g, b] = [...pixel.getImageData(0, 0, 1, 1).data]
      .map((n) => (n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  /** How far what an element writes, or a part of it does, stands out from what is behind it, as WCAG counts it. */
  window.standsOut = (el, part) => {
    const layers = part ? [getComputedStyle(el, part)] : [];
    for (let e = el; e; e = e.parentElement) {
      layers.unshift(getComputedStyle(e));
      // A window is over the page, wherever it stands in the document.
      if (layers[0].position === 'fixed') e = document.querySelector('.workspace').firstElementChild;
    }
    let opacity = 1;
    paint('white', opacity);
    for (const { backgroundColor, opacity: own } of layers) paint(backgroundColor, opacity *= own);
    const behind = light();
    paint(layers.at(-1).color, opacity);
    const ink = light();
    return Math.max(behind, ink) / Math.min(behind, ink);
  };
  /** Dresses the app in a look, and gives its name. A look with a colour has it as the accent, and in every event. */
  window.wear = ({ pageTheme, color, iconAccent = 'theme', ...look }) => {
    const root = document.documentElement;
    Object.assign(root.dataset, look, { iconAccent });
    document.querySelector('.workspace')?.toggleAttribute('data-page-theme', !!pageTheme);
    if (pageTheme) document.querySelector('.workspace').dataset.pageTheme = pageTheme;
    root.style.setProperty('--icon-accent', color ?? '');
    root.style.setProperty('--icon-accent-soft', color ? `color-mix(in srgb, ${color} ${look.theme === 'dark' ? 20 : 15}%, transparent)` : '');
    for (const { style, dataset } of document.querySelectorAll('[style*=--cal-color]')) {
      dataset.own ??= style.getPropertyValue('--cal-color');
      style.setProperty('--cal-color', color ?? dataset.own);
    }
    return Object.values({ ...look, pageTheme, iconAccent, color }).filter(Boolean).join(' ');
  };
}

/** In every look: how far each of these inks stands out in a place, with these colours painted in it before. */
const measure = ({ looks, samples }) => looks.flatMap((look) => {
  const worn = window.wear(look);
  return samples.map(({ place, over = [], inks }) => {
    const layers = ['transparent', ...over].map((color) => {
      const layer = document.createElement('i');
      layer.style.backgroundColor = color;
      return layer;
    });
    layers.reduce((under, layer) => under.appendChild(layer), document.querySelector(place));
    const has = inks.map((ink) => {
      // An ink that nobody defines is none.
      layers.at(-1).style.color = `var(${ink}, transparent)`;
      return window.standsOut(layers.at(-1));
    });
    layers[0].remove();
    return { where: [`${worn}, ${place}`, ...over].join(' over '), inks, has };
  });
});

const GREYS = ['--ink-primary', '--ink-secondary', '--ink-muted'];
/** What of it is too faint, or too much like what it should look fainter than. */
const greyFaults = (found) => found.flatMap(({ where, has: [title, text, explanation] }) => [
  explanation < 4.5 && `${where}: an explanation has ${explanation.toFixed(2)}`,
  text < explanation * 1.5 && `${where}: the text has ${text.toFixed(2)}, and an explanation ${explanation.toFixed(2)}`,
  title < text * 1.4 && `${where}: a title has ${title.toFixed(2)}, and the text ${text.toFixed(2)}`,
].filter(Boolean));
const faint = (found) => found.flatMap(({ where, inks, has }) => inks
  .flatMap((ink, i) => (has[i] < 4.5 ? [`${where}: ${ink} has ${has[i].toFixed(2)}`] : [])));

/** Everything that is written on the screen, and what of it is too faint in one of the looks. */
function readScreen(looks) {
  const words = [...document.querySelectorAll('body *')].flatMap((el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 3 || box.height < 3 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
    // What cannot be used is meant to look so, and what a picture has behind the words is not known here.
    if (el.closest(':disabled, [aria-disabled=true], option')) return [];
    for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).backgroundImage !== 'none') return [];
    const field = el.matches('textarea, select, input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file])');
    const own = field ? el.value : [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.data).join('');
    const drawn = (part) => /^"(.*)"$/.exec(getComputedStyle(el, part).content)?.[1];
    return [['', own], ['::before', drawn('::before')], ['::after', drawn('::after')], ['::placeholder', own ? '' : el.placeholder]]
      .filter(([, text]) => /[\p{L}\p{N}]/u.test(text ?? ''))
      .map(([part, text]) => ({ el, part, text: text.trim().slice(0, 40) }));
  });
  const least = new Map();
  for (const look of looks) {
    const worn = window.wear(look);
    for (const { el, part, text } of words) {
      const { color, opacity, fontSize, fontWeight } = getComputedStyle(el, part || null);
      // Written, but not drawn: it only shows when asked for, or the letters that show are of another element.
      if (opacity === '0' || /, 0\)$/.test(color)) continue;
      const size = parseFloat(fontSize);
      const needs = size >= 24 || (size >= 18.66 && fontWeight >= 700) ? 3 : 4.5;
      const has = window.standsOut(el, part);
      const name = `${el.tagName.toLowerCase()}.${el.classList[0] ?? `of-${el.parentElement.classList[0]}`}${part}`;
      if (has < needs && !(least.get(name)?.has <= has)) least.set(name, { has, says: `${name} "${text}" has ${has.toFixed(2)} in ${worn}` });
    }
  }
  return [...least.values()].map(({ says }) => says);
}

test('the background tones', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const open = async ({ book, now, ...options } = {}) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, ...options });
    page.setDefaultTimeout(10_000);
    if (now) await page.clock.setFixedTime(now);
    await page.addInitScript(meter);
    // The bars are not to fade while one types.
    await page.addInitScript(() => localStorage.setItem('pore.prefs.v1', JSON.stringify({ motionLevel: 'minimal', dimChromeWhenTyping: false })));
    if (book) await openBook(page, url);
    else await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input, .book-page').first().waitFor();
    await page.addStyleTag({ content: '* { transition: none !important }' });
    return page;
  };
  /** Everything on the screen can be read in these looks, and these words are on it. */
  const reads = async (page, looks, ...sure) => {
    for (const text of sure) await page.getByText(text).or(page.getByPlaceholder(text)).first().waitFor();
    // What is opening is not there yet: it is seen through at first, and starts to show two frames later.
    await page.waitForFunction(() => !document.querySelector('[data-motion=exit]'));
    await page.evaluate(() => Promise.all(document.getAnimations()
      .filter((it) => it.effect.getComputedTiming().endTime !== Infinity).map((it) => it.finished.catch(() => {}))));
    assert.deepEqual(await page.evaluate(readScreen, looks), []);
  };

  await t.test('let an explanation be read, and told from the text', async () => {
    const page = await open();
    await page.keyboard.press('Control+,');
    await reads(page, TONES, 'Tema do aplicativo', 'Buscar configuração…');
    // What is pointed at, and a piece of code, are a little darker than the page.
    const samples = [['.workspace', '--bg-code'], ['.workspace', '--bg-hover'], ['.workspace'], ['.sidebar', '--bg-hover'], ['.sidebar'], ['.page-settings-card']]
      .map(([place, over]) => ({ place, over: over && [`var(${over})`], inks: GREYS }));
    assert.deepEqual(greyFaults(await page.evaluate(measure, { looks: TONES, samples })), []);
    // On a row that is chosen, and in a menu, which lets a little of a picture through, it takes more ink.
    const strong = [['var(--bg-active)'], ['black', 'var(--surface-glass-elevated)'], ['white', 'var(--surface-glass-elevated)']]
      .map((over) => ({ place: '.workspace', over, inks: ['--ink-muted-strong'] }));
    assert.deepEqual(faint(await page.evaluate(measure, { looks: [...TONES, ...PAGES], samples: strong })), []);
  });

  await t.test('do so in a page with a theme of its own', async () => {
    const page = await open();
    const samples = ['canvas', 'sidebar', 'hover', 'code'].map((name) => ({ place: '.workspace', over: [`var(--bg-${name})`], inks: GREYS }));
    assert.deepEqual(greyFaults(await page.evaluate(measure, { looks: PAGES, samples })), []);
  });

  await t.test('let what is written in a colour be read', async () => {
    const page = await open();
    const looks = [...TONES, ...PAGES];
    const places = ['canvas', 'sidebar'].map((name) => ({ place: '.workspace', over: [`var(--bg-${name})`] }));
    const inks = [...TEXT_COLORS.map(({ id }) => `--tc-${id}`), '--danger', '--ok', '--warn'];
    // What is told in a colour is often over a little of it.
    const tinted = ['--danger', '--ok', '--warn', '--tc-azul', '--tc-roxo', '--tc-rosa']
      .map((ink) => ({ place: '.workspace', over: [`color-mix(in srgb, var(${ink}) 12%, var(--bg-canvas))`], inks: [ink] }));
    assert.deepEqual(faint(await page.evaluate(measure, { looks, samples: [...places.map((it) => ({ ...it, inks })), ...tinted] })), []);
    const accent = [...places, { place: '.workspace', over: ['var(--icon-accent-soft)'] }].map((it) => ({ ...it, inks: ['--icon-accent-ink'] }));
    assert.deepEqual(faint(await page.evaluate(measure, { looks: [...wearing(looks, HARD), ...ACCENTED], samples: accent })), []);
  });

  await t.test('let a page be read, with what is done, marked, in a colour or in code', async () => {
    const page = await open();
    await newPage(page);
    await reads(page, [...TONES, ...PAGES], 'Sem título');
    await page.keyboard.type('Semana de provas');
    await page.keyboard.press('Enter');
    await page.evaluate((text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, PAGE);
    await reads(page, [...TONES, ...PAGES], 'relatório', 'laranja', '// soma as provas', 'Adicionar linha');
    // A menu with a row that is chosen, and lines that are, with what can be done with them.
    await page.getByRole('button', { name: 'Selecionar fonte do editor' }).click();
    await page.locator('.fmt-font-item--active').waitFor();
    await reads(page, [...TONES, ...PAGES]);
    await page.keyboard.press('Escape');
    const lines = page.getByRole('button', { name: 'Selecionar bloco' });
    await lines.first().click({ force: true });
    await lines.nth(1).click({ force: true, modifiers: ['Shift'] });
    await page.getByRole('toolbar', { name: 'Ações em grupo' }).waitFor();
    await reads(page, [...TONES, ...PAGES]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    await page.locator('.palette-input').fill('química');
    await page.locator('.search-hit').first().waitFor();
    await reads(page, TONES);
  });

  const command = async (page, name) => {
    await page.keyboard.press('Control+k');
    await page.locator('.palette-input').fill(name);
    await page.locator('.palette-item').first().click();
  };
  /** Brings in the pages of a student, who has things to do. */
  const openSample = (page) => command(page, 'Caderno de exemplo');

  await t.test('let a table be read, and the board that it can be', async () => {
    const page = await open();
    await command(page, 'Nova página: Base de Dados');
    await page.locator('.db-table').waitFor();
    await reads(page, TONES);
    await page.locator('.workspace').getByRole('button', { name: 'Quadro' }).click();
    const added = page.getByPlaceholder('+ Novo registro…');
    await added.first().waitFor();
    await reads(page, TONES);
    await added.first().fill('Relatório de química');
    await reads(page, TONES);
  });

  await t.test('let the day and the calendar be read, whatever the colour of an event', async () => {
    // A Tuesday in the week of Christmas, which lasts the whole day.
    const page = await open({ now: '2026-12-22T10:00:00' });
    await openSample(page);
    const rail = page.locator('.app-rail');
    await rail.getByRole('button', { name: /Meu Dia/ }).click();
    await page.locator('.day-section').first().waitFor();
    await reads(page, DRESSED);
    await rail.getByRole('button', { name: /Calendário/ }).click();
    for (const [view, event] of [['Semana', '.cal-block'], ['Mês', '.cal-chip']]) {
      await page.getByRole('button', { name: view, exact: true }).or(page.getByRole('tab', { name: view, exact: true })).first().click();
      if (view === 'Semana') await page.locator(event).first().getByRole('button', { name: 'Marcar como feito' }).click();
      for (const which of [`${event}.is-done`, `${event}:not(.is-done)`, '.cal-chip--solid']) await page.locator(which).first().waitFor();
      await reads(page, DRESSED);
    }
  });

  for (const [where, screen, views] of [['the money', 'finances', FINANCE_VIEWS], ['an event', 'events', EVENT_VIEWS]]) {
    await t.test(`let ${where} be read, in each of its views`, async () => {
      const page = await open({ now: HUBS_NOW });
      await openHubs(page);
      await page.locator(`.app-rail [data-opens="screen:${screen}"]`).click();
      const faults = [];
      for (const names of views) {
        await openView(page, names);
        await reads(page, [...TONES, ...PAGES]).catch((e) => faults.push(...(e.actual ?? [e.message]).map((it) => `${names.at(-1)}: ${it}`)));
      }
      assert.deepEqual(faults, []);
    });
  }

  await t.test('let the bar of a phone be read, whatever the accent', async () => {
    const page = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await openSample(page);
    await page.locator('.mobile-nav-badge').waitFor();
    await reads(page, DRESSED);
    // What creates a page has a sign, and no word, on it.
    const signs = await page.evaluate((all) => all.map((look) => [window.wear(look), window.standsOut(document.querySelector('.mobile-nav-create-pill'))]), DRESSED);
    assert.deepEqual(signs.filter(([, has]) => has < 3), []);
  });

  await t.test('let a book be read, which wears the colours of the app', async () => {
    const page = await open({ book: true });
    await page.getByRole('button', { name: /^Sumário/ }).click();
    await page.getByRole('tab', { name: 'Marcadores' }).waitFor();
    for (const look of TONES) {
      await page.evaluate((it) => { window.wear(it); }, look);
      // The reader is told of the new colours, and puts them on.
      await page.waitForFunction(() => {
        const [app, book] = [document.documentElement, document.querySelector('.book-page')].map((el) => getComputedStyle(el));
        return app.getPropertyValue('--bg-canvas').trim() === book.getPropertyValue('--book-bg').trim();
      });
      await reads(page, [look], 'O papel no jardim');
    }
  });

  await t.test('are the same in a page that is shared, and in the samples', async () => {
    const page = await open();
    const inTheApp = await page.evaluate(({ looks, colors }) => looks.map((look) => {
      window.wear(look);
      const style = getComputedStyle(document.documentElement);
      const [bg, sidebar, ink, muted, ...texts] = ['--bg-canvas', '--bg-sidebar', '--ink-primary', '--ink-secondary', ...colors.map((id) => `--tc-${id}`)]
        .map((name) => style.getPropertyValue(name));
      return { theme: look.theme, id: look.surface, bg, sidebar, ink, muted, texts };
    }), { looks: TONES, colors: TEXT_COLORS.map(({ id }) => id) });
    assert.deepEqual(inTheApp, ['light', 'dark'].flatMap((theme) => SURFACE_THEME_OPTIONS.map(
      ({ id, [theme]: { bg, sidebar, ink, muted } }) => ({
        theme, id, bg, sidebar, ink, muted, texts: TEXT_COLORS.map(({ swatch, darkSwatch }) => (theme === 'dark' ? darkSwatch : swatch)),
      }),
    )));
  });
});
