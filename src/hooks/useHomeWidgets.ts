import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { MyDaySection, Note, SaveState } from '../types/note';
import { getMirror, onMirror } from '../lib/calendarMirror';
import { applyWidgetEntries, buildWidgetPacket, isDrawnInWidgets, type WidgetEntry } from '../lib/homeWidgets';
import { financeBadgeItem } from '../lib/financeBadge';
import { isNativeAndroid, readNativeWidgetInbox, saveNativeWidgetIcons, subscribeNativeWidgetInbox, updateNativeHomeWidgets } from '../lib/poreNative';
import { plural } from '../lib/plural';
import type { WidgetTheme } from '../lib/widgetTheme';

interface HomeWidgets {
  /** Every page that counts, the ones of Finanças in the order in which the app prefers them. */
  notes: Note[];
  todayIso: string;
  hidden: readonly MyDaySection[];
  /** The colours to draw them in, when they are not the ones of the phone. */
  theme: WidgetTheme | undefined;
  saveState: SaveState;
  readOnly: boolean;
  canWrite: (note: Note) => boolean;
  onUpdate: (noteId: string, content: string) => void;
  onCreateFinances: (content: string) => void;
  onNotify: (text: string) => void;
}

/** Keeps the phone's home screen up to date, and brings in what was done on it. */
export function useHomeWidgets({
  notes, todayIso, hidden, theme, saveState, readOnly, canWrite, onUpdate, onCreateFinances, onNotify,
}: HomeWidgets): void {
  const [inbox, setInbox] = useState<readonly WidgetEntry[]>([]);
  /** In the pages since this app opened. Each goes in once, even if a save takes long. */
  const entered = useRef(new Set<string>());
  /** In the pages but maybe not on the disk. */
  const unsaved = useRef<{ ids: string[]; saving: boolean }>({ ids: [], saving: false });
  /** In the pages and on the disk: the phone can forget them. */
  const [settled, setSettled] = useState<readonly string[]>([]);

  useEffect(() => {
    if (!isNativeAndroid() || readOnly) return;
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      const entries = (await readNativeWidgetInbox()).filter((e) => !entered.current.has(e.id));
      if (entries.length > 0) setInbox(entries);
    };
    document.addEventListener('visibilitychange', look);
    // With the screen split in two, or the window of an expense over it, the app never hides.
    const unsubscribe = subscribeNativeWidgetInbox(() => void look());
    void look();
    return () => {
      document.removeEventListener('visibilitychange', look);
      unsubscribe();
    };
  }, [readOnly]);

  // Runs again when a page opens with its PIN: what waited for it goes in then.
  useEffect(() => {
    const fresh = inbox.filter((e) => !entered.current.has(e.id));
    if (readOnly || fresh.length === 0) return;
    const { contents, newFinances, settled: done, expenses, incomes } = applyWidgetEntries(notes, fresh, canWrite);
    if (done.length === 0) return;
    for (const id of done) entered.current.add(id);
    if (contents.size === 0 && newFinances === undefined) {
      setSettled((before) => [...before, ...done]);
      return;
    }
    unsaved.current = { ids: [...unsaved.current.ids, ...done], saving: false };
    for (const [id, content] of contents) onUpdate(id, content);
    if (newFinances !== undefined) onCreateFinances(newFinances);
    const money = [
      ...(expenses > 0 ? [plural(expenses, 'gasto', 'gastos')] : []),
      ...(incomes > 0 ? [plural(incomes, 'entrada', 'entradas')] : []),
    ];
    if (money.length > 0) onNotify(`${money.join(' e ')} da tela inicial em Finanças`);
  }, [canWrite, inbox, notes, onCreateFinances, onNotify, onUpdate, readOnly]);

  // "Salvo" right after a change can still be about the save before it: only after "salvando" does it count.
  useEffect(() => {
    const waiting = unsaved.current;
    if (saveState === 'saving') waiting.saving = true;
    if (saveState !== 'saved' || !waiting.saving || waiting.ids.length === 0) return;
    unsaved.current = { ids: [], saving: false };
    setSettled((before) => [...before, ...waiting.ids]);
  }, [saveState]);

  const googleEvents = useSyncExternalStore(onMirror, getMirror);
  const latest = useRef({ notes, todayIso, hidden, theme, settled });
  const stale = useRef(true);
  useEffect(() => {
    latest.current = { notes, todayIso, hidden, theme, settled };
    stale.current = true;
  }, [googleEvents, hidden, notes, settled, theme, todayIso]);

  /** The icons that the phone has from this app, drawn once each time it opens: an update may bring other logos. */
  const drawnIcons = useRef(new Set<string>());
  const sendIcons = useCallback(async (wanted: readonly string[]) => {
    const fresh = [...new Set(wanted)].filter((key) => !drawnIcons.current.has(key));
    if (fresh.length === 0) return;
    for (const key of fresh) drawnIcons.current.add(key);
    const { drawBadgePicture } = await import('../lib/badgePicture');
    const icons: Record<string, string> = {};
    for (const key of fresh) {
      const picture = await drawBadgePicture(financeBadgeItem(key));
      if (picture) icons[key] = picture;
    }
    const taken = Object.keys(icons).length > 0 && await saveNativeWidgetIcons(icons);
    for (const key of fresh) {
      if (taken && icons[key]) continue;
      // Its picture has not come from the Drive yet: the next time the widgets are sent, it is tried again.
      drawnIcons.current.delete(key);
      stale.current = true;
    }
  }, []);

  const send = useCallback(() => {
    if (!stale.current) return;
    stale.current = false;
    const now = latest.current;
    const packet = buildWidgetPacket(now.notes, now.todayIso, { hidden: now.hidden, theme: now.theme });
    // The dates do not wait for the pictures.
    void updateNativeHomeWidgets(packet, now.settled);
    void sendIcons(packet.months.flatMap((month) => month.rows.map((row) => row.icon)));
  }, [sendIcons]);

  /** What is typed in a common note is not on the home screen, and does not have it all worked out again. */
  const drawn = useMemo(() => notes.filter(isDrawnInWidgets).map((n) => `${n.id} ${n.updatedAt}`).join(), [notes]);
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const timer = window.setTimeout(send, 900);
    return () => window.clearTimeout(timer);
  }, [drawn, googleEvents, hidden, send, settled, theme, todayIso]);

  // Leaving the app is when the home screen comes into view.
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const leave = () => {
      if (document.visibilityState === 'hidden') send();
    };
    document.addEventListener('visibilitychange', leave);
    return () => document.removeEventListener('visibilitychange', leave);
  }, [send]);
}
