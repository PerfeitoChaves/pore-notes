process.env.TZ = 'America/Sao_Paulo';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { conversations, mailOf, mailUrl, mailWhen, pageFromMail } from '../src/lib/mailList.ts';

const message = (headers: Record<string, string>, more = {}) => ({
  id: 'm1',
  threadId: 't1',
  internalDate: '1798801200000',
  payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) },
  ...more,
});

describe('the list of e-mails', () => {
  it('says who wrote by name, or by address when there is none', () => {
    const from = (value: string) => mailOf(message({ From: value })).from;
    assert.equal(from('Bia Souza <bia@exemplo.com>'), 'Bia Souza');
    assert.equal(from('"Souza, Bia" <bia@exemplo.com>'), 'Souza, Bia');
    assert.equal(from('"Bia \\"Bi\\" Souza" <bia@exemplo.com>'), 'Bia "Bi" Souza');
    assert.equal(from('<bia@exemplo.com>'), 'bia@exemplo.com');
    assert.equal(from('bia@exemplo.com'), 'bia@exemplo.com');
  });

  it('reads the headers however their names are written', () => {
    assert.deepEqual(mailOf(message({ FROM: 'Bia <b@exemplo.com>', subject: 'Orçamento\n  da festa' })), {
      id: 'm1', thread: 't1', from: 'Bia', subject: 'Orçamento da festa', at: 1798801200000,
    });
    assert.equal(mailOf(message({ From: 'b@exemplo.com', Subject: '  ' })).subject, '(sem assunto)');
    assert.equal(mailOf(message({})).from, 'Remetente desconhecido');
  });

  it('shows each conversation once, by its newest e-mail, without what is left out', () => {
    const ids = [['a', '1'], ['b', '2'], ['c', '1'], ['d', '3'], ['e', '4']].map(([id, threadId]) => ({ id, threadId }));
    assert.deepEqual(conversations(ids, new Set(['b']), 12).map((m) => m.id), ['a', 'd', 'e']);
    assert.deepEqual(conversations(ids, new Set(), 2).map((m) => m.id), ['a', 'b']);
  });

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
    const mail = { id: 'm1', thread: 't1', from: 'Bia [clique](https://mau.exemplo) <b>', subject: 'Festa', at: new Date(2027, 0, 12, 9, 5).getTime() };
    assert.equal(
      pageFromMail(mail, 'https://mail.google.com/mail/#all/t1'),
      'E-mail de Bia clique(https://mau.exemplo) b, 12/01/2027.\n\n[Abrir no Gmail](https://mail.google.com/mail/#all/t1)\n\n',
    );
  });
});
