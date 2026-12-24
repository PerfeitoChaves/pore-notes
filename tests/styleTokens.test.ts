// A colour nobody defines paints nothing, and no tool complains: the box just loses its background or border.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { it } from 'node:test';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const read = (kind: RegExp) => readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((name) => kind.test(name)).map((name) => readFileSync(src + name, 'utf8')).join('\n');

it('the styles only use colours and sizes that exist', () => {
  const css = read(/\.css$/);
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g), ...read(/\.tsx?$/).matchAll(/['"`](--[\w-]+)['"`]/g)].map((m) => m[1]));
  // One that comes with something to fall back on may be missing.
  const used = new Set([...css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((m) => m[1]));
  assert.ok(used.size > 50);
  assert.deepEqual([...used].filter((name) => !defined.has(name)), []);
});
