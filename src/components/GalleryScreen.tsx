import '../styles/media-library.css';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { useImageSizes, useWorkspaceMedia } from '../hooks/useWorkspaceMedia';
import { canCopyImage, copyImage } from '../lib/copyImage';
import type { ImageSize } from '../lib/imageSize';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { formatFileSize } from '../lib/mediaStore';
import { fade, springTiming, springsOn } from '../lib/motion/runtime';
import { plural } from '../lib/plural';
import {
  MEDIA_SORT_LABELS,
  fileBadgeOf,
  filterMedia,
  groupByMonth,
  listGalleryImages,
  pagesUsingMedia,
  sortMedia,
  tileRatio,
  type MediaSort,
} from '../lib/sidePanel';
import { useThumb } from '../lib/thumbs';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import { CopyIcon, EyeIcon, LockIcon, MosaicIcon, QuadrantIcon, RowsIcon } from './Icons';
import {
  EmptyLibrary,
  LibraryFrame,
  MediaColumns,
  MediaRow,
  MissingMediaBanner,
  SORTS,
  deleteLibraryEntry,
  downloadEntry,
  pageEntries,
  useKept,
  type LibraryScreenProps,
} from './MediaLibraryParts';
import { MediaViewer } from './MediaViewer';
import type { SegmentedOption } from './SegmentedControl';

const VIEWS: readonly (SegmentedOption<GalleryView> & { value: GalleryView })[] = [
  { value: 'mosaic', label: 'Mosaico', icon: <MosaicIcon size={16} /> },
  { value: 'squares', label: 'Quadrados', icon: <QuadrantIcon size={16} /> },
  { value: 'list', label: 'Lista', icon: <RowsIcon size={16} /> },
];
type GalleryView = 'mosaic' | 'squares' | 'list';
const VIEW_IDS = VIEWS.map((view) => view.value);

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

function pictureEntries(
  item: MediaDiagnosticItem,
  onOpen: () => void,
  onOpenPage: LibraryScreenProps['onOpenPage'],
  readOnly: boolean,
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'],
  onNotify?: (msg: string) => void,
): (MenuEntry | false | null)[] {
  return [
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
    deleteLibraryEntry(item, readOnly, onDelete),
  ];
}

interface PictureProps {
  item: MediaDiagnosticItem;
  size: ImageSize | undefined;
  readOnly: boolean;
  onOpen: () => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  onNotify?: (msg: string) => void;
  onSize: (id: string, size: ImageSize) => void;
}

/** Very tall pictures show their top; tiny ones are not blown up. */
const cropOf = (size: ImageSize | undefined) =>
  !size ? undefined : Math.max(size.width, size.height) < SMALL_SIDE ? 'none' : size.width / size.height < 0.5 ? 'top' : undefined;

function PictureRow({ item, size, readOnly, onOpen, onOpenPage, onDelete, onNotify, onSize }: PictureProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const url = useListImage(ref, item, size);
  const first = item.referencedByNotes[0];
  const kind = fileBadgeOf(item);
  return (
    <MediaRow
      item={item}
      thumb={
        <span ref={ref} className="row-picture" data-media-thumb={item.id} data-crop={cropOf(size)}>
          {url ? (
            <img
              src={url}
              alt=""
              loading="lazy"
              decoding="async"
              onLoad={(e) => {
                if (!size) onSize(item.id, { width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight });
              }}
            />
          ) : (
            item.encrypted && <LockIcon size={16} />
          )}
        </span>
      }
      badge={size ? `${kind} · ${size.width} × ${size.height}` : kind}
      verb={item.encrypted ? 'Abrir a página de' : 'Ver'}
      originLabel="Galeria"
      onOpen={item.encrypted && first ? () => onOpenPage(first.id, item.src) : onOpen}
      entries={() => pictureEntries(item, onOpen, onOpenPage, readOnly, onDelete, onNotify)}
      onOpenPage={onOpenPage}
    />
  );
}

