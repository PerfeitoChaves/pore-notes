import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { decodeText, looksLikeText, readerOf, textLanguageOf } from '../src/lib/fileKinds.ts';
import { listZip, readZipEntry, zipTree } from '../src/lib/zipFile.ts';

const reader = (name: string, mime = '') => readerOf({ name, mime });

test('each file finds its reader by name, and by type when the name says nothing', () => {
  assert.equal(reader('Relatório.PDF'), 'pdf');
  assert.equal(reader('aula.pptx'), 'slides');
  assert.equal(reader('dados.tsv'), 'sheet');
  assert.equal(reader('index.html', 'text/html'), 'web');
  assert.equal(reader('docker-compose.yml'), 'text');
  assert.equal(reader('Dockerfile'), 'text');
  assert.equal(reader('anexo', 'application/pdf'), 'pdf');
  assert.equal(reader('backup.rar', 'application/vnd.rar'), null);
  // Systems report both of these as something else.
  assert.equal(reader('app.ts', 'video/mp2t'), 'text');
  assert.equal(reader('notas.md', 'text/plain'), 'markdown');
  assert.equal(textLanguageOf('deploy.sh'), 'bash');
  assert.equal(textLanguageOf('foto.png'), null);
});

test('text is told from data, and old encodings are still read', () => {
  assert.equal(looksLikeText(strToU8('porta=8080\nação=sim')), true);
  // Cut in the middle of "ç".
  assert.equal(looksLikeText(strToU8('aç').slice(0, 2)), true);
  assert.equal(looksLikeText(new Uint8Array([1, 0, 2])), false);
  assert.equal(looksLikeText(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), false);
  assert.equal(decodeText(new Uint8Array([0x61, 0xe7, 0xe3, 0x6f])), 'ação');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x6f, 0, 0x69, 0])), 'oi');
});

test('a ZIP is listed and one file taken out without unpacking the rest', async () => {
  const text = 'porta: 8080\n'.repeat(200);
  const bytes = zipSync({
    'etc/nginx/nginx.conf': strToU8(text),
    'etc/ação.txt': strToU8('olá'),
    'leia.md': [strToU8('# Oi'), { level: 0 }],
    'etc/vazia/': new Uint8Array(),
  });
  const zip = new Blob([bytes as Uint8Array<ArrayBuffer>]);
  const entries = await listZip(zip);
  assert.deepEqual(entries.map((e) => e.path).sort(), ['etc/ação.txt', 'etc/nginx/nginx.conf', 'leia.md']);
  const conf = entries.find((e) => e.path.endsWith('nginx.conf'))!;
  assert.equal(conf.size, text.length);
  assert.ok(conf.packed < 200);
  assert.equal(await (await readZipEntry(zip, conf)).text(), text);
  assert.equal(await (await readZipEntry(zip, entries.find((e) => e.path === 'leia.md')!)).text(), '# Oi');

  const tree = zipTree(entries);
  assert.deepEqual(tree.files.map((f) => f.path), ['leia.md']);
  assert.equal(tree.folders[0].name, 'etc');
  assert.equal(tree.folders[0].folders[0].files[0].path, 'etc/nginx/nginx.conf');

  await assert.rejects(listZip(new Blob(['não é um zip'])), /danificado/);
  await assert.rejects(readZipEntry(zip, { ...conf, locked: true }), /senha/);
});
