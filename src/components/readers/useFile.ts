import { useEffect, useRef, useState } from 'react';
import type { ReadableFile } from '../../lib/fileKinds';

export type FileRead<T> = { status: 'reading' } | { status: 'broken'; why: string } | { status: 'ready'; value: T };

/** Loads a file and reads it into what a reader shows. `read` is taken from the first render. */
export function useFile<T>(file: ReadableFile, read: (blob: Blob) => Promise<T>): FileRead<T> {
  const [state, setState] = useState<FileRead<T> & { key: string }>({ status: 'reading', key: file.key });
  const latest = useRef({ file, read });
  latest.current = { file, read };

  useEffect(() => {
    let gone = false;
    const { file: from, read: by } = latest.current;
    void (async () => {
      try {
        const blob = await from.load();
        if (!blob) throw new Error('O arquivo não está neste aparelho.');
        const value = await by(blob);
        if (!gone) setState({ status: 'ready', value, key: from.key });
      } catch (err) {
        const why = err instanceof Error && /[a-zà-ú] /i.test(err.message) ? err.message : 'O arquivo pode estar danificado.';
        if (!gone) setState({ status: 'broken', why, key: from.key });
      }
    })();
    return () => {
      gone = true;
    };
  }, [file.key]);

  return state.key === file.key ? state : { status: 'reading' };
}

/** An address for a file, for the elements that need one. */
export function useFileUrl(file: ReadableFile): FileRead<string> {
  const read = useFile(file, async (blob) =>
    URL.createObjectURL(blob.type === file.mime || !file.mime ? blob : new Blob([blob], { type: file.mime })),
  );
  const url = read.status === 'ready' ? read.value : null;
  useEffect(() => (url ? () => URL.revokeObjectURL(url) : undefined), [url]);
  return read;
}

/** Addresses for pictures found inside a file, kept while they are shown. */
export function useBlobUrls(blobs: readonly Blob[]): ReadonlyMap<Blob, string> {
  const [urls, setUrls] = useState<ReadonlyMap<Blob, string>>(new Map());
  useEffect(() => {
    const made = new Map(blobs.map((blob) => [blob, URL.createObjectURL(blob)]));
    setUrls(made);
    return () => made.forEach((url) => URL.revokeObjectURL(url));
  }, [blobs]);
  return urls;
}
