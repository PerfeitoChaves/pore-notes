import { memo, useCallback, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { itemKey, placeKey, ROOT, type ExplorerModel, type ExplorerPlace, type ItemRef, type PlaceRef } from '../lib/explorer';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { fileGroupOf } from '../lib/sidePanel';
import type { Note } from '../types/note';
import { useContextMenu, useMenuButton } from './ContextMenu';
import {
  InlinePlaceDraft,
  InlineRenameInput,
  PageIcon,
  PlaceIcon,
  shownTitle,
  type DropHandlers,
  type ExplorerMenu,
} from './ExplorerParts';
import { FileGlyph, fileTint } from './FileGlyph';
import { ChevronRightIcon, FileDocIcon, MoreHorizontalIcon, PlusIcon, RowsIcon } from './Icons';
import { PageTypeIcon } from './PageTypeIcon';

const LEAF_LIMIT = 40;
const MAX_DEPTH = 6;

/** Something being named: where it was asked for is where the box shows up. */
export interface RenameDraft extends ItemRef {
  scope: 'tree' | 'main';
}

export interface CreateDraft {
  kind: 'folder' | 'category';
  parentId: string | null;
  scope: 'tree' | 'main';
}

export interface ExplorerTreeProps {
  model: ExplorerModel;
  /** Key of the place on screen, or of one of the lists of everything. */
  location: string;
  counts: Map<string, number>;
  pageCount: number;
  fileCount: number | null;
  filesByFolder: Map<string | null, MediaDiagnosticItem[]>;
  orderPages: (list: readonly Note[]) => readonly Note[];
  expandedIds: ReadonlySet<string>;
  dropTarget: string | null;
  renameDraft: RenameDraft | null;
  createDraft: CreateDraft | null;
  unlockedIds: ReadonlySet<string>;
  movable: boolean;
  canCreateFolder: boolean;
  canRename: (item: ItemRef) => boolean;
  onGo: (location: string) => void;
  onToggle: (key: string) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onStartRename: (draft: RenameDraft) => void;
  onFinishRename: (item: ItemRef, current: string, next: string | null) => void;
  onCreate: (draft: CreateDraft | null) => void;
  onSubmitCreate: (name: string) => void;
  onSelectNote: (id: string) => void;
  onOpenFile: (item: MediaDiagnosticItem) => void;
  onStartDrag: (item: ItemRef, e: DragEvent<HTMLElement>) => void;
  onEndDrag: () => void;
  getDropProps: (key: string, place: PlaceRef) => DropHandlers;
  getPlaceEntries: (entry: ExplorerPlace, scope: 'tree' | 'main') => ExplorerMenu;
  getPageEntries: (note: Note, scope: 'tree' | 'main') => ExplorerMenu;
  getFileEntries: (item: MediaDiagnosticItem, scope: 'tree' | 'main') => ExplorerMenu;
}

/** One line of the tree, with what is under it when it is open. */
function TreeRow({
  tree,
  item,
  name,
  icon,
  depth,
  count = 0,
  expandable,
  expanded,
  active = false,
  drop,
  style,
  onOpen,
  entries,
  preserveExtension,
  children,
}: {
  tree: ExplorerTreeProps;
  /** None for the loose things: they are not one thing that can be moved. */
  item: ItemRef | null;
  name: string;
  icon: ReactNode;
  depth: number;
  count?: number;
  expandable: boolean;
  expanded: boolean;
  active?: boolean;
  /** Where things let go of on this line, or on what is under it, go. */
  drop?: PlaceRef;
  style?: CSSProperties;
  onOpen: () => void;
  entries: () => ExplorerMenu;
  preserveExtension?: boolean;
  children?: ReactNode;
}) {
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const key = item ? itemKey(item) : placeKey(ROOT);
  const draft = tree.renameDraft;
  const renaming = Boolean(item && draft?.scope === 'tree' && draft.kind === item.kind && draft.id === item.id);
  const leaf = !drop;
  const dropKey = `tree:${key}`;
  return (
    <li
      role="treeitem"
      data-branch={expandable ? key : undefined}
      aria-expanded={expandable ? expanded : undefined}
      aria-selected={active}
      className="files-tree-branch"
      {...(drop ? tree.getDropProps(dropKey, drop) : undefined)}
    >
      <div
        className={`files-tree-row${leaf ? ' files-tree-row--leaf' : ''}${item?.kind === 'file' ? ' files-tree-row--file' : ''}${active ? ' is-active' : ''}${
          tree.dropTarget === dropKey ? ' is-drop-target' : ''
        }`}
        style={{ '--tree-depth': Math.min(depth, MAX_DEPTH), ...style } as CSSProperties}
        draggable={tree.movable && Boolean(item) && !renaming}
        onDragStart={item ? (e) => tree.onStartDrag(item, e) : undefined}
        onDragEnd={tree.onEndDrag}
        onDoubleClick={(e) => {
          if (expandable && drop && !renaming && !(e.target as Element).closest('.files-tree-chevron, .files-tree-more')) tree.onToggle(key);
        }}
        onContextMenu={menu(entries)}
        onKeyDown={(e) => {
          if (e.key !== 'F2' || !item || !tree.canRename(item)) return;
          e.preventDefault();
          tree.onStartRename({ ...item, scope: 'tree' });
        }}
      >
        {expandable ? (
          <button
            type="button"
            className={`files-tree-chevron${expanded ? ' is-open' : ''}`}
            aria-label={expanded ? `Recolher ${name}` : `Expandir ${name}`}
            onClick={(e) => {
              e.stopPropagation();
              tree.onToggle(key);
            }}
          >
            <ChevronRightIcon size={12} />
          </button>
        ) : (
          <span className="files-tree-spacer" aria-hidden="true" />
        )}
        <span className="files-tree-icon" aria-hidden="true">{icon}</span>
        {renaming && item ? (
          <InlineRenameInput
            initialValue={name}
            preserveExtension={preserveExtension}
            label={item.kind === 'note' ? 'Renomear nota' : item.kind === 'file' ? 'Renomear arquivo' : item.kind === 'category' ? 'Renomear categoria' : 'Renomear pasta'}
            onCommit={(next) => tree.onFinishRename(item, name, next)}
          />
        ) : (
          <button type="button" className="files-tree-label" title={name} onClick={onOpen}>
            {name}
          </button>
        )}
        {!renaming && count > 0 && <span className="files-tree-count">{count}</span>}
        <button
          type="button"
          className="side-icon-btn files-tree-more"
          aria-haspopup="menu"
          aria-label={`Opções de ${name}`}
          onClick={menuButton(entries)}
        >
          <MoreHorizontalIcon size={12} />
        </button>
      </div>
      {children}
    </li>
  );
}

function PageBranch({ tree, note, depth }: { tree: ExplorerTreeProps; note: Note; depth: number }) {
  const item: ItemRef = { kind: 'note', id: note.id };
  const under = tree.model.subpages.get(note.id) ?? [];
  const expanded = under.length > 0 && tree.expandedIds.has(itemKey(item));
  return (
    <TreeRow
      tree={tree}
      item={item}
      name={shownTitle(note, tree.unlockedIds)}
      icon={<PageIcon note={note} size={14} />}
      depth={depth}
      count={under.length}
      expandable={under.length > 0}
      expanded={expanded}
      onOpen={() => tree.onSelectNote(note.id)}
      entries={() => tree.getPageEntries(note, 'tree')}
    >
      {expanded && (
        <ul className="files-tree-children" role="group">
          {tree.orderPages(under).map((child) => (
            <PageBranch key={child.id} tree={tree} note={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </TreeRow>
  );
}

function PlaceBranch({ tree, placeId }: { tree: ExplorerTreeProps; placeId: string }) {
  const [limit, setLimit] = useState(LEAF_LIMIT);
  const entry = tree.model.placeByKey.get(placeId);
  if (!entry) return null;
  const { model, createDraft } = tree;
  const { place } = entry;
  // The folders at the top are beside the loose things, and not in them.
  const isRoot = place.kind === 'root';
  const folders = isRoot ? [] : model.foldersIn.get(entry.key) ?? [];
  const categories = isRoot ? [] : model.categoriesIn.get(entry.key) ?? [];
  const pages = model.pagesIn.get(entry.key) ?? [];
  const files = place.kind === 'category' ? [] : tree.filesByFolder.get(place.kind === 'folder' ? place.id : null) ?? [];
  const drafting = createDraft?.scope === 'tree' && place.kind === 'folder' && createDraft.parentId === place.id;
  const expandable = folders.length + categories.length + pages.length + files.length > 0 || drafting;
  const expanded = drafting || (expandable && tree.expandedIds.has(entry.key));
  const shownPages = tree.orderPages(pages).slice(0, limit);
  const shownFiles = files.slice(0, Math.max(0, limit - shownPages.length));
  const hidden = pages.length + files.length - shownPages.length - shownFiles.length;
  const depth = entry.depth + 1;
  return (
    <TreeRow
      tree={tree}
      item={place.kind === 'root' ? null : place}
      name={entry.name}
      icon={<PlaceIcon entry={entry} size={14} open={expanded} />}
      depth={entry.depth}
      count={tree.counts.get(entry.key) ?? 0}
      expandable={expandable}
      expanded={expanded}
      active={tree.location === entry.key}
      drop={place}
      onOpen={() => tree.onGo(entry.key)}
      entries={() => tree.getPlaceEntries(entry, 'tree')}
    >
      {expanded && (
        <ul className="files-tree-children" role="group">
          {drafting && (
            <li>
              <InlinePlaceDraft
                kind={createDraft.kind}
                inside
                depth={depth}
                onSubmit={tree.onSubmitCreate}
                onCancel={() => tree.onCreate(null)}
              />
            </li>
          )}
          {folders.map((folder) => <PlaceBranch key={folder.id} tree={tree} placeId={placeKey({ kind: 'folder', id: folder.id })} />)}
          {categories.map((category) => <PlaceBranch key={category.id} tree={tree} placeId={placeKey({ kind: 'category', id: category.id })} />)}
          {shownPages.map((note) => <PageBranch key={note.id} tree={tree} note={note} depth={depth} />)}
          {shownFiles.map((file) => (
            <TreeRow
              key={file.id}
              tree={tree}
              item={{ kind: 'file', id: file.id }}
              name={file.name}
              icon={<FileGlyph item={file} size={14} />}
              depth={depth}
              expandable={false}
              expanded={false}
              style={fileTint(fileGroupOf(file))}
              preserveExtension
              onOpen={() => tree.onOpenFile(file)}
              entries={() => tree.getFileEntries(file, 'tree')}
            />
          ))}
          {hidden > 0 && (
            <li>
              <button
                type="button"
                className="files-tree-show-more"
                style={{ '--tree-depth': Math.min(depth, MAX_DEPTH) } as CSSProperties}
                onClick={() => setLimit((n) => n + LEAF_LIMIT)}
              >
                Ver mais {hidden} {hidden === 1 ? 'item' : 'itens'}…
              </button>
            </li>
          )}
        </ul>
      )}
    </TreeRow>
  );
}

/** The whole app as a tree, at the left: everything in it can be dragged, and every place takes things. */
export const ExplorerTree = memo(function ExplorerTree(tree: ExplorerTreeProps) {
  const { model, location, createDraft, onGo, onToggle } = tree;
  const treeRef = useRef<HTMLUListElement>(null);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLUListElement>) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
      const root = treeRef.current;
      // The nearest one: every folder around the focused row contains it too.
      const current = document.activeElement?.closest<HTMLElement>('[role="treeitem"]');
      if (!root || !current) return;
      const focusItem = (el: Element | null | undefined) =>
        el?.querySelector<HTMLElement>(':scope > .files-tree-row > .files-tree-label')?.focus();
      const items = Array.from(root.querySelectorAll<HTMLElement>('[role="treeitem"]'));
      const at = items.indexOf(current);
      const branch = current.dataset.branch;
      const isOpen = current.getAttribute('aria-expanded') === 'true';
      if (e.key === 'ArrowDown') focusItem(items[at + 1]);
      else if (e.key === 'ArrowUp') focusItem(items[at - 1]);
      else if (e.key === 'ArrowRight' && branch) {
        if (isOpen) focusItem(current.querySelector(':scope > ul > [role="treeitem"]'));
        else onToggle(branch);
      } else if (e.key === 'ArrowLeft') {
        if (branch && isOpen) onToggle(branch);
        else focusItem(current.parentElement?.closest('[role="treeitem"]'));
      } else return;
      e.preventDefault();
    },
    [onToggle],
  );

  const quick = (key: string, label: string, icon: ReactNode, count: number | null) => (
    <button
      type="button"
      className={`files-tree-quick${location === key ? ' is-active' : ''}`}
      aria-current={location === key || undefined}
      onClick={() => onGo(key)}
    >
      {icon}
      <span>{label}</span>
      {count !== null && <span className="files-tree-count">{count}</span>}
    </button>
  );
  const top = placeKey(ROOT);
  const drafting = createDraft?.scope === 'tree' && createDraft.parentId === null;
  const places = [
    ...(model.foldersIn.get(top) ?? []).map((f) => placeKey({ kind: 'folder', id: f.id })),
    ...(model.categoriesIn.get(top) ?? []).map((c) => placeKey({ kind: 'category', id: c.id })),
    top,
  ];
  const anyOpen = tree.expandedIds.size > 0;
  return (
    <aside className="files-tree-pane" aria-label="Árvore de pastas e páginas">
      <div className="files-tree-section">
        {quick('all', 'Tudo', <RowsIcon size={14} />, tree.fileCount === null ? null : tree.pageCount + tree.fileCount)}
        {quick('pages', 'Todas as páginas', <PageTypeIcon type="note" size={14} />, tree.pageCount)}
        {quick('files', 'Todos os arquivos', <FileDocIcon size={14} />, tree.fileCount)}
      </div>

      <div className="files-tree-section">
        <div className="files-tree-heading">
          <span>Pastas</span>
          <div className="files-tree-heading-actions">
            <button
              type="button"
              className="files-tree-collapse-all"
              aria-label={anyOpen ? 'Recolher todas as pastas' : 'Expandir todas as pastas'}
              title={anyOpen ? 'Recolher todas as pastas' : 'Expandir todas as pastas'}
              onClick={anyOpen ? tree.onCollapseAll : tree.onExpandAll}
            >
              {anyOpen ? 'Recolher' : 'Expandir'}
            </button>
            {tree.canCreateFolder && (
              <button
                type="button"
                className="side-icon-btn files-tree-add"
                title="Nova pasta"
                aria-label="Nova pasta na árvore"
                onClick={() => tree.onCreate({ kind: 'folder', parentId: null, scope: 'tree' })}
              >
                <PlusIcon size={14} />
              </button>
            )}
          </div>
        </div>
        <ul ref={treeRef} className="files-tree" role="tree" aria-label="Pastas e conteúdo" onKeyDown={onKeyDown}>
          {drafting && (
            <li>
              <InlinePlaceDraft
                kind={createDraft.kind}
                inside={false}
                onSubmit={tree.onSubmitCreate}
                onCancel={() => tree.onCreate(null)}
              />
            </li>
          )}
          {places.map((key) => <PlaceBranch key={key} tree={tree} placeId={key} />)}
        </ul>
      </div>
    </aside>
  );
});
