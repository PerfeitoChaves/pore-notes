import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMirrorWriter } from '../src/lib/mirrorWriter.ts';

function memoryDir() {
  const files = new Map<string, string>();
  return {
    files,
    async getFileHandle(name: string, opts?: {create?: boolean}) {
      if (!files.has(name) && !opts?.create) throw new DOMException('missing', 'NotFoundError');
      return {
        async getFile() { return new Blob([files.get(name)!]); },
        async createWritable() {
          return { async write(data: string) { files.set(name, data); }, async close() {} };
        },
      };
    },
    async removeEntry(name: string) { files.delete(name); },
  };
}

test('mirror leaves unknown files and external edits untouched, even on title collision', async () => {
  const dir = memoryDir();
  dir.files.set('viagem.md', 'personal');
  dir.files.set('pdf.pdf', 'personal');
  const first = createMirrorWriter({});
  await first.write(dir, 'viagem.md', 'a');
  const saved = await first.finish(dir);
  assert.equal(dir.files.get('viagem (2).md'), 'a');
  dir.files.set('viagem (2).md', 'edit');
  const second = createMirrorWriter(saved.manifest);
  await second.write(dir, 'viagem.md', 'b');
  assert.equal((await second.finish(dir)).preserved, true);
  assert.deepEqual([...dir.files.values()], ['personal', 'personal', 'edit', 'b']);
});

test('mirror retires only unchanged managed notes', async () => {
  const dir = memoryDir();
  const first = createMirrorWriter({});
  await first.write(dir, 'item.md', 'text');
  await first.write(dir, 'other.md', 'old');
  const saved = await first.finish(dir);
  dir.files.set('other.md', 'external');
  await createMirrorWriter(saved.manifest).finish(dir);
  assert.deepEqual([...dir.files], [['other.md', 'external']]);
});
