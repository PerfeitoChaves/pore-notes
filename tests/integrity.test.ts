import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256, verifyArchive } from '../src/lib/archiveIntegrity.ts';

test('backup detects corrupted or missing files and accepts legacy archives', async () => {
  const encode = (s: string) => new TextEncoder().encode(s);
  const content = encode('notes');
  const checksum = encode(JSON.stringify({ 'workspace.json': await sha256(content) }));
  assert.equal(await verifyArchive({ 'workspace.json': content }), true);
  assert.equal(await verifyArchive({ 'checksums.json': checksum, 'workspace.json': content }), true);
  assert.equal(await verifyArchive({ 'checksums.json': checksum, 'workspace.json': encode('other') }), false);
  assert.equal(await verifyArchive({ 'checksums.json': checksum }), false);
});
