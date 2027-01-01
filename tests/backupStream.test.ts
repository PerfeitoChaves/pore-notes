import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { verifyArchive } from '../src/lib/archiveIntegrity.ts';
import { streamBackup, type StreamedFile } from '../src/lib/backupStream.ts';

const workspace = { app: 'pore.', version: 2, notes: [{ id: 'a', content: 'açaí '.repeat(40_000) }] };
const photo: StreamedFile = { id: 'm1', name: 'foto.png', mime: 'image/png', size: 3, createdAt: 5, ownerNoteId: 'a', blob: new Blob([new Uint8Array([1, 2, 3])]) };
const locked: StreamedFile = {
  id: 'm2', name: 'carta.pdf', mime: 'application/pdf', size: 4, createdAt: 6,
  encrypted: { noteId: 'b', iv: 'iv==', ciphertext: new Uint8Array(20).fill(7).buffer },
};

async function make(files: (StreamedFile | null)[], limits?: { bytes: number; entries: number }) {
  const pieces: Uint8Array[] = [];
  const made = await streamBackup({
    workspace,
    ids: files.map((_, i) => String(i)),
    read: async (id) => files[Number(id)],
    write: async (piece) => void pieces.push(piece.slice()),
    pieceBytes: 4096,
    limits,
  });
  const whole = Buffer.concat(pieces);
  return { made, pieces, whole, entries: unzipSync(whole) };
}

describe('a backup written as it is made', () => {
  it('is the same file the person exports: workspace, files and their checksums', async () => {
    const { made, whole, entries } = await make([photo, locked]);
    assert.deepEqual(Object.keys(entries).sort(), ['checksums.json', 'media/m1.bin', 'media/m2.bin', 'workspace.json']);
    assert.equal(await verifyArchive(entries), true);
    const said = JSON.parse(strFromU8(entries['workspace.json']));
    assert.equal(said.notes[0].content, workspace.notes[0].content);
    assert.deepEqual(said.mediaManifest, [
      { id: 'm1', name: 'foto.png', mime: 'image/png', size: 3, createdAt: 5, ownerNoteId: 'a' },
      { id: 'm2', name: 'carta.pdf', mime: 'application/pdf', size: 4, createdAt: 6, encrypted: { noteId: 'b', iv: 'iv==' } },
    ]);
    assert.deepEqual([...entries['media/m1.bin']], [1, 2, 3]);
    assert.equal(made.size, whole.length);
    assert.equal(made.files, 2);
    assert.equal(made.leftOut, 0);
  });

  it('leaves in pieces of one size, never whole in the memory', async () => {
    const big: StreamedFile = { ...photo, size: 50_000, blob: new Blob([new Uint8Array(50_000).map((_, i) => (i * 7919) % 251)]) };
    const { pieces, entries } = await make([big]);
    assert.ok(pieces.length > 10);
    assert.deepEqual(new Set(pieces.slice(0, -1).map((p) => p.length)), new Set([4096]));
    assert.equal(createHash('sha256').update(entries['media/m1.bin']).digest('hex'),
      createHash('sha256').update(new Uint8Array(await big.blob!.arrayBuffer())).digest('hex'));
  });

  it('goes on without a file deleted in the meantime, which the copy then does not list', async () => {
    const { made, entries } = await make([photo, null]);
    assert.equal(JSON.parse(strFromU8(entries['workspace.json'])).mediaManifest.length, 1);
    assert.equal(made.leftOut, 0);
  });

  it('leaves out, and counts, the files that no longer fit in what a restore can open', async () => {
    const wide = (id: string): StreamedFile => ({ ...photo, id, size: 300_000, blob: new Blob([new Uint8Array(300_000)]) });
    const { made, entries } = await make([wide('w1'), wide('w2'), wide('w3'), photo], { bytes: 700_000, entries: 100 });
    // Only one of the wide ones fits; the small one after it still goes in.
    assert.deepEqual(Object.keys(entries).filter((name) => name.startsWith('media/')).length, 2);
    assert.equal(made.files, 2);
    assert.equal(made.leftOut, 2);
    assert.equal(await verifyArchive(entries), true);
    const few = await make([photo, locked], { bytes: 900_000, entries: 3 });
    assert.equal(few.made.files, 1);
    assert.equal(few.made.leftOut, 1);
  });

  it('stops at the first piece that cannot be written', async () => {
    let asked = 0;
    await assert.rejects(streamBackup({
      workspace,
      ids: ['0'],
      read: async () => photo,
      write: async () => { asked += 1; throw new Error('Sem espaço'); },
      pieceBytes: 64,
    }), /Sem espaço/);
    assert.equal(asked, 1);
  });
});
