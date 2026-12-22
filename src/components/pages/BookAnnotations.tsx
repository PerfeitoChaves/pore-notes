import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  MARK_COLORS,
  MARK_COLOR_HEX,
  QUICK_STICKERS,
  countAnnotations,
  displayQuote,
  listAnnotations,
  type AnnotationFilter,
  type BookMark,
  type BookPin,
  type MarkColor,
  type MarkStyle,
} from '../../lib/bookAnnotations';
import {
  CloseIcon,
  CopyIcon,
  EditIcon,
  FileDocIcon,
  FlashcardsIcon,
  GlobeBrowserIcon,
  HeadphonesIcon,
  HighlightIcon,
  SearchIcon,
  SmileIcon,
  StarIcon,
  StickyNoteIcon,
  TrashIcon,
  UnderlineIcon,
  WavyLineIcon,
} from '../Icons';
import { NoteIcon } from '../NoteIcon';

/** Where a floating card points, in the reader body's coordinates. */
export interface PopAnchor {
  /** Centre of the passage, horizontally. */
  x: number;
  /** Top and bottom of the passage. */
  top: number;
  bottom: number;
}

/**
 * A floating card above (or below, when there is no room or on touch screens,
 * where the system's own selection menu sits above) a passage.
 */
export function FloatingCard({
  anchor,
  className = '',
  children,
  label,
}: {
  anchor: PopAnchor;
  className?: string;
  children: ReactNode;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.offsetParent as HTMLElement | null;
    if (!el || !host) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const hostW = host.clientWidth;
    const hostH = host.clientHeight;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const gap = 10;
    const safeTop = Math.min(50, Math.max(8, hostH * 0.14));
    const safeBottom = Math.max(safeTop + h + 8, hostH - safeTop);
    let top = anchor.top - h - gap;
    if (coarse || top < safeTop) top = anchor.bottom + gap;
    if (top + h > safeBottom) {
      top = Math.max(safeTop, Math.min(anchor.top - h - gap, hostH - h - safeTop));
    }
    const left = Math.max(8, Math.min(hostW - w - 8, anchor.x - w / 2));
    setPos({ left, top });
  }, [anchor.x, anchor.top, anchor.bottom, children]);
  return (
    <div
      ref={ref}
      className={`book-pop ${className}`}
      role="dialog"
      aria-label={label}
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

/** Inline Apple Books–style popover for reading footnotes without losing your place. */
export function FootnotePopover({
  anchor,
  label,
  text,
  onJump,
  onClose,
}: {
  anchor: PopAnchor;
  label: string;
  text: string;
  onJump: () => void;
  onClose: () => void;
}) {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return (
    <FloatingCard anchor={anchor} className="book-footnote-pop" label="Nota de rodapé">
      <div className="book-footnote-head">
        <span className="book-footnote-badge">Nota {label}</span>
        <button type="button" className="book-icon-btn" aria-label="Fechar nota" onClick={onClose}>
          <CloseIcon size={14} />
        </button>
      </div>
      <div className="book-footnote-body">
        {paragraphs.map((p, idx) => (
          <p key={idx}>{p}</p>
        ))}
      </div>
      <div className="book-pop-actions">
        <span className="book-pop-hint">Nota de rodapé</span>
        <button type="button" className="book-text-btn" onClick={onJump}>
          Ir para a nota →
        </button>
      </div>
    </FloatingCard>
  );
}

const STYLE_ICONS: Record<MarkStyle, { label: string; icon: ReactNode }> = {
  highlight: { label: 'Marca-texto', icon: <HighlightIcon size={16} /> },
  underline: { label: 'Grifar', icon: <UnderlineIcon size={16} /> },
  wavy: { label: 'Sublinhado ondulado', icon: <WavyLineIcon size={16} /> },
};

export function ColorDots({
  value,
  onPick,
  size = 'md',
}: {
  value: MarkColor | null;
  onPick: (c: MarkColor) => void;
  size?: 'sm' | 'md';
}) {
  return (
    <div className={`book-dots book-dots--${size}`}>
      {MARK_COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          className={`book-dot${value === c.id ? ' is-active' : ''}`}
          style={{ '--dot': c.hex } as CSSProperties}
          aria-label={c.label}
          title={c.label}
          onClick={() => onPick(c.id)}
        />
      ))}
    </div>
  );
}

