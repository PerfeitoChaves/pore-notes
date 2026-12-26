import {
  COFRE_ROOT,
  CofreError,
  askCofre,
  changeCofre,
  cofre,
  cofreFileUrl,
  cofreHeaders,
  endCofreWork,
  keepCofreThumb,
  refreshCofre,
  whyOf,
  type CofreItem,
  type CofreNotice,
} from './cofre';
import { readerOf, type ReadableFile } from './fileKinds';
import { HeldBytes } from './heldBytes';
import type { ImageSize } from './imageSize';
import { downloadBlob, formatFileSize } from './mediaStore';
import { drawPdfPage, openPdf } from './pdf';
import { THUMB_SIDE } from './thumbs';

/**
 * Files on their way into the Cofre and out of it, and the small pictures of
 * those inside. Nothing here writes a file's name anywhere but on the screen.
 */

/* ── What Chromium has and TypeScript does not know of ── */

interface Removable {
  remove?: () => Promise<void>;
  requestPermission?: (about: { mode: 'readwrite' }) => Promise<PermissionState>;
}
type FileHandle = FileSystemFileHandle & Removable;
type FolderHandle = FileSystemDirectoryHandle & Removable & { values(): AsyncIterable<FileHandle | FolderHandle> };
type Droppable = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileHandle | FolderHandle | null> };

const windows = window as unknown as {
  showOpenFilePicker?: (about: { multiple: boolean }) => Promise<FileHandle[]>;
  showDirectoryPicker?: (about: { mode: 'read' | 'readwrite' }) => Promise<FolderHandle>;
  showSaveFilePicker?: (about: { suggestedName: string }) => Promise<FileHandle>;
};

export const canPickFolder = () => Boolean(windows.showDirectoryPicker);

/** What the person chose; `gaveUp` when they closed the window without choosing. */
async function chosen<T>(asking: Promise<T>): Promise<T | 'gaveUp'> {
  try {
    return await asking;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'gaveUp';
    throw error;
  }
}

/* ── Going in ── */

/** A file on its way in. */
interface Incoming {
  file: File;
  folder: string;
  /** The hold on the file itself, which can delete it afterwards. */
  handle?: FileHandle;
  /** The folders it is in, from the one that was given to its own. */
  inside: FolderHandle[];
}

export interface Original extends Incoming {
  handle: FileHandle;
  /** Its copy in the Cofre. */
  id: string;
}

type Troubles = CofreNotice['troubles'];
export interface Arrival {
  files: Incoming[];
  troubles: Troubles;
}

let stop = new AbortController();

/** Stops what is going in, out or away. What is done stays done. */
export const stopCofreWork = () => stop.abort();

/** Made by the system in every folder. They are not files of anyone's, and one keeps small pictures of the others. */
const BY_THE_SYSTEM = /^(thumbs\.db|desktop\.ini|\.ds_store)$/i;

async function look(handle: FileHandle | FolderHandle, inside: FolderHandle[], found: Arrival): Promise<void> {
  if (stop.signal.aborted || BY_THE_SYSTEM.test(handle.name)) return;
  try {
    if (handle.kind === 'file') {
      const file = await handle.getFile();
      found.files.push({ file, folder: inside.map((folder) => folder.name).join('/'), handle, inside });
      return;
    }
    const within = [...inside, handle];
    for await (const one of handle.values()) await look(one, within, found);
  } catch {
    found.troubles.push({ name: handle.name, why: 'não deu para ler' });
  }
}

async function arrivalOf(handles: (FileHandle | FolderHandle)[]): Promise<Arrival> {
  const found: Arrival = { files: [], troubles: [] };
  for (const handle of handles) await look(handle, [], found);
  return found;
}

export const plainArrival = (files: File[]): Arrival => ({
  files: files.map((file) => ({ file, folder: '', inside: [] })),
  troubles: [],
});

/** What was dropped, folders and all. To be called inside the event: after it, the browser forgets. */
export async function takeDrop(data: DataTransfer): Promise<Arrival> {
  const dropped = Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .map((item: Droppable) => ({
      file: item.getAsFile(),
      isFolder: Boolean(item.webkitGetAsEntry?.()?.isDirectory),
      handle: item.getAsFileSystemHandle?.().catch(() => null),
    }));
  const found: Arrival = { files: [], troubles: [] };
  for (const { file, isFolder, handle } of dropped) {
    const held = await handle;
    if (held) await look(held, [], found);
    else if (isFolder) found.troubles.push({ name: file?.name ?? 'Pasta', why: 'este navegador não abre pastas, use a janela do pore.' });
    else if (file) found.files.push({ file, folder: '', inside: [] });
  }
  return found;
}

