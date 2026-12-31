// A row that opens something also holds small buttons (options, restore, edit, mark as done).
// With the keyboard, each of those does its own job, and only the row itself opens the row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';

const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const page = (id, title, pageType, content = '', extra = {}) => ({
  id, title, pageType, content: typeof content === 'string' ? content : JSON.stringify(content),
  folderId: null, parentId: null, pinned: false, archived: false, createdAt: 1, updatedAt: 1, ...extra,
});
const calendar = {
  v: 1,
  items: ['task', 'event'].map((kind, i) => ({
    id: kind, kind, title: kind === 'task' ? 'Regar plantas' : 'Virada', calendarId: 'principal', date: today,
    allDay: false, start: i ? '22:00' : '10:00', end: i ? '02:00' : '11:00', createdAt: 1, updatedAt: 1,
  })),
};
const finances = {
  version: 3, currency: 'BRL', items: [],
  accounts: [{ id: 'bank', name: 'Conta teste', type: 'checking', balanceCents: 100000, balanceDate: today }],
};
const backup = {
  version: 1, exportedAt: now.toISOString(), structure: { folders: [], categories: [] },
  notes: [
    page('a', 'Primeira', 'note', 'texto'), page('b', 'Segunda', 'note', 'texto'),
    page('old', 'Guardada', 'note', 'texto', { archived: true }),
    page('cal', 'Meu calendário', 'calendar', calendar), page('fin', 'Minhas contas', 'finances', finances),
  ],
};

test('Small buttons inside a row work with the keyboard', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  tab.setDefaultTimeout(8000);
  await tab.goto(url, { waitUntil: 'networkidle' });
  await tab.locator('.title-input').first().waitFor();
  await tab.locator('input[type="file"][accept^=".json,.zip,.pore"]').first().setInputFiles({
    name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  });
  await tab.locator('[role="dialog"] button', { hasText: /Restaurar|Importar/ }).last().click();
  const row = (id) => tab.locator(`.sidebar [data-opens="note:${id}"]`).first();
  await row('a').click();
  const title = tab.locator('.title-input:not(.stage-ghost *)');
  const waitTitle = (text) => tab.waitForFunction(
    (want) => [...document.querySelectorAll('.title-input')].some((e) => !e.closest('.stage-ghost') && e.value === want), text);
  await waitTitle('Primeira');

  await t.test('the options of a page in the sidebar', async () => {
    await row('b').focus();
    await row('b').getByRole('button', { name: 'Opções da página Segunda' }).press('Enter');
    await tab.locator('[data-page-dots-trigger="b"][aria-expanded="true"]').waitFor({ timeout: 5000 });
    assert.equal(await title.inputValue(), 'Primeira', 'the page of the row did not open');
    await tab.keyboard.press('Escape');
    await row('b').press('Enter');
    await waitTitle('Segunda');
  });

  await t.test('bringing back an archived page', async () => {
    await tab.locator('.sidebar').getByRole('button', { name: /^Arquivo\s*1$/ }).click();
    await row('old').focus();
    await tab.getByRole('button', { name: 'Restaurar Guardada', exact: true }).press('Enter');
    await tab.locator('.sidebar .note-item[data-opens="note:old"]').first().waitFor({ timeout: 5000 });
  });

  await t.test('marking a task in the calendar, and opening an event that ends after midnight', async () => {
    await row('cal').click();
    const task = tab.locator('.cal-block', { hasText: 'Regar plantas' });
    await task.getByRole('button', { name: 'Marcar como feito' }).press('Enter');
    await task.getByRole('button', { name: 'Marcar como não feito' }).waitFor({ timeout: 5000 });
    assert.equal(await tab.getByLabel('Início').count(), 0, 'marking it as done opened it');

    await tab.locator('.cal-block').getByRole('button', { name: /^Virada/ }).press('Enter');
    assert.equal(await tab.getByLabel('Início').inputValue(), '22:00');
    assert.equal(await tab.getByLabel('Fim', { exact: true }).inputValue(), '02:00');
    await tab.getByText('do dia seguinte').waitFor();
    await tab.keyboard.press('Escape');
  });

  await t.test('editing an account', async () => {
    await tab.locator('[data-opens="screen:finances"]:visible').first().click();
    await tab.getByRole('tab', { name: /Carteira/ }).click();
    await tab.getByRole('button', { name: 'Editar Conta teste', exact: true }).press('Enter');
    assert.equal(await tab.getByLabel('Saldo do dia').inputValue(), today);
  });
});
