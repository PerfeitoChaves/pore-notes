import '../styles/books-shelf.css';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { fetchDriveMediaNow, loadDriveState } from '../lib/driveSync';
import { dispatchOpenSync, dispatchRequestMediaSync, onDriveStateUpdated } from '../lib/mediaArrival';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { MEDIA_SORT_LABELS, mediaDayLabel, type MediaSort } from '../lib/sidePanel';
import { loadSupabaseState } from '../lib/supabaseSync';
import type { Note } from '../types/note';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import { EmptyStateArt } from './EmptyStateArt';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  CloseIcon,
  DownloadIcon,
  FileDocIcon,
  LockIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  SortIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';
import { SegmentedControl, type SegmentedOption } from './SegmentedControl';

export interface LibraryScreenProps {
  notes: Note[];
  unlockedIds: Set<string>;
  readOnly: boolean;
  onSelectNote: (id: string) => void;
  /** Opens the page at the place where it uses this file. */
  onOpenPage: (noteId: string, src: string) => void;
  onAddFiles: (files: File[]) => void;
  onDeleteLibraryMedia?: (item: MediaDiagnosticItem) => void | Promise<void>;
  onNotify?: (msg: string) => void;
}

export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** A choice of this screen that is still there the next time it opens. */
export function useKept<T extends string>(key: string, allowed: readonly T[], fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const kept = localStorage.getItem(key) as T | null;
      return kept && allowed.includes(kept) ? kept : fallback;
    } catch {
      return fallback;
    }
  });
  const keep = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, next);
      } catch {
        // Private windows: the choice lasts while the screen is open.
      }
    },
    [key],
  );
  return [value, keep] as const;
}

export const SORTS = Object.keys(MEDIA_SORT_LABELS) as MediaSort[];

/** Entries that lead to the pages a file is on, one line each or a submenu. */
export function pageEntries(item: MediaDiagnosticItem, onOpenPage: LibraryScreenProps['onOpenPage']): MenuEntry | null {
  const refs = item.referencedByNotes;
  if (refs.length === 0) return null;
  const icon = <ArrowUpRightIcon size={14} />;
  if (refs.length === 1) {
    return { label: 'Ir para a página', icon, onSelect: () => onOpenPage(refs[0].id, item.src) };
  }
  return {
    label: 'Ir para a página',
    icon,
    submenu: refs.map((ref) => ({
      label: ref.title,
      icon: <FileDocIcon size={14} />,
      onSelect: () => onOpenPage(ref.id, item.src),
    })),
  };
}

export function downloadEntry(item: MediaDiagnosticItem, onNotify?: (msg: string) => void): MenuEntry | false {
  return (
    !item.encrypted && {
      label: 'Baixar',
      icon: <DownloadIcon size={14} />,
      onSelect: () => {
        downloadMediaSrc(item.src, item.name).catch(() => onNotify?.('Não foi possível baixar o arquivo.'));
      },
    }
  );
}

export function deleteLibraryEntry(
  item: MediaDiagnosticItem,
  readOnly: boolean,
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'],
): MenuEntry | false {
  return (
    !readOnly &&
    Boolean(onDelete) &&
    Boolean(item.inLibrary) &&
    !item.encrypted && {
      label: item.referencedByNotes.length > 0 ? 'Remover da biblioteca' : 'Excluir',
      icon: <TrashIcon size={14} />,
      danger: true,
      onSelect: () => {
        void onDelete?.(item);
      },
    }
  );
}

/* ───────────────────────────── Shared frame ───────────────────────────── */

