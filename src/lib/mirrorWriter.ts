// Ownership is local to this browser and this directory, never inferred from a filename.
export type MirrorManifest = Record<string, string>;

export interface MirrorDir {
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<{
    getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
    createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  }>;
  removeEntry?(name: string): Promise<void>;
}

async function digest(data: ArrayBuffer): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
}

async function readHash(dir: MirrorDir, name: string): Promise<string | null> {
  try {
    const file = await (await dir.getFileHandle(name)).getFile();
    return await digest(await file.arrayBuffer());
  } catch (error) {
    if ((error as Error).name === 'NotFoundError') return null;
    throw error;
  }
}

export function createMirrorWriter(previous: MirrorManifest) {
  const manifest: MirrorManifest = {};
  const used = new Set<string>();
  let preserved = false;

  async function write(dir: MirrorDir, preferred: string, content: string) {
    const extension = preferred.endsWith('.porelock.json') ? '.porelock.json' : preferred.slice(preferred.lastIndexOf('.'));
    const base = preferred.slice(0, -extension.length);
    const hash = await digest(new TextEncoder().encode(content).buffer);
    for (let i = 1; i <= 10000; i++) {
      const name = i === 1 ? preferred : base + ' (' + i + ')' + extension;
      if (used.has(name.toLowerCase())) continue;
      const current = await readHash(dir, name);
      if (current !== null && previous[name] !== current) {
        preserved = true;
        continue;
      }
      if (current !== hash) {
        const fh = await dir.getFileHandle(name, { create: true });
        const stream = await fh.createWritable();
        await stream.write(content);
        await stream.close();
      }
      manifest[name] = hash;
      used.add(name.toLowerCase());
      return;
    }
    throw new Error('Muitos nomes repetidos na pasta de espelhamento.');
  }

  async function finish(notesDir: MirrorDir) {
    for (const [name, oldHash] of Object.entries(previous)) {
      if (used.has(name.toLowerCase()) || !/\.(md|porelock\.json)$/.test(name)) continue;
      const current = await readHash(notesDir, name);
      if (current === null) continue;
      if (current === oldHash && notesDir.removeEntry) await notesDir.removeEntry(name);
      else preserved = true;
    }
    return { manifest, preserved };
  }
  return { write, finish };
}
