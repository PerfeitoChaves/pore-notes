import { useModalStage } from '../ModalPresence';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useBackLayer } from '../../hooks/useBackLayer';
import type { CalContact } from '../../lib/calendar';
import { CloseIcon, TrashIcon } from '../Icons';
import { Avatar } from './CalendarBits';
import { AVATAR_COLORS } from './EventEditor';

export function ContactEditor({
  contact,
  isNew,
  eventCount,
  onSave,
  onDelete,
  onClose,
}: {
  contact: CalContact;
  isNew: boolean;
  eventCount: number;
  onSave: (contact: CalContact) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const stage = useModalStage();

  const [draft, setDraft] = useState<CalContact>(contact);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  // Android's back closes the sheet, like Escape.
  useBackLayer(true, onClose);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) return;
    const next: CalContact = { id: draft.id, name: name.slice(0, 120), color: draft.color };
    if (draft.email?.trim()) next.email = draft.email.trim();
    if (draft.phone?.trim()) next.phone = draft.phone.trim();
    onSave(next);
  };

  return createPortal(
    <div data-motion={stage}
      className="cal-editor-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form data-motion={stage} className="cal-sheet cal-sheet--small" role="dialog" aria-label={isNew ? 'Novo contato' : 'Editar contato'} onSubmit={submit}>
        <div className="cal-sheet-top">
          <span className="cal-editor-source">{isNew ? 'Novo contato' : 'Contato'}</span>
          <span className="cal-editor-spacer" />
          {onDelete && !isNew && (
            <button type="button" className="cal-tool cal-tool--danger" onClick={onDelete} title="Excluir contato" aria-label="Excluir contato">
              <TrashIcon size={14} />
            </button>
          )}
          <button type="button" className="cal-tool" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>
        <div className="cal-sheet-body">
          <div className="cal-contact-head">
            <Avatar contact={{ ...draft, name: draft.name || '?' }} size={48} />
            <input
              ref={nameRef}
              className="cal-sheet-title"
              placeholder="Nome"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              aria-label="Nome"
              required
            />
          </div>
          <div className="cal-contact-fields">
            <label>
              <span>E-mail</span>
              <input
                className="cal-input"
                type="email"
                placeholder="nome@exemplo.com"
                value={draft.email ?? ''}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              />
            </label>
            <label>
              <span>Telefone</span>
              <input
                className="cal-input"
                type="tel"
                placeholder="(00) 00000-0000"
                value={draft.phone ?? ''}
                onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
              />
            </label>
            <div className="cal-contact-color">
              <span>Cor</span>
              <div className="cal-color-pick" role="radiogroup" aria-label="Cor do contato">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={draft.color === c}
                    aria-label={c}
                    className={`cal-color-dot${draft.color === c ? ' is-on' : ''}`}
                    style={{ background: c }}
                    onClick={() => setDraft({ ...draft, color: c })}
                  />
                ))}
                <label
                  className={`cal-color-dot cal-color-dot--custom${!AVATAR_COLORS.includes(draft.color) ? ' is-on' : ''}`}
                  style={!AVATAR_COLORS.includes(draft.color) ? { background: draft.color } : undefined}
                  title="Escolher qualquer cor"
                >
                  <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} aria-label="Cor personalizada" />
                </label>
              </div>
            </div>
          </div>
          {!isNew && (
            <p className="cal-hint">
              {eventCount === 0 ? 'Ainda não participa de nenhum evento.' : `Participa de ${eventCount} ${eventCount === 1 ? 'evento' : 'eventos'}.`}
              {draft.email && (
                <>
                  {' '}
                  <a className="cal-inline-link" href={`mailto:${draft.email}`}>
                    Enviar e-mail
                  </a>
                </>
              )}
              {draft.phone && (
                <>
                  {' · '}
                  <a className="cal-inline-link" href={`tel:${draft.phone.replace(/[^\d+]/g, '')}`}>
                    Ligar
                  </a>
                </>
              )}
            </p>
          )}
        </div>
        <div className="cal-sheet-foot">
          <span className="cal-editor-spacer" />
          <button type="button" className="cal-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="cal-btn cal-btn--primary">
            {isNew ? 'Adicionar' : 'Salvar'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
