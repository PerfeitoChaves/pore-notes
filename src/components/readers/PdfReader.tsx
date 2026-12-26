import '../../styles/media-library.css';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { flushSync } from 'react-dom';
import type { ReadableFile } from '../../lib/fileKinds';
import { FileNotHere, openWhenHere, whyNotHere } from '../../lib/mediaArrival';
import { isSafeLinkUrl } from '../../lib/markdown';
import {
  PdfLocked,
  drawPdfPage,
  findAll,
  findRanges,
  foldText,
  openPdf,
  pdfEngine,
  pdfPageText,
  type PDFDocumentProxy,
} from '../../lib/pdf';
import { isNativeAndroid } from '../../lib/poreNative';
import { watchNear } from '../../lib/onDemand';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CloseIcon,
  ExternalLinkIcon,
  LockIcon,
  QuadrantIcon,
  SearchIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../Icons';

const GAP = 12;
const PAD = 12;
/** A page wider than this has lines too long to follow. */
const WIDEST_FIT = 900;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 5;

interface Size {
  width: number;
  height: number;
}

interface Hit {
  page: number;
  /** Which one of the page's, in reading order. */
  n: number;
}

interface PdfReaderProps {
  file: ReadableFile;
  /** The page to be on; the reader says so when a scroll changes it. */
  page?: number;
  onPage?: (page: number) => void;
  /** Called once the PDF document proxy is opened (for page count and outline). */
  onDocumentLoaded?: (doc: PDFDocumentProxy) => void;
  /** Words selected on a page. */
  onSelectText?: (text: string) => void;
  /** Takes the keyboard once open, so the arrows and Page Down scroll it. */
  autoFocus?: boolean;
}

/** Marks what a search found, without touching the text it is in. */
const marks = (() => {
  if (typeof Highlight === 'undefined' || typeof CSS === 'undefined' || !CSS.highlights) return null;
  const made = { all: new Highlight(), now: new Highlight() };
  made.now.priority = 1;
  CSS.highlights.set('pdf-found', made.all);
  CSS.highlights.set('pdf-found-now', made.now);
  return made;
})();

export function PdfReader(props: PdfReaderProps) {
  return <PdfFile key={props.file.key} {...props} />;
}

function PdfFile({ file, onDocumentLoaded, ...rest }: PdfReaderProps) {
  const [opened, setOpened] = useState<{ doc: PDFDocumentProxy; first: Size; blob: Blob } | null>(null);
  const [problem, setProblem] = useState<'locked' | 'wrong' | FileNotHere | 'broken' | null>(null);
  const [password, setPassword] = useState<string>();
  const { key, load: loadNow } = file;
  const load = useRef(loadNow);
  const onDocLoadedRef = useRef(onDocumentLoaded);
  onDocLoadedRef.current = onDocumentLoaded;

  useEffect(() => {
    let gone = false;
    let close: (() => void) | null = null;
    setProblem(null);
    const stop = openWhenHere(key, async () => {
      try {
        const blob = await load.current();
        if (!blob) throw await whyNotHere(key);
        const open = await openPdf(blob, password);
        close = open.close;
        if (gone) {
          open.close();
          close = null;
          return true;
        }
        let width: number;
        let height: number;
        try {
          const vp = (await open.doc.getPage(1)).getViewport({ scale: 1 });
          width = vp.width;
          height = vp.height;
        } catch (pageErr) {
          open.close();
          close = null;
          throw pageErr;
        }
        if (gone) {
          open.close();
          close = null;
          return true;
        }
        setProblem(null);
        setOpened({ doc: open.doc, first: { width, height }, blob });
        onDocLoadedRef.current?.(open.doc);
        return true;
      } catch (err) {
        const locked = err instanceof PdfLocked;
        if (!gone) setProblem(locked ? (err.wrong ? 'wrong' : 'locked') : err instanceof FileNotHere ? err : 'broken');
        return locked;
      }
    });
    return () => {
      gone = true;
      stop();
      close?.();
    };
  }, [key, password]);

  if (problem === 'broken' || problem instanceof FileNotHere) {
    return (
      <div className="reader reader--message">
        <p>
          {problem === 'broken'
            ? 'Não foi possível abrir este PDF. O arquivo pode estar danificado ou fora do ar.'
            : problem.message}
        </p>
      </div>
    );
  }
  if (problem) return <PdfPassword wrong={problem === 'wrong'} onTry={setPassword} />;
  if (!opened) return <div className="reader reader--message" role="status">Abrindo PDF…</div>;
  // A new tab shows a Blob, and nothing of the Cofre may become one.
  return <PdfPages {...opened} name={file.name} printable={!file.saveOutside && !isNativeAndroid()} {...rest} />;
}

