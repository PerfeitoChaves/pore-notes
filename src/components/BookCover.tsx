import { useEffect, useState, type CSSProperties } from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { deterministicCoverPalette } from '../lib/bookLibrary';
import { BookOpenIcon } from './Icons';

export type BookCoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'hero';

interface BookCoverProps {
  src: string;
  title: string;
  author?: string;
  size?: BookCoverSize;
  className?: string;
  loading?: 'lazy' | 'eager';
}

export function BookCover({
  src,
  title,
  author,
  size = 'md',
  className = '',
  loading = 'lazy',
}: BookCoverProps) {
  const { url, error } = useMediaUrl(src);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [url]);

  const label = title.trim() || 'Livro';
  const showImage = Boolean(url && !error && !imgFailed);

  if (showImage && url) {
    return (
      <span
        className={`book-cover book-cover--${size}${className ? ` ${className}` : ''}`}
      >
        <img
          className="book-cover-img"
          src={url}
          alt={`Capa de ${label}`}
          loading={loading}
          decoding="async"
          onError={() => setImgFailed(true)}
        />
        <span className="book-cover-sheen" aria-hidden="true" />
      </span>
    );
  }

  const palette = deterministicCoverPalette(label);
  const compact = size === 'xs' || size === 'sm';

  return (
    <span
      className={`book-cover book-cover--${size} book-cover--fallback${className ? ` ${className}` : ''}`}
      style={
        {
          '--cover-bg': palette.bg,
          '--cover-bg-end': palette.bgEnd,
          '--cover-ink': palette.ink,
          '--cover-accent': palette.accent,
        } as CSSProperties
      }
      aria-label={`Capa de ${label}`}
    >
      <span className="book-cover-spine" aria-hidden="true" />
      {compact ? (
        <span className="book-cover-fallback-icon" aria-hidden="true">
          <BookOpenIcon size={size === 'xs' ? 12 : 14} />
        </span>
      ) : (
        <span className="book-cover-fallback-body" aria-hidden="true">
          <span className="book-cover-fallback-rule" />
          <span className="book-cover-fallback-title">{label}</span>
          {author?.trim() && (
            <span className="book-cover-fallback-author">{author.trim()}</span>
          )}
        </span>
      )}
    </span>
  );
}
