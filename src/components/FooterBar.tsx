import { useEffect, useRef, useState } from 'react';
import { useExitPresence } from '../hooks/usePresence';
import { FONT_OPTIONS } from '../data/mediaCatalog';
import { getTextStats } from '../lib/storage';
import type { EditorFont, Note } from '../types/note';
import {
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  HistoryIcon,
  ListTreeIcon,
  SearchIcon,
} from './Icons';

interface FooterBarProps {
  note: Note;
  font: EditorFont;
  fontSize: number;
  wordGoal?: number;
  outlineOpen?: boolean;
  onChangeFont: (font: EditorFont) => void;
  onStepFontSize: (delta: number) => void;
  onChangeWordGoal?: (goal: number) => void;
  onToggleFind?: () => void;
  onToggleOutline?: () => void;
  onOpenHistory?: () => void;
  onCopyMarkdown: () => void;
  onExportMarkdown: () => void;
}

const WORD_GOAL_PRESETS = [0, 300, 500, 1000, 2000];

export function FooterBar({
  note,
  font,
  fontSize,
  wordGoal = 0,
  outlineOpen = false,
  onChangeFont,
  onStepFontSize,
  onChangeWordGoal,
  onToggleFind,
  onToggleOutline,
  onOpenHistory,
  onCopyMarkdown,
  onExportMarkdown,
}: FooterBarProps) {
  const [fontOpen, setFontOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const fontMenu = useExitPresence(fontOpen);
  const goalMenu = useExitPresence(goalOpen);
  const popoverRef = useRef<HTMLDivElement>(null);
  const goalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!fontOpen && !goalOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (fontOpen && popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setFontOpen(false);
      }
      if (goalOpen && goalRef.current && !goalRef.current.contains(e.target as Node)) {
        setGoalOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [fontOpen, goalOpen]);

  const { words, chars, readingMinutes } = getTextStats(note.title, note.content);
  const wordLabel = words === 1 ? 'palavra' : 'palavras';
  const charLabel = chars === 1 ? 'caractere' : 'caracteres';
  const activeFont = FONT_OPTIONS.find((f) => f.id === font) ?? FONT_OPTIONS[0];
  const goalProgress = wordGoal > 0 ? Math.min(100, Math.round((words / wordGoal) * 100)) : 0;

  return (
    <footer className="footer-bar chrome-fade">
      <div className="fmt-dropdown-wrap" ref={goalRef}>
        <button
          type="button"
          className={`footer-stats${onChangeWordGoal ? ' footer-stats--btn' : ''}`}
          onClick={() => onChangeWordGoal && setGoalOpen((p) => !p)}
          title={onChangeWordGoal ? 'Definir meta de palavras' : undefined}
        >
          <span>
            {words} {wordLabel} · {chars} {charLabel}
            {readingMinutes > 0 ? ` · ${readingMinutes} min` : ''}
          </span>
          {wordGoal > 0 && (
            <span className="footer-goal-inline">
              <span className="footer-goal-track" aria-hidden="true">
                <span className="footer-goal-fill" style={{ width: `${goalProgress}%` }} />
              </span>
              <span className="footer-goal-text">
                {words}/{wordGoal}
              </span>
            </span>
          )}
        </button>

        {goalMenu.mounted && onChangeWordGoal && (
          <div
            className="fmt-popover fmt-popover--up fmt-popover--left"
            data-closing={goalMenu.closing || undefined}
          >
            <div className="fmt-popover-title">Meta de palavras</div>
            <div className="fmt-inline-chips">
              {WORD_GOAL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`fmt-chip${wordGoal === preset ? ' is-active' : ''}`}
                  onClick={() => {
                    onChangeWordGoal(preset);
                    setGoalOpen(false);
                  }}
                >
                  {preset === 0 ? 'Sem meta' : `${preset} pal.`}
                </button>
              ))}
            </div>
          </div>
        )}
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

          {fontMenu.mounted && (
            <div
              className="fmt-popover fmt-popover--up fmt-popover--fonts"
              data-closing={fontMenu.closing || undefined}
            >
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

        {onToggleFind && (
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleFind}
            title="Localizar na nota (Ctrl+F)"
            aria-label="Localizar na nota"
          >
            <SearchIcon size={14} />
          </button>
        )}

        {onToggleOutline && (
          <button
            type="button"
            className={`icon-btn${outlineOpen ? ' icon-btn--active' : ''}`}
            onClick={onToggleOutline}
            title="Sumário da nota (Ctrl+Shift+O)"
            aria-label="Sumário da nota"
          >
            <ListTreeIcon size={14} />
          </button>
        )}

        {onOpenHistory && (
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenHistory}
            title="Histórico de versões (Ctrl+Shift+H)"
            aria-label="Histórico de versões"
          >
            <HistoryIcon size={14} />
          </button>
        )}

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
