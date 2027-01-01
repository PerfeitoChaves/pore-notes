import { memo, useRef, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { itemKey, type ExplorerPlace, type ItemRef } from '../lib/explorer';
import { extensionOf } from '../lib/fileKinds';
import { getNotePageType, getPageTypeMeta } from '../lib/pageTypes';
import { plural } from '../lib/plural';
import { mediaDayLabel, type MediaSort } from '../lib/sidePanel';
import type { Note } from '../types/note';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
  LayersIcon,
  LockIcon,
  MoreHorizontalIcon,
} from './Icons';
import { NoteIcon } from './NoteIcon';
import { PageTypeIcon } from './PageTypeIcon';

/** What the lines, the cards and the tree of the Arquivos screen are made of. */

export type ExplorerMenu = (MenuEntry | false | null)[];

/** How a line or a card stands with the rest: picked, waiting to be pasted, or while others are picked. */
export interface PickState {
  picked: boolean;
  /** Something is picked, so a click picks instead of opening. */
  picking: boolean;
  cut: boolean;
}

/** What can be done with any line or card. The same functions for all, so a list does not redraw whole. */
export interface PickHandlers {
  /** Nothing can be picked or dragged on an app that only reads. */
  movable: boolean;
  onPick: (key: string, range: boolean) => void;
  onStartDrag: (item: ItemRef, e: DragEvent<HTMLElement>) => void;
  onEndDrag: () => void;
}

export interface DropHandlers {
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
}

/** The title a note goes by here. A hidden one is not shown, searched or put in order by. */
export function shownTitle(note: Note, unlockedIds: ReadonlySet<string>): string {
  if (note.lock?.hideTitle && !unlockedIds.has(note.id)) return 'Página privada';
  return note.title.trim() || 'Sem título';
}

export function pageTypeName(note: Note): string {
  return getPageTypeMeta(getNotePageType(note)).shortLabel;
}

/** Picking and dragging, for the outer element of a line or a card. */
export function pickable(
  item: ItemRef,
  title: string,
  { picked, picking, cut, movable, onPick, onStartDrag, onEndDrag }: PickState & PickHandlers,
  renaming = false,
) {
  const key = itemKey(item);
  return {
    className: `${picked ? ' is-picked' : ''}${cut ? ' is-cut' : ''}`,
    props: {
      'data-item': key,
      draggable: movable && !renaming,
      onDragStart: (e: DragEvent<HTMLElement>) => {
        if (movable && !renaming) onStartDrag(item, e);
      },
      onDragEnd: onEndDrag,
      onClickCapture: (e: MouseEvent<HTMLElement>) => {
        if (!movable || renaming || !(picking || e.ctrlKey || e.metaKey || e.shiftKey)) return;
        if ((e.target as Element).closest('.file-row-more, .explorer-pick')) return;
        e.preventDefault();
        e.stopPropagation();
        onPick(key, e.shiftKey);
      },
    },
    box: movable && (
      <button
        type="button"
        role="checkbox"
        aria-checked={picked}
        aria-label={`Selecionar ${title}`}
        className="explorer-pick"
        onClick={(e) => {
          e.stopPropagation();
          onPick(key, e.shiftKey);
        }}
      >
        <CheckIcon size={12} />
      </button>
    ),
  };
}