/** What the person chose, still to be looked through: a folder can have thousands of files. */
export type Choice = (() => Promise<Arrival>) | 'gaveUp';

/** Asks for files. Null where only the plain way of asking works. */
export async function pickFiles(): Promise<Choice | null> {
  if (!windows.showOpenFilePicker) return null;
  try {
    const handles = await chosen(windows.showOpenFilePicker({ multiple: true }));
    return handles === 'gaveUp' ? handles : () => arrivalOf(handles);
  } catch {
    return null;
  }
}

export async function pickFolder(): Promise<Choice> {
  const handle = await chosen(windows.showDirectoryPicker!({ mode: 'read' }));
  return handle === 'gaveUp' ? handle : () => arrivalOf([handle]);
}

/** Everything of one go. What comes while it runs joins it. */
interface Round {
  waiting: Incoming[];
  /** What is in the Cofre or on its way, to not take a file twice. */
  known: Set<string>;
  count: number;
  bytes: number;
  /** Files dealt with, and their bytes. */
  past: number;
  sent: number;
  added: number;
  already: number;
  /** Stored and not on the screen yet: drawing the list again for each of thousands would take longer than storing them. */
  fresh: CofreItem[];
  shownAt: number;
  originals: Original[];
  troubles: Troubles;
}

let round: Round | null = null;

/** Only one thing goes on at a time, and only what goes in can be joined by more. */
export const WAIT = 'Espere terminar o que está em andamento.';

const files = (n: number) => (n === 1 ? '1 arquivo' : `${n} arquivos`);
const markOf = (folder: string, name: string, size: number, modified: number) =>
  JSON.stringify([folder, name, size, modified]);

/** Sends one file. Not with fetch, which does not tell how much of it has gone. */
function send({ file, folder }: Incoming, onSent: (bytes: number) => void): Promise<CofreItem> {
  const { signal } = stop;
  return new Promise((done, fail) => {
    const metaBytes = new TextEncoder().encode(
      JSON.stringify({ name: file.name, type: file.type, modified: String(file.lastModified), folder }),
    );
    let metaBin = '';
    for (let i = 0; i < metaBytes.length; i++) metaBin += String.fromCharCode(metaBytes[i]);
    const request = new XMLHttpRequest();
    const cancel = () => request.abort();
    signal.addEventListener('abort', cancel);
    request.open('POST', `${COFRE_ROOT}add`);
    for (const [name, value] of Object.entries(cofreHeaders())) request.setRequestHeader(name, value);
    request.setRequestHeader('X-Pore-Meta', btoa(metaBin));
    request.responseType = 'json';
    request.upload.onprogress = (e) => onSent(e.loaded);
    request.onloadend = () => {
      signal.removeEventListener('abort', cancel);
      const said = request.response as { ok: true; item: CofreItem } | { ok: false; code: string; error: string } | null;
      if (said?.ok) done(said.item);
      else fail(new CofreError(said?.code ?? 'cut', said?.error ?? 'não deu para ler o arquivo até o fim'));
    };
    request.send(file);
  });
}

function show(now: Round, atOnce: boolean): void {
  if (now.fresh.length === 0 || (!atOnce && performance.now() - now.shownAt < 500)) return;
  changeCofre({ items: [...cofre().items, ...now.fresh] });
  now.fresh = [];
  now.shownAt = performance.now();
}

async function run(now: Round): Promise<void> {
  while (now.waiting.length > 0 && !stop.signal.aborted) {
    const one = now.waiting.shift()!;
    const tell = (bytes: number) => {
      changeCofre({
        work: {
          way: 'in',
          name: one.file.name,
          at: now.past + 1,
          count: now.count,
          done: now.bytes > 0 ? Math.min(1, (now.sent + bytes) / now.bytes) : 0,
        },
      });
      // Those already in do not wait for a long one to end.
      show(now, false);
    };
    tell(0);
    try {
      const item = await send(one, tell);
      now.added++;
      now.fresh.push(item);
      if (one.handle) now.originals.push({ ...one, handle: one.handle, id: item.id });
    } catch (error) {
      if (stop.signal.aborted || cofre().phase !== 'open') break;
      now.troubles.push({ name: one.file.name, why: whyOf(error) });
      // The others would end the same way.
      if (error instanceof CofreError && error.code === 'no-room') break;
    }
    now.past++;
    now.sent += one.file.size;
  }
}

