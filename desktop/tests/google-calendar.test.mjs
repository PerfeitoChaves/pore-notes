// The Google calendar inside the calendar page, as a person brings it: connecting, choosing, reading
// with and without internet, and leaving. The page is the app's release build and the PC's server is
// the real one; only Google is pretend.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { APP, startPc } from './google-fixture.mjs';

const ANA = 'ana@exemplo.com';
const TEAM = 'time@group.calendar.google.com';
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const at = (time) => ({ dateTime: new Date(`${today}T${time}:00`).toISOString(), timeZone: 'America/Sao_Paulo' });

/** Google's calendar: what each account has in it, and what was asked of it. */
function pretendCalendar() {
  const google = {
    asked: [],
    /** An error that it answers with, in place of everything. */
    refusal: null,
    offline: false,
    calendars: [
      { id: 'pt.brazilian#holiday@group.v.calendar.google.com', summary: 'Feriados no Brasil', backgroundColor: '#0b8043', selected: true },
      { id: TEAM, summary: 'Equipe', backgroundColor: '#d50000', selected: true },
      { id: 'academia@group.calendar.google.com', summary: 'Academia', backgroundColor: '#8e24aa' },
      { id: ANA, summary: ANA, summaryOverride: 'Ana', backgroundColor: '#9fe1e7', primary: true, selected: true },
    ],
    events: {
      [ANA]: [
        { id: 'dentista', status: 'confirmed', summary: 'Dentista', location: 'Rua A, 10', description: 'Levar o <b>exame</b>',
          start: at('10:00'), end: at('11:30'), htmlLink: 'https://www.google.com/calendar/event?eid=dentista' },
        { id: 'almoco', status: 'confirmed', summary: 'Almoço com a Bia', start: at('12:30'), end: at('13:30') },
      ],
      [TEAM]: [{ id: 'reuniao', status: 'confirmed', summary: 'Reunião da equipe', start: at('15:00'), end: at('16:00') }],
    },
  };
  google.answer = async (route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    google.asked.push({ path: decodeURIComponent(pathname), key: await req.headerValue('authorization'), search: Object.fromEntries(searchParams) });
    if (google.offline) return route.abort();
    if (google.refusal) return route.fulfill(google.refusal);
    if (pathname.endsWith('/calendarList')) return route.fulfill({ json: { items: google.calendars } });
    const events = google.events[decodeURIComponent(pathname.split('/')[4])];
    if (!events) return route.fulfill({ status: 404, json: { error: { code: 404 } } });
    // One at a time, as Google does when there are many.
    const from = Number(searchParams.get('pageToken') ?? 0);
    return route.fulfill({ json: { items: events.slice(from, from + 1), ...(from + 1 < events.length && { nextPageToken: String(from + 1) }) } });
  };
  return google;
}

const calendarPage = (content) => ({
  id: 'cal', title: 'Meu calendário', pageType: 'calendar', content: JSON.stringify(content),
  folderId: null, parentId: null, pinned: false, archived: false, createdAt: 1, updatedAt: 1,
});

async function openCalendar(page, url, content = { v: 1 }) {
  page.setDefaultTimeout(10_000);
  await page.goto(url);
  await page.locator('.title-input').first().waitFor();
  await page.locator('input[type="file"][accept^=".json,.zip,.pore"]').first().setInputFiles({
    name: 'copia.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ version: 1, exportedAt: now.toISOString(), structure: { folders: [], categories: [] }, notes: [calendarPage(content)] })),
  });
  await page.locator('[role="dialog"] button', { hasText: /Restaurar|Importar/ }).last().click();
  await page.locator('[data-opens="note:cal"]').first().evaluate((row) => row.click());
  await page.locator('.cal-page').waitFor();
}

const dialogOf = (page) => page.getByRole('dialog', { name: 'Google Agenda' });
const eventIn = (page, title) => page.locator('.cal-block, .cal-chip', { hasText: title }).first();
const ticks = (page) => dialogOf(page).locator('.cal-google-list label').evaluateAll((rows) =>
  rows.map((row) => `${row.querySelector('input').checked ? '[x]' : '[ ]'} ${row.textContent}`));

