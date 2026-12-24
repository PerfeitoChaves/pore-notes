import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeProjectProgress } from '../src/lib/projectProgress.ts';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../src/types/note.ts';

const NOW = new Date(2026, 11, 24, 12, 0, 0).getTime();

function makeNote(partial: Partial<Note> & { id: string; title: string }): Note {
  return {
    content: '',
    pageType: 'note',
    folderId: null,
    categoryId: null,
    parentId: null,
    pinned: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...partial,
  };
}

describe('computeProjectProgress', () => {
  it('aggregates checklists, markdown tasks, kanban cards, and flashcards across folder subtree and subpages', () => {
    const folders: WorkspaceFolder[] = [
      { id: 'f-root', name: 'Cibersegurança', parentId: null, order: 0 },
      { id: 'f-sub', name: 'Redes', parentId: 'f-root', order: 1 },
      { id: 'f-other', name: 'Outro Projeto', parentId: null, order: 2 },
    ];
    const categories: WorkspaceCategory[] = [
      { id: 'c-fund', name: 'Fundamentos', folderId: 'f-root', order: 0 },
    ];
    const notes: Note[] = [
      makeNote({
        id: 'n-check',
        title: 'Checklist',
        pageType: 'checklist',
        folderId: 'f-root',
        content: JSON.stringify({
          sections: [
            {
              id: 's1',
              title: 'Fase 1',
              items: [
                { id: 'i1', text: 'TCP/IP', done: true, indent: 0 },
                { id: 'i2', text: 'DNS', done: false, indent: 0 },
              ],
            },
          ],
        }),
      }),
      makeNote({
        id: 'n-md',
        title: 'Notas em categoria',
        pageType: 'note',
        categoryId: 'c-fund',
        content: [
          '- [x] Ler capítulo 1',
          '- [ ] Praticar lab',
          '```md',
          '- [ ] Tarefa dentro de código ignorada',
          '```',
          'O que é CIA? >> Confidencialidade, Integridade e Disponibilidade',
        ].join('\n'),
      }),
      makeNote({
        id: 'n-subpage',
        title: 'Subpágina',
        pageType: 'note',
        parentId: 'n-md',
        content: 'Porta padrão do HTTPS é ||443||.',
      }),
      makeNote({
        id: 'n-kanban',
        title: 'Kanban',
        pageType: 'kanban',
        folderId: 'f-sub',
        content: JSON.stringify({
          columns: [
            { id: 'col_todo', title: 'A fazer', cards: [{ id: 'k1', title: 'Lab 1' }] },
            { id: 'col_doing', title: 'Em andamento', cards: [{ id: 'k2', title: 'Lab 2' }, { id: 'k3', title: 'Lab 3' }] },
            { id: 'col_done', title: 'Concluído', cards: [{ id: 'k4', title: 'Lab 0' }] },
          ],
        }),
      }),
      makeNote({
        id: 'n-deck',
        title: 'Deck',
        pageType: 'flashcards',
        folderId: 'f-root',
        content: JSON.stringify({
          includeFolderNotes: true,
          cards: [
            { id: 'fc1', front: 'Q1', back: 'A1', createdAt: NOW },
            {
              id: 'fc2',
              front: 'Q2',
              back: 'A2',
              createdAt: NOW,
              srs: { reps: 4, lapses: 0, intervalDays: 20, dueAt: NOW + 86_400_000 * 10 },
            },
          ],
        }),
      }),
      makeNote({
        id: 'n-other',
        title: 'Fora do projeto',
        pageType: 'note',
        folderId: 'f-other',
        content: '- [x] Não deve contar\nPergunta fora >> Resposta fora',
      }),
      makeNote({
        id: 'n-locked',
        title: 'Nota trancada',
        pageType: 'note',
        folderId: 'f-root',
        content: '- [x] Segredo',
        lock: { v: 'fallback', salt: 's', iv: 'i', ciphertext: 'c' },
      }),
    ];

    const summary = computeProjectProgress('f-root', notes, folders, categories, new Set(), NOW);

    assert.equal(summary.hasAnyMetric, true);
    assert.deepEqual(summary.checklists, { done: 2, total: 4, pct: 50 });
    assert.deepEqual(summary.kanban, { todo: 1, doing: 2, done: 1, total: 4 });
    assert.equal(summary.flashcards.total, 4); // 2 deck + 1 inline-qa + 1 inline-cloze in subpage
    assert.equal(summary.flashcards.due, 3); // fc2 is scheduled in the future
    assert.equal(summary.flashcards.mature, 1); // fc2 intervalDays >= 14
    assert.equal(summary.flashcards.deckNoteId, 'n-deck');
    // (2 checklist done + 1 kanban done) / (4 + 4) = 3/8 = 38%
    assert.equal(summary.overallPct, 38);
  });

  it('returns empty summary when folder has no checklists, kanban, or flashcards', () => {
    const folders: WorkspaceFolder[] = [{ id: 'f1', name: 'Vazio', parentId: null, order: 0 }];
    const notes: Note[] = [makeNote({ id: 'n1', title: 'Texto', folderId: 'f1', content: 'Apenas texto.' })];
    const summary = computeProjectProgress('f1', notes, folders, [], new Set(), NOW);
    assert.equal(summary.hasAnyMetric, false);
    assert.equal(summary.overallPct, null);
  });
});
