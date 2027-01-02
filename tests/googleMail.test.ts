process.env.TZ = 'America/Sao_Paulo';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bytesOf, foldQuotes, gmailQuery, INBOX, isInText, letterOf, lettersOf, mailOf, mailUrl, mailWhen, pageFromMail, textOf, type GmailMessage } from '../src/lib/mailList.ts';

const AT = 1798801200000;
const ANA = 'ana@exemplo.com';
const coded = (text: string, charset: BufferEncoding = 'utf8') => Buffer.from(text, charset).toString('base64url');
const headers = (all: Record<string, string>) => Object.entries(all).map(([name, value]) => ({ name, value }));
const message = (all: Record<string, string>, labelIds: string[] = [], id = 'm1'): GmailMessage =>
  ({ id, labelIds, internalDate: String(AT), payload: { headers: headers(all) } });
const talk = (...messages: GmailMessage[]) => ({ id: 't1', snippet: '', messages });

describe('the list of e-mails', () => {
  it('says who wrote by name, or by address when there is none', () => {
    const from = (value: string) => mailOf(talk(message({ From: value })))!.from;
    assert.equal(from('Bia Souza <bia@exemplo.com>'), 'Bia Souza');
    assert.equal(from('"Souza, Bia" <bia@exemplo.com>'), 'Souza, Bia');
    assert.equal(from('"Bia \\"Bi\\" Souza" <bia@exemplo.com>'), 'Bia "Bi" Souza');
    assert.equal(from('<bia@exemplo.com>'), 'bia@exemplo.com');
    assert.equal(from('bia@exemplo.com'), 'bia@exemplo.com');
  });

  it('reads the headers however their names are written', () => {
    const mail = mailOf(talk(message({ FROM: 'Bia <b@exemplo.com>', subject: 'Orçamento\n  da festa' })))!;
    assert.deepEqual([mail.thread, mail.from, mail.who, mail.subject, mail.at], ['t1', 'Bia', 'Bia', 'Orçamento da festa', AT]);
    assert.equal(mailOf(talk(message({ From: 'b@exemplo.com', Subject: '  ' })))!.subject, '(sem assunto)');
    assert.equal(mailOf(talk(message({})))!.from, 'Remetente desconhecido');
  });

  it('is one line for a whole conversation, with all that are in it', () => {
    const mail = mailOf(talk(
      message({ From: 'Bia Souza <bia@exemplo.com>', Subject: 'Festa' }, ['INBOX'], 'a'),
      message({ From: 'Ana <ANA@exemplo.com>', Subject: 'Re: Festa' }, ['SENT', 'Label_1'], 'b'),
      message({ From: 'Bia Souza <bia@exemplo.com>', Subject: 'Re: Festa' }, ['INBOX', 'UNREAD', 'STARRED'], 'c'),
    ), ANA)!;
    assert.deepEqual([mail.from, mail.who, mail.subject, mail.count, mail.unread, mail.starred], ['Bia Souza', 'eu, Bia', 'Festa', 3, true, true]);
    assert.deepEqual(mail.labels.sort(), ['INBOX', 'Label_1', 'SENT', 'STARRED', 'UNREAD']);
  });

  it('keeps the first and the last of many', () => {
    const many = ['Bia', 'Caio', 'Davi', 'Eva'].map((name) => message({ From: `${name} <${name}@exemplo.com>` }));
    assert.equal(mailOf(talk(...many))!.who, 'Bia … Davi, Eva');
  });

  it('says to whom, when only the person wrote', () => {
    const sent = message({ From: `Ana <${ANA}>`, To: '"Souza, Bia" <bia@exemplo.com>, caio@exemplo.com' });
    assert.equal(mailOf(talk(sent), ANA)!.who, 'Para: Souza, Bia, caio@exemplo.com');
    assert.equal(mailOf(talk(message({ From: ANA })), ANA)!.who, 'Para: ninguém');
  });

  it('leaves out what is a draft or in the bin', () => {
    const kept = message({ From: 'bia@exemplo.com' }, ['INBOX']);
    const mail = mailOf(talk(kept, message({ From: ANA }, ['DRAFT']), message({ From: 'x@exemplo.com' }, ['TRASH'])), ANA)!;
    assert.deepEqual([mail.who, mail.count], ['bia@exemplo.com', 1]);
    assert.equal(mailOf(talk(message({}, ['DRAFT']))), null);
    assert.equal(mailOf({ id: 't1' }), null);
  });

  it('tells of the files of the whole conversation, without the pictures of the text', () => {
    const file = (filename: string, mimeType: string, all: Record<string, string> = {}) =>
      ({ filename, mimeType, headers: headers(all), body: { attachmentId: `anexo ${filename}`, size: 10 } });
    const withFiles = (id: string, labelIds: string[], ...parts: ReturnType<typeof file>[]): GmailMessage =>
      // The words are left at Gmail: only how long they are comes.
      ({ id, labelIds, payload: { mimeType: 'multipart/mixed', headers: headers({ From: 'bia@exemplo.com' }), parts: [{ mimeType: 'text/html', body: { size: 90 } }, ...parts] } });
    const mail = mailOf(talk(
      withFiles('a', [], file('antigo.pdf', 'application/pdf')),
      withFiles('b', [], file('logo.png', 'image/png', { 'Content-ID': '<logo>', 'Content-Disposition': 'inline; filename="logo.png"' }),
        file('foto.png', 'image/png', { 'Content-ID': '<foto>', 'Content-Disposition': 'attachment; filename="foto.png"' })),
      withFiles('c', ['DRAFT'], file('rascunho.pdf', 'application/pdf')),
    ))!;
    assert.deepEqual(mail.files.map(({ key, message, id, name }) => [key, message, id, name]), [
      ['b/1', 'b', 'anexo foto.png', 'foto.png'], ['a/0', 'a', 'anexo antigo.pdf', 'antigo.pdf'],
    ]);
    assert.deepEqual(mailOf(talk(message({})))!.files, []);
  });

  it('turns the first words into plain text', () => {
    const snippet = 'Oi Ana, d&#39;água &amp; luz &lt;ok&gt;\u200c\u034f  &#x1F389;&#0;';
    assert.equal(mailOf({ ...talk(message({})), snippet })!.snippet, "Oi Ana, d'água & luz <ok> 🎉");
  });
});

