import { PAGE_COVER_OPTIONS } from '../data/appearanceCatalog';
import type { PageCoverId } from '../types/note';

interface PageCoverBannerProps {
  coverId?: PageCoverId;
  compact?: boolean;
  onChangeCover?: (next: PageCoverId | undefined) => void;
}

/**
 * Editorial pure-CSS cover header rendered at the top of a note when `note.pageCover` is set.
 */
export function PageCoverBanner({
  coverId,
  compact = false,
  onChangeCover,
}: PageCoverBannerProps) {
  if (!coverId) return null;
  const cover = PAGE_COVER_OPTIONS.find((item) => item.id === coverId);
  if (!cover) return null;

  return (
    <div
      className={`page-cover-banner${compact ? ' page-cover-banner--compact' : ''}`}
      data-cover={cover.id}
      style={{ backgroundImage: cover.cssBackground }}
      aria-label={`Capa ${cover.label}`}
    >
      {onChangeCover && (
        <div className="page-cover-actions">
          <button
            type="button"
            className="page-cover-btn"
            onClick={() => {
              const idx = PAGE_COVER_OPTIONS.findIndex((c) => c.id === cover.id);
              const next = PAGE_COVER_OPTIONS[(idx + 1) % PAGE_COVER_OPTIONS.length];
              onChangeCover(next.id);
            }}
            title="Trocar estilo de capa"
          >
            Trocar capa
          </button>
          <button
            type="button"
            className="page-cover-btn"
            onClick={() => onChangeCover(undefined)}
            title="Remover capa"
          >
            Remover
          </button>
        </div>
      )}
    </div>
  );
}
