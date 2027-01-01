// How the app and the widgets look is picked by looking: each choice is a picture of what it gives.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';

const PC = { viewport: { width: 1280, height: 860 } };
const PHONE = { viewport: { width: 387, height: 861 }, hasTouch: true };

test('the looks', { skip, timeout: 90_000 }, async (t) => {
  const { browser, url } = await openApp(t);

  const open = async (t, options, { widgets = false } = {}) => {
    const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
    t.after(() => context.close());
    if (widgets) {
      await context.addInitScript(() => {
        window.androidBridge = { postMessage() {} };
        window.Capacitor = {
          PluginHeaders: [{ name: 'PoreNative', methods: [{ name: 'addListener' }] }],
          nativePromise: async () => ({}),
          nativeCallback: () => '1',
        };
      });
    }
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    await page.keyboard.press('Control+,');
    const settings = page.getByRole('dialog', { name: 'Configurações do aplicativo pore.' });
    const group = (name) => settings.getByRole('group', { name });
    await group('Paleta de cores').waitFor();
    return { page, settings, palettes: group('Paleta de cores'), accents: group('Cor de destaque'), widgets: group('Cor dos widgets') };
  };

  /** A colour that changes takes a moment, however short. */
  const settled = (page) => page.evaluate(async () => {
    const changing = () => document.getAnimations().filter((a) => a instanceof CSSTransition);
    await new Promise((done) => requestAnimationFrame(done));
    while (changing().length) await Promise.allSettled(changing().map((a) => a.finished));
  });
  /** The colours in the picture of a choice, for each mode that it shows. */
  const pictured = async (choice) => {
    await settled(choice.page());
    return choice.evaluate((el) => Object.fromEntries([...el.querySelectorAll('[data-mode]')].map((shown) => [
      shown.dataset.mode,
      Object.fromEntries([...shown.querySelectorAll('[data-part]')].filter((part) => part.getBoundingClientRect().width > 0)
        .map((part) => [part.dataset.part, getComputedStyle(part).backgroundColor])),
    ])));
  };
  /** What the app is painted with now, in the names of the picture. */
  const painted = (page) => page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.transition = 'none';
    const colour = (name) => {
      probe.style.backgroundColor = `var(${name})`;
      return getComputedStyle(probe).backgroundColor;
    };
    const now = { frame: colour('--frame'), page: colour('--bg-canvas'), list: colour('--bg-sidebar'), solid: colour('--accent-solid'), accent: colour('--icon-accent') };
    probe.remove();
    return now;
  });
  const become = (page, name, value) => page.waitForFunction(([name, value]) => document.documentElement.dataset[name] === value, [name, value]);

  await t.test('each palette is the picture of the app in it, in the mode that is on', async (t) => {
    const { page, settings, palettes } = await open(t, PC);
    const mode = (name) => settings.getByLabel('Tema do aplicativo').getByText(name, { exact: true }).click();
    for (const [name, theme] of [['Claro', 'light'], ['Escuro', 'dark']]) {
      await mode(name);
      await become(page, 'theme', theme);
      const seen = new Set();
      for (const choice of await palettes.getByRole('button').all()) {
        await choice.click();
        await page.waitForFunction((el) => el.getAttribute('aria-pressed') === 'true', await choice.elementHandle());
        const picture = await pictured(choice);
        assert.deepEqual(picture, { [theme]: await painted(page) }, `${await choice.textContent()}, ${name}`);
        seen.add(JSON.stringify(picture));
      }
      assert.equal(seen.size, 9, `no two are the same, ${name}`);
      assert.equal(await palettes.locator('[aria-pressed=true]').count(), 1);
    }
    await mode('Sistema');
    assert.deepEqual(Object.keys(await pictured(palettes.getByRole('button', { name: 'Ártico' }))), ['light', 'dark'], 'both, when it goes by the system');
  });

  await t.test('on a narrow screen the picture has no frame, as the app has none there', async (t) => {
    const { palettes } = await open(t, PHONE);
    const { light } = await pictured(palettes.getByRole('button', { name: 'Ártico' }));
    assert.deepEqual(Object.keys(light).sort(), ['accent', 'page', 'solid']);
  });

  await t.test('the choices stand in even rows, with whole names, and a finger fits in each', async (t) => {
    for (const options of [PC, PHONE, { ...PHONE, viewport: { width: 340, height: 700 } }]) {
      const { palettes, accents, widgets } = await open(t, options, { widgets: options !== PC });
      for (const [group, rows] of [[palettes, [3, 3, 3]], [accents, [5, 5]], ...(options === PC ? [] : [[widgets, [2]]])]) {
        const boxes = await group.evaluate((el) => [...el.querySelectorAll('button')].map((button) => {
          const { top, width, height } = button.getBoundingClientRect();
          const cut = [...button.querySelectorAll('*')].some((part) => part.children.length === 0 && part.textContent && part.scrollWidth > part.clientWidth + 1);
          return { name: button.textContent, top: Math.round(top), width, height, cut };
        }));
        const at = `${options.viewport.width}px`;
        assert.deepEqual(Object.values(Object.groupBy(boxes, ({ top }) => top)).map((row) => row.length), rows, at);
        for (const { name, width, height, cut } of boxes) {
          assert.ok(!cut, `${at}: "${name}" is cut`);
          assert.ok(width >= 44 && height >= 44, `${at}: "${name}" has ${width} × ${height}px`);
        }
      }
    }
  });

  await t.test('the accent is in the pictures too, and one of your own is turned on the spot', async (t) => {
    const { page, palettes, accents } = await open(t, PC);
    const arctic = palettes.getByRole('button', { name: 'Ártico' });
    const own = async () => (await pictured(arctic)).light.accent;
    assert.equal(await own(), 'rgb(2, 132, 199)', 'its own');
    await accents.getByRole('button', { name: 'Esmeralda' }).click();
    await become(page, 'iconAccent', 'emerald');
    assert.equal(await own(), 'rgb(21, 128, 61)');

    const hue = page.getByRole('slider', { name: 'Tom da sua cor' });
    assert.equal(await hue.count(), 0);
    await accents.getByRole('button', { name: 'Sua cor' }).click();
    await become(page, 'iconAccent', 'custom');
    await hue.focus();
    await page.keyboard.press('Home');
    const red = (await painted(page)).accent;
    await page.waitForFunction(() => /^#(e|f)/.test(document.documentElement.style.getPropertyValue('--icon-accent')));
    for (let i = 0; i < 12; i++) await page.keyboard.press('PageUp');
    await page.waitForFunction(() => Number(document.querySelector('[aria-label="Tom da sua cor"]').value) > 90);
    await page.waitForFunction((red) => getComputedStyle(document.documentElement).getPropertyValue('--icon-accent') !== red, red);
    await page.evaluate(() => {
      window.paints = 0;
      new MutationObserver(() => window.paints++).observe(document.documentElement, { attributeFilter: ['style'] });
      const slider = document.querySelector('[aria-label="Tom da sua cor"]');
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (let to = 100; to <= 160; to++) {
        set.call(slider, String(to));
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await page.waitForFunction(() => window.paints > 0);
    const turned = await hue.inputValue();
    assert.equal(turned, '160');
    await page.waitForTimeout(150);
    assert.equal(await hue.inputValue(), turned, 'it stays where it was left');
    assert.ok(await page.evaluate(() => window.paints) <= 2, 'the app is painted once the finger rests, not at each step');
    assert.equal(await own(), (await painted(page)).accent);

    await page.getByLabel('Cor exata').fill('#336699');
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--icon-accent') === '#336699');
    assert.equal(await hue.inputValue(), '210');
    await accents.getByRole('button', { name: 'Da paleta' }).click();
    await hue.waitFor({ state: 'detached' });
    assert.equal(await own(), 'rgb(2, 132, 199)');
  });

  await t.test('the widgets are pictures as well: as the phone is, or as the app', async (t) => {
    const { page, settings, palettes, widgets } = await open(t, PHONE, { widgets: true });
    const [device, app] = [widgets.getByRole('button', { name: 'Do aparelho' }), widgets.getByRole('button', { name: 'Do pore.' })];
    assert.equal(await device.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(Object.keys(await pictured(device)), ['light', 'dark']);
    await palettes.getByRole('button', { name: 'Sépia' }).click();
    await become(page, 'surface', 'sepia');
    const { page: canvas, solid } = await painted(page);
    const shown = await pictured(app);
    assert.deepEqual(Object.keys(shown), ['light'], 'one look, as the app has one');
    assert.deepEqual([shown.light.widget, shown.light.solid], [canvas, solid]);
    assert.notEqual((await pictured(device)).light.widget, canvas);
    await settings.getByLabel('Tema do aplicativo').getByText('Sistema', { exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Cor dos widgets"] button:last-child [data-mode]').length === 2);
    await app.click();
    assert.equal(await app.getAttribute('aria-pressed'), 'true');
  });
});