function GalleryTile({
  item,
  size,
  readOnly,
  onOpen,
  onOpenPage,
  onDelete,
  onNotify,
  onSize,
}: PictureProps) {
  const menu = useContextMenu();
  const ref = useRef<HTMLElement>(null);
  const url = useListImage(ref, item, size);
  const first = item.referencedByNotes[0];
  return (
    <figure
      ref={ref}
      className="gallery-tile"
      style={{ '--ratio': tileRatio(size) } as CSSProperties}
      data-tile={item.id}
      onContextMenu={menu(() => pictureEntries(item, onOpen, onOpenPage, readOnly, onDelete, onNotify))}
    >
      <button
        type="button"
        className="gallery-tile-open"
        data-media-thumb={item.id}
        data-crop={cropOf(size)}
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
 * Changes the size or the shape of the tiles keeping what was being looked at
 * in place: every tile on screen travels from where it was to where it now belongs.
 */
function useTileMoves(
  scrollRef: RefObject<HTMLDivElement | null>,
  view: GalleryView,
  size: TileSize,
  setSize: (size: TileSize) => void,
) {
  const before = useRef<{ boxes: Map<string, DOMRect>; anchor: string | null } | null>(null);
  const tiles = useCallback(
    () => Array.from(scrollRef.current?.querySelectorAll<HTMLElement>('[data-tile]') ?? []),
    [scrollRef],
  );

  /** Takes note of where everything is; to be called right before a change. */
  const note = useCallback(
    (near?: { x: number; y: number }) => {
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
    },
    [tiles],
  );
  const resize = useCallback(
    (next: TileSize, near?: { x: number; y: number }) => {
      if (next === size) return;
      note(near);
      setSize(next);
    },
    [note, size, setSize],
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
      // One scale for both sides: a picture that changes shape is cropped anew, never squeezed.
      const scale = Math.sqrt((from.width * from.height) / (to.width * to.height));
      const x = from.left + from.width / 2 - (to.left + to.width / 2);
      const y = from.top + from.height / 2 - (to.top + to.height / 2);
      el.animate([{ transform: `translate(${x}px, ${y}px) scale(${scale})` }, { transform: 'none' }], timing);
    }
  }, [view, size, scrollRef, tiles]);

  // Two fingers (or Ctrl + wheel) step through the sizes, as in a phone's own gallery.
  const latest = useRef({ view, size, resize });
  latest.current = { view, size, resize };
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let spread = 0;
    let turned = 0;
    const step = (dir: 1 | -1, near: { x: number; y: number }) => {
      const next = TILE_SIZES[TILE_SIZES.indexOf(latest.current.size) + dir];
      if (next && latest.current.view !== 'list') latest.current.resize(next, near);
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

  return { note, resize };
}

/** Every picture the visible pages use, each in its own shape. */
export function GalleryScreen({
  notes,
  unlockedIds,
  readOnly,
  onOpenPage,
  onAddFiles,
  onDeleteLibraryMedia,
  onNotify,
}: LibraryScreenProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { items, missingIds, error } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [pageId, setPageId] = useState<string | null>(null);
  const [sort, setSort] = useKept<MediaSort>('pore.gallery.sort', SORTS, 'newest');
  const [size, setSize] = useKept<TileSize>('pore.gallery.size', TILE_SIZES, 'm');
  const [openId, setOpenId] = useState<string | null>(null);
  // A phone's gallery is squares; a wide screen has room for each picture's own shape.
  const [view, setView] = useKept<GalleryView>(
    'pore.gallery.view',
    VIEW_IDS,
    window.matchMedia('(max-width: 767px)').matches ? 'squares' : 'mosaic',
  );
  const { note, resize } = useTileMoves(scrollRef, view, size, setSize);
  const contentRef = useRef<HTMLDivElement>(null);
  const changeView = (next: GalleryView) => {
    if (next === view) return;
    if (next !== 'list' && view !== 'list') note();
    else if (contentRef.current && springsOn()) fade(contentRef.current, 0, 1, 220);
    setView(next);
  };
  const menuButton = useMenuButton();

  const all = useMemo(() => (items ? listGalleryImages(items) : null), [items]);
  const { ready, sizeOf, learn } = useImageSizes(all);
  const pages = useMemo(() => pagesUsingMedia(all ?? []), [all]);
  const standaloneCount = useMemo(
    () => (all ?? []).filter((item) => item.inLibrary && item.referencedByNotes.length === 0).length,
    [all],
  );
  const covers = useMemo(() => {
    const byPage = new Map<string, MediaDiagnosticItem>();
    for (const item of all ?? []) {
      for (const ref of item.referencedByNotes) if (!byPage.has(ref.id)) byPage.set(ref.id, item);
    }
    return byPage;
  }, [all]);
  // A page or standalone filter can lose its last picture while selected.
  const activeLibraryFilter = pageId === '__library__' && standaloneCount > 0;
  const page = activeLibraryFilter ? null : pages.find((p) => p.id === pageId) ?? null;
  const activeFilterId = activeLibraryFilter ? '__library__' : page?.id ?? null;
  const visible = useMemo(
    () => sortMedia(filterMedia(all ?? [], query, activeFilterId), sort),
    [all, query, activeFilterId, sort],
  );
  const groups = useMemo(
    () =>
      sort === 'newest' || sort === 'oldest' ? groupByMonth(visible) : [{ key: 'all', label: '', items: visible }],
    [visible, sort],
  );
  const viewable = useMemo(() => visible.filter((item) => !item.encrypted), [visible]);
  const openIndex = openId ? viewable.findIndex((item) => item.id === openId) : -1;

  const showChips = (pages.length > 1 || (pages.length >= 1 && standaloneCount > 0)) && Boolean(all) && ready;
  const chips = pages.slice(0, MAX_CHIPS);
  if (page && !chips.includes(page)) chips[chips.length - 1] = page;
  const more = pages.filter((p) => !chips.includes(p));
  const total = all?.reduce((sum, item) => sum + item.size, 0) ?? 0;
  const pictureProps = (item: MediaDiagnosticItem): PictureProps => ({
    item,
    size: sizeOf(item.id),
    readOnly,
    onSize: learn,
    onOpen: () => setOpenId(item.id),
    onOpenPage,
    onDelete: onDeleteLibraryMedia,
    onNotify,
  });

  return (
    <LibraryFrame
      title="Galeria"
      summary={
        !all
          ? 'Lendo imagens…'
          : all.length === 0
            ? 'Suas imagens e mídias das páginas'
            : `${plural(all.length, 'imagem', 'imagens')} · ${formatFileSize(total)}`
      }
      query={query}
      onQuery={setQuery}
      searchLabel="Buscar por nome ou origem"
      searchHint="Buscar imagem…"
      view={view}
      views={VIEWS}
      onView={changeView}
      viewLabel={MEDIA_SORT_LABELS[sort]}
      viewMenu={() => [
        { kind: 'label', label: 'Ordem' },
        ...SORTS.map((key) => ({
          label: MEDIA_SORT_LABELS[key],
          checked: key === sort,
          onSelect: () => setSort(key),
        })),
        ...(view === 'list'
          ? []
          : ([
              { kind: 'separator' },
              { kind: 'label', label: 'Tamanho' },
              ...TILE_SIZES.map((key) => ({
                label: TILE_SIZE_LABELS[key],
                checked: key === size,
                onSelect: () => resize(key),
              })),
            ] satisfies MenuEntry[])),
      ]}
      accept="image/*"
      addLabel="Adicionar imagens"
      dropHint="As imagens ficam salvas na sua Galeria."
      readOnly={readOnly}
      onAddFiles={onAddFiles}
      scrollRef={scrollRef}
    >
      {(openPicker) => (
        <>
          <MissingMediaBanner missingIds={missingIds} />
          {showChips && all && (
            <div className="media-chips" role="group" aria-label="Filtrar por origem">
              <PageChip label="Todas" count={all.length} active={!activeFilterId} onClick={() => setPageId(null)} />
              {standaloneCount > 0 && (
                <PageChip
                  label="Galeria"
                  count={standaloneCount}
                  active={activeLibraryFilter}
                  onClick={() => setPageId(activeLibraryFilter ? null : '__library__')}
                />
              )}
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
              hint="Adicione imagens aqui ou insira em qualquer página para vê-las na Galeria."
              action={readOnly ? undefined : 'Adicionar imagens'}
              onAction={readOnly ? undefined : openPicker}
            />
          ) : visible.length === 0 ? (
            <EmptyLibrary
              title="Nada com essa busca"
              hint={
                activeLibraryFilter
                  ? 'Só foram procuradas imagens salvas direto na Galeria.'
                  : page
                    ? `Só a página “${page.title}” foi procurada.`
                    : 'Tente outra parte do nome ou da origem.'
              }
              action="Limpar filtros"
              onAction={() => {
                setQuery('');
                setPageId(null);
              }}
            />
          ) : (
            <div ref={contentRef} className="media-content">
              {view === 'list' ? (
                <div className="files-table">
                  <MediaColumns sort={sort} onSort={setSort} />
                  <ul className="files-list">
                    {visible.map((item) => (
                      <PictureRow key={item.id} {...pictureProps(item)} />
                    ))}
                  </ul>
                </div>
              ) : (
                groups.map((group) => (
                  <section key={group.key} className="media-section" aria-label={group.label || 'Imagens'}>
                    {group.label && (
                      <h2 className="media-section-title">
                        {group.label}
                        <span>{group.items.length}</span>
                      </h2>
                    )}
                    <div className="gallery-grid" data-size={size} data-view={view}>
                      {group.items.map((item) => (
                        <GalleryTile key={item.id} {...pictureProps(item)} />
                      ))}
                    </div>
                  </section>
                ))
              )}
            </div>
          )}

          {openIndex >= 0 && (
            <MediaViewer
              items={viewable}
              index={openIndex}
              onIndex={(i) => setOpenId(viewable[i].id)}
              onClose={() => setOpenId(null)}
              onOpenPage={onOpenPage}
              onDelete={onDeleteLibraryMedia}
              onNotify={onNotify}
            />
          )}
        </>
      )}
    </LibraryFrame>
  );
}
