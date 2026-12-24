import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { it } from 'node:test';

// One file left out and the installed app cannot start its server: it opens to nothing.
it('the Windows installer carries every module its server is made of', () => {
  const root = new URL('../', import.meta.url);
  const installer = readFileSync(new URL('desktop/installer/pore.iss', root), 'utf8').replaceAll('\\', '/');
  const seen = new Set<string>();
  const follow = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    assert.ok(installer.includes(`Source: "${file}"`), `${file} is not in desktop/installer/pore.iss`);
    const code = readFileSync(new URL(file, root), 'utf8');
    for (const [, name] of code.matchAll(/(?:\bfrom|\bimport\(|^import)\s*'([^']+)'/gm)) {
      if (name.startsWith('.')) follow(posix.join(posix.dirname(file), name));
      else if (!name.startsWith('node:')) {
        assert.ok(installer.includes(`Source: "node_modules/${name}/`), `${file} needs ${name}, which is not installed`);
      }
    }
  };
  follow('desktop/pore-server.mjs');
  follow('desktop/neural-worker.mjs');
});
