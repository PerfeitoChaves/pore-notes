// The e-mails, as a person uses them: connecting Gmail, looking in Meu Dia, going through the boxes and
// the tags, reading one, and making a task and a page of it. The page is the app's release build and the
// PC's server is the real one; only Google is pretend.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { pdf } from './book.mjs';
import { file, html, letter, pretendGmail, text, together } from './gmail-fixture.mjs';
import { APP, startPc } from './google-fixture.mjs';

const ANA = 'ana@exemplo.com';
const BIA = '"Souza, Bia" <bia@exemplo.com>';
const SECRET = 'a senha do portão é pitangueira';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const INVOICE = pdf('', ['Proposta']).buffer;

/** What the PC's server lets the page do, which also holds inside of an e-mail. */
const [RULES] = /default-src 'self';[^"]+/.exec(await readFile(new URL('../pore-server.mjs', import.meta.url), 'utf8'));

const QUOTED = '<div class="gmail_quote"><div class="gmail_attr">Em sex., Ana escreveu:</div><blockquote>Consegue até sábado?</blockquote></div>';
/** Everything a stranger may try. `OUT` is any address outside. */
const OUT = 'https://fora.exemplo';
/** What the shop's e-mail shows from outside, without the one that is there to spy. */
const PICTURES = ['antiga.png', 'foto.png', 'fundo.png'].map((name) => `${OUT}/${name}`);
const HOSTILE = `<html><head>
  <meta http-equiv="refresh" content="0;url=${OUT}/refresh"><base href="${OUT}/base/">
  <link rel="stylesheet" href="${OUT}/folha.css">
  <style>@import url(${OUT}/import.css); .hero { background: url(${OUT}/fundo.png); min-height: 100vh } html, body { height: 100% !important }
    .ponto { width: 1px; height: 1px } .casa { background: url(https://192.168.0.1/css); background-image: url(https://\\31 92.168.0.1/escrito) }</style>
  <script>window.top.mau = 'script'</script>
</head><body onload="window.top.mau = 'onload'" style="margin: 10px; height: 100vh">
  <div class="hero"><h1>Só hoje</h1></div>
  <img src="${OUT}/foto.png" alt="A foto" width="40" height="30" onerror="window.top.mau = 'onerror'">
  <img src="http://fora.exemplo/antiga.png" alt="Outra" srcset="${OUT}/grande.png 2x">
  <img src="${OUT}/espiao.gif" width="1" height="1" alt="">
  ${[
    '<img src="*" style="width: 1px; height: 1px">', '<img src="*" class="ponto">', '<div style="display: none"><img src="*"></div>',
    '<div style="max-height: 0; overflow: hidden"><img src="*"></div>', '<img src="*" style="opacity: 0">', '<img src="*" width="0">',
    '<img src="*" style="position: absolute; left: -9999px">',
  ].map((spy, i) => spy.replaceAll('*', `${OUT}/espiao${i}.gif`)).join('\n  ')}
  <img src="https://192.168.0.1/reiniciar" alt=""><img src="//localhost/a" alt=""><img src="http://roteador.local/b" alt=""><img src="https://[::1]/c" alt="">
  <img src="https://3232235521/d" alt=""><img src="${OUT}:8443/e" alt=""><p class="casa" background="https://10.0.0.1/f">Em casa</p>
  <img src="/icon-192.png" alt="Do app">
  <svg><script>window.top.mau = 'svg'</script></svg>
  <iframe src="${OUT}/dentro.html"></iframe>
  <form action="${OUT}/senha"><input name="senha" type="password"><button>Entrar</button></form>
  <a id="bom" href="${OUT}/oferta?a=1&b=2" ping="${OUT}/ping" target="_top">Ver a oferta</a>
  <a id="mau" href="javascript:window.top.mau = 'link'">Ganhe</a>
  <a id="parte" href="#fim">Ir ao fim</a><p id="fim">${SECRET}</p>
</body></html>`;
const WIDE = `<table width="900" cellpadding="0"><tr><td width="450">À esquerda</td><td width="450" align="right">À direita</td></tr></table>`;

const mailbox = () => pretendGmail({
  labels: [
    { id: 'Label_casa', name: 'Casa', color: { backgroundColor: '#16a765' } },
    { id: 'Label_trab', name: 'Freelas' },
    { id: 'Label_velha', name: 'Velharia', labelListVisibility: 'labelHide' },
  ],
  threads: {
    orcamento: [
      letter(BIA, 'Orçamento da festa', ['INBOX', 'Label_casa'], 50, html('<p>Segue o orçamento.</p>')),
      letter(`Ana <${ANA}>`, 'Re: Orçamento da festa', ['SENT'], 40, text('Consegue até sábado?'), BIA),
      letter(BIA, 'Re: Orçamento da festa', ['INBOX', 'UNREAD', 'Label_casa'], 1, together(
        html(`<p>Consigo, <b>Ana</b>!</p><img src="cid:mapa@1" alt="Mapa">${QUOTED}`),
        file('mapa.png', 'image/png', PIXEL, 'mapa@1'),
        file('proposta final.pdf', 'application/pdf', INVOICE),
      )),
    ],
    promo: [letter('Loja <loja@exemplo.com>', 'Só hoje: 50% off', ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'], 2, html(HOSTILE))],
    rede: [letter('Rede Social <rede@exemplo.com>', 'Você tem 3 novidades', ['INBOX', 'UNREAD', 'CATEGORY_SOCIAL'], 4)],
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`fatura${n}`, [
      letter('Banco <banco@exemplo.com>', `Fatura ${n}`, ['INBOX', 'CATEGORY_UPDATES', ...(n < 6 ? ['UNREAD'] : []), ...(n === 2 ? ['Label_trab'] : [])], 30 * n,
        text(`Sua fatura ${n} chegou.\nVeja em https://banco.exemplo/fatura/${n}.\n\nObrigado`)),
    ]])),
    largo: [letter('Jornal <jornal@exemplo.com>', 'Notícias da semana', ['INBOX'], 300, html(WIDE))],
    contrato: [letter('Caio <caio@exemplo.com>', 'Contrato assinado', ['STARRED', 'Label_trab'], 400, together(
      text('Segue.'), file('contrato.pdf', 'application/pdf', INVOICE), file('foto.png', 'image/png', PIXEL), file('leia-me.md', 'text/markdown', Buffer.from(`# Leia isto\n\n![](${OUT}/nota.png)\n`)),
    ))],
    ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`antigo${i}`, [letter('Arquivo <arquivo@exemplo.com>', `Antigo ${i}`, [], 2000 + i)]])),
  },
});

