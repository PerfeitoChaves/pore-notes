/** The files that a page uses and that may still be on their way: the pages come from Drive first. */
import { loadDriveState } from './driveSync';
import { extractMediaId, listMediaIds } from './mediaStore';

/** A file that a page uses and that does not open because this device does not have it. */
export class FileNotHere extends Error {
  /** It is on Drive, on its way here. */
  readonly coming: boolean;
  constructor(message: string, coming = false) {
    super(message);
    this.coming = coming;
  }
}

/** What there is to say of a file that could not be read. */
export async function whyNotHere(src: string): Promise<FileNotHere> {
  const id = extractMediaId(src) ?? '';
  if ((await listMediaIds()).has(id)) {
    return new FileNotHere('O arquivo está protegido pelo PIN de outra página. Abra essa página antes.');
  }
  const { enabled, remoteMedia } = loadDriveState();
  if (enabled && remoteMedia?.[id]) {
    return new FileNotHere('O arquivo está no Drive e ainda não chegou aqui. Ele abre sozinho quando chegar.', true);
  }
  return new FileNotHere(enabled
    ? 'O arquivo não está neste aparelho nem no Drive. Se outro aparelho ainda estiver enviando, ele abre sozinho quando chegar.'
    : 'O arquivo não está neste aparelho.');
}

/** Calls back each time this file comes to this device, or changes in it. Gives how to stop. */
export function onMediaUpdated(src: string, back: () => void): () => void {
  const id = extractMediaId(src);
  const listen = (evt: Event) => {
    const ids = (evt as CustomEvent<{ ids?: string[] }>).detail?.ids;
    if (id && (!ids || ids.includes(id))) back();
  };
  window.addEventListener('pore:media-updated', listen);
  return () => window.removeEventListener('pore:media-updated', listen);
}

/**
 * Opens a file and, for as long as `open` says that it could not, opens it again each time it changes
 * here. `open` does not reject. Gives how to stop.
 */
export function openWhenHere(src: string, open: () => Promise<boolean>): () => void {
  let settled = false;
  let last = Promise.resolve();
  const attempt = () => {
    last = last.then(async () => {
      if (!settled && (await open())) settled = true;
    });
  };
  const off = onMediaUpdated(src, attempt);
  attempt();
  return () => {
    settled = true;
    off();
  };
}
