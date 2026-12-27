import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { strToU8, unzipSync, zipSync } from 'fflate';
import {
  buildProjectZipBytes,
  collectProjectMediaIds,
  extractProjectSubtree,
  inspectProjectBytes,
  parseProjectJson,
  planProjectImport,
  resolveRelativeDateToken,
  slugifyProjectFilename,
  type PoreProjectPayload,
} from '../src/lib/projectArchive.ts';
import {
  extractInlineFlashcardsFromNote,
  parseFlashcardsData,
} from '../src/lib/studySystem.ts';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../src/types/note.ts';

function makeMinimalProject(overrides: Partial<PoreProjectPayload> = {}): PoreProjectPayload {
  const now = 1_700_000_000_000;
  return {
    app: 'pore.',
    kind: 'project',
    version: 1,
    exportedAt: now,
    rootFolderId: 'f_root',
    firstNoteId: 'n_home',
    folders: [
      {
        id: 'f_root',
        name: 'Projeto Teste',
        icon: ':icon:rocket:',
        parentId: null,
        collapsed: false,
        archived: false,
        createdAt: now,
      },
      {
        id: 'f_sub',
        name: 'Subpasta',
        parentId: 'f_root',
        collapsed: false,
        archived: false,
        createdAt: now + 1,
      },
    ],
    categories: [
      { id: 'c_1', name: 'Guia', folderId: 'f_root', collapsed: false, createdAt: now + 1 },
      { id: 'c_2', name: 'Prática', folderId: 'f_root', collapsed: false, createdAt: now + 2 },
    ],
    notes: [
      {
        id: 'n_home',
        title: 'Início',
        content: 'Veja a subpágina:\n\n[[subpage:n_child]]\n\n![img1](media:med_1) ![img10](media:med_10)',
        pageType: 'note',
        pinned: true,
        parentId: null,
        folderId: 'f_root',
        categoryId: 'c_1',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'n_child',
        title: 'Subpágina',
        content: 'Conteúdo filho.',
        pageType: 'note',
        pinned: false,
        parentId: 'n_home',
        folderId: 'f_root',
        categoryId: 'c_1',
        createdAt: now - 1000,
        updatedAt: now - 1000,
      },
      {
        id: 'n_db',
        title: 'Base',
        content: JSON.stringify({
          columns: [{ id: 'col_t', name: 'Item', type: 'title', summary: 'none' }],
          rows: [{ id: 'r1', createdAt: now, linkedNoteId: 'n_child', cells: { col_t: 'Link' } }],
        }),
        pageType: 'database',
        pinned: false,
        parentId: null,
        folderId: 'f_sub',
        categoryId: null,
        createdAt: now - 2000,
        updatedAt: now - 2000,
      },
      {
        id: 'n_agenda',
        title: 'Agenda',
        content: JSON.stringify({
          events: [
            { id: 'e1', date: '{{today+0}}', startTime: '19:00', title: 'Hoje', tag: 'Foco', done: false },
            { id: 'e2', date: '{{today+7}}', startTime: '19:00', title: 'Semana', tag: 'Foco', done: false },
            { id: 'e3', date: '2026-06-15', startTime: '10:00', title: 'Fixa', tag: 'Foco', done: false },
          ],
        }),
        pageType: 'agenda',
        pinned: false,
        parentId: null,
        folderId: 'f_root',
        categoryId: 'c_2',
        createdAt: now - 3000,
        updatedAt: now - 3000,
      },
      {
        id: 'n_kanban',
        title: 'Kanban',
        content: JSON.stringify({
          columns: [
            {
              id: 'doing',
              title: 'Fazendo',
              cards: [
                { id: 'k1', title: 'Card 1', priority: 'high', dueDate: '{{today+3}}' },
                { id: 'k2', title: 'Card 2', priority: 'low', dueDate: '2026-07-01' },
              ],
            },
          ],
        }),
        pageType: 'kanban',
        pinned: false,
        parentId: null,
        folderId: 'f_root',
        categoryId: 'c_2',
        createdAt: now - 4000,
        updatedAt: now - 4000,
      },
    ],
    ...overrides,
  };
}

