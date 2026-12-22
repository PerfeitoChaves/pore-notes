import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dayPageTitle, findDayPage } from '../src/lib/dayPage.ts';
import {
  documentKindOf,
  fileBadgeOf,
  fileGroupOf,
  groupWorkspaceFiles,
  listGalleryImages,
  mediaDayLabel,
  rankSearchResults,
  tileRatio,
} from '../src/lib/sidePanel.ts';

type Item = Parameters<typeof listGalleryImages>[0][number];

function media(over: Partial<Item> & Pick<Item, 'id' | 'name' | 'mime' | 'kind'>): Item {
  return {
    size: 100,
    createdAt: 0,
    encrypted: false,
    referencedByNotes: [{ id: 'n1', title: 'Página' }],
    ...over,
  };
}

describe('side panel search ranking', () => {
  it('puts title matches first, then newest edits', () => {
    const pages = [
      { title: 'Receitas', body: 'café', updatedAt: 3 },
      { title: 'Café da manhã', body: '', updatedAt: 1 },
      { title: 'Diário', body: 'café', updatedAt: 5 },
      { title: 'Cafe gelado', body: '', updatedAt: 2 },
    ];
    const ranked = rankSearchResults(pages, 'cafe', (p) => p.title).map((p) => p.title);
    assert.deepEqual(ranked, ['Cafe gelado', 'Café da manhã', 'Diário', 'Receitas']);
  });
});

describe('side panel gallery', () => {
  it('keeps only images a page uses, newest first', () => {
    const items = [
      media({ id: 'a', name: 'a.png', mime: 'image/png', kind: 'image', createdAt: 1 }),
      media({ id: 'b', name: 'b.jpg', mime: 'image/jpeg', kind: 'image', createdAt: 5 }),
      media({ id: 'c', name: 'orfa.png', mime: 'image/png', kind: 'image', referencedByNotes: [] }),
      media({ id: 'd', name: 'doc.pdf', mime: 'application/pdf', kind: 'document' }),
    ];
    assert.deepEqual(listGalleryImages(items).map((i) => i.id), ['b', 'a']);
  });
});

describe('side panel files', () => {
  it('sorts attachments into kinds', () => {
    assert.equal(fileGroupOf({ mime: 'application/epub+zip', name: 'x' }), 'books');
    assert.equal(fileGroupOf({ mime: '', name: 'Livro.EPUB' }), 'books');
    assert.equal(fileGroupOf({ mime: 'application/pdf', name: 'x' }), 'pdf');
    assert.equal(fileGroupOf({ mime: 'audio/mpeg', name: 'x' }), 'audio');
    assert.equal(fileGroupOf({ mime: 'video/mp4', name: 'x' }), 'video');
    assert.equal(fileGroupOf({ mime: 'text/csv', name: 'dados.csv' }), 'docs');
    assert.equal(fileGroupOf({ mime: '', name: 'Contrato.DOCX' }), 'docs');
    assert.equal(fileGroupOf({ mime: 'application/zip', name: 'backup.zip' }), 'other');
  });

  it('knows which documents the app can show', () => {
    assert.equal(documentKindOf({ mime: '', name: 'a.docx' }), 'docx');
    assert.equal(documentKindOf({ mime: 'text/csv', name: 'dados' }), 'excel');
    assert.equal(documentKindOf({ mime: '', name: 'Notas.TXT' }), 'md');
    assert.equal(documentKindOf({ mime: '', name: 'slides.pptx' }), null);
  });

  it('labels files by extension, or by type when there is none', () => {
    assert.equal(fileBadgeOf({ mime: 'application/pdf', name: 'artigo.pdf' }), 'PDF');
    assert.equal(fileBadgeOf({ mime: 'application/epub+zip', name: 'livro' }), 'EPUB');
  });

  it('groups in a fixed order, sorts by name and filters by name or page', () => {
    const items = [
      media({ id: '1', name: 'zeta.pdf', mime: 'application/pdf', kind: 'document', size: 10 }),
      media({ id: '2', name: 'alfa.pdf', mime: 'application/pdf', kind: 'document', size: 5 }),
      media({ id: '3', name: 'livro.epub', mime: 'application/epub+zip', kind: 'document',
        referencedByNotes: [{ id: 'b', title: 'O Mapa do Vento' }] }),
      media({ id: '4', name: 'foto.png', mime: 'image/png', kind: 'image' }),
      media({ id: '5', name: 'solto.pdf', mime: 'application/pdf', kind: 'document', referencedByNotes: [] }),
    ];
    const groups = groupWorkspaceFiles(items);
    assert.deepEqual(groups.map((g) => g.id), ['books', 'pdf']);
    assert.deepEqual(groups[1].items.map((i) => i.name), ['alfa.pdf', 'zeta.pdf']);
    assert.equal(groups[1].bytes, 15);
    assert.deepEqual(groupWorkspaceFiles(items, 'mapa').map((g) => g.id), ['books']);
    assert.deepEqual(groupWorkspaceFiles(items, 'nada aqui'), []);
  });
});

