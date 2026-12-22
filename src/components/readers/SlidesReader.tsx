import { useMemo, type CSSProperties } from 'react';
import type { ReadableFile } from '../../lib/fileKinds';
import type { Slide, SlideDeck } from '../../lib/slides';
import { useBlobUrls, useFile } from './useFile';

const NO_PICTURES: Blob[] = [];

/** One slide at whatever width it is given: text is sized as a part of that width. */
export function SlideView({ deck, slide, urls }: { deck: Pick<SlideDeck, 'ratio' | 'points'>; slide: Slide; urls: ReadonlyMap<Blob, string> }) {
  const size = (points: number) => `${(points / deck.points) * 100}cqw`;
  return (
    <div className="slide" style={{ aspectRatio: String(deck.ratio), background: slide.background ?? '#fff' }}>
      {slide.boxes.map((box, i) => (
        <div
          key={i}
          className="slide-box"
          style={{
            left: `${box.x * 100}%`,
            top: `${box.y * 100}%`,
            width: `${box.width * 100}%`,
            height: `${box.height * 100}%`,
            background: box.fill ?? undefined,
            borderRadius: box.round ? '50%' : undefined,
            justifyContent: box.anchor,
            padding: box.picture ? 0 : `${size(3.6)} ${size(7.2)}`,
          }}
        >
          {box.picture && urls.get(box.picture) && <img src={urls.get(box.picture)} alt="" />}
          {box.rows && (
            <table style={{ fontSize: size(14) }}>
              <tbody>
                {box.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {box.paragraphs.map((p, n) => (
            <p
              key={n}
              className={p.bullet ? 'is-bullet' : undefined}
              style={
                {
                  textAlign: p.align,
                  fontSize: size(p.runs[0]?.size ?? 12),
                  color: p.runs[0]?.color ?? undefined,
                  marginLeft: p.level ? size(p.level * 24) : undefined,
                } as CSSProperties
              }
            >
              {p.runs.length === 0
                ? '\u00a0'
                : p.runs.map((run, r) => (
                    <span
                      key={r}
                      style={{
                        fontSize: size(run.size),
                        fontWeight: run.bold ? 700 : undefined,
                        fontStyle: run.italic ? 'italic' : undefined,
                        color: run.color ?? undefined,
                      }}
                    >
                      {run.text}
                    </span>
                  ))}
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}

export const slidePictures = (slides: readonly Slide[]): Blob[] => {
  const found = slides.flatMap((slide) => slide.boxes.flatMap((box) => (box.picture ? [box.picture] : [])));
  return found.length ? found : NO_PICTURES;
};

export function SlidesReader({ file }: { file: ReadableFile }) {
  const read = useFile(file, async (blob) => (await import('../../lib/slides')).parseSlides(blob));
  const deck = read.status === 'ready' ? read.value : null;
  const urls = useBlobUrls(useMemo(() => (deck ? slidePictures(deck.slides) : NO_PICTURES), [deck]));
  if (!deck) {
    return (
      <div className="reader reader--message" role="status">
        {read.status === 'broken' ? <p>Não foi possível abrir. {read.why}</p> : 'Abrindo apresentação…'}
      </div>
    );
  }
  return (
    <div className="reader">
      <div className="reader-bar">
        <span className="reader-count">
          {deck.slides.length === 1 ? '1 slide' : `${deck.slides.length} slides`}
        </span>
        <span className="reader-hint">Prévia simplificada, sem gráficos nem animações</span>
      </div>
      <div className="reader-body slides" tabIndex={0}>
        {deck.slides.map((slide, i) => (
          <figure key={i} aria-label={`Slide ${i + 1} de ${deck.slides.length}`}>
            <SlideView deck={deck} slide={slide} urls={urls} />
            <figcaption>{i + 1}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
