// "Entrar com o Google" as a person goes through it, on the phone and on the PC. The page is the
// app's release build and the PC's server is the real one; only Google and the Drive are pretend.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { makeDriveFixture } from './drive-fixture.mjs';
import { APP, download, MINE, startPc } from './google-fixture.mjs';
import { lockFolder } from '../../tests/browser/oldLock.ts';

const ANA = 'ana@exemplo.com';
const BIA = 'beatriz.de.nome.bem.comprido@exemplo.com.br';
const SHA1 = 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD';
/** What only someone registering the app has any use for. */
const TECHNICAL = /SHA-1|JSON|app\.pore\.notes|chave secreta|ID do cliente|Google Cloud|console/i;

/** One Drive for each account, told apart by the token that the page shows. */
function drives() {
  const all = { [ANA]: makeDriveFixture('ana'), [BIA]: makeDriveFixture('bia') };
  const asked = [];
  /** What the Drive of `who` answers to one request. */
  const call = async (who, method, url, body) => {
    const incoming = Object.assign((async function* () { if (body) yield body; })(), { method, url });
    const res = { status: 200, writeHead: (status, headers) => Object.assign(res, { status, headers }) };
    await new Promise((resolve) => {
      res.end = (sent) => resolve(Object.assign(res, { body: sent }));
      void all[who](incoming, res);
    });
    return res;
  };
  const answer = async (route) => {
    const req = route.request();
    const who = (await req.headerValue('authorization')).replace('Bearer de ', '');
    const { pathname, search } = new URL(req.url());
    asked.push({ who, method: req.method(), sent: req.postData() ?? '' });
    if (answer.off) return route.fulfill({ status: 403, json: answer.off });
    const res = await call(who, req.method(), pathname + search, req.postDataBuffer());
    await route.fulfill({ status: res.status, headers: res.headers, body: res.body && Buffer.from(res.body) });
  };
  /** Leaves the folder as versions up to 1.0.101 did, with a passphrase. */
  const lock = (who, passphrase) => lockFolder(
    async (method, path, body) => new Uint8Array(Buffer.from((await call(who, method, path, body && Buffer.from(body))).body ?? '')),
    passphrase,
  );
  return Object.assign(answer, { asked, lock, pagesOf: (who) => asked.filter((a) => a.who === who && a.sent.includes('"k":"note"')).length });
}

const signIn = (page) => page.locator('.drive-panel').getByRole('button', { name: 'Entrar com o Google' });
const panelSays = (page, text) => page.locator('.drive-panel').getByText(text).first().waitFor({ timeout: 10_000 })
  .catch(async () => assert.fail(`"${text}" is not in: ${await page.locator('.drive-panel').innerText()}`));

async function openPanel(context, url, errors) {
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.locator('.note-title-input, .rich-editor, .app-shell').first().waitFor();
  await page.keyboard.press('Control+Shift+S');
  await page.locator('.drive-panel').waitFor();
  return page;
}

/** Where something in the window is once that stopped moving. On a phone it waits below the screen until it sets off. */
async function atRest(locator) {
  const moving = locator.page().locator('[role="dialog"][data-motion="enter"]');
  await moving.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return locator.boundingBox();
}

/** Nothing of the panel may be cut off, or push the window sideways. */
const spills = (page) => page.evaluate(() => {
  const panel = document.querySelector('.drive-panel').getBoundingClientRect();
  return [...document.querySelectorAll('.drive-panel *')].filter((el) => {
    const box = el.getBoundingClientRect();
    return box.width && (box.right > panel.right + 0.5 || box.left < panel.left - 0.5);
  }).map((el) => el.className || el.tagName);
});

