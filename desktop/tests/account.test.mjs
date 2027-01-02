// One sign-in with Google opens the account, or makes it, and what is on the device is never given to
// someone else. The page is the app's release build; Google, the Drive and the account server are pretend.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { manyDrives } from './drive-fixture.mjs';
import { APP, startPc } from './google-fixture.mjs';
import { KEY, pretendSupabase } from './supabase-fixture.mjs';

const ANA = 'ana@exemplo.com';
const BIA = 'beatriz.de.nome.bem.comprido@exemplo.com.br';

test('Sua conta', { skip, timeout: 240_000 }, async (t) => {
  const { browser, url } = await openApp(t);

  /** A device with the app in it, and a server of its own to talk to. */
  async function device(st, { phone, pc, prepare } = {}) {
    const cloud = pretendSupabase();
    await cloud.serve(st);
    const { devices } = await import('playwright-core');
    const { defaultBrowserType: _defaultBrowserType, ...pixel } = devices['Pixel 7'];
    const context = await browser.newContext(phone ? pixel : { viewport: { width: 1280, height: 860 } });
    st.after(() => context.close());
    const drive = manyDrives([ANA, BIA]);
    await context.route('https://www.googleapis.com/**', drive);
    if (pc) {
      await context.route('**/__pore_google/**', async (route) => {
        const req = route.request();
        const { pathname, search } = new URL(req.url());
        const res = await fetch(pc.url + pathname + search, { method: req.method(), body: req.postData() ?? undefined })
          .catch(() => null);
        // The server closes before the window does, that may still be asking.
        if (!res) return route.abort().catch(() => {});
        await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() }).catch(() => {});
      });
    }
    await context.addInitScript(([server, key]) => {
      localStorage.setItem('pore.supabase.config.v1', JSON.stringify({ url: server, anonKey: key }));
    }, [cloud.url, KEY]);
    await prepare?.(context);
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    st.after(() => assert.deepEqual(errors, []));
    await page.goto(url);
    const card = page.locator('.account-panel');
    const openWindow = async () => {
      await page.locator('.app-shell').waitFor();
      if (!(await card.isVisible())) await page.keyboard.press('Control+Shift+S');
      await card.waitFor();
    };
    await openWindow();
    return { cloud, drive, page, card, openWindow };
  }

  const google = (card) => card.getByRole('button', { name: 'Entrar com o Google' });
  const press = (card, name) => card.getByRole('button', { name }).click();
  const has = (card, text) => card.getByText(text).first().waitFor()
    .catch(async () => assert.fail(`"${text}" is not in: ${await card.innerText()}`));
  /** Waits for what the server ends up with. */
  const until = async (what, why) => {
    for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (what()) return;
    assert.fail(why);
  };
  /** Another page, written elsewhere by this person, to be found in their account. */
  const wroteElsewhere = (cloud, email, title) => {
    const id = cloud.users.get(email) ?? `00000000-0000-4000-8000-${title.length.toString().padStart(12, '0')}`;
    cloud.users.set(email, id);
    cloud.notes.set(`${id}/de-fora`, {
      user_id: id, id: 'de-fora', title, content: 'Veio de outro aparelho.', page_type: 'note', meta: { pinned: false },
      content_hash: 'de-fora', created_at: 1, updated_at: 1, deleted_at: null,
    });
  };
  /** The pages that this device lists. */
  const pages = async (page) => {
    if (await page.locator('.account-panel').isVisible()) await page.keyboard.press('Escape');
    await page.locator('.account-panel').waitFor({ state: 'detached' });
    return page.locator('.sidebar').innerText();
  };

  await Promise.all([
    t.test('in a browser, one tap makes the account and brings the notes along', async (st) => {
      const { cloud, drive, page, card } = await device(st);
      assert.equal(await page.locator('.sb-panel').isVisible(), false, 'it asks for a server');
      assert.equal(await page.locator('.account-panel input').count(), 0);
      await google(card).click();
      // Back from Google's page, already in, and with the window open.
      await has(card, ANA);
      await until(() => cloud.of(ANA).length > 0, 'no note went up');
      assert.equal(new URL(page.url()).search, '');
      await page.locator('.drive-panel:not(.account-panel) .drive-dot--idle').waitFor();
      assert.ok(drive.asked.some((a) => a.who === ANA));
      assert.equal(drive.pagesOf(ANA), 0, 'the texts went to the Drive too');
    }),

    t.test('leaving with the notes lets the next person start with theirs alone', async (st) => {
      const { cloud, page, card, openWindow } = await device(st);
      await google(card).click();
      await has(card, ANA);
      await has(card, 'Tudo em dia');
      const hers = cloud.of(ANA).length;
      wroteElsewhere(cloud, BIA, 'Da Bia');
      await press(card, 'Sair');
      // Not while something here has no copy elsewhere.
      await page.context().setOffline(true);
      await press(card, /Sair e tirar as notas/);
      await has(card, 'Nem tudo subiu');
      await page.context().setOffline(false);
      await Promise.all([page.waitForEvent('load'), press(card, /Sair e tirar as notas/)]);
      await openWindow();
      cloud.email = BIA;
      await google(card).click();
      await has(card, BIA);
      await has(card, 'Tudo em dia');
      await until(() => cloud.of(BIA).length > 0, 'nothing came');
      assert.deepEqual(cloud.of(BIA).map((r) => r.title), ['Da Bia']);
      assert.equal(cloud.of(ANA).length, hers, 'leaving erased them from the account');
    }),

    t.test('a page that came and was not saved here comes again, and is not erased from the account', async (st) => {
      const { cloud, page, card, openWindow } = await device(st);
      await google(card).click();
      await has(card, 'Tudo em dia');
      /** What the app keeps the notes in, whole: as it is, or as it was. */
      const storage = (old) => page.evaluate(async (put) => {
        const db = await new Promise((resolve, reject) => {
          const opening = indexedDB.open('pore.data.v1');
          opening.onsuccess = () => resolve(opening.result);
          opening.onerror = () => reject(opening.error);
        });
        const names = [...db.objectStoreNames];
        const tx = db.transaction(names, put ? 'readwrite' : 'readonly');
        const ended = new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
        const all = {};
        for (const name of names) {
          const store = tx.objectStore(name);
          if (put) store.clear();
          for (const [key, value] of put?.[name] ?? []) store.put(value, ...(store.keyPath ? [] : [key]));
          const keys = store.getAllKeys();
          const values = store.getAll();
          all[name] = () => keys.result.map((key, i) => [key, values.result[i]]);
        }
        await ended;
        db.close();
        return Object.fromEntries(Object.entries(all).map(([name, read]) => [name, read()]));
      }, old);
      await page.waitForTimeout(600);
      const before = await storage();
      wroteElsewhere(cloud, ANA, 'Veio e sumiu');
      await press(card, 'Sincronizar agora');
      const came = page.locator('.sidebar').getByText('Veio e sumiu').first();
      await came.waitFor({ state: 'attached' });
      await page.waitForTimeout(600);
      // As if the phone had run out of battery before it was on the disk.
      await storage(before);
      await page.reload();
      await openWindow();
      await has(card, 'Tudo em dia');
      await came.waitFor({ state: 'attached' });
      assert.ok(cloud.of(ANA).some((r) => r.title === 'Veio e sumiu'), 'it was erased from the account');
    }),

    t.test('says which page the cloud refused and why, and does not let it go from here', async (st) => {
      const { cloud, card } = await device(st);
      let refusedHash = '';
      cloud.refuses = (row) => {
        refusedHash ||= row.content_hash;
        return row.content_hash === refusedHash;
      };
      await google(card).click();
      await has(card, ANA);
      await has(card, 'limite de espaço');
      await until(() => cloud.of(ANA).length > 1, 'one refused page held the others');
      assert.equal(await card.getByText('Tudo em dia').count(), 0);
      if (process.env.PORE_SHOTS) await card.screenshot({ path: `${process.env.PORE_SHOTS}/recusada.png` });
      await press(card, 'Sair');
      await press(card, /Sair e tirar as notas/);
      await has(card, 'este aparelho tem a única cópia');
      cloud.refuses = null;
    }),

    t.test('someone else on the same device is asked, and nothing is joined by itself', async (st) => {
      const { cloud, drive, page, card, openWindow } = await device(st);
      await google(card).click();
      await has(card, 'Tudo em dia');
      const hers = cloud.of(ANA).length;
      await press(card, 'Sair');
      await press(card, /Sair e deixar as notas/);
      cloud.email = BIA;
      wroteElsewhere(cloud, BIA, 'Da Bia');
      await google(card).click();
      await has(card, 'as notas deste aparelho são de');
      assert.deepEqual(cloud.of(BIA).map((r) => r.title), ['Da Bia']);
      assert.ok(!drive.asked.some((a) => a.who === BIA), 'her Drive was already used');
      await Promise.all([page.waitForEvent('load'), press(card, /Somos pessoas diferentes/)]);
      await openWindow();
      await has(card, BIA);
      await has(card, 'Tudo em dia');
      assert.deepEqual(cloud.of(BIA).map((r) => r.title), ['Da Bia']);
      assert.equal(cloud.of(ANA).length, hers);
      const here = await pages(page);
      assert.match(here, /Da Bia/);
      for (const { title } of cloud.of(ANA)) if (title) assert.ok(!here.includes(title), `${title} is still here`);
    }),

    t.test('both accounts of one person are joined when they say so', async (st) => {
      const { cloud, card } = await device(st);
      await google(card).click();
      await has(card, 'Tudo em dia');
      const mine = cloud.of(ANA).length;
      await press(card, 'Sair');
      await press(card, /Sair e deixar as notas/);
      cloud.email = BIA;
      await google(card).click();
      await press(card, /As duas contas são minhas/);
      await has(card, 'Tudo em dia');
      await until(() => cloud.of(BIA).length === mine, 'the notes did not go along');
      assert.equal(cloud.of(ANA).length, mine);
    }),

    t.test('says why it did not let in, and erases the account when asked', async (st) => {
      const { cloud, card } = await device(st);
      cloud.newUsers = false;
      await google(card).click();
      await has(card, 'não está aceitando contas novas');
      cloud.newUsers = true;
      await google(card).click();
      await has(card, 'Tudo em dia');
      await press(card, 'Apagar minha conta');
      await press(card, 'Apagar para sempre');
      await google(card).waitFor();
      assert.equal(cloud.users.size + cloud.notes.size + cloud.states.size, 0);
    }),

    t.test('a server that does not take Google shows no button that fails', async (st) => {
      const { cloud, page } = await device(st);
      cloud.google = false;
      await page.reload();
      await page.locator('.app-shell').waitFor();
      await page.keyboard.press('Control+Shift+S');
      await page.locator('.drive-panel').waitFor();
      assert.equal(await page.locator('.account-panel').count(), 0);
    }),

    t.test('on a phone, the chosen account goes on to the Drive', async (st) => {
      const asked = [];
      const { cloud, page, card } = await device(st, {
        phone: true,
        prepare: async (context) => {
          let who = null;
          await context.exposeFunction('askGoogle', (method, options) => {
            asked.push([method, options]);
            if (method === 'getAppInfo') return { available: true, packageName: 'app.pore.notes', sha1: 'AA', connected: false, accountEmail: who };
            if (method === 'signIn') {
              who = ANA;
              const proof = Buffer.from(JSON.stringify({ email: ANA, nonce: options.nonce })).toString('base64url');
              return { idToken: `x.${proof}.x`, accountEmail: ANA };
            }
            return { ok: true, accessToken: `de ${who}`, expiresAt: Date.now() + 3e6, accountEmail: who };
          });
          await context.addInitScript(() => {
            localStorage.setItem('pore.drive.clientId.v1', 'da-web.apps.googleusercontent.com');
            window.androidBridge = { postMessage() {} };
            const methods = ['getAppInfo', 'signIn', 'connect', 'getToken', 'disconnect'].map((name) => ({ name, rtype: 'promise' }));
            window.Capacitor = {
              PluginHeaders: [{ name: 'PoreGoogleAuth', methods: [...methods, { name: 'addListener' }, { name: 'removeListener' }] }],
              nativePromise: async (plugin, method, options) => (plugin === 'PoreGoogleAuth' ? window.askGoogle(method, options) : {}),
              nativeCallback: () => '1',
            };
          });
        },
      });
      await google(card).click();
      await has(card, ANA);
      await until(() => cloud.of(ANA).length > 0, 'no note went up');
      const [, options] = asked.find(([method]) => method === 'signIn');
      assert.equal(options.serverClientId, 'da-web.apps.googleusercontent.com');
      assert.equal(asked.find(([method]) => method === 'connect')[1].chooseAccount, false);
      await page.locator('.drive-panel:not(.account-panel) .drive-dot--idle').waitFor();
      const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(wide, false);
    }),
  ]);

  // Alone: the PC's server is pretended by replacing `fetch` of this very process.
  await t.test('on the PC, whoever leaves the Drive out is in all the same', async (st) => {
    const pc = await startPc();
    st.after(() => pc.close());
    pc.ship(APP);
    pc.google.drive = false;
    const { cloud, page, card } = await device(st, { pc });
    await google(card).click();
    const again = card.getByRole('link', { name: 'Abrir de novo' });
    await pc.google.sayYes(await again.getAttribute('href'));
    await has(card, ANA);
    await until(() => cloud.of(ANA).length > 0, 'no note went up');
    await page.getByText('Falta o Google Drive').waitFor();
  });
});
