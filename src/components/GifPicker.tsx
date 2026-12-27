import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { CURATED_GIFS } from '../data/mediaCatalog';
import { bundledCopyOf } from '../lib/localMedia';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import { isSafeMediaUrl } from '../lib/markdown';
import { sanitizeDisplayMediaUrl } from '../lib/mediaSafety';
import { saveMediaFile } from '../lib/mediaStore';
import { CloseIcon, SearchIcon, UploadIcon } from './Icons';

interface GifPickerProps {
  open: boolean;
  ownerNoteId?: string;
  onSelect: (url: string, alt: string) => void;
  onClose: () => void;
}

export function GifPicker({ open, ownerNoteId, onSelect, onClose }: GifPickerProps) {
  const { mounted, stage } = usePresence(open, 200);
  const [tab, setTab] = useState<'gallery' | 'url' | 'upload'>('gallery');
  const [query, setQuery] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [altInput, setAltInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (open) {
      setTab('gallery');
      setQuery('');
      setUrlInput('');
      setAltInput('');
      setErrorMsg(null);
      window.requestAnimationFrame(() => searchRef.current?.focus());
    }
  }, [open]);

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

  const filteredGifs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CURATED_GIFS;
    return CURATED_GIFS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    );
  }, [query]);

  if (!mounted) return null;

  const handleSubmitUrl = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!isSafeMediaUrl(cleaned)) {
      setErrorMsg('Informe uma URL válida começando com https:// ou http://');
      return;
    }
    onSelect(cleaned, altInput.trim() || 'GIF');
    onClose();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    const isAllowedImage =
      file.type.startsWith('image/') || /\.(gif|webp|png|jpe?g)$/i.test(lower);
    if (!isAllowedImage) {
      setErrorMsg('Formato não suportado. Use GIF, WebP, PNG ou JPEG.');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('Arquivo muito grande (máx. 15 MB para salvar localmente).');
      return;
    }

    try {
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'GIF local';
      const stored = await saveMediaFile(file, file.name, ownerNoteId);
      onSelect(`media:${stored.id}`, cleanName);
      onClose();
    } catch {
      setErrorMsg('Não foi possível salvar o arquivo localmente.');
    }
  };

  return (
    <div
      className="picker-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="picker-popover picker-popover--wide"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Inserir GIF"
      >
        <div className="picker-header">
          <div className="picker-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'gallery'}
              className={`picker-tab${tab === 'gallery' ? ' picker-tab--active' : ''}`}
              onClick={() => {
                setTab('gallery');
                setErrorMsg(null);
              }}
            >
              Galeria
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'url'}
              className={`picker-tab${tab === 'url' ? ' picker-tab--active' : ''}`}
              onClick={() => {
                setTab('url');
                setErrorMsg(null);
              }}
            >
              URL
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'upload'}
              className={`picker-tab${tab === 'upload' ? ' picker-tab--active' : ''}`}
              onClick={() => {
                setTab('upload');
                setErrorMsg(null);
              }}
            >
              Enviar
            </button>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fechar seletor de GIF"
          >
            <CloseIcon size={14} />
          </button>
        </div>

        {tab === 'gallery' && (
          <>
            <div className="picker-search">
              <SearchIcon size={14} />
              <input
                ref={searchRef}
                type="text"
                className="picker-search-input"
                placeholder="Buscar GIF animado…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Buscar GIF"
              />
            </div>
            <div className="picker-body">
              {filteredGifs.length === 0 ? (
                <div className="picker-empty">Nenhum GIF encontrado.</div>
              ) : (
                <div className="gif-gallery-grid">
                  {filteredGifs.map((gif) => (
                    <button
                      key={gif.id}
                      type="button"
                      className="gif-gallery-item"
                      onClick={() => {
                        onSelect(gif.url, gif.label);
                        onClose();
                      }}
                    >
                      <img src={bundledCopyOf(gif.url) ?? gif.url} alt={gif.label} loading="lazy" />
                      <span className="gif-gallery-label">{gif.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'url' && (
          <form className="picker-form" onSubmit={handleSubmitUrl}>
            <label className="picker-field">
              <span>Link do GIF ou imagem</span>
              <input
                type="url"
                className="picker-text-input"
                placeholder="https://.../animacao.gif"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setErrorMsg(null);
                }}
                autoFocus
              />
            </label>
            <label className="picker-field">
              <span>Legenda (opcional)</span>
              <input
                type="text"
                className="picker-text-input"
                placeholder="Descrição curta do GIF"
                value={altInput}
                onChange={(e) => setAltInput(e.target.value)}
              />
            </label>
            {(() => {
              const trimmed = urlInput.trim();
              const safePreviewUrl = isSafeMediaUrl(trimmed) ? sanitizeDisplayMediaUrl(trimmed) : null;
              return safePreviewUrl ? (
                <div className="gif-url-preview">
                  <img src={safePreviewUrl} alt={altInput || 'Pré-visualização'} />
                </div>
              ) : null;
            })()}
            {errorMsg && <p className="picker-error">{errorMsg}</p>}
            <div className="picker-form-actions">
              <button type="submit" className="primary-mono-btn">
                Inserir GIF
              </button>
            </div>
          </form>
        )}

        {tab === 'upload' && (
          <div className="picker-upload">
            <button
              type="button"
              className="picker-upload-drop"
              onClick={() => fileRef.current?.click()}
            >
              <UploadIcon size={20} />
              <span>Escolher arquivo .gif, .webp ou imagem</span>
              <small>Fica guardado com a nota (até 15 MB)</small>
            </button>
            {errorMsg && <p className="picker-error">{errorMsg}</p>}
            <input
              ref={fileRef}
              type="file"
              accept="image/gif,image/webp,image/png,image/jpeg"
              hidden
              onChange={handleFileChange}
            />
          </div>
        )}
      </div>
    </div>
  );
}
