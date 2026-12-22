import { useEffect, useMemo, useState } from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { getBookSummaryFromNote, type BookNoteSummary } from '../lib/bookLibrary';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { isNativeAndroid } from '../lib/poreNative';
import {
  FILE_GROUP_LABELS,
  MEDIA_SORT_LABELS,
  fileBadgeOf,
  fileGroupOf,
  filterMedia,
  groupByMonth,
  listGalleryImages,
  listWorkspaceFiles,
  pagesUsingMedia,
  sortMedia,
  type FileGroupId,
  type MediaSort,
} from '../lib/sidePanel';
import type { Note } from '../types/note';
import { BookCover } from './BookCover';
import {
  CloseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  LockIcon,
  RefreshCwIcon,
  SearchIcon,
} from './Icons';
import { SegmentedControl } from './SegmentedControl';
import { Lightbox, useWorkspaceMedia } from './SidePanelViews';

interface ScreenProps {
  notes: Note[];
  unlockedIds: Set<string>;
  onSelectNote: (id: string) => void;
  onNotify?: (msg: string) => void;
}

function download(item: MediaDiagnosticItem, onNotify?: (msg: string) => void) {
  downloadMediaSrc(item.src, item.name).catch(() =>
    onNotify?.('Não foi possível baixar o arquivo.'),
  );
}

function formatDay(ts: number): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function ScreenHead({
  title,
  summary,
  onReload,
}: {
  title: string;
  summary: string;
  onReload: () => void;
}) {
  return (
    <header className="library-head">
      <div className="library-head-text">
        <h1>{title}</h1>
        <p>{summary}</p>
      </div>
      <button type="button" className="library-ghost-btn" onClick={onReload}>
        <RefreshCwIcon size={14} />
        <span>Atualizar</span>
      </button>
    </header>
  );
}

function SearchBox({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="library-search">
      <SearchIcon size={14} />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" className="side-icon-btn" onClick={() => onChange('')} aria-label="Limpar">
          <CloseIcon size={12} />
        </button>
      )}
    </label>
  );
}

function SortSelect({ value, onChange }: { value: MediaSort; onChange: (v: MediaSort) => void }) {
  return (
    <select
      className="library-select"
      value={value}
      aria-label="Ordenar"
      onChange={(e) => onChange(e.target.value as MediaSort)}
    >
      {(Object.keys(MEDIA_SORT_LABELS) as MediaSort[]).map((key) => (
        <option key={key} value={key}>
          {MEDIA_SORT_LABELS[key]}
        </option>
      ))}
    </select>
  );
}

/* ───────────────────────────── Gallery ───────────────────────────── */

type ThumbSize = 's' | 'm' | 'l';

function GalleryCard({
  item,
  onOpen,
  onSelectNote,
}: {
  item: MediaDiagnosticItem;
  onOpen: () => void;
  onSelectNote: (id: string) => void;
}) {
  const { url } = useMediaUrl(item.encrypted ? '' : item.src);
  const first = item.referencedByNotes[0];
  return (
    <figure className="library-card">
      <button
        type="button"
        className="library-card-image"
        data-media-thumb={item.id}
        onClick={onOpen}
        aria-label={`Ver ${item.name}`}
      >
        {url ? (
          <img src={url} alt={item.name} loading="lazy" decoding="async" />
        ) : (
          <span className="library-card-placeholder" aria-hidden="true">
            {item.encrypted ? <LockIcon size={16} /> : null}
          </span>
        )}
      </button>
      <figcaption>
        <span className="library-card-name" title={item.name}>
          {item.name}
        </span>
        {first && (
          <button
            type="button"
            className="library-card-page"
            data-opens={`note:${first.id}`}
            onClick={() => onSelectNote(first.id)}
            title={item.referencedByNotes.map((r) => r.title).join(', ')}
          >
            {first.title}
            {item.referencedByNotes.length > 1 ? ` +${item.referencedByNotes.length - 1}` : ''}
          </button>
        )}
      </figcaption>
    </figure>
  );
}

