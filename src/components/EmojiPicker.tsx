import { useEffect, useMemo, useRef, useState } from 'react';
import { ICON_ACCENT_OPTIONS } from '../data/appearanceCatalog';
import { ANIMATED_EMOJIS, EMOJI_CATEGORIES } from '../data/mediaCatalog';
import {
  PORE_ICONS,
  PORE_ICON_CATEGORIES,
  formatPoreIconToken,
  type PoreIconCategoryId,
} from '../data/poreIconCatalog';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import type { IconAccent } from '../types/note';
import { AnimatedEmoji } from './AnimatedEmoji';
import { CloseIcon, SearchIcon } from './Icons';
import { NoteIcon } from './NoteIcon';

export type PickerTab = 'icons' | 'static' | 'animated';

interface EmojiPickerProps {
  open: boolean;
  initialTab?: PickerTab;
  allowClear?: boolean;
  onSelect: (value: string) => void;
  onClear?: () => void;
  onClose: () => void;
}

export function EmojiPicker({
  open,
  initialTab = 'icons',
  allowClear = false,
  onSelect,
  onClear,
  onClose,
}: EmojiPickerProps) {
  const { mounted, stage } = usePresence(open, 200);
  const [tab, setTab] = useState<PickerTab>(initialTab);
  const [query, setQuery] = useState('');
  const [selectedTint, setSelectedTint] = useState<IconAccent>('theme');
  const [selectedCat, setSelectedCat] = useState<PoreIconCategoryId | 'all'>('all');
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setQuery('');
      setSelectedCat('all');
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

  const filteredIconSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchesQuery = (item: (typeof PORE_ICONS)[number]) =>
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      item.keywords.toLowerCase().includes(q);

    if (selectedCat !== 'all') {
      const cat = PORE_ICON_CATEGORIES.find((c) => c.id === selectedCat);
      const items = PORE_ICONS.filter(
        (item) => item.category === selectedCat && matchesQuery(item),
      );
      return items.length > 0 ? [{ id: selectedCat, label: cat?.label ?? selectedCat, items }] : [];
    }

    return PORE_ICON_CATEGORIES.map((cat) => ({
      id: cat.id,
      label: cat.label,
      items: PORE_ICONS.filter((item) => item.category === cat.id && matchesQuery(item)),
    })).filter((section) => section.items.length > 0);
  }, [query, selectedCat]);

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
        className={`picker-popover${tab === 'icons' ? ' picker-popover--wide picker-popover--icons' : ''}`}
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Seletor de ícones e emojis"
      >
        <div className="picker-header">
          <div className="picker-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'icons'}
              className={`picker-tab${tab === 'icons' ? ' picker-tab--active' : ''}`}
              onClick={() => setTab('icons')}
            >
              Ícones
            </button>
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
              aria-label="Fechar seletor"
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
            placeholder={
              tab === 'icons'
                ? 'Buscar ícone pore. (ex: código, meta, pasta, café)…'
                : 'Buscar emoji (ex: fogo, ideia, café)…'
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={tab === 'icons' ? 'Buscar ícone' : 'Buscar emoji'}
          />
        </div>

        {tab === 'icons' && (
          <>
            <div className="picker-tint-bar" role="radiogroup" aria-label="Cor de destaque do ícone">
              <span className="picker-tint-label">Destaque</span>
              {ICON_ACCENT_OPTIONS.map((opt) => {
                const active = selectedTint === opt.id;
                const dotColor =
                  opt.id === 'theme'
                    ? 'var(--icon-accent)'
                    : opt.id === 'mono'
                      ? 'var(--ink-primary)'
                      : opt.light;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`picker-tint-btn${active ? ' is-active' : ''}`}
                    title={opt.desc}
                    onClick={() => setSelectedTint(opt.id)}
                  >
                    <span
                      className="icon-accent-dot"
                      style={{ backgroundColor: dotColor }}
                      aria-hidden="true"
                    />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="picker-cat-bar" role="tablist" aria-label="Categorias de ícones">
              <button
                type="button"
                role="tab"
                aria-selected={selectedCat === 'all'}
                className={`picker-cat-pill${selectedCat === 'all' ? ' is-active' : ''}`}
                onClick={() => setSelectedCat('all')}
              >
                Todos
              </button>
              {PORE_ICON_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedCat === cat.id}
                  className={`picker-cat-pill${selectedCat === cat.id ? ' is-active' : ''}`}
                  onClick={() => setSelectedCat(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="picker-body">
          {tab === 'icons' ? (
            filteredIconSections.length === 0 ? (
              <div className="picker-empty">Nenhum ícone encontrado.</div>
            ) : (
              filteredIconSections.map((section) => (
                <div key={section.id} className="picker-section">
                  <div className="picker-section-title">{section.label}</div>
                  <div className="pore-icon-grid">
                    {section.items.map((item) => {
                      const token = formatPoreIconToken(item.id, selectedTint);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="pore-icon-cell"
                          title={item.name}
                          aria-label={item.name}
                          onClick={() => {
                            onSelect(token);
                            onClose();
                          }}
                        >
                          <NoteIcon value={token} size={30} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )
          ) : tab === 'static' ? (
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