describe('what the list asks Gmail for', () => {
  const asked = (over: Partial<typeof INBOX>) => gmailQuery({ ...INBOX, ...over });
  it('is the inbox without the noise', () => {
    assert.deepEqual(asked({}), [['labelIds', 'INBOX'], ['q', '-category:promotions -category:social']]);
  });
  it('is a tag by its id, or a box by its own', () => {
    assert.deepEqual(asked({ box: 'Label_7' }), [['labelIds', 'Label_7']]);
    assert.deepEqual(asked({ box: 'starred' }), [['labelIds', 'STARRED']]);
  });
  it('joins the filters and the search', () => {
    assert.deepEqual(asked({ box: 'sent', unread: true, files: true, search: ' nota fiscal ' }),
      [['labelIds', 'SENT'], ['q', 'is:unread has:attachment nota fiscal']]);
    assert.deepEqual(asked({ box: 'all', search: 'from:bia OR from:caio' }), [['q', '-in:drafts (from:bia OR from:caio)']]);
  });
});

describe('what an e-mail says', () => {
  const html = { mimeType: 'text/html', body: { data: coded('<p>Olá, <b>Ana</b></p>') } };
  const plain = { mimeType: 'text/plain', body: { data: coded('Olá, Ana') } };
  const file = (filename: string, id: string, more = {}) => ({ mimeType: 'application/pdf', filename, body: { attachmentId: id, size: 2048 }, ...more });

  it('is shown in its best way, once', () => {
    const both = letterOf({ id: 'm', payload: { mimeType: 'multipart/alternative', headers: headers({ From: 'Bia <bia@exemplo.com>', To: ANA, Cc: 'Caio <c@exemplo.com>' }), parts: [plain, html] }, labelIds: ['UNREAD'] });
    assert.deepEqual(both.texts, [{ html: true, text: '<p>Olá, <b>Ana</b></p>' }]);
    assert.deepEqual([both.from, both.to, both.unread], [{ name: 'Bia', address: 'bia@exemplo.com' }, `${ANA}, Caio`, true]);
    assert.deepEqual(letterOf({ id: 'm', payload: plain }).texts, [{ html: false, text: 'Olá, Ana' }]);
  });

  it('brings its files, and sets apart the pictures of the text', () => {
    const picture = { mimeType: 'image/png', filename: 'logo.png', headers: headers({ 'Content-ID': '<logo@1>' }), body: { attachmentId: 'a2', size: 10 } };
    const loose = { ...picture, filename: 'foto.png', headers: headers({ 'Content-ID': '<outra>' }), body: { attachmentId: 'a3', size: 10 } };
    const letter = letterOf({ id: 'm', payload: { mimeType: 'multipart/mixed', parts: [
      { mimeType: 'multipart/related', parts: [{ mimeType: 'multipart/alternative', parts: [plain, { ...html, body: { data: coded('<img src="cid:logo@1">') } }] }, picture, loose] },
      file('nota.pdf', 'a1'),
    ] } });
    assert.deepEqual(letter.files.map((f) => [f.id, f.name, f.size, isInText(letter, f)]), [
      ['a2', 'logo.png', 10, true], ['a3', 'foto.png', 10, false], ['a1', 'nota.pdf', 2048, false],
    ]);
    assert.equal(letter.texts.length, 1);
  });

  it('gives a file a name that can be saved and does not lie', () => {
    const named = (name: string) => letterOf({ id: 'm', payload: { mimeType: 'multipart/mixed', parts: [file(name, 'a')] } }).files[0].name;
    assert.equal(named('../../nota.pdf'), '.._.._nota.pdf');
    assert.equal(named('foto\u202Egpj.exe'), 'fotogpj.exe');
    assert.equal(named('\u202E'), 'arquivo');
  });

  it('says which text was too long to come along', () => {
    const long = { mimeType: 'text/html', headers: headers({ 'Content-Type': 'text/html; charset="iso-8859-1"' }), body: { attachmentId: 'big', size: 9e6 } };
    assert.deepEqual(letterOf({ id: 'm', payload: long }).texts, [{ html: true, text: '', later: 'big', charset: 'iso-8859-1' }]);
  });

  it('reads the accents, whatever it was written in', () => {
    assert.equal(textOf(coded('ação 🎉')), 'ação 🎉');
    assert.equal(textOf(coded('ação 🎉'), 'iso-8859-1'), 'ação 🎉');
    assert.equal(textOf(coded('ação', 'latin1'), 'iso-8859-1'), 'ação');
    assert.equal(textOf(coded('ação', 'latin1'), 'inventado'), 'ação');
    assert.deepEqual([...bytesOf('-_8')], [251, 255]);
  });

  it('is empty when it is, and has no draft in the conversation', () => {
    assert.deepEqual(letterOf({ id: 'm' }).texts, []);
    assert.deepEqual(lettersOf(talk(message({}, ['DRAFT'], 'a'), message({}, [], 'b'))).map((l) => l.id), ['b']);
  });

  it('folds what it only repeats, with the line that announces it', () => {
    assert.deepEqual(foldQuotes('Pode ser.\r\n\r\nEm sex., 1 de jan. de 2027 às 10:00, Bia <bia@exemplo.com>\r\nescreveu:\r\n\r\n> Sábado?\r\n>\r\n> Bia\r\n'), [
      { quoted: false, text: 'Pode ser.' },
      { quoted: true, text: 'Em sex., 1 de jan. de 2027 às 10:00, Bia <bia@exemplo.com>\nescreveu:\n\n> Sábado?\n>\n> Bia' },
    ]);
    assert.deepEqual(foldQuotes('Veja a lista:\n> um\nE aí?'), [
      { quoted: false, text: 'Veja a lista:' }, { quoted: true, text: '> um' }, { quoted: false, text: 'E aí?' },
    ]);
  });
});