function ToolButton({
  label,
  active = false,
  onClick,
  children,
  danger = false,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      className={`book-tool${active ? ' is-active' : ''}${danger ? ' is-danger' : ''}`}
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/**
 * The bar over a selection or a marked passage: inline note preview, two-tier
 * colours, style, search, copy, favourite, note, post-it, sticker, and study links.
 */
export function MarkToolbar({
  anchor,
  mark,
  color,
  style,
  canEdit,
  onColor,
  onStyle,
  onFavorite,
  onNote,
  onSticky,
  onSticker,
  onCopy,
  onSearchSelection,
  onListen,
  onLookupWord,
  onSendToNotes,
  onFlashcard,
  onDelete,
}: {
  anchor: PopAnchor;
  /** Sends the passage to the book's reading note (absent when unavailable). */
  onSendToNotes?: () => void;
  /** Makes a fill-in-the-blank study card from the passage. */
  onFlashcard?: () => void;
  /** Reads aloud from here on. */
  onListen?: () => void;
  /** Searches the selected passage across the book. */
  onSearchSelection?: () => void;
  /** External dictionary lookup for short 1–3 word selections. */
  onLookupWord?: () => void;
  /** The mark being edited, or null for a fresh selection. */
  mark: BookMark | null;
  color: MarkColor;
  style: MarkStyle;
  canEdit: boolean;
  onColor: (c: MarkColor) => void;
  onStyle: (s: MarkStyle) => void;
  onFavorite: () => void;
  onNote: () => void;
  onSticky: () => void;
  onSticker: () => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const hasSecondary = canEdit || Boolean(onSendToNotes || onFlashcard || onLookupWord);

  return (
    <FloatingCard anchor={anchor} className="book-markbar" label="Marcar trecho">
      {mark && mark.note.trim() && (
        <button
          type="button"
          className="book-markbar-note"
          style={{ borderColor: MARK_COLOR_HEX[mark.color] }}
          onClick={onNote}
          title="Clique para editar a nota"
        >
          <span>{mark.note.trim()}</span>
        </button>
      )}
      <div className="book-markbar-row">
        {canEdit && (
          <>
            <ColorDots value={mark ? mark.color : color} onPick={onColor} />
            <span className="book-tool-sep" />
            {(Object.keys(STYLE_ICONS) as MarkStyle[]).map((s) => (
              <ToolButton
                key={s}
                label={STYLE_ICONS[s].label}
                active={mark ? mark.style === s : style === s}
                onClick={() => onStyle(s)}
              >
                {STYLE_ICONS[s].icon}
              </ToolButton>
            ))}
            <span className="book-tool-sep" />
            <ToolButton label={mark?.note ? 'Editar nota' : 'Anotar'} active={Boolean(mark?.note)} onClick={onNote}>
              <EditIcon size={16} />
            </ToolButton>
          </>
        )}
        {onListen && (
          <ToolButton label="Ouvir daqui" onClick={onListen}>
            <HeadphonesIcon size={16} />
          </ToolButton>
        )}
        {onSearchSelection && (
          <ToolButton label="Buscar no livro" onClick={onSearchSelection}>
            <SearchIcon size={16} />
          </ToolButton>
        )}
        <ToolButton label="Copiar trecho" onClick={onCopy}>
          <CopyIcon size={16} />
        </ToolButton>
        {mark && canEdit && (
          <ToolButton label="Remover marcação" onClick={onDelete} danger>
            <TrashIcon size={16} />
          </ToolButton>
        )}
      </div>
      {hasSecondary && (
        <div className="book-markbar-row book-markbar-row--sub">
          {canEdit && (
            <>
              <ToolButton label={mark?.favorite ? 'Tirar dos favoritos' : 'Favoritar'} active={Boolean(mark?.favorite)} onClick={onFavorite}>
                <StarIcon size={16} filled={Boolean(mark?.favorite)} />
              </ToolButton>
              <ToolButton label="Colar post-it" onClick={onSticky}>
                <StickyNoteIcon size={16} />
              </ToolButton>
              <ToolButton label="Colar figurinha" onClick={onSticker}>
                <SmileIcon size={16} />
              </ToolButton>
            </>
          )}
          {(onSendToNotes || onFlashcard || onLookupWord) && canEdit && <span className="book-tool-sep" />}
          {onSendToNotes && (
            <ToolButton label="Enviar ao fichamento" onClick={onSendToNotes}>
              <FileDocIcon size={16} />
            </ToolButton>
          )}
          {onFlashcard && (
            <ToolButton label="Criar flashcard (lacuna)" onClick={onFlashcard}>
              <FlashcardsIcon size={16} />
            </ToolButton>
          )}
          {onLookupWord && (
            <ToolButton label="Consultar no dicionário" onClick={onLookupWord}>
              <GlobeBrowserIcon size={16} />
            </ToolButton>
          )}
        </div>
      )}
    </FloatingCard>
  );
}

/** Writing a note on a mark. Saves as you type. */
export function NoteEditor({
  anchor,
  mark,
  onChange,
  onDone,
}: {
  anchor: PopAnchor;
  mark: BookMark;
  onChange: (note: string) => void;
  onDone: () => void;
}) {
  const [text, setText] = useState(mark.note);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <FloatingCard anchor={anchor} className="book-note-editor" label="Nota">
      <p className="book-note-quote" style={{ borderColor: MARK_COLOR_HEX[mark.color] }}>
        {displayQuote(mark.quote, 160)}
      </p>
      <textarea
        ref={ref}
        value={text}
        rows={4}
        placeholder="Escreva sua nota…"
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
            e.preventDefault();
            onDone();
          }
        }}
      />
      <div className="book-pop-actions">
        <span className="book-pop-hint">Salvo automaticamente</span>
        <button type="button" className="book-text-btn is-primary" onClick={onDone}>
          Concluir
        </button>
      </div>
    </FloatingCard>
  );
}