describe('full media screens', () => {
  const jan = new Date(2026, 0, 10).getTime();
  const feb = new Date(2026, 1, 3).getTime();
  const items = [
    media({ id: 'a', name: 'Beta.png', mime: 'image/png', kind: 'image', createdAt: jan, size: 50,
      referencedByNotes: [{ id: 'p1', title: 'Viagem' }] }),
    media({ id: 'b', name: 'alfa.png', mime: 'image/png', kind: 'image', createdAt: feb, size: 10,
      referencedByNotes: [{ id: 'p1', title: 'Viagem' }, { id: 'p2', title: 'Casa' }] }),
    media({ id: 'c', name: 'gama.png', mime: 'image/png', kind: 'image', createdAt: feb + 1, size: 30,
      referencedByNotes: [{ id: 'p2', title: 'Casa' }] }),
  ];

  it('sorts four ways', async () => {
    const { sortMedia } = await import('../src/lib/sidePanel.ts');
    assert.deepEqual(sortMedia(items, 'newest').map((i) => i.id), ['c', 'b', 'a']);
    assert.deepEqual(sortMedia(items, 'oldest').map((i) => i.id), ['a', 'b', 'c']);
    assert.deepEqual(sortMedia(items, 'largest').map((i) => i.id), ['a', 'c', 'b']);
    assert.deepEqual(sortMedia(items, 'name').map((i) => i.id), ['b', 'a', 'c']);
  });

  it('filters by name, by page title and by page', async () => {
    const { filterMedia } = await import('../src/lib/sidePanel.ts');
    assert.deepEqual(filterMedia(items, 'gama').map((i) => i.id), ['c']);
    assert.deepEqual(filterMedia(items, 'viagem').map((i) => i.id), ['a', 'b']);
    assert.deepEqual(filterMedia(items, '', 'p2').map((i) => i.id), ['b', 'c']);
  });

  it('lists pages by how many files they use', async () => {
    const { pagesUsingMedia } = await import('../src/lib/sidePanel.ts');
    assert.deepEqual(pagesUsingMedia(items), [
      { id: 'p2', title: 'Casa', count: 2 },
      { id: 'p1', title: 'Viagem', count: 2 },
    ]);
  });

  it('groups sorted items by month in the given order', async () => {
    const { groupByMonth, sortMedia } = await import('../src/lib/sidePanel.ts');
    const groups = groupByMonth(sortMedia(items, 'newest'));
    assert.deepEqual(groups.map((g) => [g.label, g.items.length]), [
      ['Fevereiro de 2026', 2],
      ['Janeiro de 2026', 1],
    ]);

    const invalidGroups = groupByMonth([
      media({ id: 'bad', name: 'x.png', mime: 'image/png', kind: 'image', createdAt: Number.NaN }),
    ]);
    assert.deepEqual(invalidGroups.map((g) => [g.key, g.label]), [['unknown', 'Data desconhecida']]);

    const badSizeGroups = groupWorkspaceFiles([
      media({ id: 'f1', name: 'a.pdf', mime: 'application/pdf', kind: 'document', size: -50 }),
    ]);
    assert.equal(badSizeGroups[0]?.bytes, 0);
  });
});

describe('gallery tiles and dates', () => {
  it('keeps the shape of a picture, within reason', () => {
    assert.equal(tileRatio({ width: 1600, height: 1200 }), 1.333);
    assert.equal(tileRatio({ width: 6000, height: 1000 }), 2.4);
    assert.equal(tileRatio({ width: 500, height: 4000 }), 0.56);
    assert.equal(tileRatio(undefined), 1);
    assert.equal(tileRatio({ width: 0, height: 10 }), 1);
  });

  it('says today, yesterday, or the day', () => {
    const now = new Date(2026, 11, 22, 0, 30).getTime();
    assert.equal(mediaDayLabel(new Date(2026, 11, 22, 0, 5).getTime(), now), 'Hoje');
    assert.equal(mediaDayLabel(new Date(2026, 11, 21, 23, 55).getTime(), now), 'Ontem');
    assert.equal(mediaDayLabel(new Date(2026, 11, 20, 12).getTime(), now), '20 de dez.');
    assert.match(mediaDayLabel(new Date(2025, 0, 3, 12).getTime(), now), /^3 de jan\. de 2025$/);
    assert.equal(mediaDayLabel(0, now), 'Sem data');
  });
});

describe('the page that receives added files', () => {
  const title = dayPageTitle('images', new Date(2026, 11, 22, 12).getTime());
  const page = (over: object) => ({ id: 'p', title, content: '', ...over }) as Parameters<typeof findDayPage>[0][number];

  it('is one a day, and is reused', () => {
    assert.equal(title, 'Imagens de 22 de dezembro de 2026');
    assert.equal(findDayPage([page({ id: 'x', title: 'Outra' }), page({ id: 'y' })], title)?.id, 'y');
  });

  it('is never a protected page or another kind of page', () => {
    assert.equal(findDayPage([page({ lock: {} }), page({ lockedEdit: true }), page({ pageType: 'kanban' })], title), undefined);
  });
});
