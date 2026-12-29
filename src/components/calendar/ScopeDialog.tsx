import { useModalStage } from '../ModalPresence';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { useBackLayer } from '../../hooks/useBackLayer';
import type { EditScope } from '../../lib/calendar';

export interface ScopeRequest {
  title: string;
  confirmLabel: string;
  /** False when the change cannot apply to a single occurrence (e.g. the repeat rule changed). */
  allowOne: boolean;
  danger?: boolean;
  resolve: (scope: EditScope | null) => void;
}

const OPTIONS: { value: EditScope; label: string }[] = [
  { value: 'one', label: 'Só este' },
  { value: 'following', label: 'Este e os seguintes' },
  { value: 'all', label: 'Todos os eventos' },
];

/** "Editar evento recorrente": asks which occurrences a change applies to. */
export function ScopeDialog({ request }: { request: ScopeRequest }) {
  const stage = useModalStage();

  const options = request.allowOne ? OPTIONS : OPTIONS.slice(1);
  const [scope, setScope] = useState<EditScope>(options[0].value);
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => firstRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        request.resolve(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [request]);
  // Android's back cancels, like Escape.
  useBackLayer(true, () => request.resolve(null));

  return createPortal(
    <div data-motion={stage}
      className="cal-editor-backdrop cal-scope-backdrop" onMouseDown={(e) => e.target === e.currentTarget && request.resolve(null)}>
      <form
        data-motion={stage} className="cal-sheet cal-sheet--small cal-scope-dialog"
        role="dialog"
        aria-label={request.title}
        onSubmit={(e) => {
          e.preventDefault();
          request.resolve(scope);
        }}
      >
        <div className="cal-sheet-body">
          <h2 className="cal-scope-title">{request.title}</h2>
          <div className="cal-scope-options" role="radiogroup">
            {options.map((o, i) => (
              <label key={o.value} className="cal-scope-option">
                <input
                  ref={i === 0 ? firstRef : undefined}
                  type="radio"
                  name="cal-scope"
                  value={o.value}
                  checked={scope === o.value}
                  onChange={() => setScope(o.value)}
                />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
          {!request.allowOne && <p className="cal-hint">Mudar a repetição vale para a série, não para um dia só.</p>}
        </div>
        <div className="cal-sheet-foot">
          <span className="cal-editor-spacer" />
          <button type="button" className="cal-btn" onClick={() => request.resolve(null)}>
            Cancelar
          </button>
          <button type="submit" className={`cal-btn cal-btn--primary${request.danger ? ' cal-btn--danger' : ''}`}>
            {request.confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