test('Entrar com o Google', { skip, timeout: 240_000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const errors = [];

  /** A phone whose Google answers what `google` says: each `connect` takes the next of `answers`. */
  async function openPhone(google, drive = drives()) {
    const { devices } = await import('playwright-core');
    const { defaultBrowserType: _defaultBrowserType, ...pixel } = devices['Pixel 7'];
    const context = await browser.newContext({ ...pixel, permissions: ['clipboard-read', 'clipboard-write'] });
    await context.route('https://www.googleapis.com/**', drive);
    await context.exposeFunction('askGoogle', (method, options) => {
      if (method === 'getAppInfo') {
        return { value: { available: true, packageName: 'app.pore.notes', sha1: SHA1, connected: !!google.in, accountEmail: google.in ?? null } };
      }
      const token = () => ({ value: { ok: true, accessToken: `de ${google.in}`, expiresAt: Date.now() + 3e6, accountEmail: google.in } });
      if (method === 'getToken') return google.in ? token() : { value: { ok: false, needsAuth: true, error: 'O Google pede para você entrar de novo.' } };
      if (method === 'disconnect') return { value: { ok: !(google.in = null) } };
      google.asked.push(options);
      const next = google.answers.shift();
      if (next.code !== undefined) return { error: next };
      google.in = next;
      return token();
    });
    await context.addInitScript(() => {
      if (window !== window.top) return;
      window.androidBridge = { postMessage() {} };
      const methods = ['getAppInfo', 'connect', 'getToken', 'disconnect'].map((name) => ({ name, rtype: 'promise' }));
      window.Capacitor = {
        PluginHeaders: [{ name: 'PoreGoogleAuth', methods: [...methods, { name: 'addListener' }, { name: 'removeListener' }] }],
        nativePromise: async (plugin, method, options) => {
          if (plugin !== 'PoreGoogleAuth') return {};
          const { value, error } = await window.askGoogle(method, options);
          if (error) throw Object.assign(new Error(error.message), { code: error.code });
          return value;
        },
        nativeCallback: () => '1',
      };
    });
    return { context, drive, page: await openPanel(context, url, errors) };
  }

  /** A PC with the real server behind the page. */
  async function openPc(st, { client, state } = {}) {
    const pc = await startPc();
    st.after(() => pc.close());
    if (client) pc.ship(client);
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const drive = drives();
    await context.route('https://www.googleapis.com/**', drive);
    await context.route('**/__pore_google/**', async (route) => {
      const req = route.request();
      const res = await fetch(pc.url + new URL(req.url()).pathname + new URL(req.url()).search, {
        method: req.method(), body: req.postData() ?? undefined,
      });
      // The page may have given up on the answer, as when the person cancels.
      await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() }).catch(() => {});
    });
    if (state) await context.addInitScript((s) => localStorage.setItem('pore.drive.state.v1', JSON.stringify(s)), state);
    const page = await openPanel(context, url, errors);
    /** Google's page, opened by the server in the person's own browser. */
    const googlePage = async () => {
      const again = page.locator('.drive-panel').getByRole('link', { name: 'Abrir de novo' });
      await again.waitFor();
      return again.getAttribute('href');
    };
    return { pc, context, drive, page, googlePage };
  }

  await t.test('on the phone it is one button, and the notes go to the account that was picked', async () => {
    const google = { asked: [], answers: [ANA, BIA] };
    const { context, drive, page } = await openPhone(google);

    const button = signIn(page);
    const box = await atRest(button);
    assert.ok(box.height >= 48, `too small for a finger: ${box.height}`);
    assert.ok(box.y + box.height < page.viewportSize().height, 'the button is out of sight');
    assert.doesNotMatch(await page.locator('.drive-panel').innerText(), TECHNICAL);
    assert.deepEqual(await spills(page), []);

    // One tap here and the account there, and it is on: nothing else to choose or to type.
    await button.tap();
    await panelSays(page, 'Sincronizado');
    await panelSays(page, ANA);
    assert.ok(drive.pagesOf(ANA) > 0, 'nothing went to the Drive');

    // Another account is a matter of leaving this one.
    const sent = drive.pagesOf(ANA);
    await page.getByRole('button', { name: 'Desligar' }).tap();
    await page.getByRole('button', { name: 'Desligar' }).tap();
    await button.tap();
    await panelSays(page, 'Sincronizado');
    await panelSays(page, BIA);
    assert.deepEqual(google.asked, [{ chooseAccount: true }, { chooseAccount: true }]);
    assert.deepEqual(await spills(page), []);
    assert.ok(drive.pagesOf(BIA) > 0);
    assert.equal(drive.pagesOf(ANA), sent, 'pages went to the account that was left');

    await page.keyboard.press('Control+Shift+S');
    await page.locator('.drive-panel').waitFor({ state: 'detached' });
    await page.keyboard.press('Control+,');
    await page.getByRole('button', { name: /Dados/ }).first().tap();
    const name = page.getByRole('button', { name: BIA }).getByText('Google Drive');
    assert.ok(await name.evaluate((el) => el.scrollWidth <= el.clientWidth), 'a long account hides what the row is');
    await context.close();
  });

  await t.test('a Drive locked by an older version opens on the other device, or here', async () => {
    const drive = drives();
    const phone = () => openPhone({ asked: [], answers: [ANA] }, drive);
    const erased = () => drive.asked.filter((a) => a.method === 'DELETE').length;
    const first = await phone();
    await signIn(first.page).tap();
    await panelSays(first.page, 'Sincronizado');
    await first.context.close();
    await drive.lock(ANA, 'frase antiga');

    const waiting = await phone();
    const again = waiting.page.locator('.drive-panel').getByRole('button', { name: 'Tentar de novo' });
    await signIn(waiting.page).tap();
    await panelSays(waiting.page, 'Abra o pore. atualizado no outro aparelho');
    assert.equal(await waiting.page.locator('.drive-panel input').count(), 0, 'it asks for what the other device has');
    assert.deepEqual(await spills(waiting.page), []);
    await again.tap();
    await again.and(waiting.page.locator(':enabled')).waitFor();

    const alone = await phone();
    const panel = alone.page.locator('.drive-panel');
    const noOther = panel.getByRole('button', { name: 'Não tenho mais o outro aparelho' });
    await signIn(alone.page).tap();
    await noOther.tap();
    assert.deepEqual(await spills(alone.page), []);
    await panel.getByRole('button', { name: 'Voltar' }).tap();
    await noOther.tap();
    await panel.getByLabel(/Frase-senha/).fill('errada');
    await panel.getByRole('button', { name: 'Destrancar' }).tap();
    await panelSays(alone.page, 'Frase-senha incorreta.');
    await panel.getByLabel(/Frase-senha/).fill('frase antiga');
    await panel.getByRole('button', { name: 'Destrancar' }).tap();
    await panelSays(alone.page, 'Sincronizado');
    await alone.context.close();

    // Opened there, all that is left here is to try again.
    await again.tap();
    await panelSays(waiting.page, 'Sincronizado');
    await waiting.context.close();
    assert.equal(erased(), 0, 'it erased without being told to');

    await drive.lock(ANA, 'frase esquecida');
    const last = await phone();
    await signIn(last.page).tap();
    await last.page.getByRole('button', { name: 'Não tenho mais o outro aparelho' }).tap();
    await panelSays(last.page, 'se perdem de vez');
    await last.page.getByRole('button', { name: 'Apagar do Drive e recomeçar' }).tap();
    await panelSays(last.page, 'Sincronizado');
    assert.ok(erased() > 1);
    await last.context.close();
  });

  await t.test('on the phone the codes only show when Google does not know the app', async () => {
    const google = {
      asked: [],
      answers: [
        { code: 'cancelled', message: 'Você saiu da janela do Google antes de entrar.' },
        { code: 'unregistered', message: 'O Google não reconheceu este app (10).' },
        ANA,
      ],
    };
    const { context, page } = await openPhone(google);
    const panel = page.locator('.drive-panel');

    await signIn(page).tap();
    await panelSays(page, 'Você saiu da janela do Google antes de entrar.');
    assert.doesNotMatch(await panel.innerText(), TECHNICAL);
    // Google shows its refusals in its own window, which then closes as if the person had left.
    await panel.getByRole('button', { name: /registro/ }).tap();
    await panelSays(page, SHA1);
    await page.keyboard.press('Control+Shift+S');
    await panel.waitFor({ state: 'detached' });
    await page.keyboard.press('Control+Shift+S');
    await signIn(page).waitFor();
    assert.doesNotMatch(await panel.innerText(), TECHNICAL);

    await signIn(page).tap();
    await panelSays(page, SHA1);
    assert.deepEqual(await spills(page), []);
    const link = panel.getByRole('link', { name: /página do Google/ });
    assert.match(await link.getAttribute('href'), /^https:\/\/console\.cloud\.google\.com\/.*clientType=android/);
    for (const [name, value] of [['Copiar o pacote', 'app.pore.notes'], ['Copiar o SHA-1', SHA1]]) {
      await panel.getByRole('button', { name }).tap();
      await panelSays(page, 'Copiado');
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), value);
    }

    await signIn(page).tap();
    await panelSays(page, ANA);
    assert.doesNotMatch(await panel.innerText(), TECHNICAL);
    await context.close();
  });

  await t.test('on the phone, already in, the button does not ask Google again', async () => {
    const google = { asked: [], answers: [], in: ANA };
    const { context, page } = await openPhone(google);
    await signIn(page).tap();
    await panelSays(page, 'Sincronizado');
    assert.deepEqual(google.asked, []);
    await context.close();
  });

  await t.test('on the PC that came registered, it is the button and the account', async (st) => {
    const { pc, context, drive, page, googlePage } = await openPc(st, { client: APP });
    assert.doesNotMatch(await page.locator('.drive-panel').innerText(), TECHNICAL);
    assert.deepEqual(await spills(page), []);

    await signIn(page).click();
    pc.google.email = BIA;
    const asked = await pc.google.sayYes(await googlePage());
    assert.match(asked.prompt, /select_account/);
    await panelSays(page, 'Sincronizado');
    await panelSays(page, BIA);
    assert.ok(drive.pagesOf(BIA) > 0, 'nothing went to the Drive');
    assert.equal(drive.pagesOf(ANA), 0, 'the pages went to another account');
    await context.close();
  });

  await t.test('on the PC with no registration, the file from Google is all it takes', async (st) => {
    const { pc, context, page, googlePage } = await openPc(st);
    const panel = page.locator('.drive-panel');
    assert.doesNotMatch(await panel.innerText(), TECHNICAL);

    await signIn(page).click();
    const link = panel.getByRole('link', { name: /página do Google/ });
    assert.match(await link.getAttribute('href'), /^https:\/\/console\.cloud\.google\.com\/.*clientType=desktop/);
    assert.deepEqual(await spills(page), []);
    const sheet = await atRest(page.getByRole('dialog', { name: 'Sincronização' }));
    assert.ok(sheet.y + sheet.height <= page.viewportSize().height, 'the window goes past the end of the screen');

    const give = (text) => panel.locator('input[type=file]').setInputFiles({ name: 'client_secret.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await give(download(MINE, 'web'));
    await panelSays(page, 'Esse arquivo é de um app da Web');
    await give(download(MINE));
    const asked = await pc.google.sayYes(await googlePage());
    assert.equal(asked.client_id, MINE.id);
    await panelSays(page, ANA);
    assert.doesNotMatch(await panel.innerText(), TECHNICAL);
    await context.close();
  });

  await t.test('on the PC, giving up on the page of Google leaves the button there', async (st) => {
    const { context, page, googlePage } = await openPc(st, { client: APP });
    const panel = page.locator('.drive-panel');
    await signIn(page).click();
    await googlePage();
    await panel.getByRole('button', { name: 'Cancelar' }).click();
    await signIn(page).waitFor();
    assert.ok(await signIn(page).isEnabled());
    assert.doesNotMatch(await panel.innerText(), TECHNICAL);
    await panel.getByRole('button', { name: /registro/ }).click();
    await panel.getByRole('link', { name: /página do Google/ }).waitFor();
    await context.close();
  });

  await t.test('when only the session ended, the same button goes back to the same account', async (st) => {
    const { pc, context, page, googlePage } = await openPc(st, {
      client: APP, state: { enabled: true, encrypted: false, authMode: 'backend', accountEmail: ANA, notes: {}, media: {} },
    });
    const panel = page.locator('.drive-panel');
    await signIn(page).waitFor();
    assert.doesNotMatch(await panel.innerText(), /reconectar/i);
    assert.equal(await panel.getByRole('button', { name: 'Usar outra conta' }).count(), 0, 'another account has other notes');
    await signIn(page).click();
    const asked = await pc.google.sayYes(await googlePage());
    assert.equal(asked.prompt, 'consent');
    await panel.getByRole('button', { name: 'Sincronizar agora' }).waitFor();
    await context.close();
  });

  await t.test('says where to switch the Drive on when the registration has it off', async () => {
    const google = { asked: [], answers: [ANA] };
    const { context, drive, page } = await openPhone(google);
    const activationUrl = 'https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=123';
    drive.off = {
      error: {
        code: 403, message: 'Google Drive API has not been used in project 123 before or it is disabled.',
        errors: [{ reason: 'accessNotConfigured' }],
        details: [{ reason: 'SERVICE_DISABLED', metadata: { activationUrl } }],
      },
    };
    await signIn(page).tap();
    const link = page.locator('.drive-panel').getByRole('link', { name: /Ligue/ });
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), activationUrl);
    assert.deepEqual(await spills(page), []);

    drive.off = null;
    await signIn(page).tap();
    await panelSays(page, ANA);
    assert.equal(google.asked.length, 1, 'already in: there was nothing to ask Google again');
    await context.close();
  });

  await t.test('is where a person looks for it', async (st) => {
    const { context, page } = await openPc(st, { client: APP });
    const panel = page.locator('.drive-panel');
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'detached' });
    for (const word of ['entrar', 'google', 'conta', 'login']) {
      await page.keyboard.press('Control+k');
      await page.locator('.palette-dialog input').first().fill(word);
      const found = page.locator('.palette-dialog').getByText('Entrar com o Google').first();
      await found.waitFor({ timeout: 5000 }).catch(() => assert.fail(`the palette does not find it by "${word}"`));
      await page.keyboard.press('Escape');
      await page.locator('.palette-dialog').waitFor({ state: 'detached' });
    }
    await page.keyboard.press('Control+,');
    await page.getByRole('button', { name: /Dados/ }).first().click();
    await page.getByRole('button', { name: /Entrar com o Google/ }).click();
    await signIn(page).waitFor();
    await context.close();
  });

  assert.deepEqual(errors, []);
});
