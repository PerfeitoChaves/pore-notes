// The phone's home screen and the app, as they talk to each other. The app is the release build; the
// phone is pretend, and keeps what PoreWidgetStore.java keeps (that side has its own tests).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { SAMPLE_TODAY, sampleNotes } from '../../tests/fixtures/widgetSample.ts';

const ICONS = new URL('../../android/app/src/test/resources/widget-icons.json', import.meta.url);

const until = async (what, look) => {
  const end = Date.now() + 15_000;
  for (;;) {
    const found = await look();
    if (found) return found;
    assert.ok(Date.now() < end, `Timed out: ${what}`);
    await new Promise((done) => setTimeout(done, 100));
  }
};

test('the home screen of the phone', { skip, timeout: 120_000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const phone = { packet: null, icons: {}, inbox: [], actions: [], said: [] };
  const answer = {
    updateHomeWidgets: ({ packet, settled }) => {
      phone.packet = JSON.parse(packet);
      phone.inbox = phone.inbox.filter((e) => !settled.includes(e.id));
    },
    saveWidgetIcons: ({ icons }) => void Object.assign(phone.icons, icons),
    readWidgetInbox: () => ({ entries: phone.inbox }),
    drainInboundActions: () => ({ items: phone.actions.splice(0) }),
  };
  const { devices } = await import('playwright-core');
  const { defaultBrowserType: _browser, ...pixel } = devices['Pixel 7'];
  const context = await browser.newContext({ ...pixel, timezoneId: 'America/Sao_Paulo' });
  await context.exposeFunction('askPhone', (method, options) => answer[method]?.(options) ?? {});
  await context.addInitScript((methods) => {
    window.androidBridge = { postMessage() {} };
    window.Capacitor = {
      PluginHeaders: [{ name: 'PoreNative', methods: [...methods.map((name) => ({ name, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener' }] }],
      nativePromise: async (plugin, method, options) => (plugin === 'PoreNative' ? window.askPhone(method, options) : {}),
      nativeCallback: (plugin, method, options, callback) => {
        if (plugin === 'PoreNative' && method === 'addListener') (window.listening ??= []).push([options.eventName, callback]);
        return '1';
      },
    };
  }, Object.keys(answer));

  const errors = [];
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(`${SAMPLE_TODAY}T10:00:00-03:00`));
  await page.goto(url);
  const charges = () => (phone.packet?.months ?? []).flatMap((month) => month.rows);
  const live = (selector, options) => page.locator(`${selector}:not(.stage-ghost *)`, options);

  await t.test('an app with nothing in it leaves the days ready, and no charge', async () => {
    await until('the first packet', () => phone.packet);
    assert.equal(phone.packet.days[0].date, SAMPLE_TODAY);
    assert.deepEqual(charges(), []);
  });

  await t.test('the pages reach the home screen, and then the icons of the subscriptions', async () => {
    await page.locator('input[type="file"][accept^=".json,.zip,.pore"]').first().setInputFiles({
      name: 'sample.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ version: 1, exportedAt: `${SAMPLE_TODAY}T10:00:00`, structure: { folders: [], categories: [] }, notes: sampleNotes })),
    });
    await page.getByRole('dialog').getByRole('button', { name: /Restaurar|Importar/ }).last().click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await until('the charges', () => charges().length > 0);
    const named = [...new Set(charges().map((row) => row.icon))];
    assert.equal(named.length, 5);
    await until('the icons', () => named.every((key) => phone.icons[key]));
    const pictures = await page.evaluate(async (icons) => Promise.all(Object.entries(icons).map(async ([key, png]) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const ctx = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, image.width, image.height);
      const colours = new Set();
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255) colours.add(`${data[i] >> 5},${data[i + 1] >> 5},${data[i + 2] >> 5}`);
      return { key, size: [image.width, image.height], corner: data[3], colours: colours.size };
    })), phone.icons);
    for (const { key, size, corner, colours } of pictures) {
      assert.deepEqual(size, [96, 96], key);
      assert.equal(corner, 0, `${key} has round corners`);
      assert.ok(colours >= 3, `${key} has something drawn in its tile`);
    }
    if (process.env.WRITE_SAMPLE) writeFileSync(ICONS, `${JSON.stringify(Object.fromEntries(Object.entries(phone.icons).sort()), null, 1)}\n`);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(ICONS, 'utf8'))).sort(), named.sort(),
      'the Android tests have the icons of today: WRITE_SAMPLE=1 node --test desktop/tests/home-widgets.test.mjs');
  });

  const dentist = () => phone.packet.days[0].rows.find((row) => row.title === 'Dentista');
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  /** The window of the expense opens over the app, which stays in sight behind it: nothing in the page changes. */
  const writtenOverIt = () => page.evaluate(() => {
    for (const [event, callback] of window.listening) if (event === 'homeScreenEntry') callback({});
  });
  const coffee = { id: 'wgt_0123456789abcdef0123456789abcdef', kind: 'expense', cents: 2590, name: 'Café', category: 'alimentacao', accountId: 'nu', noteId: 'financas', date: SAMPLE_TODAY };

  await t.test('what was ticked and spent there enters the pages, and only then leaves the phone', async () => {
    const before = phone.packet.days[0].spentCents;
    phone.inbox.push({ id: 'wgt_1', kind: 'tick', tick: dentist().tick, done: true });
    await comeBack();
    await until('the phone to forget the tick', () => phone.inbox.length === 0);
    phone.inbox.push(coffee);
    await writtenOverIt();
    await page.getByText('1 gasto da tela inicial em Finanças').first().waitFor();
    await until('the phone to forget the expense', () => phone.inbox.length === 0);
    await until('the new days', () => dentist().done && phone.packet.days[0].spentCents === before + 2590);
  });

  await t.test('closed before the phone knew, it does not enter twice', async () => {
    const before = phone.packet.days[0].spentCents;
    phone.inbox.push(coffee);
    phone.packet = null;
    await page.reload();
    await until('the phone to forget it', () => phone.packet && phone.inbox.length === 0);
    assert.equal(phone.packet.days[0].spentCents, before);
    assert.equal(dentist().done, true, 'it was on the disk');
  });

  await t.test('what came in goes in as an income', async () => {
    const { spentCents, earnedCents } = phone.packet.days[0];
    phone.inbox.push({ ...coffee, id: 'wgt_pix', kind: 'income', cents: 7000, name: '', category: 'reembolso' });
    await comeBack();
    await page.getByText('1 entrada da tela inicial em Finanças').first().waitFor();
    await until('the phone to forget the income', () => phone.inbox.length === 0);
    await until('the new month', () => phone.packet.days[0].earnedCents === earnedCents + 7000);
    assert.equal(phone.packet.days[0].spentCents, spentCents);
  });

  await t.test('the widgets go by the phone, or in the colours of the app as soon as they are asked for', async () => {
    assert.equal(phone.packet.theme, undefined);
    await page.keyboard.press('Control+,');
    const settings = page.getByRole('dialog', { name: 'Configurações do aplicativo pore.' });
    await settings.getByRole('searchbox').fill('widget');
    await settings.getByRole('button', { name: 'Cor dos widgets' }).click();
    const source = settings.getByRole('group', { name: 'Cor dos widgets' });
    assert.equal(await source.getByRole('button', { name: 'Do aparelho' }).getAttribute('aria-pressed'), 'true');
    await source.getByRole('button', { name: 'Do pore.' }).click();
    await until('the colours of the app', () => phone.packet.theme);
    const canvas = phone.packet.theme.light.canvas;
    await settings.getByRole('button', { name: 'Ártico' }).click();
    await until('the new palette', () => phone.packet.theme?.light.canvas !== canvas);
    assert.equal(phone.packet.theme.light.canvas, '#f4f7fa');
    await source.getByRole('button', { name: 'Do aparelho' }).click();
    await until('the colours of the phone', () => phone.packet.theme === undefined);
    await page.keyboard.press('Escape');
  });

  await t.test('the calendar of the home screen opens the one of the app', async () => {
    phone.actions.push({ kind: 'shortcut', target: 'subscriptions' });
    await page.reload();
    await live('.fin-cal-sheet').waitFor();
    // Only that time: opened by hand, the page starts where it always does.
    await page.keyboard.press('Alt+E');
    await live('.fin-page').waitFor({ state: 'detached' });
    await page.keyboard.press('Alt+F');
    await live('.fin-page [role="tab"][aria-selected="true"]', { hasText: 'Resumo' }).first().waitFor();
  });

  assert.deepEqual(errors, []);
});
