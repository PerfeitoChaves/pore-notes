import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { useImageSizes, useWorkspaceMedia } from '../hooks/useWorkspaceMedia';
import { getBookSummaryFromNote, type BookNoteSummary } from '../lib/bookLibrary';
import { canCopyImage, copyImage } from '../lib/copyImage';
import type { ImageSize } from '../lib/imageSize';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { springTiming, springsOn } from '../lib/motion/runtime';
import {
  FILE_GROUP_LABELS,
  FILE_GROUP_ORDER,
  MEDIA_SORT_LABELS,
  fileBadgeOf,
  fileGroupOf,
  filterMedia,
  groupByMonth,
  listGalleryImages,
  listWorkspaceFiles,
  mediaDayLabel,
  pagesUsingMedia,
  sortMedia,
  tileRatio,
  type FileGroupId,
  type MediaSort,
} from '../lib/sidePanel';
import { useThumb } from '../lib/thumbs';
import type { Note } from '../types/note';
import { BookCover } from './BookCover';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import { EmptyStateArt } from './EmptyStateArt';
import { FileGlyph, fileTint } from './FilePreview';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  FileDocIcon,
  LockIcon,
  MoreHorizontalIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SortIcon,
  UploadIcon,
} from './Icons';
import { MediaViewer } from './MediaViewer';