/** Full-page gallery of every image the visible pages use. */
export function GalleryScreen({ notes, unlockedIds, onSelectNote, onNotify }: ScreenProps) {
  const { items, error, reload } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [pageId, setPageId] = useState<string | null>(null);
  const [sort, setSort] = useState<MediaSort>('newest');
  const [size, setSize] = useState<ThumbSize>('m');
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const all = useMemo(() => (items ? listGalleryImages(items) : []), [items]);
  const pages = useMemo(() => pagesUsingMedia(all), [all]);
  const visible = useMemo(
    () => sortMedia(filterMedia(all, query, pageId), sort),
    [all, query, pageId, sort],
  );
  useEffect(() => {
    if (openIndex !== null && openIndex >= visible.length) {
      setOpenIndex(null);
    }
  }, [openIndex, visible.length]);
  const groups = useMemo(
    () =>
      sort === 'newest' || sort === 'oldest'
        ? groupByMonth(visible)
        : [{ key: 'all', label: '', items: visible }],
    [visible, sort],
  );
  const indexOf = useMemo(() => new Map(visible.map((item, i) => [item.id, i])), [visible]);
  const totalBytes = all.reduce((sum, item) => sum + item.size, 0);

  return (
    <div className="spec-page-scroll">
    <div className="library-screen">
      <ScreenHead
        title="Galeria"
        summary={
          items
            ? `${plural(all.length, 'imagem', 'imagens')} · ${formatFileSize(totalBytes)} · em ${plural(pages.length, 'página', 'páginas')}`
            : 'Lendo imagens…'
        }
        onReload={() => void reload()}
      />

      <div className="library-toolbar">
        <SearchBox value={query} placeholder="Buscar por nome ou página" onChange={setQuery} />
        <select
          className="library-select"
          value={pageId ?? ''}
          aria-label="Filtrar por página"
          onChange={(e) => setPageId(e.target.value || null)}
        >
          <option value="">Todas as páginas</option>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} ({p.count})
            </option>
          ))}
        </select>
        <SortSelect value={sort} onChange={setSort} />
        <SegmentedControl<ThumbSize>
          options={[
            { value: 's', label: 'P' },
            { value: 'm', label: 'M' },
            { value: 'l', label: 'G' },
          ]}
          value={size}
          onChange={setSize}
          ariaLabel="Tamanho das miniaturas"
        />
      </div>

      {error ? (
        <p className="library-empty">Não foi possível ler as imagens.</p>
      ) : !items ? (
        <p className="library-empty">Carregando…</p>
      ) : all.length === 0 ? (
        <div className="library-empty">
          <strong>Nenhuma imagem ainda</strong>
          <span>Cole, arraste ou insira imagens nas páginas e elas aparecem aqui.</span>
        </div>
      ) : visible.length === 0 ? (
        <p className="library-empty">Nenhuma imagem com esse filtro.</p>
      ) : (
        groups.map((group) => (
          <section key={group.key} className="library-section" aria-label={group.label || 'Imagens'}>
            {group.label && (
              <h2 className="library-section-title">
                {group.label}
                <span>{group.items.length}</span>
              </h2>
            )}
            <div className={`library-masonry library-masonry--${size}`}>
              {group.items.map((item) => (
                <GalleryCard
                  key={item.id}
                  item={item}
                  onOpen={() => setOpenIndex(indexOf.get(item.id) ?? 0)}
                  onSelectNote={onSelectNote}
                />
              ))}
            </div>
          </section>
        ))
      )}

      {openIndex !== null && visible[openIndex] && (
        <Lightbox
          items={visible}
          index={openIndex}
          onIndex={setOpenIndex}
          onClose={() => setOpenIndex(null)}
          onSelectNote={onSelectNote}
          onNotify={onNotify}
        />
      )}
    </div>
    </div>
  );
}

/* ───────────────────────────── Files ───────────────────────────── */

type TypeFilter = 'all' | FileGroupId;

const PREVIEWABLE: ReadonlySet<FileGroupId> = new Set<FileGroupId>(['audio', 'video', 'pdf']);