/** Renames in place. Of a file, only what comes before the extension. */
export function InlineRenameInput({
  initialValue,
  preserveExtension,
  label,
  onCommit,
}: {
  initialValue: string;
  preserveExtension?: boolean;
  label: string;
  onCommit: (next: string | null) => void;
}) {
  const ext = preserveExtension ? extensionOf(initialValue) : '';
  const base = ext ? initialValue.slice(0, -ext.length - 1) : initialValue;
  const doneRef = useRef(false);

  const finish = (value: string | null) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const clean = value?.trim();
    if (!clean || clean === base) {
      onCommit(null);
      return;
    }
    onCommit(ext ? `${clean}.${ext}` : clean);
  };

  return (
    <input
      type="text"
      className="explorer-rename-input"
      autoComplete="off"
      autoFocus
      defaultValue={base}
      aria-label={label}
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onFocus={(e) => {
        doneRef.current = false;
        e.target.select();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(e.currentTarget.value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(null);
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

/** Asks for the name of a new folder or category, where it is going to be. */
export function InlinePlaceDraft({
  kind,
  inside,
  depth = 0,
  bare = false,
  onSubmit,
  onCancel,
}: {
  kind: 'folder' | 'category';
  inside: boolean;
  depth?: number;
  bare?: boolean;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const doneRef = useRef(false);
  const finish = (raw: string | null) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const clean = raw?.trim();
    if (clean) onSubmit(clean);
    else onCancel();
  };
  const placeholder = kind === 'category' ? 'Nome da categoria' : inside ? 'Nome da subpasta' : 'Nome da pasta';

  return (
    <div
      className={bare ? 'files-main-draft' : 'files-tree-draft'}
      style={bare ? undefined : ({ '--tree-depth': depth } as CSSProperties)}
    >
      {!bare && (kind === 'category' ? <LayersIcon size={14} /> : <FolderIcon size={14} />)}
      <input
        type="text"
        className="explorer-rename-input"
        autoComplete="off"
        autoFocus
        placeholder={placeholder}
        aria-label={placeholder}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            finish(e.currentTarget.value);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            finish(null);
          }
        }}
        onBlur={(e) => finish(e.currentTarget.value)}
      />
    </div>
  );
}

export function PlaceIcon({ entry, size, open = false }: { entry: ExplorerPlace; size: 14 | 16 | 20 | 28 | 36; open?: boolean }) {
  if (entry.place.kind === 'category') return <LayersIcon size={size} />;
  if (entry.icon) return <NoteIcon value={entry.icon} size={size === 36 ? 28 : size} />;
  return open ? <FolderOpenIcon size={size} /> : <FolderIcon size={size} />;
}

export function PageIcon({ note, size }: { note: Note; size: 14 | 16 | 20 | 28 }) {
  return note.icon ? <NoteIcon value={note.icon} size={size} /> : <PageTypeIcon type={getNotePageType(note)} size={size} />;
}

/** F2 renames, as in any file explorer. */
function onF2(allowed: boolean, rename: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key !== 'F2' || !allowed) return;
    e.preventDefault();
    rename();
  };
}

function MoreButton({ title, entries }: { title: string; entries: () => ExplorerMenu }) {
  const menuButton = useMenuButton();
  return (
    <button
      type="button"
      className="side-icon-btn file-row-more"
      aria-haspopup="menu"
      aria-label={`Opções de ${title}`}
      onClick={menuButton(entries)}
    >
      <MoreHorizontalIcon size={16} />
    </button>
  );
}

interface PageItemProps extends PickState, PickHandlers {
  note: Note;
  title: string;
  /** How many pages it is under, here. */
  depth: number;
  /** The place it is in, said where the list does not say it. */
  where: ExplorerPlace | null;
  renaming: boolean;
  canRename: boolean;
  onSelectNote: (id: string) => void;
  onOpenPlace: (key: string) => void;
  onStartRename: (item: ItemRef) => void;
  onFinishRename: (item: ItemRef, current: string, next: string | null) => void;
  getEntries: (note: Note) => ExplorerMenu;
}

/** A page as a line of the list. */
export const PageRow = memo(function PageRow(props: PageItemProps) {
  const { note, title, depth, where, renaming, canRename, onSelectNote, onOpenPlace, onStartRename, onFinishRename, getEntries } = props;
  const item: ItemRef = { kind: 'note', id: note.id };
  const menu = useContextMenu();
  const pick = pickable(item, title, props, renaming);
  return (
    <li
      className={`explorer-row explorer-row--note${pick.className}`}
      style={depth > 0 ? ({ '--row-depth': Math.min(depth, 5) } as CSSProperties) : undefined}
      {...pick.props}
      onContextMenu={menu(() => getEntries(note))}
      onKeyDown={onF2(canRename, () => onStartRename(item))}
    >
      {pick.box}
      <span className="explorer-glyph explorer-glyph--note" aria-hidden="true">
        <PageIcon note={note} size={20} />
      </span>
      <span className="file-row-main">
        {renaming ? (
          <InlineRenameInput initialValue={title} label="Renomear nota" onCommit={(next) => onFinishRename(item, title, next)} />
        ) : (
          <button type="button" className="explorer-row-open" data-opens={`note:${note.id}`} title={title} onClick={() => onSelectNote(note.id)}>
            {title}
          </button>
        )}
        {note.lock && <LockIcon size={12} className="explorer-row-lock" />}
        <span className="file-row-meta">
          {pageTypeName(note)} · {mediaDayLabel(note.updatedAt)}
          {where && ` · ${where.path.join(' › ')}`}
        </span>
        {where && (
          <button type="button" className="explorer-origin-link" title={`Ir para ${where.path.join(' › ')}`} onClick={() => onOpenPlace(where.key)}>
            {where.path.join(' › ')}
          </button>
        )}
      </span>
      <span className="file-row-date">{mediaDayLabel(note.updatedAt)}</span>
      <span className="file-row-type">{pageTypeName(note)}</span>
      <span className="file-row-size" />
      <MoreButton title={title} entries={() => getEntries(note)} />
    </li>
  );
});