/** Everything that the app wrote down in this device, by the name of each database. */
const kept = async (page) => JSON.parse(await page.evaluate(async () => {
  const all = {};
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((resolve) => { indexedDB.open(name).onsuccess = (e) => resolve(e.target.result); });
    all[name] = [];
    for (const store of db.objectStoreNames) {
      all[name].push(...await new Promise((resolve) => { db.transaction(store).objectStore(store).getAll().onsuccess = (e) => resolve(e.target.result); }));
    }
    db.close();
  }
  return JSON.stringify(all, (_, v) => (v instanceof Map ? [...v] : v));
}));
const keptIn = async (page, words) => Object.entries(await kept(page)).flatMap(([name, all]) => (JSON.stringify(all).includes(words) ? [name] : []));

test('Google Agenda in the calendar page', { skip, timeout: 180_000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const errors = [];

  await t.test('on the PC', async (st) => {
    const pc = await startPc();
    st.after(() => pc.close());
    pc.ship(APP);
    const google = pretendCalendar();
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await context.route('https://www.googleapis.com/**', google.answer);
    await context.route('**/__pore_google/**', async (route) => {
      const req = route.request();
      const { pathname, search } = new URL(req.url());
      const res = await fetch(pc.url + pathname + search, { method: req.method(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() }).catch(() => {});
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await openCalendar(page, url);
    const rail = page.getByRole('complementary', { name: 'Agendas' });
    const dialog = dialogOf(page);
    const button = (name) => dialog.getByRole('button', { name });
    const connect = async () => {
      await button('Conectar com o Google').click();
      const again = dialog.getByRole('link', { name: 'Abrir de novo' });
      await again.waitFor();
      return pc.google.sayYes(await again.getAttribute('href'));
    };

    await st.test('it asks only to read the calendar, and offers what the person sees at Google', async () => {
      await rail.getByRole('button', { name: 'Trazer do Google Agenda' }).click();
      const asked = await connect();
      assert.equal(asked.scope, 'https://www.googleapis.com/auth/calendar.readonly');
      await dialog.locator('.cal-google-list').waitFor();
      assert.deepEqual(await ticks(page), ['[x] Ana', '[x] Equipe', '[ ] Academia', '[ ] Feriados no Brasil']);
    });

    await st.test('what was chosen shows in the calendar, and stays out of the page', async () => {
      await dialog.getByText('Equipe').click();
      await button('Trazer para cá').click();
      await dialog.waitFor({ state: 'detached' });
      await eventIn(page, 'Dentista').waitFor();
      await eventIn(page, 'Almoço com a Bia').waitFor();
      assert.equal(await eventIn(page, 'Reunião da equipe').count(), 0);
      const row = rail.locator('.cal-source', { hasText: 'Ana' });
      assert.match(await row.getAttribute('title'), /somente leitura.*atualizada às/);
      // In the page, two devices reading the same calendar would be two people changing it.
      await page.waitForTimeout(1500);
      assert.deepEqual(await keptIn(page, 'Dentista'), ['pore-google-calendar']);
      const { search, key } = google.asked.find((a) => a.path.endsWith('/events'));
      assert.deepEqual([search.singleEvents, search.maxAttendees, key], ['false', '1', `Bearer agenda de ${ANA}`]);
    });

    await st.test('an event opens to be read, and is changed at Google', async () => {
      await eventIn(page, 'Dentista').click();
      const sheet = page.locator('.cal-sheet');
      const there = sheet.getByRole('link', { name: 'Mudar no Google Agenda' });
      assert.equal(await there.getAttribute('href'), 'https://www.google.com/calendar/event?eid=dentista');
      assert.equal(await sheet.locator('textarea').inputValue(), 'Levar o exame');
      for (const name of ['Salvar', 'Excluir', 'Capa']) assert.equal(await sheet.getByRole('button', { name }).count(), 0, name);
      assert.deepEqual(await sheet.locator('.cal-prop-label').allInnerTexts(), ['Quando', 'Agenda', 'Local', 'Descrição']);
      await sheet.getByRole('button', { name: 'Fechar' }).last().click();
      await sheet.waitFor({ state: 'detached' });

      // A copy of it is the person's own.
      await eventIn(page, 'Almoço com a Bia').click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Copiar para Pessoal' }).click();
      await eventIn(page, 'Almoço com a Bia (cópia)').waitFor();
    });

    await st.test('it is in Meu Dia and in the search too', async () => {
      await page.locator('.app-rail').getByRole('button', { name: /Meu Dia/ }).click();
      await page.locator('.day-section', { hasText: 'Dentista' }).first().waitFor();
      await page.keyboard.press('Control+K');
      await page.locator('.palette-dialog input').first().fill('Dentista');
      await page.locator('.palette-dialog').getByText(/Dentista — /).first().click();
      await page.locator('.cal-sheet').getByRole('link', { name: 'Mudar no Google Agenda' }).waitFor();
      await page.keyboard.press('Escape');
    });

    await st.test('what changes at Google changes here', async () => {
      google.events[ANA][0].summary = 'Dentista (remarcado)';
      google.events[ANA].pop();
      await rail.locator('.cal-source', { hasText: 'Ana' }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Atualizar agora' }).click();
      await eventIn(page, 'Dentista (remarcado)').waitFor();
      await page.locator('.cal-block', { hasText: /^Almoço com a Bia(?! \(cópia)/ }).waitFor({ state: 'detached' });
    });

    await st.test('and so it does by itself, when the last time was long ago', async () => {
      google.events[ANA][0].summary = 'Dentista (de novo)';
      await page.evaluate(() => {
        const key = 'pore.googleCalendar.v1';
        localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), readAt: Date.now() - 11 * 60_000 }));
      });
      await page.reload();
      await eventIn(page, 'Dentista (de novo)').waitFor();
    });

    await st.test('without internet, what was read is still there', async () => {
      google.offline = true;
      await page.reload();
      await page.locator('.cal-page').waitFor();
      await eventIn(page, 'Dentista (de novo)').waitFor();
      google.offline = false;
    });

    await st.test('when Google ends the session, it says so and the same button brings it back', async () => {
      pc.google.over = true;
      google.refusal = { status: 401, json: { error: { code: 401 } } };
      await rail.locator('.cal-source', { hasText: 'Ana' }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Atualizar agora' }).click();
      await page.getByText('O Google parou de mandar a sua agenda.').waitFor();
      await eventIn(page, 'Dentista (de novo)').waitFor();
      pc.google.over = false;
      google.refusal = null;
      await rail.getByRole('button', { name: 'Conectar o Google de novo' }).click();
      const asked = await connect();
      assert.equal(asked.login_hint, ANA);
      await dialog.locator('.cal-google-list').waitFor();
      assert.deepEqual((await ticks(page)).filter((row) => row.startsWith('[x]')), ['[x] Ana']);
      await dialog.getByText('Equipe').click();
      await button('Salvar').click();
      await eventIn(page, 'Reunião da equipe').waitFor();
      assert.equal(await rail.getByRole('button', { name: /Conectar o Google/ }).count(), 0);
    });

    await st.test('with the calendar switched off in the registration, it says where to switch it on', async () => {
      const activationUrl = 'https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=1';
      google.refusal = { status: 403, json: { error: { code: 403, details: [{ reason: 'SERVICE_DISABLED', metadata: { activationUrl } }] } } };
      await rail.getByRole('button', { name: 'Adicionar agenda' }).click();
      await page.getByRole('menuitem', { name: 'Google Agenda…' }).click();
      assert.equal(await dialog.getByRole('link', { name: 'Ligue na página do Google' }).getAttribute('href'), activationUrl);
      google.refusal = null;
      await button('Tentar de novo').click();
      await dialog.locator('.cal-google-list').waitFor();
    });

    await st.test('disconnecting takes it all away from here, and leaves the Drive alone', async () => {
      await button('Desconectar').click();
      await dialog.waitFor({ state: 'detached' });
      await eventIn(page, 'Dentista').waitFor({ state: 'detached' });
      await rail.getByRole('button', { name: 'Trazer do Google Agenda' }).waitFor();
      await eventIn(page, 'Almoço com a Bia (cópia)').waitFor();
      assert.deepEqual(await keptIn(page, 'Dentista'), []);
      assert.equal((await pc.call('status?service=calendar')).connected, false);
      assert.deepEqual(pc.google.revoked, [], 'giving the permission back to Google would take the one of the Drive too');
    });
    await context.close();
  });

  const openPhone = async (content) => {
    const { devices } = await import('playwright-core');
    const { defaultBrowserType: _defaultBrowserType, ...pixel } = devices['Pixel 7'];
    const context = await browser.newContext(pixel);
    await context.route('https://www.googleapis.com/**', pretendCalendar().answer);
    const asked = [];
    await context.exposeFunction('askGoogle', (method, options = {}) => {
      if (options.service !== 'calendar') return { available: true, packageName: 'app.pore.notes', sha1: '', connected: false, accountEmail: null };
      asked.push({ method, ...options });
      return { ok: true, accessToken: `agenda de ${ANA}`, expiresAt: Date.now() + 3e6, accountEmail: ANA };
    });
    await context.addInitScript(() => {
      if (window !== window.top) return;
      window.androidBridge = { postMessage() {} };
      const methods = ['getAppInfo', 'connect', 'getToken', 'disconnect'].map((name) => ({ name, rtype: 'promise' }));
      window.Capacitor = {
        PluginHeaders: [{ name: 'PoreGoogleAuth', methods }],
        nativePromise: async (plugin, method, options) => (plugin === 'PoreGoogleAuth' ? window.askGoogle(method, options) : {}),
        nativeCallback: () => '1',
      };
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await openCalendar(page, url, content);
    return { context, page, asked, panel: page.getByRole('complementary', { name: 'Agendas' }), dialog: dialogOf(page) };
  };

  /** The page as the sync would take it to another device. */
  let fromTheCloud;
  await t.test('on the phone', async (st) => {
    const { context, page, asked, panel, dialog } = await openPhone();

    await st.test('the panel of the calendars comes over the days, and goes', async () => {
      assert.equal(await panel.count(), 0, 'it opens covering the days');
      const toggle = page.getByRole('button', { name: 'Mostrar painel do calendário' });
      await toggle.tap();
      await panel.locator('.cal-source', { hasText: 'Pessoal' }).waitFor();
      // The edge of the days that is left uncovered, wherever the panel is on its way in.
      await page.touchscreen.tap(page.viewportSize().width - 10, 400);
      await panel.waitFor({ state: 'detached' });
      await toggle.tap();
      for (const row of await panel.locator('.cal-source, .cal-google-add').all()) {
        assert.ok((await row.boundingBox()).height >= 40, `too small for a finger: ${await row.textContent()}`);
      }
    });

    await st.test('one button, the calendars, and they are in', async () => {
      await panel.getByRole('button', { name: 'Trazer do Google Agenda' }).tap();
      await dialog.getByRole('button', { name: 'Conectar com o Google' }).tap();
      await dialog.locator('.cal-google-list').waitFor();
      assert.deepEqual(asked[0], { method: 'connect', service: 'calendar', chooseAccount: false });
      const wide = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
      assert.ok(wide <= 0, `the window scrolls sideways by ${wide}`);
      // It stands on the bottom of the screen, as every sheet of a phone.
      await page.waitForFunction(() => Math.abs(document.querySelector('.cal-sheet').getBoundingClientRect().bottom - innerHeight) <= 1);
      await dialog.getByRole('button', { name: 'Trazer para cá' }).tap();
      await panel.locator('.cal-source', { hasText: 'Equipe' }).waitFor();
      await page.getByRole('button', { name: 'Esconder painel do calendário' }).tap();
      await panel.waitFor({ state: 'detached' });
      await eventIn(page, 'Dentista').waitFor();
      await eventIn(page, 'Reunião da equipe').waitFor();
    });
    await page.waitForTimeout(1500);
    fromTheCloud = Object.values(await kept(page)).flat().flat().find((it) => it?.id === 'cal' && it.content).content;
    await context.close();
  });

  await t.test('in another device, where the page came from the cloud, it only takes connecting', async () => {
    const { context, page, panel, dialog } = await openPhone(JSON.parse(fromTheCloud));
    await page.getByRole('button', { name: 'Mostrar painel do calendário' }).tap();
    assert.match(await panel.locator('.cal-source', { hasText: 'Ana' }).getAttribute('title'), /não conectado neste aparelho/);
    await panel.getByRole('button', { name: 'Conectar o Google aqui' }).tap();
    await dialog.getByRole('button', { name: 'Conectar com o Google' }).tap();
    await dialog.locator('.cal-google-list').waitFor();
    assert.deepEqual((await ticks(page)).filter((row) => row.startsWith('[x]')), ['[x] Ana', '[x] Equipe']);
    await dialog.getByRole('button', { name: 'Cancelar' }).tap();
    await panel.getByRole('button', { name: /Conectar o Google/ }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Esconder painel do calendário' }).tap();
    await eventIn(page, 'Dentista').waitFor();
    await context.close();
  });

  assert.deepEqual(errors, []);
});
