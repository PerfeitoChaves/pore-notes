// What comes out of the Cofre is read like any other file, but is never given to the browser as a Blob:
// Chromium writes those to the disk, in the clear, when they are large or memory runs short.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { HeldBytes, addressOf } from '../src/lib/heldBytes.ts';
import { listZip, readZipEntry } from '../src/lib/zipFile.ts';

const bytes = strToU8('maçã verde no quintal') as Uint8Array<ArrayBuffer>;

it('held bytes are read like a Blob', async () => {
  const held = new HeldBytes(bytes, 'text/plain');
  const blob = new Blob([bytes], { type: 'text/plain' });
  for (const cut of [[], [2], [2, 9], [-7], [-7, -2], [5, 2], [0, 999]] as [number?, number?][]) {
    const [mine, theirs] = [held.slice(...cut, 'a/b'), blob.slice(...cut, 'a/b')];
    assert.deepEqual([mine.size, mine.type, await mine.text()], [theirs.size, theirs.type, await theirs.text()], `${cut}`);
  }
  assert.equal(await new Response(held.stream()).text(), 'maçã verde no quintal');
  // Who asks for the bytes may take them away, as the PDF engine does.
  structuredClone(await held.arrayBuffer(), { transfer: [await held.arrayBuffer()] });
  const taken = await held.slice(0, 4).arrayBuffer();
  structuredClone(taken, { transfer: [taken] });
  assert.equal(await held.text(), 'maçã verde no quintal');
});

it('what is inside a held file is held too, and what is inside another is a Blob', async () => {
  const zip = zipSync({ 'curto.txt': strToU8('oi '.repeat(200)), 'cru.txt': [strToU8('cru'), { level: 0 }] }) as Uint8Array<ArrayBuffer>;
  for (const [file, kind] of [[new HeldBytes(zip), HeldBytes], [new Blob([zip]), Blob]] as const) {
    const texts = [];
    for (const entry of await listZip(file)) {
      const inside = await readZipEntry(file, entry, 'text/plain');
      assert.ok(inside instanceof kind, `${entry.path} of a ${kind.name}`);
      assert.equal(inside.type, 'text/plain');
      texts.push(await inside.text());
    }
    assert.deepEqual(texts, ['oi '.repeat(200), 'cru']);
  }
});

it('held bytes are shown from an address that is the bytes themselves', async () => {
  const many = new Uint8Array(300_000).map((_, n) => n * 7);
  const address = addressOf(new HeldBytes(many, 'image/png'));
  assert.match(address, /^data:image\/png;base64,/);
  assert.deepEqual(new Uint8Array(await (await fetch(address)).arrayBuffer()), many);
  const other = addressOf(new Blob([many]));
  assert.match(other, /^blob:/);
  URL.revokeObjectURL(other);
});
