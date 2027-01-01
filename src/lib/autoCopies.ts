/**
 * The names and the life of the automatic copies. Each is a whole backup, the same file the person
 * gets from "Exportar backup completo", so any of them opens on any device.
 */

/** `copia` is the one of the day; `antes` is what was here just before a restore. */
export type CopyKind = 'copia' | 'antes';

export interface CopyFile {
  name: string;
  size: number;
}

export interface CopyRule {
  /** How many days that have a copy keep it. */
  days: number;
  /** And, before those, how many weeks keep one. */
  weeks: number;
  /** How many of those made before a restore stay. */
  before: number;
  /** In bytes, for the copies of the days and weeks. Two always stay, however big. */
  room: number;
}

const MB = 1024 * 1024;
export const PC_RULE: CopyRule = { days: 7, weeks: 4, before: 2, room: 3072 * MB };
export const PHONE_RULE: CopyRule = { days: 3, weeks: 3, before: 2, room: 1024 * MB };

const two = (n: number) => String(n).padStart(2, '0');
const dayOf = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;

/** With the day and time of the device, which is what the person looks for. */
export function copyName(kind: CopyKind, at: Date): string {
  return `pore-${kind}-${dayOf(at)}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.zip`;
}

/** Null for any file that is not a copy made by the app. */
export function readCopyName(name: string): { kind: CopyKind; at: Date } | null {
  const parts = /^pore-(copia|antes)-(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)(\d\d)\.zip$/.exec(name);
  if (!parts) return null;
  const kind = parts[1] as CopyKind;
  const [y, m, d, h, min, s] = parts.slice(2).map(Number);
  const at = new Date(y, m - 1, d, h, min, s);
  // The 31st of February is the 3rd of March to a Date.
  return copyName(kind, at) === name ? { kind, at } : null;
}

const byNewest = (files: readonly CopyFile[], kind: CopyKind) =>
  files
    .flatMap((file) => {
      const read = readCopyName(file.name);
      return read?.kind === kind ? [{ ...file, at: read.at }] : [];
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime());

/** The newest copy of a kind, or null. */
export const newestCopy = (files: readonly CopyFile[], kind: CopyKind = 'copia') => byNewest(files, kind)[0] ?? null;

export function copyIsDue(files: readonly CopyFile[], now: Date): boolean {
  return !byNewest(files, 'copia').some(({ at }) => dayOf(at) === dayOf(now));
}

/** The Monday a day's week began on. */
function weekOf(at: Date): string {
  return dayOf(new Date(at.getFullYear(), at.getMonth(), at.getDate() - ((at.getDay() + 6) % 7)));
}

/** The names of the copies that are of no more use. Files that are not copies are never among them. */
export function copiesToDrop(files: readonly CopyFile[], rule: CopyRule): string[] {
  const all = byNewest(files, 'copia');
  const days = new Set<string>();
  const weeks = new Set<string>();
  let older = 0;
  const kept = all.filter(({ at }) => {
    if (days.has(dayOf(at))) return false;
    if (days.size < rule.days) {
      days.add(dayOf(at));
      weeks.add(weekOf(at));
      return true;
    }
    if (older === rule.weeks || weeks.has(weekOf(at))) return false;
    weeks.add(weekOf(at));
    older += 1;
    return true;
  });
  let size = kept.reduce((sum, file) => sum + file.size, 0);
  while (kept.length > 2 && size > rule.room) size -= kept.pop()!.size;
  const stay = new Set([...kept, ...byNewest(files, 'antes').slice(0, rule.before)].map(({ name }) => name));
  return files.filter(({ name }) => readCopyName(name) && !stay.has(name)).map(({ name }) => name);
}
