/** The files that a page uses and that may still be on their way: the pages come from Drive first. */
import { DRIVE_STATE_EVENT, loadDriveState } from './driveSync';
import { extractMediaId, listMediaIds } from './mediaStore';
import { loadSupabaseState } from './supabaseSync';

export type MissingMediaReason =
  | 'locked'
  | 'drive-coming'
  | 'drive-stuck'
  | 'drive-missing'
  | 'drive-off-hybrid'
  | 'local-only';

/** A file that a page uses and that does not open because this device does not have it. */
export class FileNotHere extends Error {
  /** It is on Drive, on its way here. */
  readonly coming: boolean;
  readonly reason: MissingMediaReason;
  constructor(message: string, coming = false, reason: MissingMediaReason = 'local-only') {
    super(message);
    this.coming = coming;
    this.reason = reason;
  }
}

/** What there is to say of a file that could not be read. */
export async function whyNotHere(src: string): Promise<FileNotHere> {
  const id = extractMediaId(src) ?? '';
  if ((await listMediaIds()).has(id)) {
    return new FileNotHere(
      'O arquivo está protegido pelo PIN de outra página. Abra essa página antes.',
      false,
      'locked',
    );
  }
  const { enabled, remoteMedia, stuck } = loadDriveState();
  if (enabled && remoteMedia?.[id]) {
    if (stuck?.[id]?.way === 'down') {
      return new FileNotHere(
        `Não foi possível baixar do Google Drive: ${stuck[id].why}`,
        false,
        'drive-stuck',
      );
    }
    return new FileNotHere(
      'O arquivo está no Drive e ainda não chegou aqui. Ele abre sozinho quando chegar.',
      true,
      'drive-coming',
    );
  }
  if (enabled) {
    return new FileNotHere(
      'O arquivo não está neste aparelho nem no Drive. Se outro aparelho ainda estiver enviando, ele abre sozinho quando chegar.',
      false,
      'drive-missing',
    );
  }
  if (loadSupabaseState().enabled) {
    return new FileNotHere(
      'Este arquivo fica no Google Drive (o Supabase sincroniza apenas textos). Conecte o Google Drive neste aparelho para exibir.',
      false,
      'drive-off-hybrid',
    );
  }
  return new FileNotHere('O arquivo não está neste aparelho.', false, 'local-only');
}

/** Calls back each time Drive sync state updates (enabled, remoteMedia, stuck, etc.). */
export function onDriveStateUpdated(back: () => void): () => void {
  window.addEventListener(DRIVE_STATE_EVENT, back);
  return () => window.removeEventListener(DRIVE_STATE_EVENT, back);
}

/** Opens the sync modal from anywhere in the app (mobile or desktop). */
export function dispatchOpenSync(): void {
  window.dispatchEvent(new Event('pore:open-sync'));
}

/** Requests a Drive media check/sync when a page or library screen notices missing attachments. */
export function dispatchRequestMediaSync(opts?: { manual?: boolean; mediaIds?: string[] }): void {
  window.dispatchEvent(new CustomEvent('pore:request-media-sync', { detail: opts }));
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