/** Choosing a sticker: a few right here, the full picker behind "Mais". */
export function StickerTray({
  anchor,
  onPick,
  onMore,
  onDelete,
}: {
  anchor: PopAnchor;
  onPick: (sticker: string) => void;
  onMore: () => void;
  onDelete?: () => void;
}) {
  return (
    <FloatingCard anchor={anchor} className="book-sticker-tray" label="Figurinhas">
      <div className="book-sticker-grid">
        {QUICK_STICKERS.map((s) => (
          <button key={s} type="button" className="book-sticker-choice" onClick={() => onPick(s)} aria-label={`Figurinha ${s}`}>
            {s}
          </button>
        ))}
      </div>
      <div className="book-pop-actions">
        <button type="button" className="book-text-btn" onClick={onMore}>
          Mais figurinhas…
        </button>
        {onDelete && (
          <button type="button" className="book-text-btn is-danger" onClick={onDelete}>
            Remover
          </button>
        )}
      </div>
    </FloatingCard>
  );
}

/** A post-it opened: its text (saved as you type), colour and removal. */
export function StickyEditor({
  anchor,
  pin,
  canEdit,
  onChange,
  onDelete,
  onDone,
}: {
  anchor: PopAnchor;
  pin: BookPin;
  canEdit: boolean;
  onChange: (patch: Partial<Pick<BookPin, 'text' | 'color'>>) => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState(pin.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (canEdit) ref.current?.focus();
  }, [canEdit]);
  return (
    <FloatingCard
      anchor={anchor}
      className="book-sticky-card"
      label="Post-it"
    >
      <div className="book-sticky-paper" style={{ '--sticky': MARK_COLOR_HEX[pin.color] } as CSSProperties}>
        <textarea
          ref={ref}
          value={text}
          rows={5}
          readOnly={!canEdit}
          placeholder="Escreva no post-it…"
          onChange={(e) => {
            setText(e.target.value);
            onChange({ text: e.target.value });
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
              e.preventDefault();
              onDone();
            }
          }}
        />
      </div>
      {canEdit && (
        <div className="book-pop-actions">
          <ColorDots value={pin.color} onPick={(c) => onChange({ color: c })} size="sm" />
          <button type="button" className="book-icon-btn" aria-label="Remover post-it" title="Remover post-it" onClick={onDelete}>
            <TrashIcon size={14} />
          </button>
          <button type="button" className="book-text-btn is-primary" onClick={onDone}>
            Concluir
          </button>
        </div>
      )}
    </FloatingCard>
  );
}