function FilePreview({
  item,
  onDownload,
}: {
  item: MediaDiagnosticItem;
  onDownload?: () => void;
}) {
  const group = fileGroupOf(item);
  const { url, loading, error } = useMediaUrl(
    item.encrypted ? '' : item.src,
    group === 'pdf' ? { expectedMime: 'application/pdf' } : undefined,
  );
  if (item.encrypted) {
    return <div className="library-preview-note">Arquivo protegido: abra a página para ver.</div>;
  }
  if (group === 'pdf' && isNativeAndroid()) {
    return (
      <div className="library-preview-note">
        <span>Prévia de PDF integrada não está disponível no Android WebView.</span>{' '}
        {onDownload && (
          <button
            type="button"
            className="spec-chip"
            onClick={onDownload}
          >
            Salvar PDF
          </button>
        )}
      </div>
    );
  }
  if (error) return <div className="library-preview-note">Não foi possível abrir a prévia.</div>;
  if (loading || !url) return <div className="library-preview-note">Carregando prévia…</div>;
  if (group === 'audio') return <audio className="library-preview-audio" src={url} controls />;
  if (group === 'video') return <video className="library-preview-video" src={url} controls />;
  return <iframe className="library-preview-pdf" src={url} title={item.name} />;
}

/** Full-page list of every attachment (books, PDFs, audio, video, others). */
export function FilesScreen({ notes, unlockedIds, onSelectNote, onNotify }: ScreenProps) {
  const { items, error, reload } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<TypeFilter>('all');
  const [sort, setSort] = useState<MediaSort>('name');
  const [previewId, setPreviewId] = useState<string | null>(null);

  const all = useMemo(() => (items ? listWorkspaceFiles(items) : []), [items]);
  const bookInfoById = useMemo(() => {
    const map = new Map<string, BookNoteSummary>();
    for (const n of notes) {
      const info = getBookSummaryFromNote(n, unlockedIds);
      if (info) map.set(n.id, info);
    }
    return map;
  }, [notes, unlockedIds]);
  const stats = useMemo(() => {
    const byType = new Map<FileGroupId, { count: number; bytes: number }>();
    for (const item of all) {
      const id = fileGroupOf(item);
      const s = byType.get(id) ?? { count: 0, bytes: 0 };
      s.count += 1;
      s.bytes += item.size;
      byType.set(id, s);
    }
    return byType;
  }, [all]);
  const visible = useMemo(
    () =>
      sortMedia(
        filterMedia(all, query).filter((item) => type === 'all' || fileGroupOf(item) === type),
        sort,
      ),
    [all, query, type, sort],
  );
  const totalBytes = all.reduce((sum, item) => sum + item.size, 0);
  const typeOrder: FileGroupId[] = ['books', 'pdf', 'audio', 'video', 'other'];

  return (
    <div className="spec-page-scroll">
    <div className="library-screen">
      <ScreenHead
        title="Arquivos"
        summary={
          items
            ? `${plural(all.length, 'arquivo', 'arquivos')} · ${formatFileSize(totalBytes)}`
            : 'Lendo arquivos…'
        }
        onReload={() => void reload()}
      />

      {all.length > 0 && (
        <div className="library-type-cards" role="group" aria-label="Filtrar por tipo">
          <button
            type="button"
            className={`library-type-card${type === 'all' ? ' is-active' : ''}`}
            aria-pressed={type === 'all'}
            onClick={() => setType('all')}
          >
            <strong>{all.length}</strong>
            <span>Todos</span>
          </button>
          {typeOrder
            .filter((id) => stats.has(id))
            .map((id) => {
              const s = stats.get(id)!;
              return (
                <button
                  key={id}
                  type="button"
                  className={`library-type-card${type === id ? ' is-active' : ''}`}
                  aria-pressed={type === id}
                  onClick={() => setType(type === id ? 'all' : id)}
                >
                  <strong>{s.count}</strong>
                  <span>
                    {FILE_GROUP_LABELS[id]} · {formatFileSize(s.bytes)}
                  </span>
                </button>
              );
            })}
        </div>
      )}

      <div className="library-toolbar">
        <SearchBox value={query} placeholder="Buscar por nome ou página" onChange={setQuery} />
        <SortSelect value={sort} onChange={setSort} />
      </div>

      {error ? (
        <p className="library-empty">Não foi possível ler os arquivos.</p>
      ) : !items ? (
        <p className="library-empty">Carregando…</p>
      ) : all.length === 0 ? (
        <div className="library-empty">
          <strong>Nenhum arquivo ainda</strong>
          <span>Livros EPUB, PDFs, áudios e outros anexos das páginas aparecem aqui.</span>
        </div>
      ) : visible.length === 0 ? (
        <p className="library-empty">Nenhum arquivo com esse filtro.</p>
      ) : (
        <table className="library-table">
          <thead>
            <tr>
              <th scope="col">Nome</th>
              <th scope="col" className="library-col-type">Tipo</th>
              <th scope="col" className="library-col-num">Tamanho</th>
              <th scope="col" className="library-col-date">Adicionado</th>
              <th scope="col">Usado em</th>
              <th scope="col" className="library-col-actions">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const group = fileGroupOf(item);
              const canPreview = PREVIEWABLE.has(group) && !item.encrypted;
              const previewing = previewId === item.id;
              const first = item.referencedByNotes[0];
              const bookInfo =
                group === 'books' && first ? bookInfoById.get(first.id) ?? null : null;
              return (
                <FileRow
                  key={item.id}
                  item={item}
                  group={group}
                  bookInfo={bookInfo}
                  canPreview={canPreview}
                  previewing={previewing}
                  onTogglePreview={() => setPreviewId(previewing ? null : item.id)}
                  onSelectNote={onSelectNote}
                  onDownload={() => download(item, onNotify)}
                />
              );
            })}
          </tbody>
        </table>
      )}
    </div>
    </div>
  );
}