/** A page as a card. */
export const PageTile = memo(function PageTile(props: PageItemProps) {
  const { note, title, renaming, canRename, onSelectNote, onStartRename, onFinishRename, getEntries } = props;
  const item: ItemRef = { kind: 'note', id: note.id };
  const menu = useContextMenu();
  const pick = pickable(item, title, props, renaming);
  return (
    <li
      className={`explorer-tile explorer-tile--note${pick.className}`}
      {...pick.props}
      onContextMenu={menu(() => getEntries(note))}
      onKeyDown={onF2(canRename, () => onStartRename(item))}
    >
      {pick.box}
      <div className="explorer-tile-look" aria-hidden="true">
        <PageIcon note={note} size={28} />
      </div>
      <div className="file-tile-foot">
        <span className="file-tile-glyph" aria-hidden="true">
          <PageTypeIcon type={getNotePageType(note)} size={14} />
        </span>
        <span className="file-row-main">
          {renaming ? (
            <InlineRenameInput initialValue={title} label="Renomear nota" onCommit={(next) => onFinishRename(item, title, next)} />
          ) : (
            <button type="button" className="explorer-row-open" data-opens={`note:${note.id}`} title={title} onClick={() => onSelectNote(note.id)}>
              {title}
            </button>
          )}
          <span className="file-tile-meta">{pageTypeName(note)} · {mediaDayLabel(note.updatedAt)}</span>
        </span>
        <MoreButton title={title} entries={() => getEntries(note)} />
      </div>
    </li>
  );
});

interface PlaceItemProps extends PickState, PickHandlers {
  entry: ExplorerPlace;
  count: number;
  createdAt: number;
  renaming: boolean;
  canRename: boolean;
  isDropTarget: boolean;
  dropProps: DropHandlers;
  onOpenPlace: (key: string) => void;
  onStartRename: (item: ItemRef) => void;
  onFinishRename: (item: ItemRef, current: string, next: string | null) => void;
  getEntries: (entry: ExplorerPlace) => ExplorerMenu;
}

const placeKind = (entry: ExplorerPlace) => (entry.place.kind === 'category' ? 'Categoria' : 'Pasta');
const placeItem = (entry: ExplorerPlace): ItemRef =>
  entry.place.kind === 'root' ? { kind: 'folder', id: '' } : entry.place;

/** A folder or a category as a line or as a card of the place it is in. */
export function PlaceItem({ look, ...props }: PlaceItemProps & { look: 'row' | 'tile' }) {
  const { entry, count, createdAt, renaming, canRename, isDropTarget, dropProps, onOpenPlace, onStartRename, onFinishRename, getEntries } = props;
  const item = placeItem(entry);
  const menu = useContextMenu();
  const pick = pickable(item, entry.name, props, renaming);
  const state = `${isDropTarget ? ' is-drop-target' : ''}${pick.className}`;
  const shared = {
    ...pick.props,
    ...dropProps,
    onContextMenu: menu(() => getEntries(entry)),
    onKeyDown: onF2(canRename, () => onStartRename(item)),
  };
  const name = renaming ? (
    <InlineRenameInput
      initialValue={entry.name}
      label={entry.place.kind === 'category' ? 'Renomear categoria' : 'Renomear pasta'}
      onCommit={(next) => onFinishRename(item, entry.name, next)}
    />
  ) : (
    <button type="button" className="explorer-row-open" onClick={() => onOpenPlace(entry.key)}>
      {entry.name}
    </button>
  );
  const amount = count > 0 ? plural(count, 'item', 'itens') : 'Vazia';
  if (look === 'tile') {
    return (
      <li className={`explorer-tile explorer-tile--${item.kind}${state}`} {...shared}>
        {pick.box}
        <div className="explorer-tile-look" aria-hidden="true">
          <PlaceIcon entry={entry} size={36} />
        </div>
        <div className="file-tile-foot">
          <span className="file-tile-glyph" aria-hidden="true">
            {item.kind === 'category' ? <LayersIcon size={14} /> : <FolderIcon size={14} />}
          </span>
          <span className="file-row-main">
            {name}
            <span className="file-tile-meta">{placeKind(entry)} · {amount}</span>
          </span>
          <MoreButton title={entry.name} entries={() => getEntries(entry)} />
        </div>
      </li>
    );
  }
  return (
    <li className={`explorer-row explorer-row--${item.kind}${state}`} {...shared}>
      {pick.box}
      <span className="explorer-glyph explorer-glyph--folder" aria-hidden="true">
        <PlaceIcon entry={entry} size={20} />
      </span>
      <span className="file-row-main">
        {name}
        <span className="file-row-meta">{placeKind(entry)} · {amount}</span>
      </span>
      <span className="file-row-date">{mediaDayLabel(createdAt)}</span>
      <span className="file-row-type">{placeKind(entry)}</span>
      <span className="file-row-size">{amount}</span>
      <MoreButton title={entry.name} entries={() => getEntries(entry)} />
    </li>
  );
}

