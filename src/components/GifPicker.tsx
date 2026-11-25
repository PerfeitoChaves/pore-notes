import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { CURATED_GIFS } from '../data/mediaCatalog';
import { isSafeMediaUrl } from '../lib/markdown';
import { CloseIcon, SearchIcon, UploadIcon } from './Icons';

interface GifPickerProps {
  open: boolean;
  onSelect: (url: string, alt: string) => void;
  onClose: () => void;
}

export function GifPicker({ open, onSelect, onClose }: GifPickerProps) {
  const [tab, setTab] = useState<'gallery' | 'url' | 'upload'>('gallery');
  const [query, setQuery] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [altInput, setAltInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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

  if (!open) return null;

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

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 1_500_000) {
      setErrorMsg('Arquivo muito grande (máx. 1,5 MB para salvar localmente).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!isSafeMediaUrl(result)) {
        setErrorMsg('Formato não suportado. Use GIF, WebP, PNG ou JPEG.');
        return;
      }
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'GIF local';
      onSelect(result, cleanName);
      onClose();
    };
    reader.onerror = () => setErrorMsg('Não foi possível ler o arquivo.');
    reader.readAsDataURL(file);
  };

  return (
    <div className="picker-backdrop" onClick={onClose} role="presentation">
      <div
        className="picker-popover picker-popover--wide"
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
              <SearchIcon size={13} />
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
                      <img src={gif.url} alt={gif.label} loading="lazy" />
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
            {isSafeMediaUrl(urlInput.trim()) && (
              <div className="gif-url-preview">
                <img src={urlInput.trim()} alt={altInput || 'Pré-visualização'} />
              </div>
            )}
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
              <UploadIcon size={18} />
              <span>Escolher arquivo .gif, .webp ou imagem</span>
              <small>Salvo localmente na nota (até 1,5 MB)</small>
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
