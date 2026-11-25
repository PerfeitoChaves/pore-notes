import { useEffect, useRef, useState } from 'react';
import { FONT_OPTIONS } from '../data/mediaCatalog';
import { getTextStats } from '../lib/storage';
import type { EditorFont, Note } from '../types/note';
import { ChevronDownIcon, CopyIcon, DownloadIcon } from './Icons';

interface FooterBarProps {
  note: Note;
  font: EditorFont;
  fontSize: number;
  onChangeFont: (font: EditorFont) => void;
  onStepFontSize: (delta: number) => void;
  onCopyMarkdown: () => void;
  onExportMarkdown: () => void;
}

export function FooterBar({
  note,
  font,
  fontSize,
  onChangeFont,
  onStepFontSize,
  onCopyMarkdown,
  onExportMarkdown,
}: FooterBarProps) {
  const [fontOpen, setFontOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!fontOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setFontOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [fontOpen]);

  const { words, chars, readingMinutes } = getTextStats(note.title, note.content);
  const wordLabel = words === 1 ? 'palavra' : 'palavras';
  const charLabel = chars === 1 ? 'caractere' : 'caracteres';
  const activeFont = FONT_OPTIONS.find((f) => f.id === font) ?? FONT_OPTIONS[0];

  return (
    <footer className="footer-bar chrome-fade">
      <div className="footer-stats">
        {words} {wordLabel} · {chars} {charLabel}
        {readingMinutes > 0 ? ` · ${readingMinutes} min` : ''}
      </div>

      <div className="footer-actions">
        <div className="fmt-dropdown-wrap" ref={popoverRef}>
          <button
            type="button"
            className="font-btn font-btn--active footer-font-trigger"
            onClick={() => setFontOpen((prev) => !prev)}
            aria-label="Selecionar fonte do editor"
            aria-expanded={fontOpen}
          >
            <span>{activeFont.label}</span>
            <ChevronDownIcon size={11} />
          </button>

          {fontOpen && (
            <div className="fmt-popover fmt-popover--up fmt-popover--fonts">
              <div className="fmt-popover-title">Tipografia</div>
              <div className="fmt-font-list">
                {FONT_OPTIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`fmt-font-item${font === item.id ? ' fmt-font-item--active' : ''}`}
                    style={{ fontFamily: item.cssVar }}
                    onClick={() => {
                      onChangeFont(item.id);
                      setFontOpen(false);
                    }}
                  >
                    <span>{item.label}</span>
                    <small>{item.category}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="footer-size-ctrl" aria-label="Tamanho do texto">
          <button
            type="button"
            className="font-btn"
            onClick={() => onStepFontSize(-1)}
            aria-label="Diminuir tamanho da fonte"
          >
            −
          </button>
          <span className="footer-size-val">{fontSize}px</span>
          <button
            type="button"
            className="font-btn"
            onClick={() => onStepFontSize(1)}
            aria-label="Aumentar tamanho da fonte"
          >
            +
          </button>
        </div>

        <span className="footer-divider" aria-hidden="true" />

        <button
          type="button"
          className="icon-btn"
          onClick={onCopyMarkdown}
          title="Copiar em Markdown"
          aria-label="Copiar em Markdown"
        >
          <CopyIcon size={14} />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onExportMarkdown}
          title="Exportar .md"
          aria-label="Exportar como Markdown"
        >
          <DownloadIcon size={14} />
        </button>
      </div>
    </footer>
  );
}