/** A place of the app with what is in it below: all of it takes what is dragged there. */
export function PlaceGroup({
  entry,
  count,
  open,
  empty,
  renaming,
  movable,
  isDropTarget,
  dropProps,
  onToggle,
  onOpenPlace,
  onFinishRename,
  onStartDrag,
  onEndDrag,
  getEntries,
  children,
}: {
  entry: ExplorerPlace;
  count: number;
  open: boolean;
  /** There is nothing in it, nor in what is inside it. */
  empty: boolean;
  renaming: boolean;
  movable: boolean;
  isDropTarget: boolean;
  dropProps: DropHandlers;
  onToggle: (key: string) => void;
  onOpenPlace: (key: string) => void;
  onFinishRename: (item: ItemRef, current: string, next: string | null) => void;
  onStartDrag: (item: ItemRef, e: DragEvent<HTMLElement>) => void;
  onEndDrag: () => void;
  getEntries: (entry: ExplorerPlace) => ExplorerMenu;
  children: ReactNode;
}) {
  const menu = useContextMenu();
  const item = placeItem(entry);
  const above = entry.path.slice(0, -1);
  return (
    <section
      className={`explorer-group${isDropTarget ? ' is-drop-target' : ''}`}
      aria-label={entry.path.join(' › ')}
      data-place={entry.key}
      {...dropProps}
    >
      <header
        className="explorer-group-head"
        draggable={movable && !renaming && entry.place.kind !== 'root'}
        onDragStart={(e) => onStartDrag(item, e)}
        onDragEnd={onEndDrag}
        onContextMenu={menu(() => getEntries(entry))}
      >
        <button
          type="button"
          className={`files-tree-chevron${open ? ' is-open' : ''}${empty ? ' is-empty' : ''}`}
          aria-expanded={open}
          aria-label={open ? `Recolher ${entry.name}` : `Expandir ${entry.name}`}
          onClick={() => onToggle(entry.key)}
        >
          <ChevronRightIcon size={12} />
        </button>
        <span className="explorer-group-icon" aria-hidden="true">
          <PlaceIcon entry={entry} size={16} open={open && !empty} />
        </span>
        <h2>
          {above.length > 0 && <span className="explorer-group-above">{above.join(' › ')} › </span>}
          {renaming ? (
            <InlineRenameInput
              initialValue={entry.name}
              label={entry.place.kind === 'category' ? 'Renomear categoria' : 'Renomear pasta'}
              onCommit={(next) => onFinishRename(item, entry.name, next)}
            />
          ) : (
            <button type="button" className="explorer-group-name" onClick={() => onOpenPlace(entry.key)}>
              {entry.name}
            </button>
          )}
        </h2>
        <span className="files-tree-count">{count > 0 ? count : empty ? 'vazia' : ''}</span>
        <MoreButton title={entry.name} entries={() => getEntries(entry)} />
      </header>
      {open && children}
    </section>
  );
}

/** The heads of the columns: each puts the list in its own order. */
export function ExplorerColumns({ sort, onSort }: { sort: MediaSort; onSort: (sort: MediaSort) => void }) {
  const column = (label: string, name: string, active: boolean, next: MediaSort, up: boolean) => (
    <button
      type="button"
      className={`files-column files-column--${name}${active ? ' is-active' : ''}`}
      aria-pressed={active}
      onClick={() => onSort(next)}
    >
      {label}
      {active && (up ? <ArrowUpIcon size={12} /> : <ArrowDownIcon size={12} />)}
    </button>
  );
  const byDate = sort === 'newest' || sort === 'oldest';
  return (
    <div className="files-columns" role="group" aria-label="Ordenar">
      {column('Nome', 'name', sort === 'name', 'name', true)}
      {column('Modificado', 'date', byDate, sort === 'newest' ? 'oldest' : 'newest', sort === 'oldest')}
      <span className="files-column files-column--type">Tipo</span>
      {column('Tamanho', 'size', sort === 'largest', 'largest', false)}
    </div>
  );
}
