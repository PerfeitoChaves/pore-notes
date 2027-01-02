// The e-mails of the Meu Dia, as a person uses them: connecting Gmail, looking, opening one there, making
// a task and a page of it, and leaving. The page is the app's release build and the PC's server is the
// real one; only Google is pretend.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { APP, startPc } from './google-fixture.mjs';

const ANA = 'ana@exemplo.com';
const HOUR = 3_600_000;
const SECRET = 'o texto do e-mail';

/** Gmail's side: the e-mails of an account, the newest first, and what was asked of it. */
function pretendGmail() {
  const mail = (id, from, subject, labels, hoursAgo, threadId = `t-${id}`) => ({ id, threadId, from, subject, labels, at: Date.now() - hoursAgo * HOUR });
  const gmail = {
    asked: [],
    refusal: null,
    offline: false,
    mails: [
      mail('orcamento-2', '"Souza, Bia" <bia@exemplo.com>', 'Re: Orçamento da festa', ['INBOX', 'UNREAD'], 1, 't-orcamento'),
      mail('promo', 'Loja <loja@exemplo.com>', 'Só hoje: 50% off', ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'], 2),
      mail('orcamento-1', '"Souza, Bia" <bia@exemplo.com>', 'Orçamento da festa', ['INBOX', 'UNREAD'], 3, 't-orcamento'),
      mail('rede', 'Rede Social <rede@exemplo.com>', 'Você tem 3 novidades', ['INBOX', 'UNREAD', 'CATEGORY_SOCIAL'], 4),
      ...[1, 2, 3, 4, 5, 6].map((n) => mail(`fatura-${n}`, 'Banco <banco@exemplo.com>', `Fatura ${n}`, ['INBOX', 'UNREAD', 'CATEGORY_UPDATES'], 30 * n)),
      mail('contrato', 'Caio <caio@exemplo.com>', 'Contrato assinado', ['STARRED'], 400),
    ],
  };
  gmail.read = (id) => {
    const found = gmail.mails.find((m) => m.id === id);
    found.labels = found.labels.filter((label) => label !== 'UNREAD');
  };
  gmail.answer = async (route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    gmail.asked.push({ path: pathname, key: await req.headerValue('authorization'), search: searchParams });
    if (gmail.offline) return route.abort();
    if (gmail.refusal) return route.fulfill(gmail.refusal);
    const id = /\/messages\/(.+)$/.exec(pathname)?.[1];
    if (!id) {
      const wanted = searchParams.getAll('labelIds');
      const messages = gmail.mails.filter((m) => wanted.every((label) => m.labels.includes(label))).map(({ id: one, threadId }) => ({ id: one, threadId }));
      // With nothing to tell, Gmail leaves the list out.
      return route.fulfill({ json: messages.length ? { messages } : {} });
    }
    const found = gmail.mails.find((m) => m.id === id);
    if (!found) return route.fulfill({ status: 404, json: { error: { code: 404 } } });
    return route.fulfill({
      json: {
        id, threadId: found.threadId, internalDate: String(found.at), snippet: SECRET,
        payload: { headers: [{ name: 'From', value: found.from }, { name: 'Subject', value: found.subject }] },
      },
    });
  };
  return gmail;
}

const cardOf = (page) => page.locator('.day-section', { has: page.getByRole('heading', { name: /^E-mails/ }) });
const rowsOf = (page) => cardOf(page).locator('.day-mail-open').evaluateAll((rows) =>
  rows.map((row) => `${row.querySelector('.day-mail-from').textContent}: ${row.querySelector('.day-mail-subject').textContent}`));
/** Waits for the list to be this one, and says what it was if it never is. */
async function shows(page, expected) {
  let seen;
  for (let i = 0; i < 100; i += 1) {
    seen = await rowsOf(page);
    if (JSON.stringify(seen) === JSON.stringify(expected)) return;
    await page.waitForTimeout(50);
  }
  assert.deepEqual(seen, expected);
}
/** All that the app wrote down in this device. */
const written = (page) => page.evaluate(async () => {
  const all = [JSON.stringify(localStorage), JSON.stringify(sessionStorage)];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((resolve) => { indexedDB.open(name).onsuccess = (e) => resolve(e.target.result); });
    for (const store of db.objectStoreNames) {
      all.push(JSON.stringify(await new Promise((resolve) => { db.transaction(store).objectStore(store).getAll().onsuccess = (e) => resolve(e.target.result); })));
    }
    db.close();
  }
  return all.join('\n');
});
const openMyDay = async (page) => {
  await page.keyboard.press('Alt+H');
  await page.locator('.myday-view').waitFor();
};
/** Away to another window and back, as who opens an e-mail at Gmail does. */
const comeBack = (page) => page.evaluate(() => {
  const real = Date.now;
  Date.now = () => real() + 60_000;
  document.dispatchEvent(new Event('visibilitychange'));
});

const BILLS = [1, 2, 3, 4].map((n) => `Banco: Fatura ${n}`);

