import { useEffect, useRef, useState } from 'react';
import { NOTE_TEMPLATES, type NoteTemplate } from '../data/noteTemplates';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import { PAGE_TYPE_LIST } from '../lib/pageTypes';
import type { PageType } from '../types/note';
import { CloseIcon } from './Icons';
import { NoteIcon } from './NoteIcon';
import { PageTypeIcon } from './PageTypeIcon';
import { SegmentedControl } from './SegmentedControl';

interface PageTypeModalProps {
  open: boolean;
  initialTab?: 'types' | 'templates';
  heading?: string;
  parentTitle?: string;
  onSelect: (type: PageType) => void;
  onSelectTemplate?: (template: NoteTemplate) => void;
  onClose: () => void;
}

const MODAL_TABS = [
  { value: 'types' as const, label: 'Tipos de página' },
  { value: 'templates' as const, label: 'Templates' },
];

export function PageTypeModal({
  open,
  initialTab = 'types',
  heading: customHeading,
  parentTitle,
  onSelect,
  onSelectTemplate,
  onClose,
}: PageTypeModalProps) {
  const { mounted, stage } = usePresence(open, 210);
  const [tab, setTab] = useState<'types' | 'templates'>(initialTab);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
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

  if (!mounted) return null;

  const heading =
    customHeading ??
    (parentTitle
      ? `Nova subpágina em "${parentTitle.trim() || 'Sem título'}"`
      : tab === 'templates'
        ? 'Criar a partir de template'
        : 'Escolher tipo de página');

  return (
    <div
      className="picker-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="picker-popover page-type-modal"
        data-motion={stage}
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

        {onSelectTemplate && (
          <div className="page-type-tabs-wrap">
            <SegmentedControl
              options={MODAL_TABS}
              value={tab}
              onChange={setTab}
              ariaLabel="Alternar entre tipos de página e templates"
              className="pin-mode-tabs"
            />
          </div>
        )}

        {tab === 'types' || !onSelectTemplate ? (
          <div className="page-type-grid" role="list">
            {PAGE_TYPE_LIST.map((meta) => (
              <button
                key={meta.type}
                type="button"
                data-opens="*new"
                className="page-type-card"
                title={meta.description}
                onClick={() => {
                  onSelect(meta.type);
                  onClose();
                }}
              >
                <span className="page-type-card-icon">
                  <PageTypeIcon type={meta.type} size={18} />
                </span>
                <span className="page-type-card-info">
                  <span className="page-type-card-title">{meta.label}</span>
                  <span className="page-type-card-desc">{meta.description}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="page-type-grid" role="list">
            {NOTE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                data-opens="*new"
                className="page-type-card"
                title={tpl.description}
                onClick={() => {
                  onSelectTemplate(tpl);
                  onClose();
                }}
              >
                <span className="page-type-card-icon page-type-card-emoji">
                  <NoteIcon value={tpl.icon} size={20} />
                </span>
                <span className="page-type-card-info">
                  <span className="page-type-card-title">{tpl.label}</span>
                  <span className="page-type-card-desc">{tpl.description}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
