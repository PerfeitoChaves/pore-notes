import { useMemo } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { parsePromptHeader } from '../lib/markdown';
import { ListTreeIcon, PromptIcon } from './Icons';

export interface OutlineItem {
  id: string;
  lineIndex: number;
  level: 1 | 2 | 3 | 4;
  text: string;
  kind: 'heading' | 'prompt';
}

export function extractNoteOutline(content: string): OutlineItem[] {
  if (!content) return [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const items: OutlineItem[] = [];
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trimStart();

    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const cleanText = headingMatch[2]
        .replace(/[*_`~=+]/g, '')
        .replace(/\{size:[^}]+\}|\{\/size\}|\{font:[^}]+\}|\{\/font\}/g, '')
        .trim();
      if (cleanText) {
        items.push({
          id: `h-${i}`,
          lineIndex: i,
          level: headingMatch[1].length as 1 | 2 | 3 | 4,
          text: cleanText,
          kind: 'heading',
        });
      }
      continue;
    }

    if (trimmed.startsWith(':::prompt')) {
      const header = parsePromptHeader(line);
      items.push({
        id: `p-${i}`,
        lineIndex: i,
        level: 3,
        text: header?.title?.trim() || 'Prompt sem título',
        kind: 'prompt',
      });
    }
  }

  return items;
}

interface NoteOutlineProps {
  content: string;
  open: boolean;
  onToggleOpen: () => void;
  onJumpToItem: (lineIndex: number, ordinalIndex: number) => void;
}

export function NoteOutline({
  content,
  open,
  onToggleOpen,
  onJumpToItem,
}: NoteOutlineProps) {
  const items = useMemo(() => extractNoteOutline(content), [content]);
  // Android's back closes the outline popover before it can leave the page.
  useBackLayer(open && items.length >= 2, onToggleOpen);

  if (items.length < 2) return null;

  return (
    <aside className="note-outline-dock" aria-label="Sumário da nota">
      <button
        type="button"
        className={`note-outline-rail${open ? ' is-open' : ''}`}
        onClick={onToggleOpen}
        aria-expanded={open}
        title="Sumário da nota (Ctrl+Shift+O)"
        aria-label="Alternar sumário da nota"
      >
        <span className="note-outline-bars" aria-hidden="true">
          {items.slice(0, 12).map((item) => (
            <span
              key={item.id}
              className={`note-outline-bar note-outline-bar--l${item.level}`}
            />
          ))}
        </span>
      </button>

      {open && (
        <nav className="note-outline-popover" aria-label="Tópicos da nota">
          <div className="note-outline-head">
            <span className="note-outline-head-title">
              <ListTreeIcon size={12} />
              <span>Sumário ({items.length})</span>
            </span>
            <span className="kbd-hint">Ctrl+Shift+O</span>
          </div>
          <div className="note-outline-list">
            {items.map((item, ord) => (
              <button
                key={item.id}
                type="button"
                className={`note-outline-item note-outline-item--l${item.level}`}
                onClick={() => onJumpToItem(item.lineIndex, ord)}
                title={item.text}
              >
                {item.kind === 'prompt' && (
                  <span className="note-outline-prompt-ico" aria-hidden="true">
                    <PromptIcon size={12} />
                  </span>
                )}
                <span className="note-outline-text">{item.text}</span>
              </button>
            ))}
          </div>
        </nav>
      )}
    </aside>
  );
}
