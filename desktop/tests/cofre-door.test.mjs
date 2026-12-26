// The door of the Cofre: making it, opening it, and all that locks it.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { skip } from './app.mjs';
import { LETTER, PASSWORD, door, file, openCofre, png, programIsAway, rail, store, unlock } from './cofre-app.mjs';

test('the door of the Cofre', { skip, timeout: 180000 }, async (t) => {
  const { browser, url, start } = await openCofre(t);

  await t.test('is offered only where there is one: not on the phone, nor on the site', async (t) => {
    const context = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1280, height: 860 } });
    t.after(() => context.close());
    const page = await context.newPage();
    const asked = page.waitForResponse('**/__pore_cofre/status');
    await page.goto(url);
    assert.equal((await asked).status(), 404);
    await page.locator('.title-input').first().waitFor();
    assert.equal(await rail(page).count(), 0);
    await page.keyboard.press('Control+k');
    await page.keyboard.type('cofre');
    await page.locator('.palette-item, .palette-empty').first().waitFor();
    assert.deepEqual((await page.locator('.palette-item').allTextContents()).filter((text) => /Abrir o Cofre/.test(text)), []);
  });

  await t.test('is made with a password that is written twice and that nobody can give back', async (t) => {
    const { page, home } = await start(t, { password: null });
    await page.getByRole('heading', { name: 'Criar o Cofre' }).waitFor();
    const [first, again, make] = [page.getByLabel('Senha do Cofre', { exact: true }), page.getByLabel('Repita a senha'), page.getByRole('button', { name: 'Criar Cofre' })];
    const says = (text) => page.getByRole('alert').filter({ hasText: text }).waitFor();

    await first.fill('curta');
    await again.fill('curta');
    await make.click();
    await says('pelo menos 8 caracteres');
    await first.fill(PASSWORD);
    await again.fill(`${PASSWORD}!`);
    await make.click();
    await says('não são iguais');
    await again.fill(PASSWORD);
    await make.click();
    await says('Marque');
    assert.deepEqual(readdirSync(home), [], 'nothing is made before all of it is right');

    await page.getByRole('checkbox', { name: /perco os arquivos/ }).check();
    await again.press('Enter');
    await page.getByText('O Cofre está vazio').waitFor();
    assert.match(await rail(page).getAttribute('aria-label'), /aberto/);
  });

  await t.test('locks on the button, and nothing of it stays on the page', async (t) => {
    const { page } = await start(t);
    await store(page, { 'segredo-de-familia.png': png(500, 500, [90, 160, 90]) });
    await file(page, 'segredo-de-familia.png').click();
    await page.locator('.viewer .is-current img').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Trancar', exact: true }).click();
    await door(page).waitFor();
    await page.locator('.stage-ghost').waitFor({ state: 'detached' });
    const left = await page.content();
    assert.ok(!left.includes('segredo-de-familia') && !left.includes('/__pore_cofre/'), 'the page still tells of it');
    assert.match(await rail(page).getAttribute('aria-label'), /trancado/);

    await unlock(page, 'não é essa aqui');
    await page.getByRole('alert').filter({ hasText: 'Senha errada' }).waitFor();
    assert.equal(await file(page, 'segredo-de-familia.png').count(), 0);
    await unlock(page);
    await file(page, 'segredo-de-familia.png').waitFor();
  });

  await t.test('locks by itself after a while, but not on who is using it', async (t) => {
    const { page } = await start(t, { idleMs: 2000 });
    await store(page, { 'nota.txt': LETTER });
    for (let i = 0; i < 16; i++) {
      await page.mouse.move(300 + i * 10, 500);
      await page.waitForTimeout(250);
    }
    assert.equal(await file(page, 'nota.txt').count(), 1, 'locked on who was using it');
    await file(page, 'nota.txt').click();
    await page.locator('.viewer').waitFor();
    // Left open, with the file on the screen.
    await door(page).waitFor({ timeout: 6000 });
    assert.equal(await page.locator('.viewer').count(), 0);
    await page.getByText('Trancou sozinho').waitFor();
  });

  await t.test('locks when the page goes away, and when the person looks away and asked for that', async (t) => {
    const { page } = await start(t, { prefs: { lockOnHide: true } });
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await door(page).waitFor();
    await page.evaluate(() => { delete document.visibilityState; });
    await unlock(page);
    await page.getByText('O Cofre está vazio').waitFor();
    await page.reload();
    await page.locator('.title-input').first().waitFor();
    await rail(page).click();
    await door(page).waitFor();
  });

  await t.test('locks when the window of the program is closed, or Windows is locked', async (t) => {
    const { page } = await start(t);
    await programIsAway(url);
    await door(page).waitFor();
    await unlock(page);
    await page.getByText('O Cofre está vazio').waitFor();
  });

  await t.test('is open in one window at a time', async (t) => {
    const { page, context } = await start(t);
    const other = await context.newPage();
    await other.goto(url);
    // The notes are only written in one window; another one can still be opened to read.
    await other.getByRole('button', { name: 'Abrir em modo leitura' }).click();
    await rail(other).click();
    await door(other).waitFor();
    await unlock(other);
    await other.getByText('O Cofre está vazio').waitFor();
    await door(page).waitFor();
    await page.getByText('outra janela').waitFor();
  });

  await t.test('takes another password, and starts over without erasing what a lost one closed', async (t) => {
    const { page, home } = await start(t);
    await store(page, { 'nota.txt': LETTER });
    await page.getByRole('button', { name: 'Opções do Cofre' }).click();
    await page.getByRole('menuitem', { name: 'Trocar a senha' }).click();
    const dialog = page.getByRole('dialog', { name: 'Trocar a senha' });
    await dialog.getByLabel('Senha atual').fill('errada demais');
    await dialog.getByLabel('Senha nova', { exact: true }).fill('outra senha boa');
    await dialog.getByLabel('Repita a senha nova').fill('outra senha boa');
    await dialog.getByRole('button', { name: 'Trocar' }).click();
    await dialog.getByRole('alert').filter({ hasText: 'Senha errada' }).waitFor();
    await dialog.getByLabel('Senha atual').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Trocar' }).click();
    await dialog.waitFor({ state: 'detached' });

    await page.getByRole('button', { name: 'Trancar', exact: true }).click();
    await unlock(page, PASSWORD);
    await page.getByRole('alert').filter({ hasText: 'Senha errada' }).waitFor();
    await unlock(page, 'outra senha boa');
    await file(page, 'nota.txt').waitFor();
    await page.getByRole('button', { name: 'Trancar', exact: true }).click();

    page.once('dialog', (asked) => void asked.accept());
    await page.getByRole('button', { name: 'Esqueci a senha' }).click();
    await page.getByText('Sem a senha não há como abrir').waitFor();
    await page.getByRole('button', { name: 'Começar um Cofre novo' }).click();
    await page.getByRole('heading', { name: 'Criar o Cofre' }).waitFor();
    const [aside] = readdirSync(home).filter((name) => name.startsWith('cofre-antigo-'));
    assert.equal(readdirSync(join(home, aside, 'arquivos')).length, 1, 'the files are still there');
  });

  await t.test('opens and locks from the commands too', async (t) => {
    const { page } = await start(t);
    const command = async (words) => {
      await page.keyboard.press('Control+k');
      await page.keyboard.type(words);
      await page.locator('.palette-item').filter({ hasText: words }).first().click();
    };
    await command('Trancar o Cofre');
    await door(page).waitFor();
    await page.locator('.app-rail').getByRole('button', { name: /^Meu Dia/ }).click();
    await door(page).waitFor({ state: 'detached' });
    await command('Abrir o Cofre');
    await door(page).waitFor();
  });
});