/** Looks through what was given and stores it, one after the other. Leaves on the screen what came of it. */
export async function storeFiles(find: () => Promise<Arrival>): Promise<void> {
  if (!cofre().work) {
    stop = new AbortController();
    changeCofre({ work: { way: 'in', name: '', at: 0, count: 0, done: 0 } });
  }
  let arrival: Arrival | null = null;
  try {
    const found = await find();
    if (!stop.signal.aborted) {
      const full = tooMuchFor(found);
      if (full) throw new CofreError('no-room', full);
      arrival = found;
    }
  } finally {
    // What was already going in goes on.
    if (!arrival && !round) endCofreWork();
  }
  if (!arrival) return;
  const mine = !round;
  if (!round) {
    round = {
      waiting: [],
      known: new Set(cofre().items.map((item) => markOf(item.folder, item.name, item.size, item.modified))),
      count: 0,
      bytes: 0,
      past: 0,
      sent: 0,
      added: 0,
      already: 0,
      fresh: [],
      shownAt: performance.now(),
      originals: [],
      troubles: [],
    };
  }
  const now = round;
  now.troubles.push(...arrival.troubles);
  for (const one of arrival.files) {
    const mark = markOf(one.folder, one.file.name, one.file.size, one.file.lastModified);
    if (now.known.has(mark)) {
      now.already++;
      continue;
    }
    now.known.add(mark);
    now.waiting.push(one);
    now.count++;
    now.bytes += one.file.size;
  }
  if (!mine) return;

  await run(now);
  round = null;
  if (cofre().phase !== 'open') {
    changeCofre({ work: null, cut: `Trancou no meio: ${now.added} de ${files(now.count)} já tinham entrado. Solte tudo de novo para continuar, o que já entrou não repete.` });
    return;
  }
  show(now, true);
  await refreshCofre().catch(() => {});
  const before = cofre().notice?.originals ?? [];
  const originals = [...before, ...now.originals];
  changeCofre({ notice: { text: storedText(now), troubles: now.troubles, originals } });
  endCofreWork();
}