export interface PinBox {
  pin: BookPin;
  /** Where the pin is drawn (its spot plus its offset, kept inside the page). */
  x: number;
  y: number;
  /** Its spot before the offset, so a drop can save the offset it shows. */
  baseX: number;
  baseY: number;
  /** The area a pin may be dropped in. */
  maxX: number;
  maxY: number;
}

/** Where a pin being dragged lands: moved by the drag, kept inside the page. */
function dropAt(box: PinBox, drag: { dx: number; dy: number }): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(box.maxX, box.x + drag.dx)),
    y: Math.max(0, Math.min(box.maxY, box.y + drag.dy)),
  };
}

/** Small tilt per sticker, from its id, so a page of them looks hand-placed. */
function tiltOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return ((Math.abs(h) % 17) - 8) * 1.2;
}

/**
 * Post-its and stickers over the page. A press opens one; a drag moves it
 * (the new place is kept as an offset from where it sits by default).
 */
export function PinsLayer({
  boxes,
  canEdit,
  activeId,
  onOpen,
  onMove,
}: {
  boxes: PinBox[];
  canEdit: boolean;
  activeId: string | null;
  onOpen: (pin: BookPin, rect: DOMRect) => void;
  onMove: (pin: BookPin, dx: number, dy: number) => void;
}) {
  type Drag = { id: string; x0: number; y0: number; dx: number; dy: number };
  const [drag, setDragState] = useState<Drag | null>(null);
  // Held in a ref too, so a fast tap (down and up before a re-render) still
  // sees the press it ends.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (next: Drag | null) => {
    dragRef.current = next;
    setDragState(next);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, pin: BookPin) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // not a live pointer: the drag still follows moves over the pin
    }
    setDrag({ id: pin.id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current;
    if (!current || !canEdit) return;
    setDrag({ ...current, dx: e.clientX - current.x0, dy: e.clientY - current.y0 });
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLButtonElement>, pin: BookPin) => {
    const current = dragRef.current;
    if (!current || current.id !== pin.id) return;
    const moved = Math.hypot(current.dx, current.dy) > 4;
    setDrag(null);
    const box = boxes.find((b) => b.pin.id === pin.id);
    if (moved && canEdit && box) {
      const { x, y } = dropAt(box, current);
      onMove(pin, Math.round(x - box.baseX), Math.round(y - box.baseY));
    } else onOpen(pin, (e.currentTarget as HTMLElement).getBoundingClientRect());
  };

  return (
    <div className="book-pins">
      {boxes.map((box) => {
        const { pin } = box;
        const d = drag?.id === pin.id ? drag : null;
        const at = d ? dropAt(box, d) : box;
        const style = {
          left: at.x,
          top: at.y,
          '--sticky': MARK_COLOR_HEX[pin.color],
          '--tilt': `${tiltOf(pin.id)}deg`,
        } as CSSProperties;
        return (
          <button
            key={pin.id}
            type="button"
            className={`book-pin book-pin--${pin.kind}${d ? ' is-dragging' : ''}${activeId === pin.id ? ' is-active' : ''}`}
            style={style}
            aria-label={pin.kind === 'sticky' ? `Post-it: ${pin.text || 'vazio'}` : 'Figurinha'}
            title={pin.kind === 'sticky' ? pin.text || 'Post-it vazio' : undefined}
            onPointerDown={(e) => onPointerDown(e, pin)}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => onPointerUp(e, pin)}
            onPointerCancel={() => setDrag(null)}
          >
            {pin.kind === 'sticky' ? (
              <span className="book-pin-sticky">{pin.text.trim() ? <span className="book-pin-lines" /> : null}</span>
            ) : (
              <NoteIcon value={pin.sticker} size={36} />
            )}
          </button>
        );
      })}
    </div>
  );
}