describe('project archive parsing and validation', () => {
  it('parses a valid project JSON and rejects backups or malformed payloads', () => {
    const valid = makeMinimalProject();
    const parsed = parseProjectJson(JSON.stringify(valid));
    assert.ok(parsed);
    assert.equal(parsed.folders.length, 2);
    assert.equal(parsed.categories.length, 2);
    assert.equal(parsed.notes.length, 5);
    assert.equal(parsed.rootFolderId, 'f_root');

    // Full workspace backup must NOT parse as a project.
    assert.equal(
      parseProjectJson(JSON.stringify({ app: 'pore.', version: 1, notes: [], structure: { folders: [], categories: [] } })),
      null,
    );
    // Duplicate IDs rejected.
    const dupFolder = makeMinimalProject({
      folders: [valid.folders[0], { ...valid.folders[0] }],
    });
    assert.equal(parseProjectJson(JSON.stringify(dupFolder)), null);
    // Malformed lock payload rejected.
    const badLock = makeMinimalProject({
      notes: [{ ...valid.notes[0], lock: { v: 'bad' } as unknown as Note['lock'] }],
    });
    assert.equal(parseProjectJson(JSON.stringify(badLock)), null);
    assert.equal(parseProjectJson('{not json'), null);
  });

  it('keeps what a page with a PIN says it uses, unless a part of the list is damaged', () => {
    const [page] = makeMinimalProject().notes;
    const after = (media: unknown) => {
      const lock = { v: 'aes-gcm', salt: 's', iv: 'i', ciphertext: 'c', media } as Note['lock'];
      return parseProjectJson(JSON.stringify(makeMinimalProject({ notes: [{ ...page, lock }] })))?.notes[0].lock;
    };
    assert.deepEqual(after(['media_1', 'media_2'])?.media, ['media_1', 'media_2']);
    assert.deepEqual(after([])?.media, []);
    // What the list lacks would look unused, and be erased.
    assert.ok(!('media' in after(['media_1', 2])!));
  });

  it('breaks parent cycles safely in folders and notes', () => {
    const base = makeMinimalProject({
      folders: [
        { id: 'f_root', name: 'Raiz', parentId: null, createdAt: 1 },
        { id: 'f_a', name: 'A', parentId: 'f_b', createdAt: 2 },
        { id: 'f_b', name: 'B', parentId: 'f_a', createdAt: 3 },
      ],
      notes: [
        {
          id: 'n1',
          title: 'N1',
          content: 'a',
          pinned: false,
          parentId: 'n2',
          folderId: 'f_root',
          categoryId: null,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'n2',
          title: 'N2',
          content: 'b',
          pinned: false,
          parentId: 'n1',
          folderId: 'f_root',
          categoryId: null,
          createdAt: 2,
          updatedAt: 2,
        },
      ],
    });
    const parsed = parseProjectJson(JSON.stringify(base));
    assert.ok(parsed);
    assert.equal(parsed.folders.find((f) => f.id === 'f_root')?.parentId, null);
    assert.equal(parsed.folders.find((f) => f.id === 'f_a')?.parentId, 'f_root');
    assert.equal(parsed.notes.find((n) => n.id === 'n1')?.parentId, null);
  });

  it('resolves relative date tokens and slugifies filenames', () => {
    const fixedNow = new Date(2026, 11, 24, 12, 0, 0).getTime();
    assert.equal(resolveRelativeDateToken('{{today}}', fixedNow), '2026-12-24');
    assert.equal(resolveRelativeDateToken('{{today+0}}', fixedNow), '2026-12-24');
    assert.equal(resolveRelativeDateToken('{{today+7}}', fixedNow), '2026-12-31');
    assert.equal(resolveRelativeDateToken('{{today-1}}', fixedNow), '2026-12-23');
    assert.equal(resolveRelativeDateToken('2026-05-01', fixedNow), '2026-05-01');
    assert.equal(slugifyProjectFilename('Cibersegurança do Zero!'), 'ciberseguranca-do-zero');
  });
});