interface ScreenProps {
  notes: Note[];
  unlockedIds: Set<string>;
  readOnly: boolean;
  onSelectNote: (id: string) => void;
  /** Opens the page at the place where it uses this file. */
  onOpenPage: (noteId: string, src: string) => void;
  onAddFiles: (files: File[]) => void;
  onNotify?: (msg: string) => void;
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** A choice of this screen that is still there the next time it opens. */
function useKept<T extends string>(key: string, allowed: readonly T[], fallback: T) {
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

const SORTS = Object.keys(MEDIA_SORT_LABELS) as MediaSort[];

/** Entries that lead to the pages a file is on, one line each or a submenu. */
function pageEntries(item: MediaDiagnosticItem, onOpenPage: ScreenProps['onOpenPage']): MenuEntry | null {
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

function downloadEntry(item: MediaDiagnosticItem, onNotify?: (msg: string) => void): MenuEntry | false {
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

/* ───────────────────────────── Shared frame ───────────────────────────── */

/** Title, search, display options and adding: the same on both screens. */
function LibraryFrame({
  title,
  summary,
  query,
  onQuery,
  viewMenu,
  viewLabel,
  accept,
  addLabel,
  dropHint,
  readOnly,
  onAddFiles,
  children,
  scrollRef,
}: {
  title: string;
  summary: string;
  query: string;
  onQuery: (value: string) => void;
  viewMenu: () => MenuEntry[];
  viewLabel: string;
  accept?: string;
  addLabel: string;
  dropHint: string;
  readOnly: boolean;
  onAddFiles: (files: File[]) => void;
  children: (openPicker: () => void) => ReactNode;
  scrollRef: RefObject<HTMLDivElement | null>;
}) {
  const menuButton = useMenuButton();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const openPicker = () => inputRef.current?.click();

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
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) onAddFiles(files);
      }}
    >
      <div className="library-screen media-library">
        <header className="media-head">
          <div className="library-head-text">
            <h1>{title}</h1>
            <p role="status">{summary}</p>
          </div>
          <div className="media-tools">
            <label className="library-search">
              <SearchIcon size={14} />
              <input
                type="search"
                value={query}
                placeholder="Buscar nome ou página"
                aria-label="Buscar por nome ou página"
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

function EmptyLibrary({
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

/* ───────────────────────────── Gallery ───────────────────────────── */

const TILE_SIZES = ['s', 'm', 'l'] as const;
type TileSize = (typeof TILE_SIZES)[number];
const TILE_SIZE_LABELS: Record<TileSize, string> = { s: 'Pequenas', m: 'Médias', l: 'Grandes' };
/** Pages offered as chips; the others wait in a menu. */
const MAX_CHIPS = 8;
/** Pictures smaller than this are shown at their own size, not blown up. */
const SMALL_SIDE = 140;

/** What to show for a picture in a list: a small copy when the picture is a large one. */
function useListImage(
  ref: RefObject<Element | null>,
  item: MediaDiagnosticItem | undefined,
  size: ImageSize | undefined,
): string | null {
  const shown = item && !item.encrypted ? item : undefined;
  const thumb = useThumb(ref, shown, size);
  const { url } = useMediaUrl(shown && (!thumb.wanted || thumb.failed) ? shown.src : '');
  return thumb.url ?? url ?? null;
}

function GalleryTile({
  item,
  size,
  onOpen,
  onOpenPage,
  onNotify,
  onSize,
}: {
  item: MediaDiagnosticItem;
  size: ImageSize | undefined;
  onOpen: () => void;
  onOpenPage: ScreenProps['onOpenPage'];
  onNotify?: (msg: string) => void;
  onSize: (id: string, size: ImageSize) => void;
}) {
  const menu = useContextMenu();
  const ref = useRef<HTMLElement>(null);
  const url = useListImage(ref, item, size);
  const first = item.referencedByNotes[0];
  const small = size && Math.max(size.width, size.height) < SMALL_SIDE;
  const crop = small ? 'none' : size && size.width / size.height < 0.5 ? 'top' : undefined;
  return (
    <figure
      ref={ref}
      className="gallery-tile"
      style={{ '--ratio': tileRatio(size) } as CSSProperties}
      data-tile={item.id}
      onContextMenu={menu(() => [
        !item.encrypted && { label: 'Ver', icon: <EyeIcon size={14} />, onSelect: onOpen },
        pageEntries(item, onOpenPage),
        { kind: 'separator' },
        !item.encrypted &&
          canCopyImage() && {
            label: 'Copiar imagem',
            icon: <CopyIcon size={14} />,
            onSelect: () => {
              copyImage(item.src).then(
                () => onNotify?.('Imagem copiada'),
                () => onNotify?.('Não foi possível copiar a imagem.'),
              );
            },
          },
        downloadEntry(item, onNotify),
      ])}
    >
      <button
        type="button"
        className="gallery-tile-open"
        data-media-thumb={item.id}
        data-crop={crop}
        onClick={item.encrypted && first ? () => onOpenPage(first.id, item.src) : onOpen}
        aria-label={
          item.encrypted ? `Imagem protegida${first ? `, em ${first.title}` : ''}` : `Ver ${item.name}`
        }
      >
        {url ? (
          <img
            src={url}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={(e) => {
              onSize(item.id, { width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight });
            }}
          />
        ) : (
          item.encrypted && <LockIcon size={20} />
        )}
      </button>
      {item.mime === 'image/gif' && <span className="gallery-tile-tag">GIF</span>}
      <figcaption>
        <span className="gallery-tile-name">{item.name}</span>
        {first && (
          <button
            type="button"
            className="gallery-tile-page"
            data-no-press=""
            onClick={() => onOpenPage(first.id, item.src)}
            title={`Ir para “${first.title}”`}
          >
            {first.title}
            {item.referencedByNotes.length > 1 ? ` +${item.referencedByNotes.length - 1}` : ''}
          </button>
        )}
      </figcaption>
    </figure>
  );
}

function PageChip({
  label,
  count,
  cover,
  coverSize,
  active,
  onClick,
}: {
  label: string;
  count: number;
  cover?: MediaDiagnosticItem;
  coverSize?: ImageSize;
  active: boolean;
  onClick: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const url = useListImage(ref, cover, coverSize);
  return (
    <button
      ref={ref}
      type="button"
      className={`media-chip${active ? ' is-active' : ''}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {cover && <span className="media-chip-cover">{url && <img src={url} alt="" decoding="async" />}</span>}
      <span className="media-chip-label">{label}</span>
      <span className="media-chip-count">{count}</span>
    </button>
  );
}

/**
 * Changes the size of the tiles keeping what was being looked at in place:
 * every tile on screen travels from where it was to where it now belongs.
 */
function useTileResize(
  scrollRef: RefObject<HTMLDivElement | null>,
  size: TileSize,
  setSize: (size: TileSize) => void,
) {
  const before = useRef<{ boxes: Map<string, DOMRect>; anchor: string | null } | null>(null);
  const tiles = () => Array.from(scrollRef.current?.querySelectorAll<HTMLElement>('[data-tile]') ?? []);

  const resize = useCallback(
    (next: TileSize, near?: { x: number; y: number }) => {
      if (next === size) return;
      const boxes = new Map<string, DOMRect>();
      let anchor: string | null = null;
      let closest = Infinity;
      for (const el of tiles()) {
        const box = el.getBoundingClientRect();
        if (box.bottom < -200 || box.top > window.innerHeight + 200) continue;
        const id = el.dataset.tile!;
        boxes.set(id, box);
        const distance = near
          ? Math.hypot(box.left + box.width / 2 - near.x, box.top + box.height / 2 - near.y)
          : box.top >= 0
            ? box.top + box.left / 1e4
            : Infinity;
        if (distance < closest) {
          closest = distance;
          anchor = id;
        }
      }
      before.current = { boxes, anchor };
      setSize(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [size, setSize],
  );

  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    const scroll = scrollRef.current;
    if (!was || !scroll) return;
    const now = new Map(tiles().map((el) => [el.dataset.tile!, el]));
    const anchorBox = was.anchor ? was.boxes.get(was.anchor) : undefined;
    const anchorEl = was.anchor ? now.get(was.anchor) : undefined;
    // At the very top nothing needs holding: the title should stay in view.
    if (anchorBox && anchorEl && scroll.scrollTop > 0) {
      const box = anchorEl.getBoundingClientRect();
      scroll.scrollTop += box.top + box.height / 2 - (anchorBox.top + anchorBox.height / 2);
    }
    if (!springsOn()) return;
    const timing = springTiming('move');
    for (const [id, el] of now) {
      const from = was.boxes.get(id);
      const to = el.getBoundingClientRect();
      if (!from || to.bottom < -400 || to.top > window.innerHeight + 400 || !to.width || !to.height) continue;
      el.animate(
        [
          {
            transformOrigin: '0 0',
            transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
          },
          { transformOrigin: '0 0', transform: 'none' },
        ],
        timing,
      );
    }
  }, [size, scrollRef]);

  // Two fingers (or Ctrl + wheel) step through the sizes, as in a phone's own gallery.
  const latest = useRef({ size, resize });
  latest.current = { size, resize };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let spread = 0;
    let turned = 0;
    const step = (dir: 1 | -1, near: { x: number; y: number }) => {
      const next = TILE_SIZES[TILE_SIZES.indexOf(latest.current.size) + dir];
      if (next) latest.current.resize(next, near);
    };
    const apart = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      spread = e.touches.length === 2 ? apart(e.touches) : 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!spread || e.touches.length !== 2) return;
      e.preventDefault();
      const now = apart(e.touches);
      if (now / spread < 1.35 && now / spread > 0.74) return;
      const near = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
      step(now > spread ? 1 : -1, near);
      spread = now;
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      turned = Math.sign(turned) === Math.sign(e.deltaY) ? turned + e.deltaY : e.deltaY;
      if (Math.abs(turned) < 60) return;
      step(turned < 0 ? 1 : -1, { x: e.clientX, y: e.clientY });
      turned = 0;
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('wheel', onWheel);
    };
  }, [scrollRef]);

  return resize;
}

/** Every picture the visible pages use, each in its own shape. */
export function GalleryScreen({ notes, unlockedIds, readOnly, onOpenPage, onAddFiles, onNotify }: ScreenProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { items, error } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [pageId, setPageId] = useState<string | null>(null);
  const [sort, setSort] = useKept<MediaSort>('pore.gallery.sort', SORTS, 'newest');
  const [size, setSize] = useKept<TileSize>('pore.gallery.size', TILE_SIZES, 'm');
  const [openId, setOpenId] = useState<string | null>(null);
  const resize = useTileResize(scrollRef, size, setSize);
  const menuButton = useMenuButton();

  const all = useMemo(() => (items ? listGalleryImages(items) : null), [items]);
  const { ready, sizeOf, learn } = useImageSizes(all);
  const pages = useMemo(() => pagesUsingMedia(all ?? []), [all]);
  const covers = useMemo(() => {
    const byPage = new Map<string, MediaDiagnosticItem>();
    for (const item of all ?? []) {
      for (const ref of item.referencedByNotes) if (!byPage.has(ref.id)) byPage.set(ref.id, item);
    }
    return byPage;
  }, [all]);
  // A page can lose its last picture while it is the filter.
  const page = pages.find((p) => p.id === pageId) ?? null;
  const visible = useMemo(
    () => sortMedia(filterMedia(all ?? [], query, page?.id ?? null), sort),
    [all, query, page?.id, sort],
  );
  const groups = useMemo(
    () =>
      sort === 'newest' || sort === 'oldest' ? groupByMonth(visible) : [{ key: 'all', label: '', items: visible }],
    [visible, sort],
  );
  const viewable = useMemo(() => visible.filter((item) => !item.encrypted), [visible]);
  const openIndex = openId ? viewable.findIndex((item) => item.id === openId) : -1;

  const chips = pages.slice(0, MAX_CHIPS);
  if (page && !chips.includes(page)) chips[chips.length - 1] = page;
  const more = pages.filter((p) => !chips.includes(p));
  const total = all?.reduce((sum, item) => sum + item.size, 0) ?? 0;

  return (
    <LibraryFrame
      title="Galeria"
      summary={
        !all
          ? 'Lendo imagens…'
          : all.length === 0
            ? 'As imagens das suas páginas'
            : `${plural(all.length, 'imagem', 'imagens')} · ${formatFileSize(total)}`
      }
      query={query}
      onQuery={setQuery}
      viewLabel={MEDIA_SORT_LABELS[sort]}
      viewMenu={() => [
        { kind: 'label', label: 'Ordem' },
        ...SORTS.map((key) => ({
          label: MEDIA_SORT_LABELS[key],
          checked: key === sort,
          onSelect: () => setSort(key),
        })),
        { kind: 'separator' },
        { kind: 'label', label: 'Tamanho' },
        ...TILE_SIZES.map((key) => ({
          label: TILE_SIZE_LABELS[key],
          checked: key === size,
          onSelect: () => resize(key),
        })),
      ]}
      accept="image/*"
      addLabel="Adicionar imagens"
      dropHint="As imagens vão para a página de hoje."
      readOnly={readOnly}
      onAddFiles={onAddFiles}
      scrollRef={scrollRef}
    >
      {(openPicker) => (
        <>
          {pages.length > 1 && all && ready && (
            <div className="media-chips" role="group" aria-label="Filtrar por página">
              <PageChip label="Todas" count={all.length} active={!page} onClick={() => setPageId(null)} />
              {chips.map((p) => (
                <PageChip
                  key={p.id}
                  label={p.title}
                  count={p.count}
                  cover={covers.get(p.id)}
                  coverSize={sizeOf(covers.get(p.id)?.id ?? '')}
                  active={page === p}
                  onClick={() => setPageId(page === p ? null : p.id)}
                />
              ))}
              {more.length > 0 && (
                <button
                  type="button"
                  className="media-chip"
                  aria-haspopup="menu"
                  onClick={menuButton(() =>
                    more.map((p) => ({ label: `${p.title} (${p.count})`, onSelect: () => setPageId(p.id) })),
                  )}
                >
                  <span className="media-chip-label">Mais {plural(more.length, 'página', 'páginas')}</span>
                </button>
              )}
            </div>
          )}

          {error ? (
            <EmptyLibrary title="Não foi possível ler as imagens" hint="Feche e abra o pore. para tentar de novo." />
          ) : !all || !ready ? null : all.length === 0 ? (
            <EmptyLibrary
              art="blank-page"
              title="Nenhuma imagem ainda"
              hint="Toda imagem que você colocar numa página aparece aqui."
              action={readOnly ? undefined : 'Adicionar imagens'}
              onAction={readOnly ? undefined : openPicker}
            />
          ) : visible.length === 0 ? (
            <EmptyLibrary
              title="Nada com essa busca"
              hint={page ? `Só a página “${page.title}” foi procurada.` : 'Tente outra parte do nome ou da página.'}
              action="Limpar filtros"
              onAction={() => {
                setQuery('');
                setPageId(null);
              }}
            />
          ) : (
            groups.map((group) => (
              <section key={group.key} className="media-section" aria-label={group.label || 'Imagens'}>
                {group.label && (
                  <h2 className="media-section-title">
                    {group.label}
                    <span>{group.items.length}</span>
                  </h2>
                )}
                <div className="gallery-grid" data-size={size}>
                  {group.items.map((item) => (
                    <GalleryTile
                      key={item.id}
                      item={item}
                      size={sizeOf(item.id)}
                      onSize={learn}
                      onOpen={() => setOpenId(item.id)}
                      onOpenPage={onOpenPage}
                      onNotify={onNotify}
                    />
                  ))}
                </div>
              </section>
            ))
          )}

          {openIndex >= 0 && (
            <MediaViewer
              items={viewable}
              index={openIndex}
              onIndex={(i) => setOpenId(viewable[i].id)}
              onClose={() => setOpenId(null)}
              onOpenPage={onOpenPage}
              onNotify={onNotify}
            />
          )}
        </>
      )}
    </LibraryFrame>
  );
}

/* ───────────────────────────── Files ───────────────────────────── */

const ACCEPTED_FILES =
  '.epub,.pdf,.docx,.xlsx,.xls,.csv,.tsv,.md,.markdown,.txt,audio/*,video/*';

function FileThumb({ item, group, book }: { item: MediaDiagnosticItem; group: FileGroupId; book: BookNoteSummary | null }) {
  const { url } = useMediaUrl(group === 'video' && !item.encrypted ? item.src : '');
  const [frame, setFrame] = useState(false);
  if (book?.coverSrc) return <BookCover src={book.coverSrc} title={book.title} size="xs" />;
  return (
    <span className={`file-glyph${frame ? ' has-frame' : ''}`} style={fileTint(group)} aria-hidden="true">
      {url && (
        <video src={`${url}#t=0.5`} muted playsInline preload="metadata" tabIndex={-1} onLoadedData={() => setFrame(true)} />
      )}
      {frame ? <PlayIcon size={16} /> : <FileGlyph item={item} />}
    </span>
  );
}

function FileRow({
  item,
  book,
  onOpen,
  onSelectNote,
  onOpenPage,
  onNotify,
}: {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  onOpen: () => void;
  onSelectNote: (id: string) => void;
  onOpenPage: ScreenProps['onOpenPage'];
  onNotify?: (msg: string) => void;
}) {
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const group = fileGroupOf(item);
  const [first, ...others] = item.referencedByNotes;
  // A book opens in the reader; a protected file, on the page that asks for the PIN.
  const isPage = Boolean(first) && (group === 'books' || item.encrypted);
  const open = isPage ? () => onSelectNote(first.id) : onOpen;
  const verb =
    group === 'books' ? 'Ler' : group === 'audio' || group === 'video' ? 'Tocar' : 'Ver';
  const entries = (): (MenuEntry | false | null)[] => [
    { label: isPage && group !== 'books' ? 'Abrir a página' : verb, icon: <EyeIcon size={14} />, onSelect: open },
    !isPage && pageEntries(item, onOpenPage),
    downloadEntry(item, onNotify),
  ];
  const title = book?.title && group === 'books' ? book.title : item.name;
  return (
    <li className="file-row" onContextMenu={menu(entries)}>
      <FileThumb item={item} group={group} book={book} />
      <span className="file-row-main">
        <button
          type="button"
          className="file-row-open"
          data-no-press=""
          data-opens={isPage ? `note:${first.id}` : undefined}
          title={item.name}
          aria-label={`${verb} ${title}`}
          onClick={open}
        >
          {title}
        </button>
        <span className="file-row-meta">
          {item.encrypted && <LockIcon size={12} />}
          {fileBadgeOf(item)}
          <span className="file-row-meta-phone">
            {' · '}
            {formatFileSize(item.size)} · {first ? first.title : mediaDayLabel(item.createdAt)}
          </span>
        </span>
      </span>
      <span className="file-row-page">
        {first && (
          <button type="button" data-no-press="" title={`Ir para “${first.title}”`} onClick={() => onOpenPage(first.id, item.src)}>
            {first.title}
          </button>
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
function FileColumns({ sort, onSort }: { sort: MediaSort; onSort: (sort: MediaSort) => void }) {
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
      <span className="files-column files-column--page">Página</span>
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

/** Every attachment of the visible pages: books, PDFs, documents, sound and video. */
export function FilesScreen({ notes, unlockedIds, readOnly, onSelectNote, onOpenPage, onAddFiles, onNotify }: ScreenProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { items, error } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<FileGroupId | null>(null);
  const [sort, setSort] = useKept<MediaSort>('pore.files.sort', SORTS, 'newest');
  const [openId, setOpenId] = useState<string | null>(null);

  const all = useMemo(() => (items ? listWorkspaceFiles(items) : null), [items]);
  const books = useMemo(() => {
    const byNote = new Map<string, BookNoteSummary>();
    for (const note of notes) {
      const info = getBookSummaryFromNote(note, unlockedIds);
      if (info) byNote.set(note.id, info);
    }
    return byNote;
  }, [notes, unlockedIds]);
  const kinds = useMemo(
    () =>
      FILE_GROUP_ORDER.map((id) => {
        const own = (all ?? []).filter((item) => fileGroupOf(item) === id);
        return { id, count: own.length, bytes: own.reduce((sum, item) => sum + Math.max(0, item.size || 0), 0) };
      }).filter((kind) => kind.count > 0),
    [all],
  );
  const active = kinds.some((kind) => kind.id === type) ? type : null;
  const visible = useMemo(
    () => sortMedia(filterMedia(all ?? [], query).filter((item) => !active || fileGroupOf(item) === active), sort),
    [all, query, active, sort],
  );
  const viewable = useMemo(
    () => visible.filter((item) => !item.encrypted && fileGroupOf(item) !== 'books'),
    [visible],
  );
  const openIndex = openId ? viewable.findIndex((item) => item.id === openId) : -1;
  const total = kinds.reduce((sum, kind) => sum + kind.bytes, 0);

  return (
    <LibraryFrame
      title="Arquivos"
      summary={
        !all
          ? 'Lendo arquivos…'
          : all.length === 0
            ? 'Os anexos das suas páginas'
            : `${plural(all.length, 'arquivo', 'arquivos')} · ${formatFileSize(total)}`
      }
      query={query}
      onQuery={setQuery}
      viewLabel={MEDIA_SORT_LABELS[sort]}
      viewMenu={() => [
        { kind: 'label', label: 'Ordem' },
        ...SORTS.map((key) => ({
          label: MEDIA_SORT_LABELS[key],
          checked: key === sort,
          onSelect: () => setSort(key),
        })),
      ]}
      accept={ACCEPTED_FILES}
      addLabel="Adicionar arquivos"
      dropHint="Os arquivos vão para a página de hoje; livros, para a estante."
      readOnly={readOnly}
      onAddFiles={onAddFiles}
      scrollRef={scrollRef}
    >
      {(openPicker) => (
        <>
          {all && kinds.length > 1 && (
            <div className="files-space">
              <div
                className="files-space-bar"
                role="img"
                aria-label={`Espaço usado: ${kinds
                  .map((kind) => `${FILE_GROUP_LABELS[kind.id]} ${formatFileSize(kind.bytes)}`)
                  .join(', ')}`}
              >
                {kinds.map((kind) => (
                  <span
                    key={kind.id}
                    className={active && active !== kind.id ? 'is-dim' : undefined}
                    style={{ ...fileTint(kind.id), flexGrow: Math.max(kind.bytes, total * 0.004) }}
                    title={`${FILE_GROUP_LABELS[kind.id]}: ${formatFileSize(kind.bytes)}`}
                  />
                ))}
              </div>
              <div className="media-chips" role="group" aria-label="Filtrar por tipo">
                <button
                  type="button"
                  className={`media-chip${active ? '' : ' is-active'}`}
                  aria-pressed={!active}
                  onClick={() => setType(null)}
                >
                  <span className="media-chip-label">Todos</span>
                  <span className="media-chip-count">{all.length}</span>
                </button>
                {kinds.map((kind) => (
                  <button
                    key={kind.id}
                    type="button"
                    className={`media-chip${active === kind.id ? ' is-active' : ''}`}
                    style={fileTint(kind.id)}
                    aria-pressed={active === kind.id}
                    onClick={() => setType(active === kind.id ? null : kind.id)}
                  >
                    <span className="media-chip-dot" aria-hidden="true" />
                    <span className="media-chip-label">{FILE_GROUP_LABELS[kind.id]}</span>
                    <span className="media-chip-count">{formatFileSize(kind.bytes)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {error ? (
            <EmptyLibrary title="Não foi possível ler os arquivos" hint="Feche e abra o pore. para tentar de novo." />
          ) : !all ? null : all.length === 0 ? (
            <EmptyLibrary
              art="blank-page"
              title="Nenhum arquivo ainda"
              hint="Livros, PDFs, documentos, áudios e vídeos das suas páginas aparecem aqui."
              action={readOnly ? undefined : 'Adicionar arquivos'}
              onAction={readOnly ? undefined : openPicker}
            />
          ) : visible.length === 0 ? (
            <EmptyLibrary
              title="Nada com essa busca"
              hint={
                active
                  ? `Só foram procurados arquivos do tipo ${FILE_GROUP_LABELS[active]}.`
                  : 'Tente outra parte do nome ou da página.'
              }
              action="Limpar filtros"
              onAction={() => {
                setQuery('');
                setType(null);
              }}
            />
          ) : (
            <div className="files-table">
              <FileColumns sort={sort} onSort={setSort} />
              <ul className="files-list">
                {visible.map((item) => {
                  const owner = item.referencedByNotes.find((ref) => books.has(ref.id));
                  return (
                    <FileRow
                      key={item.id}
                      item={item}
                      book={owner ? books.get(owner.id) ?? null : null}
                      onOpen={() => setOpenId(item.id)}
                      onSelectNote={onSelectNote}
                      onOpenPage={onOpenPage}
                      onNotify={onNotify}
                    />
                  );
                })}
              </ul>
            </div>
          )}

          {openIndex >= 0 && (
            <MediaViewer
              items={viewable}
              index={openIndex}
              onIndex={(i) => setOpenId(viewable[i].id)}
              onClose={() => setOpenId(null)}
              onOpenPage={onOpenPage}
              onNotify={onNotify}
            />
          )}
        </>
      )}
    </LibraryFrame>
  );
}
