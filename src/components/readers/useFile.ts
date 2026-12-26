import { useEffect, useRef, useState } from 'react';
import type { ReadableFile } from '../../lib/fileKinds';
import { addressOf } from '../../lib/heldBytes';
import { openWhenHere, whyNotHere } from '../../lib/mediaArrival';

export type FileRead<T> = { status: 'reading' } | { status: 'broken'; why: string } | { status: 'ready'; value: T };

/** Loads a file and reads it into what a reader shows. `read` is taken from the first render. */
export function useFile<T>(
  file: ReadableFile,
  read: (blob: Blob) => Promise<T>,
  dispose?: (value: T) => void,
): FileRead<T> {
  const [state, setState] = useState<FileRead<T> & { key: string }>({ status: 'reading', key: file.key });
  const latest = useRef({ file, read, dispose });
  latest.current = { file, read, dispose };

  useEffect(() => {
    let gone = false;
    const { file: from, read: by, dispose: release } = latest.current;
    const stop = openWhenHere(from.key, async () => {
      try {
        const blob = await from.load();
        if (gone) return true;
        if (!blob) throw await whyNotHere(from.key);
        const value = await by(blob);
        if (gone) {
          release?.(value);
          return true;
        }
        setState({ status: 'ready', value, key: from.key });
        return true;
      } catch (err) {
        const why = err instanceof Error && /[a-zà-ú] /i.test(err.message) ? err.message : 'O arquivo pode estar danificado.';
        if (!gone) setState({ status: 'broken', why, key: from.key });
        return false;
      }
    });
    return () => {
      gone = true;
      stop();
    };
  }, [file.key]);

  return state.key === file.key ? state : { status: 'reading' };
}

/** An address for a file, for the elements that need one. */
export function useFileUrl(file: ReadableFile): FileRead<string> {
  const own = file.url;
  const read = useFile(
    own ? { ...file, load: async () => new Blob() } : file,
    async (blob) =>
      own ?? addressOf(blob.type === file.mime || !file.mime ? blob : blob.slice(0, blob.size, file.mime)),
    (url) => {
      if (url && url !== own && url.startsWith('blob:')) URL.revokeObjectURL(url);
    },
  );
  const url = read.status === 'ready' ? read.value : null;
  useEffect(() => (url && url !== own ? () => URL.revokeObjectURL(url) : undefined), [own, url]);
  return read;
}

/** Addresses for pictures found inside a file, kept while they are shown. */
export function useBlobUrls(blobs: readonly Blob[]): ReadonlyMap<Blob, string> {
  const [urls, setUrls] = useState<ReadonlyMap<Blob, string>>(new Map());
  useEffect(() => {
    const made = new Map(blobs.map((blob) => [blob, addressOf(blob)]));
    setUrls(made);
    return () => made.forEach((url) => URL.revokeObjectURL(url));
  }, [blobs]);
  return urls;
}