describe('project ZIP archive integrity and media remapping', () => {
  it('packs, verifies SHA-256 checksums, sanitizes SVGs, and remaps media without prefix collisions', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const svgBytes = strToU8('<svg><script>alert(1)</script><circle r="5"/></svg>');
    const payload = makeMinimalProject({
      mediaManifest: [
        { id: 'med_1', name: 'foto.png', mime: 'image/png', size: pngBytes.length, createdAt: 100, ownerNoteId: 'n_home' },
        { id: 'med_10', name: 'diagrama.svg', mime: 'image/svg+xml', size: svgBytes.length, createdAt: 101, ownerNoteId: 'n_home' },
      ],
    });

    const zipBytes = await buildProjectZipBytes(payload, { med_1: pngBytes, med_10: svgBytes });
    let svgSanitized = false;
    const parsed = await inspectProjectBytes(zipBytes, {
      sanitizeSvg: async (blob) => {
        svgSanitized = true;
        const text = (await blob.text()).split('<script>alert(1)</script>').join('');
        return new Blob([text], { type: 'image/svg+xml' });
      },
    });
    assert.ok(parsed);
    assert.equal(svgSanitized, true);
    assert.equal(parsed.mediaRecords.length, 2);
    const cleanedSvg = await parsed.mediaRecords[1].blob!.text();
    assert.ok(!cleanedSvg.includes('<script>'));

    // Tampering with any entry inside the ZIP fails checksum verification.
    const rawEntries = unzipSync(zipBytes);
    rawEntries['media/med_1.bin'] = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const tamperedZip = zipSync(rawEntries, { level: 0 });
    assert.equal(await inspectProjectBytes(tamperedZip), null);

    // Import remaps med_1 and med_10 distinctly (no med_1 prefix collision inside med_10!).
    const fixedNow = new Date(2026, 11, 24, 12, 0, 0).getTime();
    const plan = planProjectImport(parsed, [], { now: fixedNow });
    const home = plan.notes.find((n) => n.title === 'Início')!;
    const child = plan.notes.find((n) => n.title === 'Subpágina')!;
    const db = plan.notes.find((n) => n.title === 'Base')!;
    const agenda = plan.notes.find((n) => n.title === 'Agenda')!;
    const kanban = plan.notes.find((n) => n.title === 'Kanban')!;

    assert.notEqual(home.id, 'n_home');
    assert.notEqual(child.id, 'n_child');
    assert.equal(child.parentId, home.id);
    assert.ok(home.content.includes(`[[subpage:${child.id}]]`));
    assert.ok(!home.content.includes('[[subpage:n_child]]'));

    const newMed1 = plan.mediaRecords.find((m) => m.name === 'foto.png')!;
    const newMed10 = plan.mediaRecords.find((m) => m.name === 'diagrama.svg')!;
    assert.notEqual(newMed1.id, 'med_1');
    assert.notEqual(newMed10.id, 'med_10');
    assert.equal(newMed1.ownerNoteId, home.id);
    assert.ok(home.content.includes(`media:${newMed1.id}`));
    assert.ok(home.content.includes(`media:${newMed10.id}`));
    assert.ok(!home.content.includes('media:med_1'));

    // Database row linkedNoteId is remapped to the new child note ID.
    const parsedDb = JSON.parse(db.content) as { rows: Array<{ linkedNoteId?: string }> };
    assert.equal(parsedDb.rows[0].linkedNoteId, child.id);

    // Relative dates resolved on Agenda and Kanban while fixed ISO dates remain intact.
    const parsedAgenda = JSON.parse(agenda.content) as { events: Array<{ date: string }> };
    assert.deepEqual(
      parsedAgenda.events.map((e) => e.date),
      ['2026-12-24', '2026-12-31', '2026-06-15'],
    );
    const parsedKanban = JSON.parse(kanban.content) as { columns: Array<{ cards: Array<{ dueDate?: string }> }> };
    assert.deepEqual(
      parsedKanban.columns[0].cards.map((c) => c.dueDate),
      ['2026-12-27', '2026-07-01'],
    );
  });
});