function FileRow({
  item,
  group,
  bookInfo,
  canPreview,
  previewing,
  onTogglePreview,
  onSelectNote,
  onDownload,
}: {
  item: MediaDiagnosticItem;
  group: FileGroupId;
  bookInfo: BookNoteSummary | null;
  canPreview: boolean;
  previewing: boolean;
  onTogglePreview: () => void;
  onSelectNote: (id: string) => void;
  onDownload: () => void;
}) {
  const refs = item.referencedByNotes;
  return (
    <>
      <tr className={previewing ? 'is-previewing' : undefined}>
        <td>
          <span className="library-file-name">
            {bookInfo ? (
              <BookCover src={bookInfo.coverSrc} title={bookInfo.title} size="xs" />
            ) : (
              <span className={`side-file-badge side-file-badge--${group}`}>{fileBadgeOf(item)}</span>
            )}
            <span title={item.name}>{item.name}</span>
            {item.encrypted && <LockIcon size={12} />}
          </span>
        </td>
        <td className="library-col-type">{FILE_GROUP_LABELS[group]}</td>
        <td className="library-col-num">{formatFileSize(item.size)}</td>
        <td className="library-col-date">{formatDay(item.createdAt)}</td>
        <td>
          <span className="library-refs">
            {refs.slice(0, 2).map((ref) => (
              <button
                key={ref.id}
                type="button"
                className="library-ref"
                data-opens={`note:${ref.id}`}
                onClick={() => onSelectNote(ref.id)}
                title={`Abrir ${ref.title}`}
              >
                {ref.title}
              </button>
            ))}
            {refs.length > 2 && (
              <span className="library-ref-more" title={refs.slice(2).map((r) => r.title).join(', ')}>
                +{refs.length - 2}
              </span>
            )}
          </span>
        </td>
        <td className="library-col-actions">
          {canPreview && (
            <button
              type="button"
              className={`library-row-btn${previewing ? ' is-active' : ''}`}
              onClick={onTogglePreview}
              aria-expanded={previewing}
            >
              {previewing ? 'Fechar' : group === 'pdf' ? 'Ver' : 'Tocar'}
            </button>
          )}
          {refs[0] && (
            <button
              type="button"
              className="side-icon-btn"
              data-opens={`note:${refs[0].id}`}
              onClick={() => onSelectNote(refs[0].id)}
              title={group === 'books' ? 'Abrir o livro' : 'Abrir a página'}
              aria-label={group === 'books' ? `Abrir o livro ${item.name}` : `Abrir a página de ${item.name}`}
            >
              <ExternalLinkIcon size={14} />
            </button>
          )}
          {!item.encrypted && (
            <button
              type="button"
              className="side-icon-btn"
              onClick={onDownload}
              title="Baixar"
              aria-label={`Baixar ${item.name}`}
            >
              <DownloadIcon size={14} />
            </button>
          )}
        </td>
      </tr>
      {previewing && (
        <tr className="library-preview-row">
          <td colSpan={6}>
            <FilePreview item={item} onDownload={onDownload} />
          </td>
        </tr>
      )}
    </>
  );
}
