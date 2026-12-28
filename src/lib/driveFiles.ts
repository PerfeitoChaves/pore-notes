/**
 * The files of the pages on Google Drive: which go, which come, and which are erased there or here.
 * It runs once the pages are through, so nothing in here holds them back. A file that cannot go or
 * come is written down and waits for its turn, while the others go on.
 */
import type { Note } from '../types/note';
import { logDiagnostic } from './diagnostics';
import { DriveAuthError, DriveDropError, DriveFullError, DriveOffError, hashText, pool } from './driveShared';
import type { DriveSyncState } from './driveSync';
import { mediaInUse } from './mediaRefs.ts';
import {
  deleteMediaRecordsByIds,
  getRawMediaRecord,
  listMediaIds,
  putRawMediaRecords,
  readMediaHeads,
  type MediaHead,
  type StoredMediaRecord,
} from './mediaStore';
import { readMediaHistory } from './versionHistory';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const LEFT_OPEN = 'Está sem proteção neste aparelho. Abra a página dele com o PIN para proteger e enviar.';
const HALF_THERE = 'O outro aparelho ainda não terminou de enviar este arquivo.';

/** A file that did not go or come. */
export interface StuckFile {
  /** What it is called or, for one that did not come, the page that waits for it. */
  name: string;
  way: 'up' | 'down';
  why: string;
  tries: number;
  /** When it is tried again. Zero is for one that waits for something else to happen. */
  next: number;
  /** How it was locked when it did not go. Locked anew, it does not wait. */
  rev?: string;
}

/** What Drive says of a file: the page it belongs to and how it is locked. */
export interface FileVersion {
  owner: string;
  rev: string;
}

export interface FilesPass {
  /** Kept up to date here. While `media` has a file, Drive has the version that both agreed on. */
  state: DriveSyncState;
  /** File → where it is on Drive. */
  remote: Map<string, string>;
  versions: Record<string, FileVersion>;
  /** Erased from Drive since the last pass. */
  removed: Set<string>;
  /** Everything on Drive was listed, and not only what changed. */
  full: boolean;
  /** False when hybrid text sync has not completed yet, so missing notes must not prune Drive media. */
  allowRemotePrune?: boolean;
  /** The person asked for it now, so no file waits for its turn. */
  asked: boolean;
  /** The pages that came and the ones that went in this pass. */
  came: Set<string>;
  sent: Set<string>;
  /** Pages edited here while theirs came: they, and what is theirs, wait for the next pass. */
  unsettled: Set<string>;
  /** Another version of a page was kept in the history. */
  conflicts: boolean;
  pages: () => Promise<Map<string, Note>>;
  /** Another pass waits for this one to end, maybe with an edit to send. */
  hurry: () => boolean;
  /** Gives where it is on Drive, or nothing when the rest of it was left for the next pass. */
  send: (rec: StoredMediaRecord, version: FileVersion, fileId?: string) => Promise<string | undefined>;
  fetch: (fileId: string) => Promise<StoredMediaRecord>;
  erase: (fileId: string) => Promise<void>;
}

/** The content of a file never changes, only how it is locked. */
const revision = (iv?: string) => (iv ? hashText(iv) : 'plain');

const isFatal = (error: unknown) => error instanceof DriveAuthError || error instanceof DriveOffError;