function storedText({ added, already, count, past, originals }: Round): string {
  const one = added === 1;
  return [
    past < count
      ? `Parou: ${one ? 'entrou' : 'entraram'} ${added} de ${count}.`
      : added > 0 && `${files(added)} ${one ? 'guardado' : 'guardados'}.`,
    already > 0 && `${already} já ${already === 1 ? 'estava' : 'estavam'} no Cofre.`,
    added > 0 && (one ? 'O original continua onde estava, sem proteção.' : 'Os originais continuam onde estavam, sem proteção.'),
    added > 0 && originals.length === 0 && 'Apague por lá e esvazie a Lixeira.',
    added + already === 0 && past === count && 'Nada entrou.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Whether there is room for all of these. The disk keeps some for the system. */
function tooMuchFor(arrival: Arrival): string | null {
  const need = arrival.files.reduce((sum, one) => sum + one.file.size, 0);
  const { free } = cofre();
  return need > free - 50_000_000
    ? `Não cabe: são ${formatFileSize(need)} e o disco tem ${formatFileSize(free)} livres.`
    : null;
}

/* ── The originals, once their copies are safe ── */

/** Deletes a folder that was left with nothing of anyone's in it. */
async function removeEmptied(folder: FolderHandle): Promise<void> {
  const left: (FileHandle | FolderHandle)[] = [];
  for await (const one of folder.values()) left.push(one);
  // Only drop OS thumbnail/metadata files once we know no user files or subfolders remain.
  if (left.some((one) => one.kind !== 'file' || !BY_THE_SYSTEM.test(one.name))) return;
  for (const one of left) await one.remove?.();
  await folder.remove?.();
}

/** Whether these can be deleted from here: not from every browser. */
export const canErase = (originals: Original[]) => originals.length > 0 && originals.every(({ handle }) => Boolean(handle.remove));

/** Deletes what is outside, each one only after its copy was read whole from the disk and found good. */
export async function eraseOriginals(originals: Original[]): Promise<void> {
  if (cofre().work || originals.length === 0) return;
  stop = new AbortController();
  changeCofre({ work: { way: 'erase', name: originals[0].file.name, at: 1, count: originals.length, done: 0 } });
  const troubles: Troubles = [];
  const kept: Original[] = [];
  const emptied = new Set<FolderHandle>();
  let gone = 0;

  // Asked first and once for each folder: the browser only lets a page ask right after a click.
  const allowed = new Map<FileHandle | FolderHandle, boolean>();
  for (const { handle, inside } of originals) {
    if (stop.signal.aborted || cofre().phase !== 'open') break;
    const root = inside[0] ?? handle;
    if (allowed.has(root)) continue;
    const answer = await root.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied' as const);
    allowed.set(root, answer === 'granted');
  }

  for (const [n, one] of originals.entries()) {
    if (stop.signal.aborted || cofre().phase !== 'open') break;
    const { file, handle, inside, id } = one;
    changeCofre({ work: { way: 'erase', name: file.name, at: n + 1, count: originals.length, done: n / originals.length } });
    try {
      if (!allowed.get(inside[0] ?? handle)) {
        kept.push(one);
        throw new CofreError('denied', 'ficou: faltou permissão para apagar');
      }
      const { good } = await askCofre<{ good: boolean }>('verify', { id });
      if (!good) throw new CofreError('damaged', 'ficou: a cópia no Cofre está danificada');
      const today = await handle.getFile();
      if (today.size !== file.size || today.lastModified !== file.lastModified) {
        throw new CofreError('changed', 'ficou: mudou depois de entrar no Cofre');
      }
      await handle.remove!();
      gone++;
      for (const folder of inside) emptied.add(folder);
    } catch (error) {
      troubles.push({ name: file.name, why: error instanceof CofreError ? error.message : 'ficou: outro programa está usando' });
    }
  }
  // The ones deepest inside first.
  for (const folder of [...emptied].reverse()) await removeEmptied(folder).catch(() => {});

  if (cofre().phase === 'open') {
    changeCofre({
      notice: { text: gone === 1 ? '1 original apagado.' : `${gone} originais apagados.`, troubles, originals: kept },
    });
  }
  endCofreWork();
}

/* ── Going out ── */

const OUTSIDE_ONE = 'O arquivo está fora do Cofre, sem proteção.';

/** Windows does not take these in a name, nor a dot or a space at its end. */
const nameOutside = (name: string) =>
  // eslint-disable-next-line no-control-regex
  name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '_$1') || 'arquivo';

/** A name that is not taken yet in this folder: “foto (1).jpg”. */
async function freeName(folder: FolderHandle, name: string): Promise<string> {
  const [, base, end] = /^(.*?)(\.[^.]*)?$/s.exec(name)!;
  for (let n = 0; ; n++) {
    const candidate = n === 0 ? name : `${base} (${n})${end ?? ''}`;
    const taken = await folder.getFileHandle(candidate).then(
      () => true,
      (error: DOMException) => error.name === 'TypeMismatchError',
    );
    if (!taken) return candidate;
  }
}

async function answerOf(item: CofreItem, signal?: AbortSignal): Promise<Response> {
  const res = await fetch(`${COFRE_ROOT}file/${item.id}`, { cache: 'no-store', headers: cofreHeaders(), signal });
  if (res.ok) return res;
  const said = (await res.json().catch(() => null)) as { code: string; error: string } | null;
  throw new CofreError(said?.code ?? 'unknown', said?.error ?? 'O pore. do PC não respondeu.');
}

/** Writes a file outside. What was cut in the middle is not left there as if it were whole. */
async function pour(from: ReadableStream<Uint8Array>, to: FileHandle, onBytes: (n: number) => void): Promise<void> {
  const counted = from.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) {
        onBytes(chunk.length);
        out.enqueue(chunk);
      },
    }),
  );
  await counted.pipeTo(await to.createWritable(), { signal: stop.signal });
}

/** For browsers that do not let the person say where to. */
const download = async (file: Blob, name: string) =>
  (await downloadBlob(new Blob([await file.arrayBuffer()]), nameOutside(name))) ? OUTSIDE_ONE : 'Não foi possível salvar.';

/**
 * Takes files out of the Cofre: one, to where the person says; many, to a folder,
 * with the folders they came in. Says what happened, or nothing when they gave up.
 */
