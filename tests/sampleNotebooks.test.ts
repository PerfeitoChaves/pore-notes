import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SAMPLE_NOTEBOOKS, planSampleNotebook } from '../src/data/sampleNotebooks.ts';
import { extractInlineFlashcardsFromNote, parseFlashcardsData } from '../src/lib/studySystem.ts';

const hacking = SAMPLE_NOTEBOOKS.find((nb) => nb.id === 'ethical-hacking');

describe('sample notebook: hacker ético', () => {
  it('is listed', () => {
    assert.ok(hacking);
  });

  it('puts every page in its folder and in one of its categories', () => {
    const bundle = hacking!.build();
    const categoryIds = new Set(bundle.categories.map((c) => c.id));
    assert.deepEqual(
      bundle.categories.map((c) => c.name),
      ['Guia', 'Módulos', 'Prática'],
    );
    // The sidebar lists categories by creation time.
    const times = bundle.categories.map((c) => c.createdAt);
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    for (const c of bundle.categories) assert.equal(c.folderId, bundle.folder.id);
    for (const n of bundle.notes) {
      assert.equal(n.folderId, bundle.folder.id, n.title);
      assert.ok(n.categoryId && categoryIds.has(n.categoryId), n.title);
      assert.doesNotMatch(n.title, /^\d/, `título numerado: ${n.title}`);
    }
    const first = bundle.notes.find((n) => n.id === bundle.firstNoteId);
    assert.equal(first?.categoryId, bundle.categories[0].id);
  });

  it('goes into Estudos › Hacker Ético, creating Estudos when missing', () => {
    const bundle = hacking!.build();
    const plan = planSampleNotebook(bundle, []);
    assert.equal(plan.kind, 'add');
    if (plan.kind !== 'add') return;
    const [area, subject] = plan.folders;
    assert.equal(area.name, 'Estudos');
    assert.equal(area.parentId, null);
    assert.equal(subject.name, 'Hacker Ético');
    assert.equal(subject.parentId, area.id);
  });

  it('reuses an existing Estudos folder', () => {
    const estudos = { id: 'wsf_estudos', name: 'estudos', parentId: null, createdAt: 1 };
    const plan = planSampleNotebook(hacking!.build(), [estudos]);
    assert.equal(plan.kind, 'add');
    if (plan.kind !== 'add') return;
    assert.equal(plan.folders.length, 1);
    assert.equal(plan.folders[0].parentId, 'wsf_estudos');
  });

  it('never adds a second copy of the same subject', () => {
    const first = planSampleNotebook(hacking!.build(), []);
    assert.equal(first.kind, 'add');
    if (first.kind !== 'add') return;
    const again = planSampleNotebook(hacking!.build(), first.folders);
    assert.deepEqual(again, { kind: 'exists', folderId: first.folders[1].id });
  });

  it('ignores archived folders when looking for the subject', () => {
    const first = planSampleNotebook(hacking!.build(), []);
    if (first.kind !== 'add') return assert.fail('esperava add');
    const archived = first.folders.map((f) => (f.name === 'Hacker Ético' ? { ...f, archived: true } : f));
    assert.equal(planSampleNotebook(hacking!.build(), archived).kind, 'add');
  });

  it('gets fresh ids on every build', () => {
    const a = hacking!.build();
    const b = hacking!.build();
    const idsA = new Set([a.folder.id, ...a.categories.map((c) => c.id), ...a.notes.map((n) => n.id)]);
    for (const x of [b.folder.id, ...b.categories.map((c) => c.id), ...b.notes.map((n) => n.id)]) {
      assert.ok(!idsA.has(x), `id repetido: ${x}`);
    }
    assert.equal(new Set(a.notes.map((n) => n.id)).size, a.notes.length);
  });

  it('links each subpage from its parent page', () => {
    const { notes } = hacking!.build();
    const subpages = notes.filter((n) => n.parentId);
    assert.ok(subpages.length > 0);
    for (const sub of subpages) {
      const parent = notes.find((n) => n.id === sub.parentId);
      assert.ok(parent, `pai de ${sub.title}`);
      assert.ok(parent.content.includes(`[[subpage:${sub.id}]]`), sub.title);
    }
  });

  it('stores structured pages as valid JSON', () => {
    const { notes } = hacking!.build();
    for (const n of notes) {
      if (n.pageType && n.pageType !== 'note') {
        assert.doesNotThrow(() => JSON.parse(n.content), n.title);
      }
    }
  });

  it('ships a flashcard deck that also pulls the questions from the pages', () => {
    const { notes } = hacking!.build();
    const deck = notes.find((n) => n.pageType === 'flashcards');
    assert.ok(deck);
    const data = parseFlashcardsData(deck.content);
    assert.ok(data.cards.length >= 10);
    assert.equal(data.includeFolderNotes, true);
    for (const c of data.cards) assert.ok(c.front.trim() && c.back.trim());

    const inline = notes
      .filter((n) => n.pageType === 'note')
      .flatMap((n) => extractInlineFlashcardsFromNote(n, {}));
    assert.ok(inline.length >= 15, `só ${inline.length} cartões no texto`);
    // Every inline card comes from a "Revisão" list, never from prose or tips.
    for (const c of inline) {
      assert.ok(c.front.length < 120, `pergunta longa demais: ${c.front}`);
    }
  });
});