/** Rejects only once `pass.state` says all that was done. */
export async function syncFiles(pass: FilesPass): Promise<void> {
  const { state, remote, versions } = pass;
  const stuck = (state.stuck ??= {});
  const started = Date.now();
  const notes = await pass.pages();
  const use = mediaInUse(notes.values());
  const here = await listMediaIds();
  let heads = new Map<string, MediaHead>();

  const isCited = (id: string) => use.open.has(id) || use.locked.has(id);
  const isUsed = (id: string) => isCited(id) || use.silent.has(versions[id]?.owner || heads.get(id)?.owner || '');
  /** The page that the file is locked with, if it has a PIN. */
  const pageOf = (id: string) => notes.get(versions[id]?.owner ?? '') ?? notes.get(heads.get(id)?.owner ?? '');
  /** It failed, and its turn did not come yet. */
  const waits = (id: string) => !pass.asked && (stuck[id]?.next ?? 0) > started;

  // Looking at every file takes long: between the full passes, only at the ones that may have changed.
  const moved = new Set([...pass.came, ...pass.sent]);
  const inMoved = mediaInUse([...moved].flatMap((id) => notes.get(id) ?? []));
  const mayDiffer = (id: string) =>
    inMoved.open.has(id) || inMoved.locked.has(id) || moved.has(versions[id]?.owner ?? '') ||
    (!waits(id) && (!remote.has(id) || !state.media[id] || Boolean(stuck[id] ?? state.uploads?.[id])));
  heads = await readMediaHeads(pass.full ? undefined : [...here].filter((id) => isUsed(id) && mayDiffer(id)));

  /** No page uses it. Which ones a silent page has only shows when every file is looked at. */
  const isLost = (id: string) => !isUsed(id) && (pass.full || !use.silent.size);
  for (const [id, { way }] of Object.entries(stuck)) {
    if (isLost(id) || !(way === 'up' ? here : remote).has(id)) delete stuck[id];
  }

  const agree = (id: string) => {
    state.media[id] = remote.get(id)!;
    delete stuck[id];
  };
  const theirsFits = (id: string) =>
    Boolean(versions[id].rev) && (versions[id].rev !== 'plain') === Boolean(pageOf(id)?.lock);
  /** Whether the right one is the one here, when each side has it locked in its own way. */
  const isOurs = ({ id, iv }: MediaHead) => {
    const page = pageOf(id);
    // A page that came has its files locked its way, and so are they on Drive.
    if (page && pass.came.has(page.id)) return false;
    if (Boolean(iv) !== Boolean(page?.lock)) return false;
    // It changed here: now, or in a pass in which it could not go.
    if (state.media[id] || (page && pass.sent.has(page.id)) || stuck[id]?.rev === revision(iv)) return true;
    return !theirsFits(id);
  };
  const isLeftOpen = ({ id, owner, iv }: MediaHead) =>
    !iv && (notes.has(owner) ? Boolean(notes.get(owner)!.lock) : use.locked.has(id) && !use.open.has(id));

  const waiting = new Map<string, string>();
  const nameOf = (id: string, way: 'up' | 'down') => {
    if (way === 'up') return heads.get(id)!.iv ? 'Anexo protegido' : heads.get(id)!.name;
    if (!waiting.size) {
      for (const page of notes.values()) {
        const { open, locked } = mediaInUse([page]);
        for (const file of [...open, ...locked]) {
          waiting.set(file, page.lock ? 'Página privada' : page.title.trim() || 'Sem título');
        }
      }
    }
    return waiting.get(id) ?? 'Página privada';
  };
  /** Writes down why it stays, and the pause until the next try: five times the last one, up to `most`. */
  const hold = (id: string, way: 'up' | 'down', why: string, most = 0, tried = false) => {
    const tries = (stuck[id]?.way === way ? stuck[id].tries : 0) + Number(tried);
    stuck[id] = {
      name: nameOf(id, way), way, why, tries,
      next: most && Date.now() + Math.min(most, MINUTE * 5 ** Math.max(0, tries - 1)),
      ...(way === 'up' ? { rev: revision(heads.get(id)!.iv) } : {}),
    };
    if (tried) logDiagnostic('warn', 'sync', `Arquivo não ${way === 'up' ? 'enviado' : 'recebido'}: ${why}`);
  };

  const up: string[] = [];
  const down: string[] = [];
  for (const head of heads.values()) {
    const { id, iv, owner } = head;
    if (remote.has(id) && versions[id].rev === revision(iv)) agree(id);
    else if (!isUsed(id) || pass.unsettled.has(pageOf(id)?.id ?? '')) continue;
    else if (remote.has(id) && !isOurs(head)) {
      if (theirsFits(id)) down.push(id);
    } else if (isLeftOpen(head)) hold(id, 'up', LEFT_OPEN);
    // One that nothing opens any more stays where it is.
    else if (!iv || notes.get(owner)?.lock) up.push(id);
  }
  const away = [...remote.keys()].filter((id) => !here.has(id));
  // The other version of a page, in the history, may show a file that no page uses.
  const history = (pass.full || pass.conflicts) && !away.every(isUsed) ? await readMediaHistory(notes) : null;
  for (const id of away) {
    const page = notes.get(versions[id].owner);
    if (!(isUsed(id) || history?.references.has(id)) || pass.unsettled.has(page?.id ?? '')) continue;
    if (page && versions[id].rev && !theirsFits(id)) hold(id, 'down', HALF_THERE);
    else down.push(id);
  }

  let halt = undefined as Error | undefined;
  /** Each file by itself. What is wrong with Drive, or with the way to it, stops the ones left. */
  const each = async (way: 'up' | 'down', ids: string[], move: (id: string) => Promise<void>) => {
    const changed = (id: string) => here.has(id) && remote.has(id);
    const tries = (id: string) => stuck[id]?.tries ?? 0;
    const turn = ids
      .filter((id) => !waits(id) || stuck[id].way !== way ||
        (way === 'up' && stuck[id].rev !== revision(heads.get(id)!.iv)))
      .sort((a, b) => Number(changed(b)) - Number(changed(a)) || tries(a) - tries(b));
    let stop: Error | undefined;
    let done = 0;
    await pool(turn, 3, async (id) => {
      stop ??= halt;
      const tried = !stop;
      // The next pass finds these by itself. One that changed must be seen to in this one.
      if (tried && done && !changed(id) && pass.hurry()) return;
      try {
        if (stop) throw stop;
        await move(id);
        done += 1;
      } catch (error) {
        const reason = error instanceof Error ? error : new Error(String(error));
        const dropped = reason instanceof DriveDropError;
        if (dropped || isFatal(reason)) halt ??= reason;
        if (reason instanceof DriveFullError) stop ??= reason;
        hold(id, way, reason.message, dropped ? 5 * MINUTE : 6 * 60 * MINUTE, tried);
      }
    });
  };

  await Promise.all([
    each('down', down, async (id) => {
      const rec = await pass.fetch(remote.get(id)!);
      if (rec.id !== id) throw new Error('O arquivo no Drive não é o que a página usa.');
      if (!rec.encrypted && notes.get(rec.ownerNoteId ?? '')?.lock) throw new Error(HALF_THERE);
      const now = (await readMediaHeads([id])).get(id);
      // It changed here while it came: the next pass sees which one is right.
      if (Boolean(now) !== here.has(id) || now?.iv !== heads.get(id)?.iv) return;
      await putRawMediaRecords([rec]);
      here.add(id);
      agree(id);
    }),
    each('up', up, async (id) => {
      const { iv, owner } = heads.get(id)!;
      const rec = await getRawMediaRecord(id);
      if (!rec || rec.encrypted?.iv !== iv) return;
      // Tried here, or it would pass for a connection that dropped.
      await rec.blob?.slice(0, 1).arrayBuffer().catch(() => {
        throw new Error('Este aparelho não consegue mais ler o arquivo.');
      });
      const version = { owner, rev: revision(iv) };
      const fileId = await pass.send(rec, version, remote.get(id));
      if (!fileId) return;
      remote.set(id, fileId);
      versions[id] = version;
      agree(id);
    }),
  ]);

  for (const id of Object.keys(state.uploads ?? {})) if (isLost(id) || !here.has(id)) delete state.uploads![id];
  for (const id of Object.keys(state.media)) if (!here.has(id) && !remote.has(id)) delete state.media[id];
  if (!halt && !pass.unsettled.size) await eraseUnused();
  if (isFatal(halt)) throw halt;

  /** What was erased here goes from Drive, and the other way round; and so does what nobody claims. */
  async function eraseUnused() {
    if (pass.allowRemotePrune === false) return;
    if (pass.full) {
      // Versions up to 1.0.132 left on Drive the files of the pages they deleted. They wait for a day,
      // for a page that uses one may still be on its way from another device.
      const unused: Record<string, number> = {};
      for (const id of remote.keys()) {
        const from = state.unused?.[id];
        const isLeft = from === 0 ? !here.has(id) : !notes.has(versions[id].owner);
        if (!isUsed(id) && isLeft) unused[id] = from ?? Date.now() + DAY;
      }
      state.unused = unused;
    }
    const erased = Object.keys(state.media).filter((id) => !isUsed(id) && here.has(id) !== remote.has(id) &&
      (!here.has(id) || pass.full || pass.removed.has(id)));
    const due = pass.full ? Object.keys(state.unused!).filter((id) => state.unused![id] <= Date.now()) : [];
    const ids = [...new Set([...erased, ...due])];
    if (!ids.length) return;

    // Once more, for this has no way back: the pages, their versions and the files, as they are now.
    const pages = await pass.pages();
    const inUse = mediaInUse(pages.values());
    const shown = await readMediaHistory(pages);
    const silent = new Set([...inUse.silent, ...shown.protectedOwners]);
    const still = await readMediaHeads(ids);
    /** Erased here, and to be erased from Drive in one of the next full passes. */
    const later = (id: string) => {
      delete state.media[id];
      state.unused = { ...state.unused, [id]: 0 };
    };
    await pool(ids, 4, async (id) => {
      const head = still.get(id);
      const owner = versions[id]?.owner || head?.owner || '';
      const rev = versions[id]?.rev || revision(head?.iv);
      if (Boolean(head) !== here.has(id) || inUse.open.has(id) || inUse.locked.has(id) || inUse.silent.has(owner)) return;
      // A locked one is only of its page. An open one may be in any that does not say what it uses.
      if (shown.references.has(id) || (rev === 'plain' ? silent.size : silent.has(owner))) {
        if (!head) later(id);
        return;
      }
      try {
        if (remote.has(id)) await pass.erase(remote.get(id)!);
        remote.delete(id);
        delete versions[id];
        if (head) await deleteMediaRecordsByIds([id]);
        delete state.media[id];
        delete state.unused?.[id];
      } catch (error) {
        if (isFatal(error)) halt = error as Error;
        else if (!head) later(id);
      }
    });
  }
}