describe('out of the list', () => {
  it('opens the conversation at Gmail, in the account it is of', () => {
    assert.equal(mailUrl('18f0a', 'ana+1@exemplo.com'), 'https://mail.google.com/mail/?authuser=ana%2B1%40exemplo.com#all/18f0a');
    assert.equal(mailUrl('18f0a'), 'https://mail.google.com/mail/#all/18f0a');
  });

  it('tells when it came as briefly as it can', () => {
    const now = new Date(2027, 0, 12, 15, 0);
    const when = (...at: [number, number, number, number, number]) => mailWhen(new Date(...at).getTime(), now);
    assert.equal(when(2027, 0, 12, 9, 5), '09:05');
    assert.equal(when(2027, 0, 11, 23, 59), 'ontem');
    assert.equal(when(2027, 0, 2, 8, 0), '2 de jan.');
    // In January, December needs no year. The same day of another year does.
    assert.equal(when(2026, 11, 30, 8, 0), '30 de dez.');
    assert.equal(when(2026, 0, 12, 8, 0), '12/01/2026');
    assert.equal(when(2025, 11, 30, 8, 0), '30/12/2025');
  });

  it('becomes a page that points back to it, and where the sender cannot write links', () => {
    const mail = { from: 'Bia [clique](https://mau.exemplo) <b>', at: new Date(2027, 0, 12, 9, 5).getTime() };
    assert.equal(
      pageFromMail(mail, 'https://mail.google.com/mail/#all/t1'),
      'E-mail de Bia clique(https://mau.exemplo) b, 12/01/2027.\n\n[Abrir no Gmail](https://mail.google.com/mail/#all/t1)\n\n',
    );
  });
});
