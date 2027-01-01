import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addLibraryMediaIds,
  parseMediaLibraryIds,
  parseMediaLibraryManifest,
  pruneLibraryFolderIds,
  removeLibraryMediaIds,
  serializeMediaLibraryIds,
  resolveLibraryFolder,
  restoreLibraryMediaFolders,
  setLibraryMediaFolder,
  setLibraryMediaName,
} from '../src/lib/mediaLibrary.ts';
import {
  fileBadgeOf,
  fileGroupOf,
  filterMedia,
  groupWorkspaceFiles,
  listGalleryImages,
  listWorkspaceFiles,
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

  it('keeps documents it cannot open with the documents', () => {
    assert.equal(fileGroupOf({ mime: '', name: 'antigo.doc' }), 'docs');
    assert.equal(fileGroupOf({ mime: '', name: 'slides.pptx' }), 'docs');
    assert.equal(fileGroupOf({ mime: '', name: 'app.py' }), 'docs');
    assert.equal(fileGroupOf({ mime: '', name: 'programa.exe' }), 'other');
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

describe('system media library manifest', () => {
  it('stores deduplicated media:<id> refs and supports add/remove', () => {
    const serialized = serializeMediaLibraryIds(['m1', 'm2', 'm1', '']);
    assert.ok(serialized.includes('media:m1'));
    assert.deepEqual(parseMediaLibraryIds(serialized), ['m1', 'm2']);

    const added = addLibraryMediaIds(serialized, ['m3', 'm2']);
    assert.deepEqual(parseMediaLibraryIds(added), ['m1', 'm2', 'm3']);

    const removed = removeLibraryMediaIds(added, ['m1', 'missing']);
    assert.deepEqual(parseMediaLibraryIds(removed), ['m2', 'm3']);
    assert.deepEqual(parseMediaLibraryIds(''), []);
    assert.deepEqual(parseMediaLibraryIds('{not json'), []);
  });

  it('keeps standalone library items while excluding true orphans and system-only assets', () => {
    type ExtendedItem = Item & { inSystem?: boolean };
    const items: ExtendedItem[] = [
      media({ id: 'img-lib', name: 'lib.png', mime: 'image/png', kind: 'image', createdAt: 10, referencedByNotes: [], inLibrary: true }),
      media({ id: 'img-page', name: 'page.png', mime: 'image/png', kind: 'image', createdAt: 5 }),
      media({ id: 'img-orphan', name: 'orphan.png', mime: 'image/png', kind: 'image', createdAt: 8, referencedByNotes: [] }),
      media({ id: 'img-sys', name: 'logo.png', mime: 'image/png', kind: 'image', createdAt: 9, referencedByNotes: [], inSystem: true }),
      media({ id: 'doc-lib', name: 'avulso.pdf', mime: 'application/pdf', kind: 'document', referencedByNotes: [], inLibrary: true }),
      media({ id: 'doc-orphan', name: 'solto.pdf', mime: 'application/pdf', kind: 'document', referencedByNotes: [] }),
    ];

    assert.deepEqual(listGalleryImages(items).map((i) => i.id), ['img-lib', 'img-page']);
    assert.deepEqual(listWorkspaceFiles(items).map((i) => i.id), ['doc-lib']);
    assert.deepEqual(groupWorkspaceFiles(items).flatMap((g) => g.items.map((i) => i.id)), ['doc-lib']);
    assert.deepEqual(filterMedia(items, '', '__library__').map((i) => i.id), ['img-lib', 'doc-lib']);
  });

  it('stores bare-id folder and name overrides without breaking refs or orphan checks', () => {
    let manifest = serializeMediaLibraryIds(['m1', 'm2']);
    manifest = setLibraryMediaFolder(manifest, 'm1', 'folder_a');
    manifest = setLibraryMediaFolder(manifest, 'media:m_note', 'folder_b');
    manifest = setLibraryMediaName(manifest, 'm1', 'Contrato final.pdf');
    // Bare keys must not contain `media:` prefix so extractAllMediaIdsFromText stays clean.
    assert.ok(!manifest.includes('"media:m_note"'));
    const parsed = parseMediaLibraryManifest(manifest);
    assert.deepEqual(parsed.ids, ['m1', 'm2']);
    assert.deepEqual(parsed.folders, { m1: 'folder_a', m_note: 'folder_b' });
    assert.deepEqual(parsed.names, { m1: 'Contrato final.pdf' });

    const withAdded = addLibraryMediaIds(manifest, ['m3']);
    assert.deepEqual(parseMediaLibraryManifest(withAdded).folders, { m1: 'folder_a', m_note: 'folder_b' });
    assert.deepEqual(parseMediaLibraryManifest(withAdded).names, { m1: 'Contrato final.pdf' });

    const pruned = pruneLibraryFolderIds(withAdded, ['folder_a']);
    assert.deepEqual(parseMediaLibraryManifest(pruned).folders, { m_note: 'folder_b' });

    const removed = removeLibraryMediaIds(pruned, ['m1']);
    const afterRemove = parseMediaLibraryManifest(removed);
    assert.deepEqual(afterRemove.ids, ['m2', 'm3']);
    assert.deepEqual(afterRemove.names, {});
    assert.deepEqual(afterRemove.folders, { m_note: 'folder_b' });
  });

  it('keeps a file out of every folder when the user puts it there, even if its page is in one', () => {
    const valid = new Set(['folder_a', 'folder_b']);
    const place = (text: string) => resolveLibraryFolder(parseMediaLibraryManifest(text), 'm1', valid, 'folder_a');
    const start = serializeMediaLibraryIds(['m1']);
    assert.equal(place(start), 'folder_a');
    const moved = setLibraryMediaFolder(start, 'm1', 'folder_b');
    assert.equal(place(moved), 'folder_b');
    assert.equal(place(setLibraryMediaFolder(moved, 'm1', null)), null);
    // A folder that is gone gives the file back to its page.
    assert.equal(place(setLibraryMediaFolder(start, 'm1', 'folder_gone')), 'folder_a');
  });

  it('undoes the move of a file, back to the folder chosen before or to the one of its page', () => {
    const start = serializeMediaLibraryIds(['m1', 'm2']);
    const chosen = setLibraryMediaFolder(start, 'm2', null);
    const moved = setLibraryMediaFolder(setLibraryMediaFolder(chosen, 'm1', 'folder_b'), 'm2', 'folder_b');
    const before = parseMediaLibraryManifest(chosen).folders;
    const undone = restoreLibraryMediaFolders(moved, ['m1', 'm2'].map((id) => ({ id, folder: before[id] ?? null })));
    assert.deepEqual(parseMediaLibraryManifest(undone), parseMediaLibraryManifest(chosen));
  });
});