export async function saveOutside(items: CofreItem[]): Promise<string | null> {
  if (cofre().work) return WAIT;
  stop = new AbortController();
  const bytes = items.reduce((sum, item) => sum + item.size, 0);
  let past = 0;
  let sent = 0;
  const step = (item: CofreItem) => (n: number) => {
    sent += n;
    changeCofre({
      work: { way: 'out', name: item.name, at: past + 1, count: items.length, done: bytes > 0 ? sent / bytes : 0 },
    });
  };
  try {
    if (items.length === 1) {
      const [item] = items;
      if (!windows.showSaveFilePicker) {
        if (item.size > MAX_WHOLE) return 'Este navegador não salva um arquivo desse tamanho. Use a janela do pore.';
        return await download(await wholeOf(item), item.name);
      }
      const to = await chosen(windows.showSaveFilePicker({ suggestedName: nameOutside(item.name) }));
      if (to === 'gaveUp') return null;
      step(item)(0);
      await pour((await answerOf(item, stop.signal)).body!, to, step(item));
      return OUTSIDE_ONE;
    }
    if (!windows.showDirectoryPicker) return 'Este navegador salva um arquivo por vez. Use a janela do pore. para salvar vários.';
    const root = await chosen(windows.showDirectoryPicker({ mode: 'readwrite' }));
    if (root === 'gaveUp') return null;
    const troubles: Troubles = [];
    for (const item of items) {
      if (stop.signal.aborted || cofre().phase !== 'open') break;
      step(item)(0);
      try {
        let folder = root;
        for (const part of item.folder.split('/').filter(Boolean)) {
          folder = (await folder.getDirectoryHandle(nameOutside(part), { create: true })) as FolderHandle;
        }
        const from = (await answerOf(item, stop.signal)).body!;
        const name = await freeName(folder, nameOutside(item.name));
        await pour(from, (await folder.getFileHandle(name, { create: true })) as FileHandle, step(item));
        past++;
      } catch (error) {
        if (!stop.signal.aborted) troubles.push({ name: item.name, why: error instanceof CofreError ? error.message : 'não deu para escrever nessa pasta' });
      }
    }
    if (troubles.length > 0 && cofre().phase === 'open') {
      changeCofre({ notice: { text: `${past} de ${files(items.length)} saíram.`, troubles, originals: cofre().notice?.originals ?? [] } });
      return null;
    }
    return past === 1 ? OUTSIDE_ONE : `${files(past)} estão fora do Cofre, sem proteção.`;
  } catch (error) {
    return stop.signal.aborted ? 'Parou. Nada foi salvo.' : whyOf(error);
  } finally {
    endCofreWork();
  }
}

/** The same, for a file that is inside one of the Cofre: in a ZIP. */
export async function saveInnerOutside(inner: ReadableFile): Promise<string | null> {
  if (cofre().work) return WAIT;
  try {
    const blob = await inner.load();
    if (!blob) return 'Não foi possível salvar.';
    if (!windows.showSaveFilePicker) return await download(blob, inner.name);
    stop = new AbortController();
    const to = await chosen(windows.showSaveFilePicker({ suggestedName: nameOutside(inner.name) }));
    if (to === 'gaveUp') return null;
    await pour(blob.stream(), to, () => {});
    return OUTSIDE_ONE;
  } catch (error) {
    return whyOf(error);
  }
}

/* ── Seeing them ── */

/** Up to here a file is read whole into memory, for the readers that need all of it. */
const MAX_WHOLE = 300 * 1024 ** 2;
const MAX_PDF_COVER = 60 * 1024 ** 2;

export async function wholeOf(item: CofreItem): Promise<HeldBytes> {
  if (item.size > MAX_WHOLE) {
    throw new CofreError('big', 'Grande demais para abrir aqui. Salve fora do Cofre e abra em outro programa.');
  }
  // Not `blob()`: past some 5 MB, Chromium writes the answer in the clear in the profile's folder.
  return new HeldBytes(new Uint8Array(await (await answerOf(item)).arrayBuffer()), item.type);
}

export const cofreReaderOf = (item: CofreItem) => readerOf({ name: item.name, mime: item.type });

/** Drawings are small and sharp at any size: they are their own small picture. */
export const isDrawing = (item: CofreItem) => item.type === 'image/svg+xml';