describe('project import placement, deduplication, and subtree export', () => {
  it('places inside area (reusing or creating), deduplicates names, and honors targetParentFolderId', async () => {
    const withArea = makeMinimalProject({ area: { name: 'Estudos', icon: ':icon:graduation:' } });
    const parsed = await inspectProjectBytes(strToU8(JSON.stringify(withArea)));
    assert.ok(parsed);

    // Creates Estudos when missing.
    const first = planProjectImport(parsed, []);
    assert.equal(first.folders.length, 3); // Estudos + Projeto Teste + Subpasta
    assert.equal(first.folders[0].name, 'Estudos');
    assert.equal(first.folders[1].name, 'Projeto Teste');
    assert.equal(first.folders[1].parentId, first.folders[0].id);

    // Reuses Estudos (case-insensitive) and numbers duplicate project name instead of overwriting.
    const second = planProjectImport(parsed, first.folders);
    assert.equal(second.folders.length, 2); // no duplicate Estudos
    assert.equal(second.expandFolderId, first.folders[0].id);
    assert.equal(second.rootFolderName, 'Projeto Teste (2)');
    assert.equal(second.folders[0].parentId, first.folders[0].id);

    // Explicit targetParentFolderId overrides area.
    const customParent: WorkspaceFolder = { id: 'wsf_custom', name: 'Pessoal', parentId: null, createdAt: 1 };
    const intoCustom = planProjectImport(parsed, [customParent], { targetParentFolderId: customParent.id });
    assert.equal(intoCustom.folders.length, 2);
    assert.equal(intoCustom.folders[0].parentId, customParent.id);
    assert.equal(intoCustom.expandFolderId, customParent.id);
  });

  it('extracts a folder subtree with nested subpages, excludes unrelated/trashed notes, and redacts locked notes', () => {
    const folders: WorkspaceFolder[] = [
      { id: 'f_proj', name: 'Meu Projeto', parentId: 'f_area', createdAt: 1 },
      { id: 'f_area', name: 'Estudos', parentId: null, createdAt: 0 },
      { id: 'f_sub', name: 'Módulo 1', parentId: 'f_proj', createdAt: 2 },
      { id: 'f_arch', name: 'Arquivada', parentId: 'f_proj', archived: true, createdAt: 3 },
      { id: 'f_other', name: 'Outro', parentId: null, createdAt: 4 },
    ];
    const categories: WorkspaceCategory[] = [
      { id: 'c_proj', name: 'Geral', folderId: 'f_proj', createdAt: 1 },
      { id: 'c_other', name: 'Outra', folderId: 'f_other', createdAt: 2 },
    ];
    const notes: Note[] = [
      {
        id: 'n_main',
        title: 'Principal',
        content: '![a](media:m1)',
        pinned: false,
        parentId: null,
        folderId: 'f_proj',
        categoryId: 'c_proj',
        createdAt: 10,
        updatedAt: 10,
      },
      {
        id: 'n_sub_orphan_folder',
        title: 'Subpágina com folderId null',
        content: 'Filho',
        pinned: false,
        parentId: 'n_main',
        folderId: null,
        categoryId: null,
        createdAt: 11,
        updatedAt: 11,
      },
      {
        id: 'n_locked',
        title: 'Segredo',
        content: 'texto aberto em memória',
        icon: ':icon:lock:',
        pinned: false,
        parentId: null,
        folderId: 'f_sub',
        categoryId: null,
        lock: { v: 'aes-gcm', salt: 's', iv: 'i', ciphertext: 'c', hideTitle: true },
        createdAt: 12,
        updatedAt: 12,
      },
      {
        id: 'n_trashed',
        title: 'Lixo',
        content: 'apagada',
        pinned: false,
        parentId: null,
        folderId: 'f_proj',
        categoryId: null,
        trashedAt: 99,
        createdAt: 13,
        updatedAt: 13,
      },
      {
        id: 'n_other',
        title: 'Fora do projeto',
        content: 'nao entra',
        pinned: false,
        parentId: null,
        folderId: 'f_other',
        categoryId: 'c_other',
        createdAt: 14,
        updatedAt: 14,
      },
    ];

    const sub = extractProjectSubtree({ rootFolderId: 'f_proj', folders, categories, notes });
    assert.ok(sub);
    assert.deepEqual(sub.folders.map((f) => f.id), ['f_proj', 'f_sub']);
    assert.equal(sub.folders[0].parentId, null);
    assert.deepEqual(sub.categories.map((c) => c.id), ['c_proj']);
    assert.deepEqual(sub.notes.map((n) => n.id), ['n_main', 'n_sub_orphan_folder', 'n_locked']);
    const locked = sub.notes.find((n) => n.id === 'n_locked')!;
    assert.equal(locked.content, '');
    assert.equal(locked.title, '');
    assert.equal(locked.icon, undefined);
    assert.deepEqual(Array.from(collectProjectMediaIds(sub.notes)), ['m1']);
  });
});

