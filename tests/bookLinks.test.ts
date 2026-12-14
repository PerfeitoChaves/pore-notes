import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildClozeLine,
  listReadingNow,
  passageToMarkdown,
  readingNoteIntro,
  wikiLinkTo,
} from '../src/lib/bookLinks.ts';
import { extractInlineFlashcardsFromNote } from '../src/lib/studySystem.ts';
import { createDefaultBookData } from '../src/lib/bookData.ts';
import type { Note } from '../src/types/note.ts';

describe('links back to the book', () => {
  it('makes safe wiki links', () => {
    assert.equal(wikiLinkTo('O Mapa do Vento'), '[[O Mapa do Vento]]');
    assert.equal(wikiLinkTo('A [b] c'), '[[A b c]]');
    assert.equal(wikiLinkTo('   '), '');
    assert.equal(readingNoteIntro('Livro', 'Ana'), 'Notas de leitura de [[Livro]] — Ana.');
  });

  it('writes a passage as a quote with its source and note', () => {
    const md = passageToMarkdown(
      { quote: 'Primeira linha.\n\nSegunda   linha.', note: 'Minha ideia.', chapter: 'Cap. 2', favorite: true },
      'O Livro',
    );
    assert.equal(
      md,
      '> Primeira linha.\n> Segunda linha. ⭐\n>\n> — _Cap. 2_ · [[O Livro]]\n\nMinha ideia.',
    );
    assert.equal(passageToMarkdown({ quote: '  ', note: '', chapter: '', favorite: false }, 'X'), '');
  });
});

describe('cloze cards from a passage', () => {
  const text = 'Primeira frase aqui. O vento sopra do norte no inverno. Última frase.\nOutro parágrafo.';
  const at = (word: string) => [text.indexOf(word), text.indexOf(word) + word.length] as const;

  it('hides the selection inside its sentence', () => {
    const [s, e] = at('norte');
    assert.equal(buildClozeLine(text, s, e), 'O vento sopra do ||norte|| no inverno.');
  });

  it('works at the start and end of a paragraph', () => {
    const [s, e] = at('Primeira');
    assert.equal(buildClozeLine(text, s, e), '||Primeira|| frase aqui.');
    const [s2, e2] = at('parágrafo');
    assert.equal(buildClozeLine(text, s2, e2), 'Outro ||parágrafo||.');
  });

  it('refuses selections that cannot make a card', () => {
    assert.equal(buildClozeLine(text, 5, 5), null);
    assert.equal(buildClozeLine(text, text.indexOf('Última'), text.indexOf('Outro') + 3), null);
    const long = `Início ${'palavra '.repeat(20)}fim.`;
    assert.equal(buildClozeLine(long, 7, long.length - 4), null, 'answers longer than 120 chars');
  });

  it('keeps pipes from breaking the card and is read by the study system', () => {
    const t = 'A taxa | real é alta.';
    const line = buildClozeLine(t, t.indexOf('real'), t.indexOf('real') + 4);
    assert.equal(line, 'A taxa ¦ ||real|| é alta.');
    const note = { id: 'n1', title: 'Fichamento', content: `${line}\n_— [[Livro]]_`, folderId: null } as Note;
    const cards = extractInlineFlashcardsFromNote(note, {});
    assert.equal(cards.length, 1);
    assert.equal(cards[0].front, 'A taxa ¦ **[ … ]** é alta.');
  });
});

describe('reading now', () => {
  const book = (patch: Record<string, unknown>) =>
    JSON.stringify({ ...createDefaultBookData(), src: 'media:x', spineWeights: [100, 100], ...patch });

  it('lists started, unfinished books, most recent first', () => {
    const list = listReadingNow([
      { id: 'a', title: 'A', content: book({ location: { spineIndex: 0, fraction: 0.5 }, stats: { ...createDefaultBookData().stats, lastReadAt: 10 } }) },
      { id: 'b', title: 'B', content: book({ location: { spineIndex: 1, fraction: 0 }, stats: { ...createDefaultBookData().stats, lastReadAt: 20 } }) },
      { id: 'c', title: 'Not started', content: book({}) },
      { id: 'd', title: 'Done', content: book({ stats: { ...createDefaultBookData().stats, lastReadAt: 30, finishedAt: 30 } }) },
      { id: 'e', title: 'Empty', content: '' },
    ]);
    assert.deepEqual(list.map((b) => b.noteId), ['b', 'a']);
    assert.equal(list[0].progress, 0.5);
    assert.equal(list[1].progress, 0.25);
  });
});
