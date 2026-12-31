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

  const v2Manifest = encode(JSON.stringify({ version: 2, notes: [] }));
  assert.equal(await verifyArchive({ 'workspace.json': v2Manifest }), false);
  assert.equal(await verifyArchive({ 'checksums.json': encode('{bad'), 'workspace.json': content }), false);
  assert.equal(await verifyArchive({ 'checksums.json': encode('[]'), 'workspace.json': content }), false);
});

test('the files of an archive may come in an object with no prototype, and in no other odd one', async () => {
  const encode = (text: string) => new TextEncoder().encode(text);
  const files = { 'workspace.json': encode('{"notes":[]}') };
  const bare = (extra = {}) => Object.assign(Object.create(null), files, extra) as Record<string, Uint8Array>;
  assert.equal(await verifyArchive(bare()), true);
  assert.equal(await verifyArchive(bare({ 'checksums.json': encode(JSON.stringify({ 'workspace.json': await sha256(files['workspace.json']) })) })), true);

  const named = bare();
  named['__proto__'] = encode('x'); // with no prototype, a file like any other
  assert.equal(await verifyArchive(named), false);
  assert.equal(await verifyArchive(Object.assign(Object.create({ 'project.json': encode('x') }), files)), false);
});
