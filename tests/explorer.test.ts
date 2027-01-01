import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ROOT,
  beforeMove,
  buildExplorer,
  countPlaces,
  folderOfPlace,
  hasMoves,
  itemKey,
  movePlan,
  parseItemKey,
  placeKey,
  planSize,
  walkPages,
  type ItemRef,
  type PlaceRef,
} from '../src/lib/explorer.ts';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../src/types/note.ts';

const folder = (id: string, name: string, parentId: string | null = null): WorkspaceFolder => ({
  id, name, parentId, createdAt: 1,
});
const category = (id: string, name: string, folderId: string | null = null, createdAt = 1): WorkspaceCategory => ({
  id, name, folderId, createdAt,
});
const page = (id: string, over: Partial<Note> = {}): Note => ({
  id, title: id, content: '', pinned: false, parentId: null, createdAt: 1, updatedAt: 1, ...over,
});

const inFolder = (id: string): PlaceRef => ({ kind: 'folder', id });
const inCategory = (id: string): PlaceRef => ({ kind: 'category', id });
const note = (id: string): ItemRef => ({ kind: 'note', id });

/** Trabalho › (Clientes, Servidores*), Casa, Ideias*; the ones with a star are categories. */
const folders = [folder('tr', 'Trabalho'), folder('cl', 'Clientes', 'tr'), folder('ca', 'Casa')];
const categories = [category('sv', 'Servidores', 'tr', 2), category('id', 'Ideias'), category('re', 'Reuniões', 'tr', 1)];
const notes = [
  page('plano', { folderId: 'tr' }),
  page('proxmox', { folderId: 'tr', categoryId: 'sv' }),
  page('rede', { folderId: 'tr', categoryId: 'sv', parentId: 'proxmox' }),
  page('vlan', { folderId: 'tr', categoryId: 'sv', parentId: 'rede' }),
  page('padaria', { folderId: 'cl' }),
  page('treino', { categoryId: 'id' }),
  page('solta'),
];
const model = buildExplorer(folders, categories, notes);
const noFiles = new Map<string, string | null>();
const ids = (list: readonly Note[] | undefined) => (list ?? []).map((n) => n.id);

describe('where each page is shown', () => {
  it('puts a page in its category, in its folder, or loose', () => {
    assert.deepEqual(ids(model.pagesIn.get(placeKey(inFolder('tr')))), ['plano']);
    assert.deepEqual(ids(model.pagesIn.get(placeKey(inCategory('sv')))), ['proxmox']);
    assert.deepEqual(ids(model.pagesIn.get(placeKey(inCategory('id')))), ['treino']);
    assert.deepEqual(ids(model.pagesIn.get(placeKey(ROOT))), ['solta']);
  });

  it('keeps a page of a page under it, and knows the place of both', () => {
    assert.deepEqual(ids(model.subpages.get('proxmox')), ['rede']);
    assert.deepEqual(model.pagePlace.get('vlan'), inCategory('sv'));
    assert.deepEqual(
      walkPages(model.pagesIn.get(placeKey(inCategory('sv'))) ?? [], model.subpages, (list) => list).map((row) => [row.note.id, row.depth]),
      [['proxmox', 0], ['rede', 1], ['vlan', 2]],
    );
  });

  it('believes the folder of the category over the one written on the page', () => {
    const stale = buildExplorer(folders, categories, [page('a', { folderId: 'ca', categoryId: 'sv' })]);
    assert.deepEqual(stale.pagePlace.get('a'), inCategory('sv'));
    assert.equal(folderOfPlace(stale, inCategory('sv')), 'tr');
  });

  it('shows what points at something that is gone as loose', () => {
    const lost = buildExplorer(
      [folder('a', 'A', 'gone')],
      [category('c', 'C', 'gone')],
      [page('x', { folderId: 'gone' }), page('y', { categoryId: 'gone', folderId: 'a' }), page('z', { parentId: 'gone' })],
    );
    assert.deepEqual(ids(lost.pagesIn.get(placeKey(ROOT))), ['x', 'z']);
    assert.deepEqual(ids(lost.pagesIn.get(placeKey(inFolder('a')))), ['y']);
    assert.deepEqual(lost.places.map((p) => p.name), ['A', 'C', 'Sem pasta']);
  });

  it('never hides a page, even when two are inside each other', () => {
    const loop = buildExplorer(
      [folder('a', 'A', 'b'), folder('b', 'B', 'a')],
      [],
      [page('x', { parentId: 'y' }), page('y', { parentId: 'x' }), page('w', { parentId: 'w' }), page('in', { folderId: 'a' })],
    );
    const shown = loop.places.flatMap((p) => walkPages(loop.pagesIn.get(p.key) ?? [], loop.subpages, (list) => list)).map((row) => row.note.id);
    assert.deepEqual(shown.sort(), ['in', 'w', 'x', 'y']);
  });

  it('lists the places in the order of the sidebar, with the way to each', () => {
    assert.deepEqual(model.places.map((p) => [p.path.join(' › '), p.depth]), [
      ['Casa', 0],
      ['Trabalho', 0],
      ['Trabalho › Clientes', 1],
      ['Trabalho › Reuniões', 1],
      ['Trabalho › Servidores', 1],
      ['Ideias', 0],
      ['Sem pasta', 0],
    ]);
  });

  it('counts everything inside a folder, also what is in its folders and categories', () => {
    const counts = countPlaces(model, new Map([['cl', 2], [null, 1]]));
    assert.equal(counts.get(placeKey(inFolder('tr'))), 7);
    assert.equal(counts.get(placeKey(inCategory('sv'))), 3);
    assert.equal(counts.get(placeKey(inFolder('ca'))), 0);
    assert.equal(counts.get(placeKey(ROOT)), 2);
  });
});