describe('bundled study plan project: Cibersegurança do Zero', () => {
  const filePath = resolve(process.cwd(), 'projects/ciberseguranca-do-zero.pore-project.json');
  const raw = readFileSync(filePath, 'utf-8');

  it('parses, plans, resolves dates, remaps subpages and database links, and feeds flashcards', async () => {
    const parsed = await inspectProjectBytes(strToU8(raw));
    assert.ok(parsed, 'arquivo de projeto deve ser válido');
    assert.equal(parsed.area?.name, 'Estudos');
    assert.deepEqual(
      parsed.categories.map((c) => c.name),
      ['Guia', 'Fundamentos', 'Segurança na Prática', 'Plano e Prática'],
    );

    const fixedNow = new Date(2026, 11, 24, 12, 0, 0).getTime();
    const plan = planProjectImport(parsed, [], { now: fixedNow });
    assert.equal(plan.folders[0].name, 'Estudos');
    assert.equal(plan.rootFolderName, 'Cibersegurança do Zero');
    assert.equal(plan.notes.length, 19);

    const noteIds = new Set(plan.notes.map((n) => n.id));
    for (const n of plan.notes) {
      assert.doesNotMatch(n.title, /^\d/, `título numerado: ${n.title}`);
      assert.ok(!n.content.includes('{{today'), `token de data não resolvido em ${n.title}`);
      if (n.pageType && n.pageType !== 'note') {
        assert.doesNotThrow(() => JSON.parse(n.content), `JSON inválido em ${n.title}`);
      }
    }

    // Subpage embed remapped cleanly.
    const comece = plan.notes.find((n) => n.id === plan.firstNoteId)!;
    const etica = plan.notes.find((n) => n.title === 'Ética, leis e prática segura')!;
    assert.equal(comece.title, 'Comece aqui');
    assert.equal(etica.parentId, comece.id);
    assert.ok(comece.content.includes(`[[subpage:${etica.id}]]`));

    // Database linkedNoteId entries all point to valid remapped notes.
    const recursos = plan.notes.find((n) => n.pageType === 'database')!;
    const db = JSON.parse(recursos.content) as { rows: Array<{ linkedNoteId?: string }> };
    assert.ok(db.rows.length >= 10);
    for (const row of db.rows) {
      if (row.linkedNoteId) {
        assert.ok(noteIds.has(row.linkedNoteId), `linkedNoteId inválido: ${row.linkedNoteId}`);
      }
    }

    // Agenda starts on import date.
    const agenda = plan.notes.find((n) => n.pageType === 'agenda')!;
    const agData = JSON.parse(agenda.content) as { events: Array<{ date: string }> };
    assert.equal(agData.events[0].date, '2026-12-24');

    // Flashcard deck pulls both curated cards and inline questions from modules.
    const deck = plan.notes.find((n) => n.pageType === 'flashcards')!;
    const deckData = parseFlashcardsData(deck.content);
    assert.equal(deckData.includeFolderNotes, true);
    assert.ok(deckData.cards.length >= 20);
    const inline = plan.notes
      .filter((n) => n.pageType === 'note')
      .flatMap((n) => extractInlineFlashcardsFromNote(n, {}));
    assert.ok(inline.length >= 25, `só ${inline.length} flashcards inline`);
    for (const card of inline) {
      assert.ok(card.front.length < 160, `pergunta longa demais: ${card.front}`);
    }
  });

  it('encrypts and decrypts password-protected project archives (POREPRJ1) and rejects wrong passwords', async () => {
    const {
      buildProjectZipBytes,
      decryptProjectBytes,
      encryptProjectZipBytes,
      isEncryptedProjectBytes,
      isProjectFilename,
    } = await import('../src/lib/projectArchive.ts');

    assert.equal(isProjectFilename('curso.pore-project.json'), true);
    assert.equal(isProjectFilename('curso.pore-project.zip'), true);
    assert.equal(isProjectFilename('curso.pore-project.pore'), true);
    assert.equal(isProjectFilename('curso.poreproject'), true);
    assert.equal(isProjectFilename('nota.md'), false);

    const payload = {
      app: 'pore.' as const,
      kind: 'project' as const,
      version: 1 as const,
      exportedAt: 1700000000000,
      rootFolderId: 'f1',
      firstNoteId: 'n1',
      folders: [{ id: 'f1', name: 'Projeto Secreto', parentId: null, order: 0 }],
      categories: [],
      notes: [
        {
          id: 'n1',
          title: 'Plano Privado',
          content: 'Conteúdo protegido',
          pageType: 'note' as const,
          folderId: 'f1',
          categoryId: null,
          parentId: null,
          pinned: false,
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
        },
      ],
    };

    const zipped = await buildProjectZipBytes(payload, {});
    // Use lower iteration count in unit test for fast execution while verifying full AES-GCM envelope.
    const encrypted = await encryptProjectZipBytes(zipped, 'senha-super-segura', 10_000);
    assert.equal(isEncryptedProjectBytes(encrypted), true);

    const wrong = await decryptProjectBytes(encrypted, 'senha-errada');
    assert.equal(wrong, null);

    const decrypted = await decryptProjectBytes(encrypted, 'senha-super-segura');
    assert.ok(decrypted, 'decrypts cleanly with correct password');
    assert.equal(decrypted.folders[0].name, 'Projeto Secreto');
    assert.equal(decrypted.notes[0].title, 'Plano Privado');
  });
});