/** Whether a small picture can be made of it. */
export function canHaveThumb(item: CofreItem): boolean {
  const reader = cofreReaderOf(item);
  if (reader === 'image') return !isDrawing(item) && !/hei[cf]|tiff/.test(item.type) && item.size <= MAX_WHOLE;
  return reader === 'video' || (reader === 'pdf' && item.size <= MAX_PDF_COVER);
}

/** Longest side of a small picture: a screenshot of a whole conversation is very tall. */
const LONGEST_SIDE = 4096;

type Picture = ImageSize & { webp: Uint8Array<ArrayBuffer> };

/** What is on a canvas, as a file. `toBlob` would give it to the browser to keep. */
function fileOf(canvas: HTMLCanvasElement): Picture {
  const address = canvas.toDataURL('image/webp', 0.82);
  const webp = Uint8Array.from(atob(address.slice(address.indexOf(',') + 1)), (char) => char.charCodeAt(0));
  return { webp, width: canvas.width, height: canvas.height };
}

function drawSmall(picture: CanvasImageSource, width: number, height: number): Picture {
  const scale = Math.min(1, THUMB_SIDE / Math.min(width, height), LONGEST_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const to = canvas.getContext('2d')!;
  to.imageSmoothingQuality = 'medium';
  to.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return fileOf(canvas);
}

/**
 * Opens a photo out of the way of the screen. Of a JPEG, Chrome gives an eighth, two eighths and so on: the largest
 * with no more dots than these, which leaves a photo of any camera with at least THUMB_SIDE.
 */
async function decodedSmall(item: CofreItem): Promise<Picture> {
  const decoder = new ImageDecoder({
    data: await (await wholeOf(item)).arrayBuffer(),
    type: item.type,
    desiredWidth: 1600,
    desiredHeight: 1200,
  });
  try {
    const { image } = await decoder.decode();
    const small = drawSmall(image, image.displayWidth, image.displayHeight);
    image.close();
    return small;
  } finally {
    decoder.close();
  }
}

async function ofPicture(item: CofreItem): Promise<Picture> {
  try {
    return await decodedSmall(item);
  } catch {
    // A browser without the decoder, or a file that is not of the kind its name says.
    const picture = new Image();
    picture.src = cofreFileUrl(item.id);
    await picture.decode();
    return drawSmall(picture, picture.naturalWidth, picture.naturalHeight);
  }
}

async function ofPdf(item: CofreItem): Promise<Picture> {
  const { doc, close } = await openPdf(await wholeOf(item));
  try {
    const { canvas, done } = drawPdfPage(await doc.getPage(1), THUMB_SIDE, 1);
    await done;
    return fileOf(canvas);
  } finally {
    close();
  }
}

/** A frame from near the beginning: the very first is often black. */
async function ofFilm(item: CofreItem): Promise<Picture> {
  const film = document.createElement('video');
  const until = (event: string) =>
    new Promise<void>((done, fail) => {
      const onDone = () => {
        window.clearTimeout(timer);
        film.removeEventListener('error', onError);
        done();
      };
      const onError = (err?: Event | Error) => {
        window.clearTimeout(timer);
        film.removeEventListener(event, onDone);
        fail(err);
      };
      const timer = window.setTimeout(() => onError(new Error('timeout')), 20_000);
      film.addEventListener(event, onDone, { once: true });
      film.addEventListener('error', onError, { once: true });
    });
  film.muted = true;
  film.preload = 'auto';
  try {
    const known = until('loadedmetadata');
    film.src = cofreFileUrl(item.id);
    await known;
    const there = until('seeked');
    film.currentTime = Math.min(1, (Number.isFinite(film.duration) ? film.duration : 4) / 4);
    await there;
    return drawSmall(film, film.videoWidth, film.videoHeight);
  } finally {
    // Lets go of the connection, which would go on bringing the film.
    film.removeAttribute('src');
    film.load();
  }
}

/** Makes the small picture of a file, and keeps it scrambled beside it. */
export async function makeThumb({ item }: { id: string; item: CofreItem }): Promise<true> {
  const reader = cofreReaderOf(item);
  const { webp, width, height } = await (reader === 'image' ? ofPicture(item) : reader === 'video' ? ofFilm(item) : ofPdf(item));
  await keepCofreThumb(item.id, webp, width, height);
  return true;
}