describe('what may go where', () => {
  const files = new Map<string, string | null>([['foto', 'ca'], ['pdf', null]]);

  it('moves a page to a category, and not to where it already is', () => {
    assert.deepEqual(movePlan(model, noFiles, [note('plano')], inCategory('sv')).notes, ['plano']);
    assert.equal(hasMoves(movePlan(model, noFiles, [note('plano')], inFolder('tr'))), false);
    assert.equal(hasMoves(movePlan(model, noFiles, [note('proxmox')], inFolder('tr'))), true, 'out of the category, into its folder');
  });

  it('takes a page out from under another one when it is put in the place of both', () => {
    assert.deepEqual(movePlan(model, noFiles, [note('rede')], inCategory('sv')).notes, ['rede']);
  });

  it('lets what is inside something picked go along with it', () => {
    const plan = movePlan(model, files, [note('vlan'), note('proxmox'), note('solta')], inFolder('ca'));
    assert.deepEqual(plan.notes, ['proxmox', 'solta']);
    const whole = movePlan(model, files, [{ kind: 'folder', id: 'tr' }, note('padaria'), { kind: 'category', id: 'sv' }, note('vlan')], inFolder('ca'));
    assert.deepEqual([whole.folders, whole.categories, whole.notes], [['tr'], [], []]);
  });

  it('does not put a folder into itself nor into what is inside it', () => {
    const into = (target: PlaceRef) => movePlan(model, noFiles, [{ kind: 'folder', id: 'tr' }], target);
    for (const target of [inFolder('tr'), inFolder('cl'), inCategory('sv')]) {
      assert.equal(hasMoves(into(target)), false);
      assert.equal(into(target).refused, 1);
    }
    assert.deepEqual(into(inFolder('ca')).folders, ['tr']);
    assert.deepEqual([hasMoves(into(ROOT)), into(ROOT).refused], [false, 0], 'it is already there');
  });

  it('keeps only pages in a category, and says how many did not go', () => {
    const plan = movePlan(model, files, [note('solta'), { kind: 'file', id: 'foto' }, { kind: 'category', id: 'id' }], inCategory('sv'));
    assert.deepEqual([plan.notes, plan.files, plan.categories, plan.refused], [['solta'], [], [], 2]);
    assert.equal(planSize(plan), 1);
  });

  it('moves files and categories between folders', () => {
    const plan = movePlan(model, files, [{ kind: 'file', id: 'foto' }, { kind: 'file', id: 'pdf' }, { kind: 'category', id: 'sv' }], ROOT);
    assert.deepEqual([plan.files, plan.categories], [['foto'], ['sv']]);
  });

  it('ignores what does not exist any more', () => {
    const plan = movePlan(model, files, [note('gone'), { kind: 'file', id: 'gone' }, { kind: 'folder', id: 'gone' }], inFolder('ca'));
    assert.deepEqual([hasMoves(plan), plan.refused], [false, 0]);
    assert.equal(hasMoves(movePlan(model, files, [note('solta')], inFolder('gone'))), false);
  });
});

describe('undoing a move', () => {
  it('remembers where each thing was, with the pages that go along', () => {
    const plan = movePlan(model, new Map([['foto', 'ca']]), [note('proxmox'), { kind: 'folder', id: 'cl' }, { kind: 'file', id: 'foto' }], ROOT);
    const before = beforeMove(plan, { folders, categories, notes, fileFolders: {} });
    assert.deepEqual(before.notes, [
      { id: 'proxmox', parentId: null, folderId: 'tr', categoryId: 'sv' },
      { id: 'rede', parentId: 'proxmox', folderId: 'tr', categoryId: 'sv' },
      { id: 'vlan', parentId: 'rede', folderId: 'tr', categoryId: 'sv' },
    ]);
    assert.deepEqual(before.folders, [{ id: 'cl', parentId: 'tr' }]);
    assert.deepEqual(before.files, [{ id: 'foto', folder: null }], 'it followed its page: no folder was ever chosen for it');
  });
});

describe('keys of what is picked', () => {
  it('go and come back whole', () => {
    assert.deepEqual(parseItemKey(itemKey({ kind: 'note', id: 'a:b' })), { kind: 'note', id: 'a:b' });
    assert.equal(parseItemKey('nothing'), null);
    assert.equal(parseItemKey('page:x'), null);
  });
});
