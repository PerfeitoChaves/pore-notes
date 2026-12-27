import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import {
  MAX_SLIDES_BYTES,
  findZipEntry,
  officePicture,
  parseExcelBlob,
  safeUnzipXml,
  writeCellNumber,
} from '../src/lib/officeParsers.ts';

describe('officeParsers pure helpers', () => {
  it('exports MAX_SLIDES_BYTES as 80 MB', () => {
    assert.equal(MAX_SLIDES_BYTES, 80 * 1024 * 1024);
  });

  it('finds zip entries case-insensitively and ignores leading slashes', () => {
    const entries = {
      '/Word/Document.XML': strToU8('<doc/>'),
      'xl/sharedStrings.xml': strToU8('<sst/>'),
    };
    assert.ok(findZipEntry(entries, 'word/document.xml'));
    assert.ok(findZipEntry(entries, '/xl/sharedstrings.xml'));
    assert.equal(findZipEntry(entries, 'missing.xml'), null);
  });

  it('filters zip entries strictly and enforces compressed size limit', () => {
    const zipped = zipSync({
      'word/document.xml': strToU8('<w:document/>'),
      'word/secret.bin': strToU8('should-be-filtered'),
    });
    const out = safeUnzipXml(zipped, (p) => p === 'word/document.xml');
    assert.deepEqual(Object.keys(out), ['word/document.xml']);

    assert.throws(
      () => safeUnzipXml(zipped, () => true, 10),
      /grande demais/i,
    );
  });

  it('rejects archives exceeding the 5,000 entry safety limit', () => {
    const many: Record<string, Uint8Array> = {};
    const empty = new Uint8Array(0);
    for (let i = 0; i < 5_001; i += 1) {
      many[`f${i}.xml`] = empty;
    }
    const zipped = zipSync(many, { level: 0 });
    assert.throws(
      () => safeUnzipXml(zipped, () => false, 100 * 1024 * 1024),
      /entradas demais/i,
    );
  });

  it('formats spreadsheet numbers, percentages, dates, times and moments without TZ drift', () => {
    assert.equal(writeCellNumber(''), '');
    assert.equal(writeCellNumber('abc'), 'abc');
    assert.equal(writeCellNumber('0.30000000000000004', 'plain'), '0.3');
    assert.equal(writeCellNumber('0.125', 'percent'), '12,5%');
    assert.equal(writeCellNumber('-42.5', 'date'), '-42.5');
    // Day 25569 = 1970-01-01 00:00 UTC
    assert.equal(writeCellNumber('25569', 'date'), '01/01/1970');
    assert.equal(writeCellNumber('25569.5', 'time'), '12:00');
    assert.equal(writeCellNumber('25569.75', 'moment'), '01/01/1970 18:00');
  });

  it('returns null for unsupported Office picture formats like EMF/WMF', () => {
    const entries = {
      'word/media/pic.png': new Uint8Array([1, 2, 3]),
      'word/media/vec.emf': new Uint8Array([4, 5, 6]),
      'word/media/old.wmf': new Uint8Array([7, 8, 9]),
    };
    const file = new Blob([new Uint8Array(10)]);
    const png = officePicture(file, entries, 'word/media/pic.png');
    assert.ok(png);
    assert.equal(png.type, 'image/png');
    assert.equal(officePicture(file, entries, 'word/media/vec.emf'), null);
    assert.equal(officePicture(file, entries, 'word/media/old.wmf'), null);
    assert.equal(officePicture(file, entries, undefined), null);
  });

  it('flags legacy .xls as unsupported without crashing', async () => {
    const parsed = await parseExcelBlob(new Blob(['legacy']), 'relatorio.xls');
    assert.equal(parsed.legacyUnsupported, true);
    assert.deepEqual(parsed.sheets, []);
  });

  it('parses semicolon CSV, quotes, BOM, CRLF and Windows-1252 bytes', async () => {
    const csv = '\uFEFFNome;Nota;Obs\r\n"Ana, Silva";9,5;"Linha 1\r\nLinha 2"\r\nBob;8\r\n';
    const parsed = await parseExcelBlob(new Blob([csv]), 'boletim.csv');
    assert.equal(parsed.sheets.length, 1);
    assert.equal(parsed.sheets[0].name, 'boletim');
    assert.deepEqual(parsed.sheets[0].rows, [
      ['Nome', 'Nota', 'Obs'],
      ['Ana, Silva', '9,5', 'Linha 1\nLinha 2'],
      ['Bob', '8', ''],
    ]);

    // Windows-1252 byte 0xe7 = 'ç', 0xe3 = 'ã'
    const win1252 = new Uint8Array([
      0x41, 0xe7, 0xe3, 0x6f, 0x3b, 0x31, 0x30,
    ]);
    const winParsed = await parseExcelBlob(new Blob([win1252]), 'acoes.csv');
    assert.deepEqual(winParsed.sheets[0].rows, [['Ação', '10']]);
  });

  it('parses TSV files with forced tab delimiter', async () => {
    const tsv = 'A,B\tC\n1,2\t3\n';
    const parsed = await parseExcelBlob(new Blob([tsv]), 'dados.tsv');
    assert.deepEqual(parsed.sheets[0].rows, [
      ['A,B', 'C'],
      ['1,2', '3'],
    ]);
  });
});