test('e-mails in Meu Dia', { skip, timeout: 180_000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const errors = [];

  await t.test('on the PC', async (st) => {
    const pc = await startPc();
    st.after(() => pc.close());
    pc.ship(APP);
    const gmail = pretendGmail();
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await context.route('https://gmail.googleapis.com/**', gmail.answer);
    await context.route('https://mail.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'Gmail' }));
    await context.route('**/__pore_google/**', async (route) => {
      const req = route.request();
      const { pathname, search } = new URL(req.url());
      const res = await fetch(pc.url + pathname + search, { method: req.method(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() }).catch(() => {});
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.locator('.title-input').first().waitFor();
    await openMyDay(page);
    const card = cardOf(page);
    const connect = async () => {
      await card.getByRole('button', { name: 'Conectar o Gmail' }).click();
      const again = card.getByRole('link', { name: 'Abrir de novo' });
      await again.waitFor();
      return pc.google.sayYes(await again.getAttribute('href'));
    };

    const choose = async (name) => {
      await page.getByRole('menuitem', { name }).click();
      // It takes a moment to go, and the next one would be the second in the screen.
      await page.getByRole('menu').waitFor({ state: 'detached' });
    };

    await st.test('nothing is asked of Google before the person connects', async () => {
      await card.getByText('O pore. recebe só o remetente, o assunto e a data.').waitFor();
      assert.deepEqual(gmail.asked, []);
    });

    await st.test('it asks for the headers alone, and shows what is unread without the noise', async () => {
      const asked = await connect();
      assert.equal(asked.scope, 'https://www.googleapis.com/auth/gmail.metadata');
      await shows(page, ['Souza, Bia: Re: Orçamento da festa', ...BILLS]);
      await card.getByRole('button', { name: 'Mostrar mais 2' }).click();
      await shows(page, ['Souza, Bia: Re: Orçamento da festa', ...BILLS, 'Banco: Fatura 5', 'Banco: Fatura 6']);
      const { search, key } = gmail.asked.find((a) => a.path.endsWith('/orcamento-2'));
      assert.deepEqual([search.get('format'), search.getAll('metadataHeaders'), key], ['metadata', ['From', 'Subject'], `Bearer correio de ${ANA}`]);
    });

    await st.test('the starred are one touch away', async () => {
      await card.getByRole('button', { name: 'Com estrela' }).click();
      await shows(page, ['Caio: Contrato assinado']);
      await card.getByRole('button', { name: 'Não lidos' }).click();
    });

    await st.test('one opens at Gmail, in the right account, and once read it leaves the list', async () => {
      const [there] = await Promise.all([context.waitForEvent('page'), card.locator('.day-mail-open').first().click()]);
      assert.equal(there.url(), `https://mail.google.com/mail/?authuser=${encodeURIComponent(ANA)}#all/t-orcamento`);
      await there.close();
      gmail.read('orcamento-2');
      gmail.read('orcamento-1');
      gmail.asked.length = 0;
      await comeBack(page);
      await shows(page, [...BILLS, 'Banco: Fatura 5']);
      assert.ok(gmail.asked.every((a) => a.path.endsWith('/messages')), 'what is known already is not asked for again');
    });

    await st.test('nothing of them is written in the device', async () => {
      await page.waitForTimeout(1500);
      const all = await written(page);
      for (const words of ['Fatura', 'Contrato assinado', 'banco@exemplo.com', SECRET]) assert.ok(!all.includes(words), words);
    });

    await st.test('one becomes a task for today, which points back to it', async () => {
      await card.getByRole('button', { name: 'Criar a partir de Fatura 1' }).click();
      await choose('Criar tarefa para hoje');
      const today = page.locator('.day-section', { has: page.getByRole('heading', { name: 'Hoje' }) });
      await today.locator('.day-row', { hasText: 'Fatura 1' }).getByRole('button', { name: 'Concluir Fatura 1' }).waitFor();
      await page.getByText('Tarefa criada para hoje.').waitFor();
      await page.getByRole('button', { name: 'Abrir', exact: true }).last().click();
      const sheet = page.locator('.cal-sheet');
      await sheet.waitFor();
      const fields = await sheet.locator('input, textarea').evaluateAll((all) => all.map((field) => field.value));
      assert.ok(fields.includes('E-mail de Banco'), fields.join(' | '));
      assert.ok(fields.some((value) => value.endsWith('#all/t-fatura-1')), fields.join(' | '));
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      // The next one goes to the same calendar.
      await openMyDay(page);
      await card.locator('.day-mail-open', { hasText: 'Fatura 2' }).click({ button: 'right' });
      await choose('Criar tarefa para hoje');
      await today.locator('.day-row', { hasText: 'Fatura 2' }).waitFor();
      assert.equal(new Set(await today.locator('.day-row', { hasText: 'Fatura' }).evaluateAll((rows) => rows.map((row) => row.dataset.opens))).size, 1);
    });

    await st.test('and a page', async () => {
      await card.getByRole('button', { name: 'Criar a partir de Fatura 3' }).click();
      await choose('Criar página');
      await page.locator('.title-input').first().waitFor();
      assert.equal(await page.locator('.title-input').first().inputValue(), 'Fatura 3');
      assert.equal(await page.getByRole('link', { name: 'Abrir no Gmail' }).first().getAttribute('href'),
        `https://mail.google.com/mail/?authuser=${encodeURIComponent(ANA)}#all/t-fatura-3`);
    });

    await st.test('without internet, the last list stays and it says why it is not new', async () => {
      gmail.offline = true;
      await openMyDay(page);
      await card.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Atualizar agora');
      await card.getByText('Sem internet para falar com o Google.').waitFor();
      await shows(page, [...BILLS, 'Banco: Fatura 5']);
      gmail.offline = false;
      await card.getByRole('button', { name: 'Tentar de novo' }).click();
      await card.getByText('Sem internet').waitFor({ state: 'detached' });
    });

    await st.test('with Gmail switched off in the registration, it says where to switch it on', async () => {
      const activationUrl = 'https://console.developers.google.com/apis/api/gmail.googleapis.com/overview?project=1';
      gmail.refusal = { status: 403, json: { error: { code: 403, details: [{ reason: 'SERVICE_DISABLED', metadata: { activationUrl } }] } } };
      await card.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Atualizar agora');
      assert.equal(await card.getByRole('link', { name: 'Ligue na página do Google' }).getAttribute('href'), activationUrl);
      gmail.refusal = null;
    });

    await st.test('when Google ends the session, the same card brings it back', async () => {
      pc.google.over = true;
      gmail.refusal = { status: 401, json: { error: { code: 401 } } };
      await card.getByRole('button', { name: 'Tentar de novo' }).click();
      await card.getByText('O Google pede para você conectar o Gmail de novo.').waitFor();
      assert.equal(await card.getByRole('alert').count(), 0, 'it says the same twice');
      pc.google.over = false;
      gmail.refusal = null;
      assert.equal((await connect()).login_hint, ANA);
      await shows(page, [...BILLS, 'Banco: Fatura 5']);
    });

    await st.test('disconnecting takes them away, and leaves the Drive alone', async () => {
      gmail.offline = true;
      await card.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Atualizar agora');
      await card.getByRole('alert').waitFor();
      await card.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Desconectar o Gmail');
      await card.getByRole('button', { name: 'Conectar o Gmail' }).waitFor();
      assert.deepEqual(await rowsOf(page), []);
      assert.equal(await card.getByRole('alert').count(), 0, 'what went wrong before is of no use now');
      assert.equal((await pc.call('status?service=mail')).connected, false);
      assert.deepEqual(pc.google.revoked, []);
    });

    await st.test('who does not want it takes it out, and can change their mind', async () => {
      await card.getByRole('button', { name: 'Não mostrar' }).click();
      await card.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Desfazer' }).click();
      await card.waitFor();
    });
    await context.close();
  });

  await t.test('on the phone', async (st) => {
    const { devices } = await import('playwright-core');
    const { defaultBrowserType: _defaultBrowserType, ...pixel } = devices['Pixel 7'];
    const context = await browser.newContext(pixel);
    st.after(() => context.close());
    await context.route('https://gmail.googleapis.com/**', pretendGmail().answer);
    const asked = [];
    await context.exposeFunction('askGoogle', (method, options = {}) => {
      if (options.service !== 'mail') return { available: true, packageName: 'app.pore.notes', sha1: '', connected: false, accountEmail: null };
      asked.push({ method, ...options });
      return { ok: true, accessToken: `correio de ${ANA}`, expiresAt: Date.now() + 3e6, accountEmail: ANA };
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
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.locator('.title-input').first().waitFor();
    await openMyDay(page);
    const card = cardOf(page);

    await st.test('one button, and the e-mails are there', async () => {
      await card.getByRole('button', { name: 'Conectar o Gmail' }).tap();
      await shows(page, ['Souza, Bia: Re: Orçamento da festa', ...BILLS]);
      assert.deepEqual(asked[0], { method: 'connect', service: 'mail', chooseAccount: false });
    });

    await st.test('everything in it is as big as a finger, and nothing goes off the side', async () => {
      const targets = await card.locator('a, button').evaluateAll((all) => all.map((el) => {
        const { width, height } = el.getBoundingClientRect();
        return { name: el.getAttribute('aria-label') ?? el.textContent, width: Math.round(width), height: Math.round(height) };
      }));
      assert.ok(targets.length > 10);
      assert.deepEqual(targets.filter(({ width, height }) => width < 44 || height < 44), []);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 0, `the screen scrolls sideways by ${wide}`);
    });

    await st.test('one becomes a task', async () => {
      await card.getByRole('button', { name: 'Criar a partir de Re: Orçamento da festa' }).tap();
      await page.getByRole('menuitem', { name: 'Criar tarefa para hoje' }).tap();
      await page.locator('.day-row', { hasText: 'Re: Orçamento da festa' }).waitFor();
    });
  });

  assert.deepEqual(errors, []);
});
