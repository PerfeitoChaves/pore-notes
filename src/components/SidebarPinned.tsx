import { useEffect, useState } from 'react';
import {
  getBrowserStore,
  subscribeBrowserStore,
  type GlobalBrowserBookmark,
} from '../lib/browserStore';
import { INBOX_NOTE_TITLE, READ_LATER_NOTE_TITLE } from '../lib/webNotes';
import type { Note } from '../types/note';

/**
 * pore. flow — seção "Fixados" da barra lateral: Inbox, Ler depois e os
 * favoritos do navegador (que saíram da linha fixa em cima do site).
 */
interface SidebarPinnedProps {
  open: boolean;
  notes: Note[];
  activeNoteId: string | null;
  onSelectNote: (id: string) => void;
  onOpenUrl?: (url: string) => void;
}

const MAX_BOOKMARKS = 8;

function countItems(note: Note | undefined, re: RegExp): number {
  return note ? note.content.split('\n').filter((l) => re.test(l)).length : 0;
}

export function SidebarPinned({ open, notes, activeNoteId, onSelectNote, onOpenUrl }: SidebarPinnedProps) {
  const [bookmarks, setBookmarks] = useState<GlobalBrowserBookmark[]>(() => getBrowserStore().bookmarks);
  useEffect(() => subscribeBrowserStore((s) => setBookmarks(s.bookmarks)), []);

  const byTitle = (title: string) =>
    notes.find((n) => !n.trashedAt && n.title.trim().toLowerCase() === title.toLowerCase());
  const inbox = byTitle(INBOX_NOTE_TITLE);
  const readLater = byTitle(READ_LATER_NOTE_TITLE);
  const special = [
    inbox && { note: inbox, count: countItems(inbox, /^\s*-\s+\S/), icon: '📥' },
    readLater && { note: readLater, count: countItems(readLater, /^\s*[-*]\s+\[ \]/), icon: '📚' },
  ].filter(Boolean) as { note: Note; count: number; icon: string }[];

  if (special.length === 0 && bookmarks.length === 0) return null;

  return (
    <div className="pf-pinned">
      {special.map(({ note, count, icon }) => (
        <button
          key={note.id}
          type="button"
          className={`sidebar-webtab${note.id === activeNoteId ? ' is-active' : ''}`}
          tabIndex={open ? 0 : -1}
          onClick={() => onSelectNote(note.id)}
        >
          <span className="sidebar-webtab-icon">{note.icon || icon}</span>
          <span className="sidebar-webtab-title">{note.title}</span>
          {count > 0 && <span className="pf-pinned-count">{count}</span>}
        </button>
      ))}
      {onOpenUrl &&
        bookmarks.slice(0, MAX_BOOKMARKS).map((bm) => (
          <button
            key={bm.id}
            type="button"
            className="sidebar-webtab"
            tabIndex={open ? 0 : -1}
            title={bm.url}
            onClick={() => onOpenUrl(bm.url)}
          >
            <span className="sidebar-webtab-icon">
              {bm.faviconUrl ? <img src={bm.faviconUrl} alt="" /> : bm.title.charAt(0).toUpperCase()}
            </span>
            <span className="sidebar-webtab-title">{bm.title}</span>
          </button>
        ))}
    </div>
  );
}
