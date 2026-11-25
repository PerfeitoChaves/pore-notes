import { useEffect } from 'react';
import { PAGE_TYPE_LIST } from '../lib/pageTypes';
import type { PageType } from '../types/note';
import { CloseIcon } from './Icons';
import { PageTypeIcon } from './PageTypeIcon';

interface PageTypeModalProps {
  open: boolean;
  heading?: string;
  parentTitle?: string;
  onSelect: (type: PageType) => void;
  onClose: () => void;
}

export function PageTypeModal({
  open,
  heading: customHeading,
  parentTitle,
  onSelect,
  onClose,
}: PageTypeModalProps) {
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

  if (!open) return null;

  const heading =
    customHeading ??
    (parentTitle
      ? `Nova subpágina em "${parentTitle.trim() || 'Sem título'}"`
      : 'Escolher tipo de página');

  return (
    <div className="picker-backdrop" onClick={onClose} role="presentation">
      <div
        className="picker-popover page-type-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={heading}
      >
        <div className="picker-header">
          <span className="modal-title-text">{heading}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="page-type-grid" role="list">
          {PAGE_TYPE_LIST.map((meta) => (
            <button
              key={meta.type}
              type="button"
              className="page-type-card"
              onClick={() => {
                onSelect(meta.type);
                onClose();
              }}
            >
              <span className="page-type-card-icon">
                <PageTypeIcon type={meta.type} size={17} />
              </span>
              <span className="page-type-card-info">
                <span className="page-type-card-title">{meta.label}</span>
                <span className="page-type-card-desc">{meta.description}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