/** Title, search, ways of looking and adding: the same on both screens. */
export function LibraryFrame<View extends string>({
  title,
  summary,
  query,
  onQuery,
  view,
  views,
  onView,
  fixed = false,
  viewMenu,
  viewLabel,
  accept,
  addLabel,
  dropHint,
  readOnly,
  onAddFiles,
  onDropData,
  onPick,
  searchLabel = 'Buscar por nome ou origem',
  searchHint = 'Buscar nome ou origem',
  tools,
  className = '',
  children,
  scrollRef,
}: {
  title: string;
  summary: string;
  query: string;
  onQuery: (value: string) => void;
  view: View;
  views: readonly SegmentedOption<View>[];
  onView: (view: View) => void;
  /** The screen itself does not scroll: what is in it does. */
  fixed?: boolean;
  viewMenu: () => MenuEntry[];
  viewLabel: string;
  accept?: string;
  addLabel: string;
  dropHint: string;
  readOnly: boolean;
  onAddFiles: (files: File[]) => void;
  /** Takes the drop as it came, instead of only the files in it: folders come this way. */
  onDropData?: (data: DataTransfer) => void;
  /** Its own way of asking for files. Given the plain one, for where its own does not work. */
  onPick?: (plain: () => void) => void;
  searchLabel?: string;
  searchHint?: string;
  /** Buttons of this screen only, before the one that adds. */
  tools?: ReactNode;
  className?: string;
  children: (openPicker: () => void) => ReactNode;
  scrollRef: RefObject<HTMLDivElement | null>;
}) {
  const menuButton = useMenuButton();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const openPlain = () => inputRef.current?.click();
  const openPicker = () => (onPick ? onPick(openPlain) : openPlain());

  const carriesFiles = (e: DragEvent) => !readOnly && Array.from(e.dataTransfer.types).includes('Files');
  return (
    <div
      ref={scrollRef}
      className="spec-page-scroll"
      onDragOver={(e) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false);
      }}
      onDrop={(e) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        setOver(false);
        if (onDropData) return onDropData(e.dataTransfer);
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) onAddFiles(files);
      }}
    >
      <div className={`library-screen media-library${fixed ? ' is-fixed' : ''}${className && ` ${className}`}`}>
        <header className="media-head">
          <div className="library-head-text">
            <h1>{title}</h1>
            <p role="status">{summary}</p>
          </div>
          <SegmentedControl
            className="media-views"
            role="group"
            ariaLabel="Forma de ver"
            options={views}
            value={view}
            onChange={onView}
          />
          <div className="media-tools">
            <label className="library-search">
              <SearchIcon size={14} />
              <input
                type="search"
                autoComplete="off"
                value={query}
                placeholder={searchHint}
                aria-label={searchLabel}
                onChange={(e) => onQuery(e.target.value)}
              />
              {query && (
                <button type="button" className="side-icon-btn" onClick={() => onQuery('')} aria-label="Limpar busca">
                  <CloseIcon size={12} />
                </button>
              )}
            </label>
            <button
              type="button"
              className="library-ghost-btn"
              aria-haspopup="menu"
              title="Ordem e tamanho"
              aria-label={`Exibição: ${viewLabel}`}
              onClick={menuButton(viewMenu)}
            >
              <SortIcon size={14} />
              <span>{viewLabel}</span>
            </button>
            {tools}
            {!readOnly && (
              <button type="button" className="primary-mono-btn" aria-label={addLabel} onClick={openPicker}>
                <PlusIcon size={14} />
                <span>Adicionar</span>
              </button>
            )}
          </div>
        </header>

        {children(openPicker)}
      </div>

      {over && (
        <div className="books-drop-overlay" aria-hidden="true">
          <div className="books-drop-overlay-card">
            <UploadIcon size={28} />
            <strong>Solte para adicionar</strong>
            <span>{dropHint}</span>
          </div>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length > 0) onAddFiles(files);
        }}
      />
    </div>
  );
}

export function EmptyLibrary({
  art = 'search-empty',
  title,
  hint,
  action,
  onAction,
}: {
  art?: 'blank-page' | 'search-empty';
  title: string;
  hint: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="library-empty media-empty">
      <EmptyStateArt kind={art} />
      <strong>{title}</strong>
      <span>{hint}</span>
      {action && onAction && (
        <button type="button" className="library-ghost-btn" onClick={onAction}>
          {action}
        </button>
      )}
    </div>
  );
}

