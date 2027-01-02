import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { EditorBlock } from '../src/lib/blocks.ts';

const { createDefaultTableBlock, createEmptyLineBlock, parseContentToBlocks, serializeBlocksToContent } = await import('../src/lib/blocks.ts');
const { settleOpenedLines } = await import('../src/lib/openedLines.ts');

const told = (blocks: EditorBlock[]) => blocks.map((b) => (b.type === 'line' ? b.text : `<${b.type}>`));
const again = (...lines: string[]) => told(parseContentToBlocks(serializeBlocksToContent(lines.map((text) => createEmptyLineBlock(text)))));

describe('Empty lines of a note', () => {
  it('are still there when the note is opened again', () => {
    for (const lines of [
      ['Primeira', '', '', '', 'Quinta'],
      ['', '', 'Terceira'],
      ['Primeira', '', ''],
      ['- um', '', '- dois', '- três'],
      ['# Título', '', 'Texto', '', '', 'Fim'],
      ['um', 'dois'],
    ]) assert.deepEqual(again(...lines), lines);
  });

  it('stay around what is no line of text', () => {
    const blocks = [createEmptyLineBlock('Antes'), createEmptyLineBlock(), createDefaultTableBlock(), createEmptyLineBlock(), createEmptyLineBlock(), createEmptyLineBlock('Depois')];
    assert.deepEqual(told(parseContentToBlocks(serializeBlocksToContent(blocks))), ['Antes', '', '<table>', '', '', 'Depois']);
  });

  it('are none in the blank lines that Markdown puts between its paragraphs', () => {
    assert.deepEqual(told(parseContentToBlocks('Um\n\nDois\nTrês\n\n\nQuatro\n')), ['Um', 'Dois', 'Três', 'Quatro']);
    assert.deepEqual(told(parseContentToBlocks('\n\n')), ['']);
  });
});

describe('A table of a note', () => {
  it('reads what it wrote, however many times it is saved', () => {
    const table = { ...createDefaultTableBlock(), headers: ['Pasta', 'a|b'], rows: [['C:\\Notas\\pore', '\\|'], ['fim\\', '\\\\servidor']] };
    const once = serializeBlocksToContent([table]);
    const [read] = parseContentToBlocks(once);
    assert.ok(read.type === 'table');
    assert.deepEqual([read.headers, read.rows], [table.headers, table.rows]);
    assert.equal(serializeBlocksToContent([read]), once);
  });
});

describe('Lines opened with a click under the Markdown text', () => {
  const opened = '\n\n\n\n';

  it('are kept with what is written in them', () => {
    assert.deepEqual(settleOpenedLines('Um\n\n\n\nx', 7, 'Um', opened), { kept: 'Um\n\n\n\nx', opened: '' });
  });

  it('are not kept while they are empty', () => {
    assert.deepEqual(settleOpenedLines('Um\n\n\n', 5, 'Um', opened), { kept: 'Um', opened: '\n\n\n' });
    assert.deepEqual(settleOpenedLines('Um\n\n\n\n\n', 7, 'Um', opened), { kept: 'Um', opened: '\n\n\n\n\n' });
  });

  it('are not kept for what is written above them', () => {
    assert.deepEqual(settleOpenedLines('Uma\n\n\n\n', 3, 'Um', opened), { kept: 'Uma', opened });
  });

  it('leave a field without them as it is', () => {
    assert.deepEqual(settleOpenedLines('Um\n\n', 4, 'Um', ''), { kept: 'Um\n\n', opened: '' });
  });
});