function PdfPassword({ wrong, onTry }: { wrong: boolean; onTry: (password: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <form
      className="reader reader--message"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (value) onTry(value);
      }}
    >
      <LockIcon size={28} />
      <p>{wrong ? 'A senha não confere. Tente de novo.' : 'Este PDF pede uma senha para abrir.'}</p>
      <div className="reader-password">
        <input
          type="password"
          value={value}
          autoFocus
          autoComplete="off"
          aria-label="Senha do PDF"
          placeholder="Senha"
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" className="primary-mono-btn" disabled={!value}>
          Abrir
        </button>
      </div>
    </form>
  );
}

function PdfPages({
  doc,
  first,
  blob,
  name,
  printable,
  page: wantedPage,
  onPage,
  onSelectText,
  autoFocus,
}: Omit<PdfReaderProps, 'file' | 'onDocumentLoaded'> & {
  doc: PDFDocumentProxy;
  first: Size;
  blob: Blob;
  name: string;
  printable: boolean;
}) {
  const count = doc.numPages;
  const scrollRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<'scroll' | 'grid'>('scroll');
  const [room, setRoom] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [sizes, setSizes] = useState<ReadonlyMap<number, Size>>(() => new Map([[1, first]]));
  const [near, setNear] = useState<[number, number]>([1, 1]);
  const [current, setCurrent] = useState(() => Math.min(count, Math.max(1, wantedPage ?? 1)));

  const width = Math.max(60, Math.min(room - PAD * 2, WIDEST_FIT) * zoom);
  /** Where each page starts, and where the last one ends. */
  const tops = useMemo(() => {
    const list = [PAD];
    for (let n = 1; n <= count; n += 1) {
      const size = sizes.get(n) ?? first;
      list.push(list[n - 1] + (width * size.height) / size.width + GAP);
    }
    return list;
  }, [count, first, sizes, width]);
  const heightOf = useCallback((n: number) => tops[n] - tops[n - 1] - GAP, [tops]);

  /* ── Place ── */

  /** The point that stays put while pages change size: part of a page, and where on screen it is. */
  const anchor = useRef({ page: current, part: 0, y: 8, across: 0.5, x: 0 });
  /** The page somebody asked for, as opening at it does: near the end it cannot reach the top of the view. */
  const asked = useRef<{ page: number; top: number } | null>({ page: current, top: 0 });
  const said = useRef(current);
  const layout = useRef({ tops, heightOf, onPage });
  layout.current = { tops, heightOf, onPage };

  const pageAt = useCallback((y: number) => {
    const { tops: list } = layout.current;
    let low = 1;
    let high = count;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (list[mid - 1] <= y) low = mid;
      else high = mid - 1;
    }
    return low;
  }, [count]);

  const look = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !el.clientHeight) return;
    const { tops: list, heightOf: tall } = layout.current;
    const top = el.scrollTop;
    const from = pageAt(top);
    const to = pageAt(top + el.clientHeight);
    setNear((was) => (was[0] === from && was[1] === to ? was : [from, to]));
    anchor.current = {
      page: from,
      part: (top - list[from - 1]) / tall(from),
      y: 0,
      across: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      x: el.clientWidth / 2,
    };
    let now = from;
    if (asked.current && Math.abs(asked.current.top - top) < 2) now = asked.current.page;
    else {
      asked.current = null;
      if (top + el.clientHeight >= el.scrollHeight - 2) now = to;
      else if (top > list[from - 1] + tall(from) * 0.6 && from < count) now = from + 1;
    }
    setCurrent(now);
    if (said.current !== now) {
      said.current = now;
      layout.current.onPage?.(now);
    }
  }, [count, pageAt]);

  const goTo = useCallback(
    (page: number) => {
      const el = scrollRef.current;
      const target = Math.min(count, Math.max(1, Math.round(page)));
      if (!el) return;
      el.scrollTop = layout.current.tops[target - 1] - 8;
      asked.current = { page: target, top: el.scrollTop };
      look();
    },
    [count, look],
  );

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [view]);

  // Pages grew, shrank or told their real size: what was being read stays where it was.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !room) return;
    const { page, part, y, across, x } = anchor.current;
    el.scrollTop = tops[page - 1] + part * heightOf(page) - y;
    el.scrollLeft = across * el.scrollWidth - x;
    if (asked.current) asked.current.top = el.scrollTop;
    look();
  }, [heightOf, look, room, tops, view]);

  useEffect(() => {
    if (wantedPage === undefined || wantedPage === said.current) return;
    if (wantedPage > count) onPage?.(said.current);
    else goTo(wantedPage);
  }, [count, goTo, onPage, wantedPage]);

  const learnSize = useCallback((n: number, size: Size) => {
    setSizes((was) => {
      const known = was.get(n);
      if (known && Math.abs(known.width - size.width) < 0.5 && Math.abs(known.height - size.height) < 0.5) return was;
      return new Map(was).set(n, size);
    });
  }, []);

  useEffect(() => {
    if (autoFocus && !document.activeElement?.closest('input')) scrollRef.current?.focus({ preventScroll: true });
  }, [autoFocus, view]);

  /* ── Zoom ── */

  const zoomNow = useRef(zoom);
  zoomNow.current = zoom;
  const zoomTo = useCallback(
    (next: number, at?: { x: number; y: number }) => {
      const el = scrollRef.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const x = at ? at.x - box.left : el.clientWidth / 2;
      const y = at ? at.y - box.top : el.clientHeight / 3;
      const page = pageAt(el.scrollTop + y);
      anchor.current = {
        page,
        part: (el.scrollTop + y - layout.current.tops[page - 1]) / layout.current.heightOf(page),
        y,
        across: (el.scrollLeft + x) / el.scrollWidth,
        x,
      };
      asked.current = null;
      setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)));
    },
    [pageAt],
  );

  // Ctrl + wheel and two fingers. React listens passively, and neither may zoom the app.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let pinch: { spread: number; x: number; y: number; by: number } | null = null;
    const middle = (t: TouchList) => ({
      spread: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY),
      x: (t[0].clientX + t[1].clientX) / 2,
      y: (t[0].clientY + t[1].clientY) / 2,
    });
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomTo(zoomNow.current * Math.exp(-e.deltaY * 0.004), { x: e.clientX, y: e.clientY });
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { ...middle(e.touches), by: 1 };
    };
    const onMove = (e: TouchEvent) => {
      const pages = pagesRef.current;
      if (!pinch || !pages || e.touches.length !== 2) return;
      e.preventDefault();
      const box = pages.getBoundingClientRect();
      if (pinch.by === 1) pages.style.transformOrigin = `${pinch.x - box.left}px ${pinch.y - box.top}px`;
      const by = middle(e.touches).spread / Math.max(1, pinch.spread);
      pinch.by = Math.min(MAX_ZOOM / zoomNow.current, Math.max(MIN_ZOOM / zoomNow.current, by));
      pages.style.transform = `scale(${pinch.by})`;
    };
    const onEnd = () => {
      if (!pinch) return;
      const { by, x, y } = pinch;
      pinch = null;
      if (pagesRef.current) pagesRef.current.style.transform = '';
      // In this same frame, or the pages would flash at their old size.
      flushSync(() => zoomTo(zoomNow.current * by, { x, y }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [view, zoomTo]);

  /* ── Search ── */

  const [searching, setSearching] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [spot, setSpot] = useState<Hit | null>(null);
  const texts = useRef(new Map<number, string>());
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setHits(null);
    setSpot(null);
    if (!phrase.trim()) return;
    let gone = false;
    const from = said.current;
    const timer = window.setTimeout(async () => {
      const found: Hit[] = [];
      let landed = false;
      for (let page = 1; page <= count && !gone; page += 1) {
        let text = texts.current.get(page);
        if (text === undefined) {
          text = foldText(await doc.getPage(page).then(pdfPageText).catch(() => ''));
          texts.current.set(page, text);
        }
        found.push(...findAll(text, phrase).map((_, n) => ({ page, n })));
        const last = found[found.length - 1];
        if (!gone && !landed && last && last.page >= from) {
          landed = true;
          setSpot(found.find((hit) => hit.page >= from)!);
        }
        if (!gone && page % 25 === 0) setHits([...found]);
      }
      if (gone) return;
      setHits(found);
      if (!landed && found[0]) setSpot(found[0]);
    }, 180);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [count, doc, phrase]);

  useEffect(() => {
    if (spot && (spot.page < near[0] || spot.page > near[1])) goTo(spot.page);
    // Only when the spot moves: scrolling away from it is allowed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot]);

  const spotAt = spot && hits ? hits.findIndex((hit) => hit.page === spot.page && hit.n === spot.n) : -1;
  const stepHit = (by: 1 | -1) => {
    if (hits?.length) setSpot(hits[(spotAt + by + hits.length) % hits.length]);
  };
  const closeSearch = () => {
    setSearching(false);
    setPhrase('');
    scrollRef.current?.focus({ preventScroll: true });
  };
  const openSearch = () => {
    setView('scroll');
    setSearching(true);
    searchRef.current?.focus();
  };

  /* ── Words picked with the mouse or the finger ── */

  const picked = useRef(onSelectText);
  picked.current = onSelectText;
  const listens = Boolean(onSelectText);
  useEffect(() => {
    if (!listens) return;
    let timer = 0;
    const onSelection = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const selection = document.getSelection();
        const inside = selection?.anchorNode && scrollRef.current?.contains(selection.anchorNode);
        const text = inside && !selection.isCollapsed ? selection.toString().replace(/\s+/g, ' ').trim() : '';
        if (text) picked.current?.(text);
      }, 300);
    };
    document.addEventListener('selectionchange', onSelection);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelection);
    };
  }, [listens]);

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      e.stopPropagation();
      openSearch();
    }
  };

  const openOutside = () => {
    const url = URL.createObjectURL(blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' }));
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <div className="reader" onKeyDown={onKeyDown}>
      <div className="reader-bar">
        {searching ? (
          <div className="reader-search" data-keeps-escape="">
            <SearchIcon size={14} />
            <input
              ref={searchRef}
              type="search"
              autoComplete="off"
              // Takes the keyboard as it appears, or the first letters typed after Ctrl+F would be lost.
              autoFocus
              value={phrase}
              placeholder="Buscar no PDF"
              aria-label="Buscar no PDF"
              onChange={(e) => setPhrase(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') stepHit(e.shiftKey ? -1 : 1);
                else if (e.key === 'Escape') {
                  e.stopPropagation();
                  closeSearch();
                }
              }}
            />
            <span className="reader-count" role="status">
              {!phrase.trim() ? '' : hits === null ? 'Buscando…' : hits.length === 0 ? 'Nada' : `${spotAt + 1} de ${hits.length}`}
            </span>
            <button type="button" className="reader-btn" disabled={!hits?.length} onClick={() => stepHit(-1)} aria-label="Resultado anterior">
              <ArrowUpIcon size={14} />
            </button>
            <button type="button" className="reader-btn" disabled={!hits?.length} onClick={() => stepHit(1)} aria-label="Próximo resultado">
              <ArrowDownIcon size={14} />
            </button>
            <button type="button" className="reader-btn" onClick={closeSearch} aria-label="Fechar busca">
              <CloseIcon size={14} />
            </button>
          </div>
        ) : (
          <>
            <PageField page={current} count={count} onGo={(n) => (view === 'grid' ? openAt(n) : goTo(n))} />
            <div className="reader-zoom" role="group" aria-label="Zoom">
              <button type="button" className="reader-btn" onClick={() => zoomTo(zoom / 1.25)} disabled={view === 'grid' || zoom <= MIN_ZOOM} aria-label="Diminuir">
                <ZoomOutIcon size={16} />
              </button>
              <button
                type="button"
                className="reader-btn reader-btn--text"
                title="Ajustar à largura"
                disabled={view === 'grid'}
                onClick={() => zoomTo(1)}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button type="button" className="reader-btn" onClick={() => zoomTo(zoom * 1.25)} disabled={view === 'grid' || zoom >= MAX_ZOOM} aria-label="Aumentar">
                <ZoomInIcon size={16} />
              </button>
            </div>
            <div className="reader-actions">
              <button type="button" className="reader-btn" onClick={openSearch} title="Buscar (Ctrl+F)" aria-label="Buscar no PDF">
                <SearchIcon size={16} />
              </button>
              {count > 1 && (
                <button
                  type="button"
                  className="reader-btn"
                  aria-pressed={view === 'grid'}
                  title="Ver todas as páginas"
                  aria-label="Ver todas as páginas"
                  onClick={() => (view === 'grid' ? openAt(current) : setView('grid'))}
                >
                  <QuadrantIcon size={16} />
                </button>
              )}
              {printable && (
                <button type="button" className="reader-btn" onClick={openOutside} title="Abrir em nova aba, para imprimir" aria-label="Abrir em nova aba">
                  <ExternalLinkIcon size={16} />
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {view === 'grid' ? (
        <div className="reader-body pdf-grid" role="list" aria-label={`Páginas de ${name}`}>
          {Array.from({ length: count }, (_, i) => (
            <PdfThumb key={i} doc={doc} number={i + 1} size={sizes.get(i + 1) ?? first} current={current === i + 1} onOpen={openAt} />
          ))}
        </div>
      ) : (
        <div ref={scrollRef} className="reader-body pdf-scroll" tabIndex={0} onScroll={look} aria-label={name}>
          <div ref={pagesRef} className="pdf-pages" style={{ height: tops[count] - GAP + PAD }}>
            {room > 0 &&
              Array.from({ length: count }, (_, i) => i + 1).map((n) =>
                n >= near[0] - 2 && n <= near[1] + 2 ? (
                  <PdfSheet
                    key={n}
                    doc={doc}
                    number={n}
                    top={tops[n - 1]}
                    width={width}
                    height={heightOf(n)}
                    phrase={phrase}
                    hit={spot?.page === n ? spot.n : null}
                    onSize={learnSize}
                    onGo={goTo}
                  />
                ) : null,
              )}
          </div>
        </div>
      )}
    </div>
  );

  function openAt(page: number) {
    anchor.current = { page, part: 0, y: 8, across: 0.5, x: room / 2 };
    asked.current = { page, top: 0 };
    setView('scroll');
  }
}

function PageField({ page, count, onGo }: { page: number; count: number; onGo: (page: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const send = () => {
    const n = Number.parseInt(draft ?? '', 10);
    setDraft(null);
    if (Number.isFinite(n)) onGo(n);
  };
  return (
    <label className="reader-page">
      <input
        type="text"
        inputMode="numeric"
        value={draft ?? String(page)}
        aria-label={`Página ${page} de ${count}`}
        style={{ width: `${String(count).length + 2.2}ch` }}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
        onBlur={send}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <span>de {count}</span>
    </label>
  );
}

interface PdfLink {
  style: CSSProperties;
  url: string | null;
  dest: unknown;
}

const PdfSheet = memo(function PdfSheet({
  doc,
  number,
  top,
  width,
  height,
  phrase,
  hit,
  onSize,
  onGo,
}: {
  doc: PDFDocumentProxy;
  number: number;
  top: number;
  width: number;
  height: number;
  phrase: string;
  hit: number | null;
  onSize: (page: number, size: Size) => void;
  onGo: (page: number) => void;
}) {
  const paperRef = useRef<HTMLDivElement>(null);
  const wordsRef = useRef<HTMLDivElement>(null);
  const [links, setLinks] = useState<PdfLink[]>([]);
  const [read, setRead] = useState(0);

  useEffect(() => {
    let gone = false;
    let stop: (() => void) | null = null;
    const draw = async () => {
      const [{ lib }, page] = await Promise.all([pdfEngine(), doc.getPage(number)]);
      const paper = paperRef.current;
      const words = wordsRef.current;
      if (gone || !paper || !words) return;
      const base = page.getViewport({ scale: 1 });
      onSize(number, { width: base.width, height: base.height });
      const drawing = drawPdfPage(page, width);
      stop = drawing.cancel;
      await drawing.done;
      if (gone) return;
      paper.replaceChildren(drawing.canvas);

      // The words, invisible and in place, to select, copy and find.
      const viewport = page.getViewport({ scale: width / base.width });
      words.replaceChildren();
      words.style.setProperty('--total-scale-factor', String(viewport.scale));
      const layer = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: words, viewport });
      stop = () => layer.cancel();
      await layer.render();
      if (gone) return;
      setRead((n) => n + 1);

      const notes = await page.getAnnotations({ intent: 'display' });
      if (gone) return;
      setLinks(
        notes
          .filter((note) => note.subtype === 'Link' && (note.url || note.dest))
          .map((note) => {
            const [x1, y1] = base.convertToViewportPoint(note.rect[0], note.rect[1]) as number[];
            const [x2, y2] = base.convertToViewportPoint(note.rect[2], note.rect[3]) as number[];
            return {
              url: note.url && isSafeLinkUrl(note.url) ? note.url : null,
              dest: note.dest,
              style: {
                left: `${(Math.min(x1, x2) / base.width) * 100}%`,
                top: `${(Math.min(y1, y2) / base.height) * 100}%`,
                width: `${(Math.abs(x2 - x1) / base.width) * 100}%`,
                height: `${(Math.abs(y2 - y1) / base.height) * 100}%`,
              },
            };
          })
          .filter((link) => link.url || link.dest),
      );
    };
    // While a zoom goes on, the page already drawn is stretched; it is redrawn at the end.
    const timer = window.setTimeout(
      () => {
        void draw().catch(() => {
          // Drawing cancelled on zoom/unmount or page rendering failed cleanly.
        });
      },
      paperRef.current?.firstChild ? 140 : 0,
    );
    return () => {
      gone = true;
      window.clearTimeout(timer);
      stop?.();
    };
  }, [doc, number, onSize, width]);

  // A canvas holds its memory until told to let go.
  useEffect(() => {
    const paper = paperRef.current;
    return () => paper?.querySelectorAll('canvas').forEach((canvas) => (canvas.width = 0));
  }, []);

  useEffect(() => {
    const words = wordsRef.current;
    if (!read || !words || !marks || !phrase.trim()) return;
    const ranges = findRanges(words, phrase);
    const now = hit === null ? undefined : ranges[hit];
    ranges.forEach((range) => marks.all.add(range));
    if (now) {
      marks.now.add(now);
      const scroll = words.closest('.pdf-scroll');
      const box = now.getBoundingClientRect();
      const view = scroll?.getBoundingClientRect();
      if (scroll && view && (box.top < view.top + 20 || box.bottom > view.bottom - 20)) {
        scroll.scrollTop += box.top - view.top - view.height / 3;
      }
      if (scroll && view && (box.left < view.left || box.right > view.right)) {
        scroll.scrollLeft += box.left - view.left - view.width / 3;
      }
    }
    return () => {
      ranges.forEach((range) => marks.all.delete(range));
      if (now) marks.now.delete(now);
    };
  }, [hit, phrase, read]);

  const follow = async (dest: unknown) => {
    try {
      const target = typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[]);
      const ref = target?.[0];
      if (typeof ref === 'number') onGo(ref + 1);
      else if (ref) onGo((await doc.getPageIndex(ref as never)) + 1);
    } catch {
      // A link to nowhere.
    }
  };

  return (
    <div className="pdf-sheet" style={{ top, width, height }} data-page={number}>
      <div ref={paperRef} className="pdf-paper" />
      <div ref={wordsRef} className="pdf-words" />
      {links.map((link, i) =>
        link.url ? (
          <a key={i} className="pdf-link" style={link.style} href={link.url} target="_blank" rel="noopener noreferrer" title={link.url} aria-label={link.url} />
        ) : (
          <button key={i} type="button" className="pdf-link" style={link.style} data-no-press="" aria-label="Ir para outra página" onClick={() => void follow(link.dest)} />
        ),
      )}
    </div>
  );
});

function PdfThumb({
  doc,
  number,
  size,
  current,
  onOpen,
}: {
  doc: PDFDocumentProxy;
  number: number;
  size: Size;
  current: boolean;
  onOpen: (page: number) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const paperRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: 'center' });
    // Where it was when the pages were spread out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const button = ref.current;
    if (!button) return;
    let erase: (() => void) | null = null;
    const stop = watchNear(button, (isNear) => {
      if (isNear === (erase !== null)) return;
      if (erase) {
        erase();
        erase = null;
        return;
      }
      let gone = false;
      let cancel: (() => void) | null = null;
      erase = () => {
        gone = true;
        cancel?.();
        paperRef.current?.replaceChildren();
      };
      void doc
        .getPage(number)
        .then(async (page) => {
          if (gone) return;
          const drawing = drawPdfPage(page, button.clientWidth, Math.min(2, window.devicePixelRatio || 1));
          cancel = drawing.cancel;
          await drawing.done;
          if (!gone) paperRef.current?.replaceChildren(drawing.canvas);
        })
        .catch(() => {});
    });
    return () => {
      stop();
      erase?.();
    };
  }, [doc, number]);

  return (
    <div role="listitem" className="pdf-thumb">
      <button ref={ref} type="button" aria-current={current || undefined} aria-label={`Página ${number}`} onClick={() => onOpen(number)}>
        <span ref={paperRef} className="pdf-paper" style={{ aspectRatio: `${size.width} / ${size.height}` }} />
      </button>
      <span>{number}</span>
    </div>
  );
}