/** Shows a compact notice on Arquivos/Galeria when pages cite media not yet present on this device. */
export function MissingMediaBanner({
  missingIds,
}: {
  missingIds: string[];
}) {
  const [driveEnabled, setDriveEnabled] = useState(() => loadDriveState().enabled);
  const [supabaseEnabled, setSupabaseEnabled] = useState(() => loadSupabaseState().enabled);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const sync = () => {
      setDriveEnabled(loadDriveState().enabled);
      setSupabaseEnabled(loadSupabaseState().enabled);
    };
    return onDriveStateUpdated(sync);
  }, []);

  const count = missingIds.length;
  if (count === 0 || (!driveEnabled && !supabaseEnabled)) return null;

  const handleFetch = () => {
    setBusy(true);
    const { remoteMedia } = loadDriveState();
    const knownRemote = missingIds.filter((id) => Boolean(remoteMedia?.[id]));
    if (knownRemote.length > 0) {
      void Promise.all(knownRemote.map((id) => fetchDriveMediaNow(id))).finally(() => setBusy(false));
    } else {
      window.setTimeout(() => setBusy(false), 2000);
    }
    dispatchRequestMediaSync({ manual: true, mediaIds: missingIds });
  };

  return (
    <div className="library-sync-banner" role="status">
      <span className="library-sync-banner-text">
        {driveEnabled
          ? `${plural(count, 'arquivo das suas páginas ainda não chegou', 'arquivos das suas páginas ainda não chegaram')} neste aparelho.`
          : `${plural(count, 'arquivo das suas páginas está', 'arquivos das suas páginas estão')} no Google Drive. Conecte o Google Drive neste aparelho para exibir.`}
      </span>
      <button
        type="button"
        className="library-ghost-btn"
        disabled={busy}
        onClick={driveEnabled ? handleFetch : dispatchOpenSync}
      >
        {driveEnabled ? (busy ? 'Baixando…' : 'Baixar do Drive') : 'Conectar Google Drive'}
      </button>
    </div>
  );
}

/** One file or picture on a line of its own. The whole line opens it. */
export function MediaRow({
  item,
  thumb,
  title = item.name,
  badge,
  verb,
  originLabel,
  opensNote,
  onOpen,
  entries,
  onOpenPage,
}: {
  item: MediaDiagnosticItem;
  thumb: ReactNode;
  title?: string;
  badge: string;
  verb: string;
  originLabel?: string;
  /** Set when opening it goes to a page, so the page can grow out of the line. */
  opensNote?: string;
  onOpen: () => void;
  entries: () => (MenuEntry | false | null)[];
  onOpenPage: LibraryScreenProps['onOpenPage'];
}) {
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const [first, ...others] = item.referencedByNotes;
  return (
    <li className="file-row" onContextMenu={menu(entries)}>
      {thumb}
      <span className="file-row-main">
        <button
          type="button"
          className="file-row-open"
          data-no-press=""
          data-opens={opensNote && `note:${opensNote}`}
          title={item.name}
          aria-label={`${verb} ${title}`}
          onClick={onOpen}
        >
          {title}
        </button>
        <span className="file-row-meta">
          {item.encrypted && <LockIcon size={12} />}
          {badge}
          <span className="file-row-meta-phone">
            {' · '}
            {formatFileSize(item.size)} · {first ? first.title : originLabel && item.inLibrary ? originLabel : mediaDayLabel(item.createdAt)}
          </span>
        </span>
      </span>
      <span className="file-row-page">
        {first ? (
          <button type="button" data-no-press="" title={`Ir para “${first.title}”`} onClick={() => onOpenPage(first.id, item.src)}>
            {first.title}
          </button>
        ) : (
          originLabel && item.inLibrary && <span className="file-row-origin">{originLabel}</span>
        )}
        {others.length > 0 && <span title={others.map((ref) => ref.title).join(', ')}>+{others.length}</span>}
      </span>
      <span className="file-row-date">{mediaDayLabel(item.createdAt)}</span>
      <span className="file-row-size">{formatFileSize(item.size)}</span>
      <button
        type="button"
        className="side-icon-btn file-row-more"
        aria-haspopup="menu"
        aria-label={`Opções de ${title}`}
        onClick={menuButton(entries)}
      >
        <MoreHorizontalIcon size={16} />
      </button>
    </li>
  );
}

/** Column titles that sort. The date turns around when pressed again. */
export function MediaColumns({ sort, onSort, place = 'Origem' }: { sort: MediaSort; onSort: (sort: MediaSort) => void; place?: string }) {
  const column = (label: string, active: boolean, next: MediaSort, up: boolean, className: string) => (
    <button
      type="button"
      className={`files-column ${className}${active ? ' is-active' : ''}`}
      aria-pressed={active}
      onClick={() => onSort(next)}
    >
      {label}
      {active && (up ? <ArrowUpIcon size={12} /> : <ArrowDownIcon size={12} />)}
    </button>
  );
  return (
    <div className="files-columns" role="group" aria-label="Ordenar">
      {column('Nome', sort === 'name', 'name', true, 'files-column--name')}
      <span className="files-column files-column--page">{place}</span>
      {column(
        'Adicionado',
        sort === 'newest' || sort === 'oldest',
        sort === 'newest' ? 'oldest' : 'newest',
        sort === 'oldest',
        'files-column--date',
      )}
      {column('Tamanho', sort === 'largest', 'largest', false, 'files-column--size')}
    </div>
  );
}