const FILTERS: Array<{ id: AnnotationFilter; label: string }> = [
  { id: 'all', label: 'Tudo' },
  { id: 'marks', label: 'Marcações' },
  { id: 'favorites', label: 'Favoritas' },
  { id: 'notes', label: 'Notas' },
  { id: 'sticky', label: 'Post-its' },
  { id: 'sticker', label: 'Figurinhas' },
];

/** Everything marked in the book, in reading order, with filters and edits. */
export function AnnotationsPanel({
  marks,
  pins,
  canEdit,
  progressOf,
  onGo,
  onUpdateMark,
  onUpdatePin,
  onDelete,
  onCopyAll,
  onSendAllToNotes,
}: {
  marks: BookMark[];
  pins: BookPin[];
  canEdit: boolean;
  progressOf: (spineIndex: number, fraction: number) => number;
  onGo: (item: BookMark | BookPin) => void;
  onUpdateMark: (id: string, patch: Partial<BookMark>) => void;
  onUpdatePin: (id: string, patch: Partial<BookPin>) => void;
  onDelete: (item: BookMark | BookPin) => void;
  onCopyAll: () => void;
  onSendAllToNotes?: () => void;
}) {
  const [filter, setFilter] = useState<AnnotationFilter>('all');
  const [colorFilter, setColorFilter] = useState<MarkColor | null>(null);
  const [searchText, setSearchText] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const counts = countAnnotations(marks, pins);

  const usedColors = useMemo(() => {
    const seen = new Set<MarkColor>();
    for (const m of marks) seen.add(m.color);
    return MARK_COLORS.filter((c) => seen.has(c.id));
  }, [marks]);

  const items = useMemo(() => {
    const base = listAnnotations(marks, pins, filter);
    const needle = searchText.trim().toLocaleLowerCase();
    return base.filter(({ type, item }) => {
      if (colorFilter) {
        if (type !== 'mark' || item.color !== colorFilter) return false;
      }
      if (needle) {
        const hay =
          type === 'mark'
            ? `${item.quote} ${item.note} ${item.chapter}`.toLocaleLowerCase()
            : `${item.text} ${item.quote} ${item.chapter}`.toLocaleLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [marks, pins, filter, colorFilter, searchText]);

  return (
    <div className="book-ann">
      {counts.all > 4 && (
        <div className="book-ann-search">
          <SearchIcon size={14} />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Filtrar marcações e notas…"
            aria-label="Filtrar marcações e notas"
            onKeyDown={(e) => e.stopPropagation()}
          />
          {searchText && (
            <button
              type="button"
              className="book-icon-btn"
              aria-label="Limpar filtro"
              onClick={() => setSearchText('')}
            >
              <CloseIcon size={12} />
            </button>
          )}
        </div>
      )}
      <div className="book-ann-filters" role="tablist" aria-label="Filtrar">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={`book-chip${filter === f.id ? ' is-active' : ''}`}
            onClick={() => setFilter(f.id)}
            disabled={f.id !== 'all' && counts[f.id] === 0}
          >
            {f.label}
            <span className="book-chip-count">{counts[f.id]}</span>
          </button>
        ))}
      </div>
      {marks.length > 0 && usedColors.length > 1 && (
        <div className="book-ann-colors" aria-label="Filtrar por cor">
          {usedColors.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`book-dot${colorFilter === c.id ? ' is-active' : ''}`}
              style={{ '--dot': c.hex } as CSSProperties}
              aria-label={`Cor ${c.label}`}
              aria-pressed={colorFilter === c.id}
              title={colorFilter === c.id ? `Limpar filtro ${c.label}` : `Filtrar por ${c.label}`}
              onClick={() => setColorFilter((cur) => (cur === c.id ? null : c.id))}
            />
          ))}
        </div>
      )}
      <div className="book-list">
        {items.length === 0 && (
          <p className="book-panel-empty">
            {counts.all === 0
              ? 'Selecione um trecho do livro para marcar, grifar, favoritar, anotar ou colar um post-it ou figurinha.'
              : 'Nada aqui com este filtro.'}
          </p>
        )}
        {items.map(({ type, item }) => {
          const pct = Math.round(progressOf(item.spineIndex, item.fraction) * 100);
          const kicker = `${item.chapter || `Parte ${item.spineIndex + 1}`} · ${pct}%`;
          const isEditing = editing === item.id;
          if (type === 'mark') {
            const m = item;
            return (
              <div key={m.id} className="book-ann-item">
                <button type="button" className="book-ann-main" onClick={() => onGo(m)}>
                  <span className="book-list-kicker">
                    {kicker}
                    {m.favorite && <StarIcon size={12} filled className="book-ann-star" />}
                  </span>
                  <span
                    className={`book-ann-quote book-ann-quote--${m.style}`}
                    style={{ '--mark': MARK_COLOR_HEX[m.color] } as CSSProperties}
                  >
                    {displayQuote(m.quote, 240)}
                  </span>
                  {m.note.trim() && !isEditing && <span className="book-ann-note">{m.note}</span>}
                </button>
                {isEditing && (
                  <textarea
                    className="book-ann-edit"
                    autoFocus
                    rows={3}
                    defaultValue={m.note}
                    placeholder="Nota sobre este trecho…"
                    onChange={(e) => onUpdateMark(m.id, { note: e.target.value })}
                    onBlur={() => setEditing(null)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Escape') setEditing(null);
                    }}
                  />
                )}
                {canEdit && (
                  <div className="book-ann-actions">
                    <button
                      type="button"
                      className="book-icon-btn"
                      aria-label={m.favorite ? 'Tirar dos favoritos' : 'Favoritar'}
                      title={m.favorite ? 'Tirar dos favoritos' : 'Favoritar'}
                      onClick={() => onUpdateMark(m.id, { favorite: !m.favorite })}
                    >
                      <StarIcon size={14} filled={m.favorite} />
                    </button>
                    <button
                      type="button"
                      className="book-icon-btn"
                      aria-label="Editar nota"
                      title="Editar nota"
                      onClick={() => setEditing(isEditing ? null : m.id)}
                    >
                      <EditIcon size={14} />
                    </button>
                    <button type="button" className="book-icon-btn" aria-label="Remover" title="Remover" onClick={() => onDelete(m)}>
                      <TrashIcon size={14} />
                    </button>
                  </div>
                )}
              </div>
            );
          }
          const p = item;
          return (
            <div key={p.id} className="book-ann-item">
              <button type="button" className="book-ann-main" onClick={() => onGo(p)}>
                <span className="book-list-kicker">{kicker}</span>
                {p.kind === 'sticky' ? (
                  <span className="book-ann-sticky" style={{ '--sticky': MARK_COLOR_HEX[p.color] } as CSSProperties}>
                    {p.text.trim() || 'Post-it vazio'}
                  </span>
                ) : (
                  <span className="book-ann-sticker">
                    <NoteIcon value={p.sticker} size={28} />
                    <span className="book-ann-context">perto de “{displayQuote(p.quote, 50)}”</span>
                  </span>
                )}
              </button>
              {isEditing && p.kind === 'sticky' && (
                <textarea
                  className="book-ann-edit"
                  autoFocus
                  rows={3}
                  defaultValue={p.text}
                  onChange={(e) => onUpdatePin(p.id, { text: e.target.value })}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Escape') setEditing(null);
                  }}
                />
              )}
              {canEdit && (
                <div className="book-ann-actions">
                  {p.kind === 'sticky' && (
                    <button
                      type="button"
                      className="book-icon-btn"
                      aria-label="Editar post-it"
                      title="Editar post-it"
                      onClick={() => setEditing(isEditing ? null : p.id)}
                    >
                      <EditIcon size={14} />
                    </button>
                  )}
                  <button type="button" className="book-icon-btn" aria-label="Remover" title="Remover" onClick={() => onDelete(p)}>
                    <TrashIcon size={14} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {counts.marks + counts.sticky > 0 && (
        <div className="book-ann-foot">
          <button type="button" className="book-text-btn" onClick={onCopyAll}>
            <CopyIcon size={14} />
            <span>Copiar marcações e notas</span>
          </button>
          {onSendAllToNotes && (
            <button type="button" className="book-text-btn" onClick={onSendAllToNotes}>
              <FileDocIcon size={14} />
              <span>Enviar ao fichamento</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

