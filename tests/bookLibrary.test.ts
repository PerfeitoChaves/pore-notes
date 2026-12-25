import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultBookData } from '../src/lib/bookData.ts';
import {
  countBookStatuses,
  deterministicCoverPalette,
  filterBooks,
  getBookSummaryFromNote,
  listWorkspaceBooks,
  sortBooks,
} from '../src/lib/bookLibrary.ts';
import type { Note } from '../src/types/note.ts';

function makeBookNote(
  id: string,
  title: string,
  bookPatch: Partial<ReturnType<typeof createDefaultBookData>>,
  notePatch: Partial<Note> = {},
): Note {
  const data = { ...createDefaultBookData(), title, ...bookPatch };
  return {
    id,
    title,
    content: JSON.stringify(data),
    pageType: 'book',
    pinned: false,
    parentId: null,
    createdAt: 1000,
    updatedAt: 2000,
    ...notePatch,
  };
}

describe('bookLibrary', () => {
  const unlocked = new Set<string>(['b-reading', 'b-unread', 'b-finished', 'b-no-file', 'b-unlocked']);
  const notes: Note[] = [
    makeBookNote(
      'b-reading',
      'Dom Casmurro',
      {
        src: 'media:epub1',
        coverSrc: 'media:cov1',
        fileName: 'dom.epub',
        author: 'Machado de Assis',
        publishedYear: '1899',
        isbn: '9788535910663',
        description: 'Clássico sobre Bentinho e Capitu.',
        spineWeights: [100, 100],
        location: { spineIndex: 1, fraction: 0 },
        stats: { ...createDefaultBookData().stats, lastReadAt: 5000, totalSeconds: 300 },
        marks: [
          {
            id: 'm1',
            spineIndex: 0,
            start: 0,
            end: 5,
            quote: 'olhos de ressaca',
            note: 'metáfora central',
            chapter: 'Cap. XXXII',
            color: 'amarelo',
            style: 'highlight',
            favorite: true,
            createdAt: 100,
            updatedAt: 100,
          },
        ],
      },
      { createdAt: 100, updatedAt: 5000 },
    ),
    makeBookNote(
      'b-unread',
      'A Hora da Estrela',
      {
        src: 'media:epub2',
        author: 'Clarice Lispector',
        spineWeights: [100, 100],
      },
      { createdAt: 400, updatedAt: 400 },
    ),
    makeBookNote(
      'b-finished',
      'Grande Sertão: Veredas',
      {
        src: 'media:epub3',
        author: 'Guimarães Rosa',
        spineWeights: [100, 100],
        location: { spineIndex: 1, fraction: 1 },
        stats: { ...createDefaultBookData().stats, finishedAt: 4500, lastReadAt: 4500 },
      },
      { createdAt: 200, updatedAt: 4500 },
    ),
    makeBookNote(
      'b-no-file',
      'Vidas Secas',
      {
        author: 'Graciliano Ramos',
        coverSrc: 'https://covers.openlibrary.org/b/id/123-L.jpg',
      },
      { createdAt: 300, updatedAt: 300 },
    ),
    makeBookNote('b-trashed', 'Trashed Book', { src: 'media:x' }, { trashedAt: 900 }),
    makeBookNote('b-archived', 'Archived Book', { src: 'media:y' }, { archived: true }),
    makeBookNote(
      'b-locked',
      'Secret Book',
      { src: 'media:z' },
      { lock: { v: 'fallback', salt: 's', iv: 'i', ciphertext: 'c' } },
    ),
    {
      id: 'n-regular',
      title: 'Regular Note',
      content: 'Not a book',
      pageType: 'note',
      pinned: false,
      parentId: null,
      createdAt: 100,
      updatedAt: 100,
    },
  ];

  it('lists only active unlocked book pages and classifies reading status', () => {
    const books = listWorkspaceBooks(notes, unlocked);
    assert.deepEqual(
      books.map((b) => [b.noteId, b.status]),
      [
        ['b-reading', 'reading'],
        ['b-unread', 'unread'],
        ['b-finished', 'finished'],
        ['b-no-file', 'no-file'],
      ],
    );
    assert.deepEqual(countBookStatuses(books), {
      all: 4,
      reading: 1,
      unread: 1,
      finished: 1,
      'no-file': 1,
    });
  });

  it('filters locally by status, title, author, ISBN, synopsis, and annotations (accent-insensitive)', () => {
    const books = listWorkspaceBooks(notes, unlocked);
    assert.equal(filterBooks(books, '', 'reading').length, 1);
    assert.equal(filterBooks(books, '', 'no-file')[0].noteId, 'b-no-file');
    assert.equal(filterBooks(books, 'machado')[0].noteId, 'b-reading');
    assert.equal(filterBooks(books, 'metafora central')[0].noteId, 'b-reading');
    assert.equal(filterBooks(books, '9788535910663')[0].noteId, 'b-reading');
    assert.equal(filterBooks(books, 'capitu')[0].noteId, 'b-reading');
    assert.equal(filterBooks(books, 'guimaraes', 'finished')[0].noteId, 'b-finished');
    assert.equal(filterBooks(books, 'guimaraes', 'reading').length, 0);
  });

  it('sorts books cleanly across all 5 sort modes', () => {
    const books = listWorkspaceBooks(notes, unlocked);
    assert.deepEqual(
      sortBooks(books, 'recent').map((b) => b.noteId),
      ['b-reading', 'b-finished', 'b-unread', 'b-no-file'],
    );
    assert.deepEqual(
      sortBooks(books, 'title').map((b) => b.noteId),
      ['b-unread', 'b-reading', 'b-finished', 'b-no-file'],
    );
    assert.deepEqual(
      sortBooks(books, 'author').map((b) => b.noteId),
      ['b-unread', 'b-no-file', 'b-finished', 'b-reading'],
    );
    assert.deepEqual(
      sortBooks(books, 'progress').map((b) => b.noteId),
      ['b-finished', 'b-reading', 'b-unread', 'b-no-file'],
    );
    assert.deepEqual(
      sortBooks(books, 'added').map((b) => b.noteId),
      ['b-unread', 'b-no-file', 'b-finished', 'b-reading'],
    );
  });

  it('builds book summaries and deterministic cloth palettes safely', () => {
    assert.equal(getBookSummaryFromNote(notes[6], unlocked), null); // locked note hidden
    assert.equal(getBookSummaryFromNote(notes[7], unlocked), null); // regular note ignored
    const sum = getBookSummaryFromNote(notes[0], unlocked);
    assert.deepEqual(sum, {
      noteId: 'b-reading',
      coverSrc: 'media:cov1',
      title: 'Dom Casmurro',
      author: 'Machado de Assis',
      progress: 0.5,
      hasFile: true,
      finished: false,
    });

    const p1 = deterministicCoverPalette('Dom Casmurro');
    const p2 = deterministicCoverPalette('Dom Casmurro');
    assert.deepEqual(p1, p2);
    assert.ok(p1.bg.startsWith('#') && p1.ink.startsWith('#'));
  });

  it('lists PDF books with accurate format and page-based progress', () => {
    const pdfNote = makeBookNote('b-pdf', 'Redes e Segurança', {
      format: 'pdf',
      pageCount: 201,
      src: 'media:pdf-net',
      fileName: 'redes.pdf',
      author: 'CERT.br',
      location: { spineIndex: 100, fraction: 0 },
      stats: { ...createDefaultBookData().stats, lastReadAt: 9000 },
    });
    const list = listWorkspaceBooks([pdfNote], new Set(['b-pdf']));
    assert.equal(list.length, 1);
    assert.equal(list[0].format, 'pdf');
    assert.equal(list[0].status, 'reading');
    assert.equal(list[0].progress, 0.5);
  });
});
