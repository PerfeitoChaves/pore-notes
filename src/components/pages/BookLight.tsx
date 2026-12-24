import { useEffect, useLayoutEffect, useRef } from 'react';
import { motionMode } from '../../lib/motion/runtime';
import { Breeze, PAGE_LIGHTS, PageLight, type LightMotion, type PageLightKind } from '../../lib/pageLight';
import { READER_LIMITS, type ReaderLight, type ReaderPrefs } from '../../lib/readerPrefs';
import { Seg } from './BookSeg';

/**
 * The light a book is read by: it lies over the page and never takes a touch.
 * A page turned stirs the air for some seconds. After them nothing is drawn.
 */
export function BookLight({
  kind,
  dark,
  strength,
  motion,
  dim,
  place,
  turning,
}: {
  kind: PageLightKind;
  dark: boolean;
  strength: number;
  motion: LightMotion;
  /** How much the reader turned the brightness of the page down, 0 to 1. */
  dim: number;
  /** Where the book is open. As it grows the pages go by to the right, and the air with them. */
  place: number;
  /** Whether a page is on the move. */
  turning: () => boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const turningRef = useRef(turning);
  turningRef.current = turning;
  const lookRef = useRef({ dark, strength });
  lookRef.current = { dark, strength };
  const lit = useRef<{ paint: () => void; blow: (way: 1 | -1) => void } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const page = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !page || !ctx) return;
    const breeze = new Breeze(motionMode() === 'off' || !PAGE_LIGHTS.find((l) => l.id === kind)?.moves ? 'still' : motion);
    let light: PageLight | null = null;
    let picture: ImageData | null = null;
    let raf = 0;
    let timer = 0;
    let last = 0;

    const paint = () => {
      if (!light || !picture) return;
      light.paint(picture.data, lookRef.current, breeze.air);
      ctx.putImageData(picture, 0, 0);
    };
    const step = (now: number) => {
      raf = 0;
      // A page that slides is drawn by the same thread and comes first. Nobody looks at the light
      // meanwhile: it waits as it is, and goes on from there.
      const waits = turningRef.current();
      const moving = waits || breeze.step(Math.min(0.1, Math.max(0, now - last) / 1000));
      last = now;
      if (!waits) paint();
      if (!moving) return;
      // The screen keeps its own pace: the frame asked for comes some 8 ms later.
      timer = window.setTimeout(() => {
        timer = 0;
        raf = requestAnimationFrame(step);
      }, breeze.lasts - 8);
    };
    const wake = () => {
      if (raf || timer) return;
      last = performance.now();
      raf = requestAnimationFrame(step);
    };

    const fit = () => {
      const { clientWidth, clientHeight } = page;
      if (!clientWidth || !clientHeight) return;
      light = new PageLight(kind, clientWidth, clientHeight);
      canvas.width = light.columns;
      canvas.height = light.rows;
      picture = ctx.createImageData(light.columns, light.rows);
      paint();
    };
    fit();
    // While the window is being resized the light only stretches; it is made anew once that ends.
    let size = `${page.clientWidth} ${page.clientHeight}`;
    let resizing = 0;
    const watch = new ResizeObserver(() => {
      const now = `${page.clientWidth} ${page.clientHeight}`;
      if (now === size) return;
      size = now;
      window.clearTimeout(resizing);
      resizing = window.setTimeout(fit, 120);
    });
    watch.observe(page);

    lit.current = {
      paint,
      blow: (way) => {
        breeze.blow(way);
        wake();
      },
    };
    lit.current.blow(1);
    return () => {
      lit.current = null;
      watch.disconnect();
      window.clearTimeout(resizing);
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [kind, motion]);

  // Before the screen is drawn: the light of a light page would cover a dark one whole.
  useLayoutEffect(() => lit.current?.paint(), [dark, strength]);

  const placeRef = useRef(place);
  useEffect(() => {
    if (place === placeRef.current) return;
    lit.current?.blow(place > placeRef.current ? 1 : -1);
    placeRef.current = place;
  }, [place]);

  // A glow lies over the page, so it has to be dimmed with it; a shadow multiplies it, dimmed or not.
  return <canvas ref={canvasRef} className="book-light" style={dark && dim > 0 ? { opacity: 1 - dim } : undefined} aria-hidden="true" />;
}

/** The light in small, on the paper being read. */
function LightSample({ kind, dark }: { kind: PageLightKind; dark: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    // One at a time, once the panel is up: it does not wait for its samples.
    const later = window.setTimeout(() => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const light = new PageLight(kind, 120, 90);
      canvas.width = light.columns;
      canvas.height = light.rows;
      const picture = ctx.createImageData(light.columns, light.rows);
      // So small, a glow on dark paper has to be brighter to be told from the next one.
      light.paint(picture.data, { dark, strength: dark ? 2 : 1 });
      ctx.putImageData(picture, 0, 0);
    });
    return () => window.clearTimeout(later);
  }, [kind, dark]);
  return <canvas ref={canvasRef} aria-hidden="true" />;
}

const LIGHTS: ReadonlyArray<{ id: ReaderLight; label: string }> = [{ id: 'none', label: 'Nenhuma' }, ...PAGE_LIGHTS];

/** Where the light is chosen, among the reader's settings. */
export function LightSettings({
  prefs,
  dark,
  onChange,
}: {
  prefs: ReaderPrefs;
  /** The page being read is dark. */
  dark: boolean;
  onChange: (patch: Partial<ReaderPrefs>) => void;
}) {
  const chosen = PAGE_LIGHTS.find((l) => l.id === prefs.light);
  // Who asked for no motion anywhere has already answered.
  const moves = chosen?.moves && motionMode() !== 'off';
  const [least, most] = READER_LIMITS.lightStrength;
  return (
    <>
      <div className="book-set-block">
        <span className="book-set-label">Luz na página</span>
        <div className="book-light-grid" role="radiogroup" aria-label="Luz na página">
          {LIGHTS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={prefs.light === id}
              className={`book-theme-card${prefs.light === id ? ' is-active' : ''}`}
              onClick={() => onChange({ light: id })}
            >
              <span className="book-theme-swatch book-light-sample">
                {id !== 'none' && <LightSample kind={id} dark={dark} />}
              </span>
              <span className="book-theme-label">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {chosen && (
        <div className="book-set-row">
          <span className="book-set-label">Intensidade</span>
          <input
            className="book-light-strength"
            type="range"
            min={least * 100}
            max={most * 100}
            step={5}
            aria-label="Intensidade da luz"
            value={Math.round(prefs.lightStrength * 100)}
            onChange={(e) => onChange({ lightStrength: Number(e.target.value) / 100 })}
          />
        </div>
      )}
      {moves && (
        <div className="book-set-row">
          <span className="book-set-label">Movimento</span>
          <Seg
            label="Movimento da luz"
            value={prefs.lightMotion}
            options={[
              ['still', 'Parado'],
              ['turns', 'Ao virar'],
              ['always', 'Sempre'],
            ]}
            onChange={(lightMotion) => onChange({ lightMotion })}
          />
        </div>
      )}
      {moves && prefs.lightMotion === 'always' && (
        <p className="book-set-hint">Sempre em movimento gasta mais bateria.</p>
      )}
    </>
  );
}
