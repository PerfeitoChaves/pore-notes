// The notice that there is a newer version. Only a build with a number has it, so this one is given one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardPage, openApp, skip } from './app.mjs';

process.env.VITE_PORE_BUILD = '241';
const FILES = 'https://github.com/PerfeitoChaves/pore-notes/releases/download';
const WINDOWS = {
  viewport: { width: 1280, height: 860 },
  locale: 'pt-BR',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
};
const release = (build, files = ['Pore.apk', 'Pore-Setup.exe']) => ({
  tag_name: `v1.0.${build}`,
  draft: false,
  prerelease: false,
  assets: files.map((name) => ({ name, state: 'uploaded', browser_download_url: `${FILES}/v1.0.${build}/${name}` })),
});

test('a newer version of the app', { skip, timeout: 180_000 }, async (t) => {
  const { browser, url } = await openApp(t);

  /** An app that has just started, with GitHub answering `said`. */
  const start = async (t, said, options = WINDOWS, phone = false) => {
    const context = await browser.newContext(options);
    if (phone) {
      await context.addInitScript(() => {
        window.androidBridge = { postMessage() {} };
        window.Capacitor = { PluginHeaders: [], nativePromise: async () => ({}), nativeCallback: () => '1' };
      });
    }
    t.after(() => context.close());
    const github = { said, asked: [] };
    await context.route('https://api.github.com/**', (route) => {
      github.asked.push(route.request());
      return github.said ? route.fulfill({ json: github.said, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    guardPage(t, page, { allowConsole: [/ERR_FAILED/] });
    await page.clock.install();
    await page.goto(url);
    await page.locator('.title-input').first().waitFor({ timeout: 30_000 });
    return { page, github };
  };
  const pill = (page) => page.locator('.update-pill');

  await t.test('is told of in the top bar, with its installer, until it is put away', async (t) => {
    const { page, github } = await start(t, release(243));
    await page.clock.fastForward(16_000);
    const link = pill(page).getByRole('link', { name: /Atualizar/ });
    assert.equal(await link.getAttribute('href'), `${FILES}/v1.0.243/Pore-Setup.exe`);
    assert.match(await link.innerText(), /1\.0\.243/);
    await page.reload();
    await link.waitFor();
    await pill(page).getByRole('button', { name: 'Fechar o aviso de versão nova' }).click();
    await pill(page).waitFor({ state: 'detached' });
    await page.reload();
    await page.locator('.title-input').first().waitFor();
    assert.equal(await pill(page).count(), 0);
    assert.equal(github.asked.length, 1, 'once a day, however many times it is opened');

    github.said = release(245);
    await page.clock.fastForward('25:00:00');
    await page.getByRole('link', { name: /1\.0\.245/ }).waitFor();
  });

  await t.test('is asked for with nothing of the person', async (t) => {
    const { page, github } = await start(t, release(243));
    await page.clock.fastForward(16_000);
    await pill(page).waitFor();
    const [asked] = github.asked;
    assert.equal(asked.url(), 'https://api.github.com/repos/PerfeitoChaves/pore-notes/releases/latest');
    const headers = await asked.allHeaders();
    assert.deepEqual([headers.cookie, headers.referer, headers.authorization, asked.postData()], [undefined, undefined, undefined, null]);
  });

  await t.test('is not told of before its installer is out, and is within the hour after', async (t) => {
    const { page, github } = await start(t, release(243, ['Pore.apk']));
    await page.clock.fastForward(16_000);
    await page.waitForTimeout(300);
    assert.deepEqual([github.asked.length, await pill(page).count()], [1, 0]);
    github.said = release(243);
    await page.clock.fastForward('01:00:00');
    await pill(page).waitFor();
  });

  const card = async (page) => {
    await page.keyboard.press('Control+,');
    const settings = page.locator('[aria-label="Configurações do aplicativo pore."]');
    await settings.getByRole('button', { name: 'Dados & nuvem' }).click();
    return settings.locator('[data-setting-id="update"]');
  };

  await t.test('can be looked for, and the notice turned off', async (t) => {
    const { page, github } = await start(t, null);
    const row = await card(page);
    await row.getByText('Versão 1.0.241').waitFor();
    await row.getByRole('button', { name: 'Conferir agora' }).click();
    await page.getByText('O GitHub não respondeu').waitFor();
    github.said = release(241);
    await row.getByRole('button', { name: 'Conferir agora' }).click();
    await row.getByText('É a mais nova, conferido agora').waitFor();
    github.said = release(243);
    await row.getByRole('button', { name: 'Conferir agora' }).click();
    await row.getByText('Saiu a versão 1.0.243').waitFor();
    assert.equal(await row.getByRole('link', { name: 'Baixar' }).getAttribute('href'), `${FILES}/v1.0.243/Pore-Setup.exe`);
    await row.getByRole('switch', { name: 'Alternar aviso de versão nova' }).click();
    await page.keyboard.press('Escape');
    assert.equal(await pill(page).count(), 0);
    const asked = github.asked.length;
    await page.clock.fastForward('50:00:00');
    await page.waitForTimeout(300);
    assert.equal(github.asked.length, asked);
  });

  await t.test('is told of on the phone too, with the APK, and leaves room for the title', async (t) => {
    const { devices } = await import('playwright-core');
    const { defaultBrowserType: _browser, ...pixel } = devices['Pixel 7'];
    const { page } = await start(t, release(243), { ...pixel, locale: 'pt-BR' }, true);
    await page.clock.fastForward(16_000);
    const link = page.locator('.topbar--mobile').getByRole('link', { name: /Atualizar/ });
    assert.equal(await link.getAttribute('href'), `${FILES}/v1.0.243/Pore.apk`);
    const close = pill(page).getByRole('button', { name: 'Fechar o aviso de versão nova' });
    for (const target of [link, close]) {
      const { width, height } = await target.boundingBox();
      assert.ok(width >= 34 && height >= 34, `${width} × ${height}`);
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, 'nothing leaves the screen');
    await close.click();
    await pill(page).waitFor({ state: 'detached' });
  });

  await t.test('does not exist where there is nothing to install', async (t) => {
    const { page, github } = await start(t, release(243), { viewport: WINDOWS.viewport, locale: 'pt-BR' });
    await page.clock.fastForward(16_000);
    await page.waitForTimeout(300);
    assert.deepEqual([github.asked.length, await (await card(page)).count()], [0, 0]);
  });
});
