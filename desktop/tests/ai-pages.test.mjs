// What the AI writes never takes the place of what it has not read, nor breaks a page that is not text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

const ANSWER = 'Resposta da IA';
const PARAGRAPH = 'As mudas são regadas cedo, antes de o sol esquentar a terra do canteiro. '.repeat(6).trim();

test('what the AI writes and the page it is about', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);

  /** The app with an Ollama that always answers the same, and what that was sent. */
  const open = async (t, reply = [{ t: 'token', v: ANSWER }, { t: 'done' }]) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    t.after(() => context.close());
    const sent = [];
    await context.route('**/__pore_ping', (route) => route.fulfill({ status: 200, body: 'ok' }));
    await context.route('**/__pore_ai/stream', (route) => {
      sent.push(route.request().postDataJSON().messages.map((m) => m.content).join('\n'));
      return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: reply.map((c) => `${JSON.stringify(c)}\n`).join('') });
    });
    await context.addInitScript(() => localStorage.setItem('pore.ai.config.v1', JSON.stringify({ provider: 'ollama' })));
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    const panel = page.locator('.ai-side-panel');
    return {
      page, panel, sent,
      write: async (...lines) => {
        await newPage(page);
        await page.keyboard.type('Horta');
        for (const line of lines) {
          await page.keyboard.press('Enter');
          await page.keyboard.insertText(line);
        }
      },
      /** One of the actions on the whole page, in the side panel. */
      act: async (name) => {
        if (!(await panel.isVisible())) await page.keyboard.press('Control+Shift+A');
        await panel.getByRole('tab', { name: 'Página' }).click();
        await panel.getByRole('button', { name }).first().click();
        await panel.locator('.ai-output-pre').getByText(ANSWER).waitFor();
        await panel.getByRole('button', { name: 'Copiar' }).waitFor();
      },
      ask: async (question) => {
        if (!(await panel.isVisible())) await page.keyboard.press('Control+Shift+A');
        await panel.getByRole('tab', { name: 'Chat' }).click();
        await panel.locator('textarea').fill(question);
        await panel.getByRole('button', { name: 'Enviar' }).click();
        await panel.locator('.ai-msg--assistant').last().getByRole('button', { name: 'Copiar' }).waitFor();
        return sent.at(-1);
      },
    };
  };

  await t.test('a board keeps its cards: the answer goes to a page of its own', async (t) => {
    const { page, panel, act, ask } = await open(t);
    await page.getByText('Kanban de Trabalho').first().click();
    const board = page.locator('.kanban-board');
    const before = await board.innerText();
    assert.match(before, /backup/);

    await page.locator('[data-page-ai-trigger]').first().click();
    const menu = page.locator('.ai-page-popover');
    await menu.getByRole('menuitem', { name: /Resumir página/i }).click();
    await menu.getByRole('button', { name: 'Nova nota' }).waitFor();
    assert.equal(await menu.getByRole('button', { name: /Inserir/ }).count(), 0);
    await page.keyboard.press('Escape');

    await act(/^Resumir/);
    await panel.getByRole('button', { name: 'Criar nova página' }).waitFor();
    assert.equal(await panel.getByRole('button', { name: /Inserir|Substituir/ }).count(), 0);
    await ask('O que falta fazer?');
    assert.equal(await panel.getByRole('button', { name: /Inserir/ }).count(), 0);
    assert.equal(await board.innerText(), before);
  });

  await t.test('takes the place of a page only when it has read all of it', async (t) => {
    const { panel, sent, write, act } = await open(t);
    await write('Uma linha só.');
    await act(/^Melhorar escrita/);
    await panel.getByRole('button', { name: 'Substituir página' }).waitFor();
    assert.equal(await panel.getByText(/a IA leu só/).count(), 0);

    await write(...Array(40).fill(PARAGRAPH));
    await act(/^Melhorar escrita/);
    await panel.getByText(/a IA leu só o começo \(\d+%\)/).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Substituir página' }).count(), 0);
    await panel.getByRole('button', { name: 'Inserir abaixo' }).waitFor();
    // The engines at home hold 4096 tokens, the answer included: about 12,000 characters.
    assert.ok(sent.at(-1).length < 6000, `${sent.at(-1).length} characters do not leave room for the answer`);

    await write('Uma linha, e a [[Outra página]] que a IA recebe sem o link.');
    await act(/^Melhorar escrita/);
    await panel.getByText(/sem as imagens e os links/).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Substituir página' }).count(), 0);
  });

  await t.test('takes the place of the page it is about, and of no other', async (t) => {
    const { page, panel, write, act } = await open(t);
    await write('Uma linha só.');
    await act(/^Melhorar escrita/);
    await panel.getByRole('button', { name: 'Substituir página' }).waitFor();
    // Writing beside the open panel leaves it as it was, and what was written is not in the answer.
    await page.getByText('Uma linha só.').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' E mais uma.');
    await panel.getByRole('button', { name: 'Substituir página' }).waitFor({ state: 'detached' });
    await panel.getByRole('button', { name: 'Inserir abaixo' }).waitFor();
    assert.equal(await panel.getByRole('tab', { selected: true }).innerText(), 'Página');

    await write('Outra página, com o que não pode sumir.');
    await panel.getByRole('button', { name: 'Inserir abaixo' }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Substituir página' }).count(), 0);
  });

  await t.test('takes the place of nothing when it stopped half way', async (t) => {
    const { page, panel, write, act } = await open(t, [{ t: 'token', v: ANSWER }, { t: 'done', cut: true }]);
    await write('Uma linha só.');
    await act(/^Melhorar escrita/);
    await panel.getByText(/parou antes do fim/).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Substituir página' }).count(), 0);

    await page.getByText('Uma linha só.').dblclick();
    await page.locator('.selection-toolbar-ai').click();
    await page.locator('.selection-popover--ai').getByText('Corrigir', { exact: true }).click();
    const bar = page.locator('.ai-inline-bar');
    await bar.getByText(/parou antes do fim/).waitFor();
    await bar.getByRole('button', { name: 'Inserir abaixo' }).waitFor();
    assert.equal(await bar.getByRole('button', { name: 'Substituir trecho' }).count(), 0);
  });

  await t.test('shows what the chat reads', async (t) => {
    const { page, panel, write } = await open(t);
    await write('Uma linha só.');
    await page.keyboard.press('Control+Shift+A');
    const choices = panel.getByRole('group', { name: 'Contexto do chat' });
    assert.equal(await choices.getByRole('button', { pressed: true }).innerText(), 'Página');
    const back = (name) => choices.getByRole('button', { name }).evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.notEqual(await back('Página'), await back('Espaço'), 'the one that is chosen looks like the others');
  });

  await t.test('answers about any part of a long page, for as long as the talk goes', async (t) => {
    const { panel, write, ask } = await open(t, [{ t: 'token', v: `${ANSWER}. ${PARAGRAPH}\n${PARAGRAPH}` }, { t: 'done' }]);
    await write(...Array(40).fill(PARAGRAPH), `A jabuticabeira foi plantada em 1987. ${PARAGRAPH}`);
    for (let i = 0; i < 6; i++) {
      const request = await ask('Em que ano plantaram a jabuticabeira?');
      assert.match(request, /plantada em 1987/);
      assert.ok(request.length < 9000, `question ${i + 1}: ${request.length} characters do not leave room for the answer`);
    }
    assert.match(await ask('E quem plantou?'), /plantada em 1987/, 'the question that goes on from the last is asked without the part it is about');
    await panel.getByText(/a IA leu os trechos mais ligados à pergunta/).first().waitFor();
  });

  await t.test('goes on with a talk after it was stopped before a word', async (t) => {
    const { page, panel, write, ask } = await open(t);
    await write('Alface e rúcula.');
    await page.route('**/__pore_ai/stream', () => {}, { times: 1 });
    await page.keyboard.press('Control+Shift+A');
    await panel.getByRole('tab', { name: 'Chat' }).click();
    await panel.locator('textarea').fill('O que tem na horta?');
    await panel.getByRole('button', { name: 'Enviar' }).click();
    await panel.getByText('Pensando…').waitFor();
    await panel.getByRole('button', { name: 'Parar' }).click();
    await panel.locator('.ai-msg--assistant').waitFor({ state: 'detached' });

    const next = page.waitForRequest('**/__pore_ai/stream');
    await ask('Responda de novo.');
    const { messages } = (await next).postDataJSON();
    assert.deepEqual(messages.slice(1), [{ role: 'user', content: 'O que tem na horta?\n\nResponda de novo.' }]);
  });

  await t.test('goes into the page as text when it comes wrapped in a code block', async (t) => {
    const { page, panel, write, act, ask } = await open(t, [
      { t: 'token', v: '```markdown\n## Colheita\n\n' }, { t: 'token', v: `${ANSWER}\n` }, { t: 'token', v: '```' }, { t: 'done' },
    ]);
    const inPage = async (times) => {
      await page.waitForFunction(([times, answer]) => document.querySelector('.editor-stage').innerText.split(answer).length > times, [times, ANSWER]);
      assert.equal(await page.locator('.pore-codeblock').count(), 0);
    };
    await write('Uma linha só.');
    await act(/^Resumir/);
    assert.doesNotMatch(await panel.locator('.ai-output-pre').innerText(), /```/);
    await panel.getByRole('button', { name: 'Inserir abaixo' }).click();
    await panel.waitFor({ state: 'detached' });
    await inPage(1);
    await ask('O que deu na horta?');
    await panel.getByRole('button', { name: 'Inserir na página' }).click();
    await inPage(2);
    await panel.getByRole('button', { name: /Fechar/ }).first().click();
    await panel.waitFor({ state: 'detached' });

    await page.locator('[data-page-ai-trigger]').first().click();
    const menu = page.locator('.ai-page-popover');
    await menu.getByRole('menuitem', { name: /Resumir página/i }).click();
    await menu.getByRole('button', { name: /Inserir/ }).click();
    await inPage(3);

    await page.getByText('Uma linha só.').dblclick();
    await page.locator('.selection-toolbar-ai').click();
    await page.locator('.selection-popover--ai').getByText('Corrigir', { exact: true }).click();
    await page.locator('.ai-inline-bar').getByRole('button', { name: 'Substituir trecho' }).click();
    await inPage(4);
  });

  await t.test('is shown up to where it stopped, in a prompt too', async (t) => {
    const { page, write } = await open(t, [{ t: 'token', v: 'Alface e rúcula.' }, { t: 'done', cut: true }]);
    await write('/prompt');
    await page.keyboard.press('Enter');
    await page.locator('.pore-prompt-textarea').fill('Escreva sobre a horta.');
    await page.getByRole('button', { name: 'Executar com IA' }).click();
    const answer = page.getByRole('region', { name: 'Resposta da IA' });
    await answer.getByText(/parou antes do fim/).waitFor();
    await answer.getByText('Alface e rúcula.').waitFor();
  });

  await t.test('does not change a passage it could not read to the end', async (t) => {
    const { page, sent, write } = await open(t);
    await write(PARAGRAPH.repeat(15));
    await page.keyboard.press('Shift+Control+Home');
    await page.locator('.selection-toolbar-ai').click();
    await page.locator('.selection-popover--ai').getByText('Corrigir', { exact: true }).click();
    await page.getByText(/Selecione um pedaço menor/).waitFor();
    assert.deepEqual(sent, []);
  });
});
