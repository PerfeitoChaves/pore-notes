import { useEffect, useMemo, useRef, useState } from 'react';
import { ANIMATED_EMOJIS, EMOJI_CATEGORIES } from '../data/mediaCatalog';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import { AnimatedEmoji } from './AnimatedEmoji';
import { CloseIcon, SearchIcon } from './Icons';

interface EmojiPickerProps {
  open: boolean;
  initialTab?: 'static' | 'animated';
  allowClear?: boolean;
  onSelect: (value: string) => void;
  onClear?: () => void;
  onClose: () => void;
}

export function EmojiPicker({
  open,
  initialTab = 'static',
  allowClear = false,
  onSelect,
  onClear,
  onClose,
}: EmojiPickerProps) {
  const { mounted, stage } = usePresence(open, 200);
  const [tab, setTab] = useState<'static' | 'animated'>(initialTab);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setQuery('');
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const filteredStatic = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return EMOJI_CATEGORIES;
    return EMOJI_CATEGORIES.map((cat) => ({
      ...cat,
      items: cat.items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q) ||
          item.char === q,
      ),
    })).filter((cat) => cat.items.length > 0);
  }, [query]);

  const filteredAnimated = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ANIMATED_EMOJIS;
    return ANIMATED_EMOJIS.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.fallback === q,
    );
  }, [query]);

  if (!mounted) return null;

  return (
    <div
      className="picker-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="picker-popover"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Seletor de emojis"
      >
        <div className="picker-header">
          <div className="picker-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'static'}
              className={`picker-tab${tab === 'static' ? ' picker-tab--active' : ''}`}
              onClick={() => setTab('static')}
            >
              Emojis
            </button>
            {!allowClear && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'animated'}
                className={`picker-tab${tab === 'animated' ? ' picker-tab--active' : ''}`}
                onClick={() => setTab('animated')}
              >
                Animados
              </button>
            )}
          </div>
          <div className="picker-header-right">
            {allowClear && onClear && (
              <button
                type="button"
                className="picker-text-btn"
                onClick={() => {
                  onClear();
                  onClose();
                }}
              >
                Remover
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Fechar seletor de emojis"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        </div>

        <div className="picker-search">
          <SearchIcon size={13} />
          <input
            ref={inputRef}
            type="text"
            className="picker-search-input"
            placeholder="Buscar emoji (ex: fogo, ideia, café)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar emoji"
          />
        </div>

        <div className="picker-body">
          {tab === 'static' ? (
            filteredStatic.length === 0 ? (
              <div className="picker-empty">Nenhum emoji encontrado.</div>
            ) : (
              filteredStatic.map((category) => (
                <div key={category.id} className="picker-section">
                  <div className="picker-section-title">{category.label}</div>
                  <div className="emoji-grid">
                    {category.items.map((item) => (
                      <button
                        key={`${category.id}-${item.char}`}
                        type="button"
                        className="emoji-cell"
                        title={item.name}
                        aria-label={item.name}
                        onClick={() => {
                          onSelect(item.char);
                          onClose();
                        }}
                      >
                        {item.char}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )
          ) : filteredAnimated.length === 0 ? (
            <div className="picker-empty">Nenhum emoji animado encontrado.</div>
          ) : (
            <div className="picker-section">
              <div className="picker-section-title">Emojis animados</div>
              <div className="animated-emoji-grid">
                {filteredAnimated.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    className="animated-emoji-cell"
                    title={item.name}
                    aria-label={`${item.name} animado`}
                    onClick={() => {
                      onSelect(`:anim:${item.code}:${item.fallback}:`);
                      onClose();
                    }}
                  >
                    <AnimatedEmoji code={item.code} fallback={item.fallback} size={28} />
                    <span className="animated-emoji-label">{item.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
