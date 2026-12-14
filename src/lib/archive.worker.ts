import { unzipSync, zipSync } from 'fflate';

type Job = { kind: 'zip'; files: Record<string, Uint8Array> } |
  { kind: 'unzip'; data: Uint8Array; maxEntries: number; maxSize: number };

self.onmessage = ({ data: job }: MessageEvent<Job>) => {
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
        total += file.originalSize;
        if (++entries > job.maxEntries || total > job.maxSize || names.has(file.name)) {
          throw new Error('Backup duplicado ou acima do limite.');
        }
        names.add(file.name);
        return true;
      },
    });
    self.postMessage({ value }, { transfer: [...new Set(Object.values(value).map(bytes => bytes.buffer))] });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Arquivo inválido.' });
  }
};
