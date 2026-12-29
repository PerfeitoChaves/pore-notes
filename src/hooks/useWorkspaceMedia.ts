import { useCallback, useEffect, useRef, useState } from 'react';
import { IMAGE_HEAD_BYTES, readImageSize, type ImageSize } from '../lib/imageSize';
import { onDriveStateUpdated } from '../lib/mediaArrival';
import { inspectWorkspaceMedia, type MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { listAllRawMediaRecords } from '../lib/mediaStore';
import type { Note } from '../types/note';

/** Every file the visible pages keep, read again by itself whenever that can have changed. */
export function useWorkspaceMedia(notes: Note[], unlockedIds: Set<string>) {
  const [items, setItems] = useState<MediaDiagnosticItem[] | null>(null);
  const [missingIds, setMissingIds] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const seq = useRef(0);
  const latest = useRef({ notes, unlockedIds });
  latest.current = { notes, unlockedIds };

  const load = useCallback(async () => {
    const id = ++seq.current;
    setError(false);
    try {
      const report = await inspectWorkspaceMedia(latest.current.notes, latest.current.unlockedIds);
      if (id === seq.current) {
        setItems(report.items);
        setMissingIds(report.missingIds);
      }
    } catch {
      if (id === seq.current) setError(true);
    }
  }, []);

  // Pages coming, going, being edited, locked or unlocked. Typing in a page next
  // to this screen would ask on every key, so it waits for a pause.
  const read = useRef(false);
  useEffect(() => {
    if (!read.current) {
      read.current = true;
      void load();
      return;
    }
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load, notes, unlockedIds]);

  const resetMediaScan = useCallback(() => {
    seq.current++;
    read.current = false;
  }, []);

  // Files that arrived on their own (another device, another window) or Drive status changed.
  useEffect(() => {
    const again = () => void load();
    const onVisible = () => {
      if (document.visibilityState === 'visible') again();
    };
    const offDrive = onDriveStateUpdated(again);
    window.addEventListener('pore:media-updated', again);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      resetMediaScan();
      offDrive();
      window.removeEventListener('pore:media-updated', again);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, resetMediaScan]);

  return { items, missingIds, error, reload: load };
}

/** Sizes already read; a file never changes under the same id. */
const sizes = new Map<string, ImageSize | null>();

/** The size of each picture, or null while they are being read. */
export function useImageSizes(images: MediaDiagnosticItem[] | null) {
  const [, setReads] = useState(0);
  const missing = images?.some((item) => !item.encrypted && !sizes.has(item.id)) ?? true;

  useEffect(() => {
    if (!images || !missing) return;
    let gone = false;
    const wanted = new Set(images.map((item) => item.id));
    void (async () => {
      const records = (await listAllRawMediaRecords().catch(() => [])).filter(
        (record) => wanted.has(record.id) && !sizes.has(record.id),
      );
      for (let i = 0; i < records.length; i += 24) {
        await Promise.all(
          records.slice(i, i + 24).map(async ({ id, blob }) => {
            let size: ImageSize | null = null;
            for (const bytes of IMAGE_HEAD_BYTES) {
              const head = await blob?.slice(0, bytes).arrayBuffer().catch(() => null);
              size = head ? readImageSize(new Uint8Array(head)) : null;
              if (size || !head || head.byteLength < bytes) break;
            }
            sizes.set(id, size);
          }),
        );
      }
      for (const id of wanted) if (!sizes.has(id)) sizes.set(id, null);
      if (!gone) setReads((n) => n + 1);
    })();
    return () => {
      gone = true;
    };
  }, [images, missing]);

  /** For formats whose header is not read (SVG, AVIF): the browser knows once it is drawn. */
  const learn = useCallback((id: string, size: ImageSize) => {
    if (sizes.get(id) || !size.width || !size.height) return;
    sizes.set(id, size);
    setReads((n) => n + 1);
  }, []);

  return { ready: images !== null && !missing, sizeOf: (id: string) => sizes.get(id) ?? undefined, learn };
}