const BILLS = [1, 2, 3, 4].map((n) => `Banco: Fatura ${n}`);

/** Waits for what is read to be this, and says what it was if it never is. */
async function shows(read, expected, why) {
  let seen;
  for (let i = 0; i < 100; i += 1) {
    seen = await read();
    if (JSON.stringify(seen) === JSON.stringify(expected)) return;
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  assert.deepEqual(seen, expected, why);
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
/** Away to another window and back, as who reads an e-mail at Gmail does. */
const comeBack = (page) => page.evaluate(() => {
  const real = Date.now;
  Date.now = () => real() + 60_000;
  document.dispatchEvent(new Event('visibilitychange'));
});
/** Not the picture of the screen that is leaving. */
const live = (page, selector) => page.locator(`${selector}:not(.stage-ghost *)`);

const cardOf = (page) => live(page, '.day-section').filter({ has: page.getByRole('heading', { name: /^E-mails/ }) });
const cardRows = (page) => () => cardOf(page).locator('.day-mail-open').evaluateAll((rows) =>
  rows.map((row) => `${row.querySelector('.day-mail-from').textContent}: ${row.querySelector('.day-mail-subject').textContent}`));
const screenRows = (page) => () => live(page, '.mail-row').evaluateAll((rows) => rows.map((row) => row.querySelector('.mail-row-subject').textContent));
const openMyDay = async (page) => {
  await page.keyboard.press('Alt+H');
  await live(page, '.myday-view').waitFor();
};

test('e-mails', { skip, timeout: 240_000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const errors = [];
  const watch = (page) => {
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => errors.push(e.message));
  };

  /** The app on the PC, with the real server of it, and what was asked of the world outside. */
  async function onPc(st) {
    const pc = await startPc();
    st.after(() => pc.close());
    pc.ship(APP);
    const gmail = mailbox();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    st.after(() => context.close());
    const outside = [];
    await context.route(/fora\.exemplo|banco\.exemplo|192\.168|10\.0\.0|localhost\/|roteador|::1/, (route) => {
      outside.push(route.request().url());
      return route.fulfill({ contentType: 'image/png', body: PIXEL });
    });
    await context.route('https://gmail.googleapis.com/**', gmail.answer);
    await context.route('https://mail.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'Gmail' }));
    await context.route('**/__pore_google/**', async (route) => {
      const req = route.request();
      const { pathname, search } = new URL(req.url());
      const res = await fetch(pc.url + pathname + search, { method: req.method(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() }).catch(() => {});
    });
    await context.route(url, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': RULES } });
    });
    const page = await context.newPage();
    watch(page);
    const opened = await page.goto(url);
    assert.equal(opened.headers()['content-security-policy'], RULES);
    await page.locator('.title-input').first().waitFor();
    const connect = async (place) => {
      await place.getByRole('button', { name: 'Conectar o Gmail' }).click();
      const again = place.getByRole('link', { name: 'Abrir de novo' });
      await again.waitFor();
      return pc.google.sayYes(await again.getAttribute('href'));
    };
    const choose = async (name) => {
      await page.getByRole('menuitem', { name }).or(page.getByRole('menuitemcheckbox', { name })).click();
      // It takes a moment to go, and the next one would be the second in the screen.
      await page.getByRole('menu').waitFor({ state: 'detached' });
    };
    return { pc, gmail, context, page, outside, connect, choose };
  }

  await t.test('in Meu Dia', async (st) => {
    const { pc, gmail, page, connect, choose } = await onPc(st);
    const rows = cardRows(page);
    const card = cardOf(page);
    await openMyDay(page);

    await st.test('nothing is asked of Google before the person connects', async () => {
      await card.getByText('leia sem sair do pore.').waitFor();
      assert.deepEqual(gmail.asked, []);
    });

    await st.test('it asks only to read, and shows what is unread without the noise', async () => {
      const asked = await connect(card);
      assert.equal(asked.scope, 'https://www.googleapis.com/auth/gmail.readonly');
      await shows(rows, ['Souza, Bia: Orçamento da festa', ...BILLS]);
      const { search, key } = gmail.asked.find((a) => a.path === 'threads/orcamento');
      assert.equal(key, `Bearer correio de ${ANA}`);
      assert.match(search.get('fields'), /filename/);
      assert.doesNotMatch(search.get('fields'), /\bdata\b/, 'what is written in them stays at Gmail until one is opened');
      assert.deepEqual(await card.locator('.day-mail').filter({ has: page.getByRole('img', { name: '1 anexo' }) }).locator('.day-mail-subject').allInnerTexts(), ['Orçamento da festa']);
    });

    await st.test('the starred are one touch away', async () => {
      await card.getByRole('button', { name: 'Com estrela' }).click();
      await shows(rows, ['Caio: Contrato assinado']);
      await card.getByRole('button', { name: 'Não lidos' }).click();
    });

    await st.test('once read at Gmail it leaves the list, and what did not change is not asked for again', async () => {
      await shows(rows, ['Souza, Bia: Orçamento da festa', ...BILLS]);
      gmail.read('orcamento');
      gmail.asked.length = 0;
      await comeBack(page);
      await shows(rows, [...BILLS, 'Banco: Fatura 5']);
      assert.deepEqual(gmail.asked.map((a) => a.path), ['threads', 'threads/fatura5']);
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
      assert.ok(fields.some((value) => value.endsWith('#all/fatura1')), fields.join(' | '));
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      // The next one goes to the same calendar.
      await openMyDay(page);
      await card.locator('.day-mail-open', { hasText: 'Fatura 2' }).click({ button: 'right' });
      await choose('Criar tarefa para hoje');
      await today.locator('.day-row', { hasText: 'Fatura 2' }).waitFor();
      assert.equal(new Set(await today.locator('.day-row', { hasText: 'Fatura' }).evaluateAll((all) => all.map((row) => row.dataset.opens))).size, 1);
    });

    await st.test('and a page', async () => {
      await card.getByRole('button', { name: 'Criar a partir de Fatura 3' }).click();
      await choose('Criar página');
      await page.locator('.title-input').first().waitFor();
      assert.equal(await page.locator('.title-input').first().inputValue(), 'Fatura 3');
      assert.equal(await page.getByRole('link', { name: 'Abrir no Gmail' }).first().getAttribute('href'),
        `https://mail.google.com/mail/?authuser=${encodeURIComponent(ANA)}#all/fatura3`);
    });

    await st.test('without internet, the last list stays and it says why it is not new', async () => {
      gmail.offline = true;
      await openMyDay(page);
      await card.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Atualizar agora');
      await card.getByText('Sem internet para falar com o Google.').waitFor();
      await shows(rows, [...BILLS, 'Banco: Fatura 5']);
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
      assert.equal((await connect(card)).login_hint, ANA);
      await shows(rows, [...BILLS, 'Banco: Fatura 5']);
    });

    await st.test('one opens in the screen of the e-mails, and the rest is there', async () => {
      await card.locator('.day-mail-open', { hasText: 'Fatura 4' }).click();
      await live(page, '.mail-open').getByRole('heading', { name: 'Fatura 4' }).waitFor();
      await openMyDay(page);
      await card.getByRole('button', { name: 'Ver todos' }).click();
      await live(page, '.mail-reader').getByText('Escolha um e-mail para ler.').waitFor();
      await openMyDay(page);
    });

    await st.test('disconnecting takes them away, and leaves the Drive alone', async () => {
      gmail.offline = true;
      await card.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Atualizar agora');
      await card.getByRole('alert').waitFor();
      await card.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Desconectar o Gmail');
      await card.getByRole('button', { name: 'Conectar o Gmail' }).waitFor();
      assert.deepEqual(await rows(), []);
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
  });

  await t.test('the screen of the e-mails', async (st) => {
    const { gmail, context, page, outside, connect, choose } = await onPc(st);
    const rows = screenRows(page);
    const screen = live(page, '.mail-screen');
    const reader = live(page, '.mail-reader');
    const box = (name) => screen.getByRole('navigation', { name: 'Caixas e tags' }).getByRole('button', { name, exact: true });
    const filter = (name) => screen.getByRole('group', { name: 'Filtros' }).getByRole('button', { name });
    const search = screen.getByRole('searchbox');
    const open = (subject) => live(page, '.mail-row').filter({ hasText: subject }).click();
    const inbox = ['Orçamento da festa', ...[1, 2, 3, 4, 5, 6].map((n) => `Fatura ${n}`), 'Notícias da semana'];

    await st.test('it is in the bar of the app, and says what it does before it connects', async () => {
      await page.locator('.app-rail-btn[data-opens="screen:mail"]').click();
      const off = live(page, '.mail-off');
      await off.getByText('O pore. só lê: não envia, não apaga e não marca nada como lido.').waitFor();
      assert.deepEqual(gmail.asked, []);
      await connect(off);
      await shows(rows, inbox);
    });

    await st.test('a line tells of the whole conversation', async () => {
      const row = live(page, '.mail-row').first();
      assert.match(await row.innerText(), /^Não lido\.\s+eu, Souza\s+3\s+(?:\d\d:\d\d|ontem)\s+Orçamento da festa\s/);
      assert.deepEqual(await row.locator('.mail-tag').allInnerTexts(), ['Casa']);
      assert.equal(await row.locator('.mail-tag-dot').evaluate((dot) => getComputedStyle(dot).backgroundColor), 'rgb(22, 167, 101)');
    });

    await st.test('it says what files came with each one, and shows them without opening it', async () => {
      const files = screen.getByRole('list', { name: 'Anexos de Orçamento da festa' });
      assert.deepEqual(await files.getByRole('button').allInnerTexts(), ['proposta final.pdf'], 'the map is in the text');
      assert.equal(await screen.getByRole('list', { name: /^Anexos de/ }).count(), 1);
      await files.getByRole('button', { name: 'Ver proposta final.pdf' }).click();
      const viewer = page.getByRole('dialog', { name: 'proposta final.pdf' });
      await viewer.locator('canvas').first().waitFor();
      assert.equal(await reader.getByText('Escolha um e-mail para ler.').isVisible(), true);
      await page.keyboard.press('Escape');
      await viewer.waitFor({ state: 'detached' });
    });

    await st.test('the boxes and the tags are the ones of Gmail', async () => {
      assert.deepEqual(await screen.locator('.mail-box').allInnerTexts(),
        ['Entrada', 'Com estrela', 'Enviados', 'Promoções', 'Social', 'Todos', 'Casa', 'Freelas']);
      await box('Freelas').click();
      await shows(rows, ['Fatura 2', 'Contrato assinado']);
      assert.equal(await box('Freelas').getAttribute('aria-current'), 'true');
      await box('Promoções').click();
      await shows(rows, ['Só hoje: 50% off']);
      await box('Enviados').click();
      await shows(rows, ['Orçamento da festa']);
      await box('Com estrela').click();
      await shows(rows, ['Contrato assinado']);
    });

    await st.test('the filters and the search work together, and go away together', async () => {
      await box('Entrada').click();
      await filter('Não lidos').click();
      await shows(rows, inbox.slice(0, 6));
      await filter('Com anexo').click();
      await shows(rows, ['Orçamento da festa']);
      await filter('Com anexo').click();
      await search.fill('fatura 3');
      await shows(rows, ['Fatura 3']);
      await search.fill('contrato');
      await screen.getByText('Nenhum e-mail com esses filtros.').waitFor();
      await filter('Não lidos').click();
      await screen.getByRole('button', { name: 'Buscar em todos' }).click();
      await shows(rows, ['Contrato assinado']);
      assert.equal(await search.inputValue(), 'contrato');
      await search.fill('nada disso');
      await screen.getByRole('button', { name: 'Limpar os filtros' }).click();
      await shows(async () => (await rows()).length, 20);
      assert.equal(await search.inputValue(), '');
      // Another box comes whole.
      await filter('Não lidos').click();
      await box('Entrada').click();
      await shows(rows, inbox);
      assert.equal(await filter('Não lidos').getAttribute('aria-pressed'), 'false');
    });

    await st.test('the older ones come when asked for, and stay after looking again', async () => {
      await box('Todos').click();
      await screen.getByRole('button', { name: 'Mostrar mais' }).waitFor();
      assert.equal((await rows()).length, 20);
      await screen.getByRole('button', { name: 'Mostrar mais' }).click();
      await shows(async () => (await rows()).length, 40);
      await screen.getByRole('button', { name: 'Mostrar mais' }).click();
      await shows(async () => (await rows()).length, Object.keys(gmail.threads).length);
      assert.equal(await screen.locator('.mail-more').count(), 0);
      const all = await rows();
      assert.equal(new Set(all).size, all.length);
      gmail.arrive('novo', letter('Davi <davi@exemplo.com>', 'Acabou de chegar', ['INBOX', 'UNREAD'], 0));
      await screen.getByRole('button', { name: 'Atualizar os e-mails' }).click();
      await shows(async () => (await rows()).slice(0, 2), ['Acabou de chegar', 'Orçamento da festa']);
      assert.equal((await rows()).length, all.length);
      delete gmail.threads.novo;
      await box('Entrada').click();
    });

    await st.test('a conversation opens in its newest, with what it repeats folded away', async () => {
      await open('Orçamento da festa');
      await reader.getByRole('heading', { name: 'Orçamento da festa' }).waitFor();
      const letters = reader.locator('.letter');
      await shows(() => letters.locator('.letter-head').evaluateAll((all) => all.map((one) => one.getAttribute('aria-expanded'))), ['false', 'false', 'true']);
      assert.match(await letters.last().locator('.letter-head').innerText(), /Souza, Bia\s*bia@exemplo\.com[\s\S]*para ana@exemplo\.com/);
      const paper = letters.last().frameLocator('iframe');
      await paper.getByText('Consigo, Ana!').waitFor();
      assert.equal(await paper.getByText('Consegue até sábado?').isVisible(), false);
      const height = () => letters.last().locator('iframe').evaluate((frame) => frame.clientHeight);
      const before = await height();
      await paper.locator('summary').click();
      await paper.getByText('Consegue até sábado?').waitFor();
      await shows(async () => (await height()) > before, true, 'the frame grows with it');
      await letters.nth(1).locator('.letter-head').click();
      await letters.nth(1).getByText('Consegue até sábado?').waitFor();
      assert.equal(await live(page, '.mail-row').first().getAttribute('aria-current'), 'true');
    });

    await st.test('its own pictures are in the text, and its files can be kept', async () => {
      const last = reader.locator('.letter').last();
      await shows(() => last.frameLocator('iframe').getByRole('img', { name: 'Mapa' }).evaluate((img) => img.naturalWidth), 1);
      const files = last.getByRole('list', { name: 'Anexos' });
      assert.deepEqual(await files.getByRole('listitem').allInnerTexts(), ['proposta final.pdf\n582 B']);
      const [download] = await Promise.all([page.waitForEvent('download'), files.getByRole('button', { name: 'Baixar proposta final.pdf' }).click()]);
      assert.equal(download.suggestedFilename(), 'proposta final.pdf');
      const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
      assert.equal(hash(await readFile(await download.path())), hash(INVOICE));
      assert.equal(gmail.asked.filter(({ path }) => path.endsWith('proposta%20final.pdf') || path.endsWith('proposta final.pdf')).length, 1, 'it was already here');
    });

    await st.test('a file opens here, one after the other, and what a stranger wrote in it fetches nothing', async () => {
      await box('Freelas').click();
      await screen.getByRole('button', { name: 'Ver mais 1' }).waitFor();
      await open('Contrato assinado');
      outside.length = 0;
      await reader.getByRole('button', { name: /^Ver contrato\.pdf/ }).click();
      await page.getByRole('dialog', { name: 'contrato.pdf' }).locator('canvas').first().waitFor();
      await page.getByRole('button', { name: 'Próximo' }).click();
      const photo = page.getByRole('dialog', { name: 'foto.png' });
      await shows(() => photo.getByRole('img', { name: 'foto.png' }).evaluate((img) => img.naturalWidth).catch(() => 0), 1);
      const [download] = await Promise.all([page.waitForEvent('download'), photo.getByRole('button', { name: 'Baixar foto.png' }).click()]);
      assert.deepEqual(await readFile(await download.path()), PIXEL);
      await page.getByRole('button', { name: 'Próximo' }).click();
      const notes = page.getByRole('dialog', { name: 'leia-me.md' });
      await notes.getByText('Leia isto').waitFor();
      await page.waitForTimeout(400);
      assert.deepEqual(outside, []);
      await page.keyboard.press('Escape');
      await notes.waitFor({ state: 'detached' });
      await reader.getByRole('heading', { name: 'Contrato assinado' }).waitFor();
      await box('Entrada').click();
    });

    await st.test('the pictures from outside are there, and nothing else is fetched, the spy least of all', async () => {
      await box('Promoções').click();
      await open('Só hoje');
      await shows(() => reader.frameLocator('iframe').getByRole('img', { name: 'A foto' }).evaluate((img) => img.naturalWidth).catch(() => 0), 1);
      await shows(async () => [...new Set(outside)].sort(), PICTURES);
      assert.equal(await reader.getByText('As imagens de fora').count(), 0);
    });

    await st.test('for who does not want them, what a stranger wrote runs nothing and fetches nothing', async () => {
      await screen.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Sempre mostrar imagens');
      const paper = reader.frameLocator('iframe');
      await paper.getByRole('heading', { name: 'Só hoje' }).waitFor();
      await reader.getByText('As imagens de fora estão bloqueadas').waitFor();
      outside.length = 0;
      await paper.locator('#mau').click();
      await paper.getByRole('button', { name: 'Entrar' }).click();
      await paper.locator('#parte').click();
      await page.waitForTimeout(600);
      assert.equal(await page.evaluate(() => window.mau), undefined);
      assert.deepEqual(outside, []);
      assert.equal(await paper.locator('script, iframe, form, input, svg, link, meta[http-equiv="refresh"], base').count(), 0);
      assert.equal(await paper.getByText(SECRET).isVisible(), true, 'the rest of it is there');
      assert.equal(await reader.locator('iframe').evaluate((el) => el.contentDocument.URL), 'about:srcdoc#fim', 'its own link went out of it');
    });

    await st.test('it is as tall as what it says, and no taller', async () => {
      const frame = reader.locator('iframe');
      const size = () => frame.evaluate((el) => [el.clientHeight, Math.ceil(el.contentDocument.body.getBoundingClientRect().bottom)]);
      const [tall, content] = await size();
      assert.ok(tall >= content && tall - content < 40, `${tall} for ${content}`);
      await page.waitForTimeout(500);
      assert.deepEqual(await size(), [tall, content], 'it keeps growing');
    });

    await st.test('in the dark it keeps its white paper, whole, and one without colours takes the ones of the app', async () => {
      const lookOf = () => reader.locator('iframe').last().evaluate((el) => {
        const { body, documentElement: root } = el.contentDocument;
        const light = (color) => Math.max(...color.match(/[\d.]+/g).slice(0, 3).map(Number)) > 150;
        return {
          cut: Math.max(0, Math.ceil(root.getBoundingClientRect().height) - el.clientHeight),
          paper: getComputedStyle(root).backgroundColor,
          lightInk: light(getComputedStyle(body).color),
        };
      });
      await page.getByRole('button', { name: 'Modo escuro' }).click();
      await shows(lookOf, { cut: 0, paper: 'rgb(255, 255, 255)', lightInk: false });
      await box('Entrada').click();
      await open('Orçamento da festa');
      await reader.frameLocator('iframe').getByText('Consigo, Ana!').waitFor();
      await shows(lookOf, { cut: 0, paper: 'rgba(0, 0, 0, 0)', lightInk: true });
      await page.getByRole('button', { name: 'Modo claro' }).click();
      await shows(lookOf, { cut: 0, paper: 'rgba(0, 0, 0, 0)', lightInk: false });
      await box('Promoções').click();
      await open('Só hoje');
    });

    await st.test('a link says where it goes, and opens outside of the app', async () => {
      const link = reader.frameLocator('iframe').locator('#bom');
      assert.equal(await link.getAttribute('title'), `${OUT}/oferta?a=1&b=2`);
      const [there] = await Promise.all([context.waitForEvent('page'), link.click()]);
      await there.waitForURL(`${OUT}/oferta?a=1&b=2`);
      assert.equal(await there.evaluate(() => window.opener), null);
      await there.close();
      assert.match(page.url(), /127\.0\.0\.1/);
    });

    await st.test('blocked, they come when the person says so, but never the spy', async () => {
      outside.length = 0;
      await reader.getByRole('button', { name: 'Mostrar imagens' }).click();
      await shows(() => reader.frameLocator('iframe').getByRole('img', { name: 'A foto' }).evaluate((img) => img.naturalWidth).catch(() => 0), 1);
      await shows(async () => [...new Set(outside)].sort(), PICTURES);
      assert.equal(await reader.getByText('As imagens de fora').count(), 0);
      // The next one asks again, unless the person always wants them.
      await box('Entrada').click();
      await box('Promoções').click();
      await open('Só hoje');
      await reader.getByText('As imagens de fora estão bloqueadas').waitFor();
      await screen.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Sempre mostrar imagens');
      await reader.getByText('As imagens de fora').waitFor({ state: 'detached' });
      await screen.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Sempre mostrar imagens');
    });

    await st.test('a plain one has links too, and the keyboard goes through the list', async () => {
      await box('Entrada').click();
      await shows(rows, inbox);
      await live(page, '.mail-row').nth(1).focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await reader.getByRole('heading', { name: 'Fatura 2' }).waitFor();
      assert.equal(await reader.getByRole('link', { name: 'https://banco.exemplo/fatura/2' }).getAttribute('href'), 'https://banco.exemplo/fatura/2');
      assert.deepEqual(await reader.locator('.mail-tag').allInnerTexts(), ['Freelas']);
    });

    await st.test('in lines, the list takes all the room and the one that opens takes its place', async () => {
      const see = (name) => screen.getByRole('group', { name: 'Forma de ver' }).getByRole('button', { name });
      await box('Entrada').click();
      await see('Compacta').click();
      const row = live(page, '.mail-row').filter({ hasText: 'Orçamento da festa' });
      await shows(async () => (await live(page, '.mail-row').evaluateAll((all) => all.every((one) => one.offsetWidth > 900 && one.offsetHeight < 50))), true);
      assert.equal(await reader.isVisible(), false);
      assert.equal(await row.getByRole('img', { name: '1 anexo' }).count(), 1);
      await row.click();
      await reader.getByRole('heading', { name: 'Orçamento da festa' }).waitFor();
      assert.equal(await row.isVisible(), false);
      assert.equal(await box('Entrada').isVisible(), true);
      await reader.getByRole('button', { name: 'Voltar para a lista' }).click();
      await shows(() => row.evaluate((el) => el === document.activeElement), true);
    });

    await st.test('only the files, drawn small, each with the e-mail it came in', async () => {
      const see = (name) => screen.getByRole('group', { name: 'Forma de ver' }).getByRole('button', { name });
      await see('Só os anexos').click();
      const names = () => live(page, '.mail-tile-name').allInnerTexts();
      await shows(names, ['proposta final.pdf']);
      await box('Todos').click();
      await shows(names, ['proposta final.pdf', 'contrato.pdf', 'foto.png', 'leia-me.md']);
      assert.ok(gmail.asked.filter(({ path }) => path === 'threads').at(-1).search.get('q').includes('has:attachment'));
      await shows(() => live(page, '.file-tile-look').evaluateAll((all) => all.map((one) => one.dataset.look)), ['page', 'page', 'picture', 'words']);
      await screen.getByRole('button', { name: /^Ver foto\.png/ }).click();
      await page.getByRole('dialog', { name: 'foto.png' }).getByText('3 de 4').waitFor();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await screen.getByRole('button', { name: 'Abrir o e-mail Contrato assinado, de Caio' }).first().click();
      await reader.getByRole('heading', { name: 'Contrato assinado' }).waitFor();
      await reader.getByRole('button', { name: 'Voltar para a lista' }).click();
      await box('Social').click();
      await screen.getByText('Nenhum anexo por aqui.').waitFor();
      // It is as it was left, and the filter of the files was never the person's.
      await page.reload();
      await page.locator('.title-input').first().waitFor();
      await page.locator('.app-rail-btn[data-opens="screen:mail"]').click();
      await shows(names, ['proposta final.pdf']);
      await see('Completa').click();
      await shows(rows, inbox);
      await open('Fatura 2');
    });

    await st.test('one opens at Gmail, in the right account', async () => {
      const [there] = await Promise.all([context.waitForEvent('page'), reader.getByRole('link', { name: 'Abrir no Gmail' }).click()]);
      assert.equal(there.url(), `https://mail.google.com/mail/?authuser=${encodeURIComponent(ANA)}#all/fatura2`);
      await there.close();
    });

    await st.test('coming back to the screen is coming back to the one that was open', async () => {
      await openMyDay(page);
      await page.locator('.app-rail-btn[data-opens="screen:mail"]').click();
      await reader.getByRole('heading', { name: 'Fatura 2' }).waitFor();
      await reader.getByText('Sua fatura 2 chegou.').waitFor();
    });

    await st.test('it becomes a task, and a page', async () => {
      await reader.getByRole('button', { name: 'Criar tarefa' }).click();
      await page.getByText('Tarefa criada para hoje.').waitFor();
      await reader.getByRole('button', { name: 'Criar página' }).click();
      await page.locator('.title-input').first().waitFor();
      assert.equal(await page.locator('.title-input').first().inputValue(), 'Fatura 2');
      await page.locator('.app-rail-btn[data-opens="screen:mail"]').click();
    });

    await st.test('when one cannot be opened it says why, and tries again', async () => {
      await shows(rows, inbox);
      gmail.offline = true;
      await open('Fatura 5');
      await reader.getByText('Sem internet para falar com o Google.').waitFor();
      gmail.offline = false;
      await reader.getByRole('button', { name: 'Tentar de novo' }).click();
      await reader.getByText('Sua fatura 5 chegou.').waitFor();
    });

    await st.test('Gmail is only asked, never told, and nothing of it is written in the device', async () => {
      assert.deepEqual([...new Set(gmail.asked.map((a) => a.method))], ['GET']);
      await page.waitForTimeout(1500);
      const all = await written(page);
      for (const words of ['Contrato assinado', 'banco@exemplo.com', 'Consigo, ', 'pitangueira', 'Freelas']) {
        const at = all.indexOf(words);
        assert.equal(at, -1, `${words}: ${all.slice(Math.max(0, at - 200), at + 60)}`);
      }
    });

    await st.test('with less room the boxes go over the list, and nothing goes off the side', async () => {
      await page.setViewportSize({ width: 1024, height: 768 });
      const sideways = () => screen.evaluate((el) => el.scrollWidth - el.clientWidth);
      await shows(sideways, 0);
      assert.ok(await reader.isVisible());
      await page.setViewportSize({ width: 1440, height: 900 });
    });

    await st.test('disconnecting empties it', async () => {
      await screen.getByRole('button', { name: 'Opções dos e-mails' }).click();
      await choose('Desconectar o Gmail');
      await live(page, '.mail-off').getByRole('button', { name: 'Conectar o Gmail' }).waitFor();
      assert.equal(await live(page, '.mail-row').count(), 0);
    });
  });

  await t.test('on the phone', async (st) => {
    const { devices } = await import('playwright-core');
    const { defaultBrowserType: _defaultBrowserType, ...pixel } = devices['Pixel 7'];
    const context = await browser.newContext(pixel);
    st.after(() => context.close());
    const gmail = mailbox();
    await context.route('https://gmail.googleapis.com/**', gmail.answer);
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
    watch(page);
    await page.goto(url);
    await page.locator('.title-input').first().waitFor();
    await openMyDay(page);
    const card = cardOf(page);

    /** Everything that is touched is as big as a finger, and nothing goes off the side. */
    const fits = async (place, least) => {
      const all = () => place.locator('a, button, summary').evaluateAll((all) => all.filter((el) => el.checkVisibility()).map((el) => {
        const { width, height } = el.getBoundingClientRect();
        return { name: el.getAttribute('aria-label') ?? el.textContent, width: Math.round(width), height: Math.round(height) };
      }));
      const targets = await all();
      assert.ok(targets.length >= least, `${targets.length} things to touch`);
      // The one just touched is still coming back to its size.
      await shows(async () => (await all()).filter(({ width, height }) => width < 44 || height < 44), []);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 0, `the screen scrolls sideways by ${wide}`);
    };

    await st.test('one button, and the e-mails are there', async () => {
      await card.getByRole('button', { name: 'Conectar o Gmail' }).tap();
      await shows(cardRows(page), ['Souza, Bia: Orçamento da festa', ...BILLS]);
      assert.deepEqual(asked[0], { method: 'connect', service: 'mail', chooseAccount: false });
      await fits(card, 11);
    });

    await st.test('one becomes a task', async () => {
      await card.getByRole('button', { name: 'Criar a partir de Orçamento da festa' }).tap();
      await page.getByRole('menuitem', { name: 'Criar tarefa para hoje' }).tap();
      await page.locator('.day-row', { hasText: 'Orçamento da festa' }).waitFor();
    });

    await st.test('the list takes the whole screen, and the one that opens takes its place', async () => {
      await card.getByRole('button', { name: 'Ver todos' }).tap();
      const column = live(page, '.mail-column');
      const reader = live(page, '.mail-reader');
      await column.waitFor();
      assert.equal(await reader.isVisible(), false);
      await live(page, '.mail-box').filter({ hasText: 'Entrada' }).tap();
      await live(page, '.mail-row').filter({ hasText: 'Notícias da semana' }).waitFor();
      await fits(live(page, '.mail-screen'), 15);
      for (const [name, least] of [['Só os anexos', 12], ['Compacta', 15], ['Completa', 15]]) {
        await live(page, '.mail-views').getByRole('button', { name }).tap();
        await live(page, name === 'Só os anexos' ? '.mail-tile' : '.mail-row').first().waitFor();
        await fits(live(page, '.mail-screen'), least);
      }
      await live(page, '.mail-row').filter({ hasText: 'Notícias da semana' }).tap();
      await reader.getByRole('heading', { name: 'Notícias da semana' }).waitFor();
      assert.equal(await column.isVisible(), false);
      await fits(reader, 4);
      const words = await reader.locator('.mail-action span').evaluateAll((all) => all.filter((one) => one.checkVisibility()).map((one) => [one.textContent, one.offsetHeight]));
      assert.deepEqual(words.filter(([, height]) => height > 24), [], 'the actions break in two lines');
    });

    await st.test('one made for a wide screen fits in it', async () => {
      const frame = live(page, '.mail-reader').locator('iframe');
      await frame.contentFrame().getByText('À direita').waitFor();
      await shows(() => frame.evaluate((el) => {
        const { documentElement: root } = el.contentDocument;
        return root.scrollWidth - root.clientWidth;
      }), 0);
    });

    await st.test('back goes to the list, where it was, by the arrow or by the phone itself', async () => {
      await live(page, '.mail-reader').getByRole('button', { name: 'Voltar para a lista' }).tap();
      await live(page, '.mail-column').waitFor();
      await live(page, '.mail-row').filter({ hasText: 'Notícias da semana' }).tap();
      await live(page, '.mail-column').waitFor({ state: 'hidden' });
      await page.evaluate(() => window.dispatchEvent(new Event('pore:android-back')));
      await live(page, '.mail-column').waitFor();
      await shows(() => page.evaluate(() => document.activeElement?.querySelector('.mail-row-subject')?.textContent), 'Notícias da semana');
    });
  });

  assert.deepEqual(errors, []);
});
