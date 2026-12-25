import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildConflictComparison, buildMergedText } from '../src/lib/conflictDiff.ts';

describe('conflictDiff side-by-side and per-hunk merge', () => {
  it('aligns changed, local-only, and cloud-only lines into discrete mergeable hunks', () => {
    const local = [
      '# Plano de Estudos',
      'Semana 1: Redes TCP/IP (revisado no PC)',
      'Nota exclusiva do PC',
      'Semana 2: Linux',
      'Semana 3: Web',
    ].join('\n');

    const cloud = [
      '# Plano de Estudos',
      'Semana 1: Redes TCP/IP (editado no celular)',
      'Semana 2: Linux',
      'Semana 3: Web',
      'Semana 4: OWASP Top 10',
    ].join('\n');

    const cmp = buildConflictComparison(local, cloud);
    assert.equal(cmp.identical, false);
    assert.equal(cmp.hunks.length, 2);
    assert.equal(cmp.changedCount, 1);
    assert.equal(cmp.removedCount, 1);
    assert.equal(cmp.addedCount, 1);

    // Keep local for hunk 0, keep cloud for hunk 1
    const mergedSelective = buildMergedText(cmp, { 0: 'local', 1: 'cloud' });
    assert.equal(
      mergedSelective,
      [
        '# Plano de Estudos',
        'Semana 1: Redes TCP/IP (revisado no PC)',
        'Nota exclusiva do PC',
        'Semana 2: Linux',
        'Semana 3: Web',
        'Semana 4: OWASP Top 10',
      ].join('\n'),
    );

    // Keep both for hunk 0, cloud for hunk 1
    const mergedBoth = buildMergedText(cmp, { 0: 'both', 1: 'cloud' });
    assert.ok(mergedBoth.includes('revisado no PC'));
    assert.ok(mergedBoth.includes('editado no celular'));
    assert.ok(mergedBoth.includes('Semana 4: OWASP Top 10'));
  });

  it('detects identical texts cleanly with zero hunks', () => {
    const cmp = buildConflictComparison('linha 1\nlinha 2', 'linha 1\r\nlinha 2');
    assert.equal(cmp.identical, true);
    assert.equal(cmp.hunks.length, 0);
    assert.equal(buildMergedText(cmp, {}), 'linha 1\nlinha 2');
  });
});
