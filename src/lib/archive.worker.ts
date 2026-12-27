import { unzipSync, zipSync } from 'fflate';

type Job = { kind: 'zip'; files: Record<string, Uint8Array> } |
  { kind: 'unzip'; data: Uint8Array; maxEntries: number; maxSize: number };

self.onmessage = (event: MessageEvent<Job>) => {
  if (event.origin && event.origin !== self.location.origin) return;
  const job = event.data;
  try {
    if (job.kind === 'zip') {
      const value = zipSync(job.files, { level: 6 });
      self.postMessage({ value }, { transfer: [value.buffer] });
      return;
    }
    let entries = 0;
    let total = 0;
    const names = new Set<string>();
    const value = unzipSync(job.data, {
      filter(file) {
        if (file.compression !== 0 && file.compression !== 8) {
          throw new Error('Formato de compressão não suportado no backup.');
        }
        if (file.name === '__proto__' || file.name === 'constructor' || file.name === 'prototype') {
          throw new Error('Entrada inválida no backup.');
        }
        total += Math.max(file.originalSize ?? 0, file.size ?? 0);
        if (++entries > job.maxEntries || total > job.maxSize || names.has(file.name)) {
          throw new Error('Backup duplicado ou acima do limite.');
        }
        names.add(file.name);
        return true;
      },
    });
    let actualTotal = 0;
    for (const bytes of Object.values(value)) {
      actualTotal += bytes.byteLength;
      if (actualTotal > job.maxSize) {
        throw new Error('Backup acima do limite seguro.');
      }
    }
    self.postMessage({ value }, { transfer: [...new Set(Object.values(value).map(bytes => bytes.buffer))] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Arquivo inválido.' });
  }
};
