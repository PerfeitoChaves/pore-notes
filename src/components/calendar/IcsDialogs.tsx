import { useModalStage } from '../ModalPresence';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useBackLayer } from '../../hooks/useBackLayer';
import { isMirror, type NativeCalendar } from '../../lib/calendar';
import { CloseIcon } from '../Icons';

export function Sheet({ title, onClose, children, onSubmit, footer }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Without it, what is inside may have forms of its own. */
  onSubmit?: (e: FormEvent) => void;
  footer: ReactNode;
}) {
  const stage = useModalStage();
  const Box = onSubmit ? 'form' : 'div';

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
  return createPortal(
    <div data-motion={stage}
      className="cal-editor-backdrop cal-scope-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <Box data-motion={stage} className="cal-sheet cal-sheet--small cal-ics-sheet" role="dialog" aria-label={title} onSubmit={onSubmit}>
        <div className="cal-sheet-top">
          <span className="cal-editor-source">{title}</span>
          <span className="cal-editor-spacer" />
          <button type="button" className="cal-tool" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)">
            <CloseIcon size={14} />
          </button>
        </div>
        <div className="cal-sheet-body">{children}</div>
        <div className="cal-sheet-foot">
          <span className="cal-editor-spacer" />
          {footer}
        </div>
      </Box>
    </div>,
    document.body,
  );
}

/** "Assinar agenda por link": Google/Proton/Outlook secret iCal address. */
export function SubscribeDialog({
  onSubscribe,
  onClose,
}: {
  /** Resolves with an error message, or null on success. */
  onSubscribe: (url: string, name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  useEffect(() => urlRef.current?.focus(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = url.trim();
    if (!/^(https?|webcals?):\/\/\S+$/i.test(clean)) {
      setError('Cole um link que comece com https:// ou webcal://');
      return;
    }
    setBusy(true);
    setError(null);
    const problem = await onSubscribe(clean, name.trim());
    setBusy(false);
    if (problem) setError(problem);
  };

  return (
    <Sheet
      title="Assinar agenda por link"
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button type="button" className="cal-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="cal-btn cal-btn--primary" disabled={busy}>
            {busy ? 'Baixando…' : 'Assinar'}
          </button>
        </>
      }
    >
      <div className="cal-contact-fields">
        <label>
          <span>Link da agenda (iCal)</span>
          <input
            ref={urlRef}
            className="cal-input"
            placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        <label>
          <span>Nome (opcional)</span>
          <input className="cal-input" placeholder="Usa o nome da agenda" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
      </div>
      {error && <p className="cal-ics-error">{error}</p>}
      <div className="cal-ics-help">
        <p>
          <strong>Google Agenda:</strong> Configurações → clique na agenda → <em>Integrar agenda</em> → copie o{' '}
          <em>Endereço secreto no formato iCal</em>.
        </p>
        <p>
          <strong>Proton Calendar:</strong> Configurações → Calendários → escolha a agenda → <em>Compartilhar com qualquer pessoa</em> → crie e copie o link.
        </p>
        <p className="cal-hint">
          A agenda aparece aqui só para leitura e é atualizada a cada 30 minutos enquanto o calendário estiver aberto. O link fica guardado
          nesta página; trate-o como senha.
        </p>
      </div>
    </Sheet>
  );
}

/** Confirms an .ics file import and picks where the events go. */
export function ImportDialog({
  fileName,
  calendarName,
  count,
  skipped,
  calendars,
  onImport,
  onClose,
}: {
  fileName: string;
  calendarName?: string;
  count: number;
  skipped: number;
  calendars: NativeCalendar[];
  onImport: (target: { calendarId: string } | { newName: string }) => void;
  onClose: () => void;
}) {
  const own = calendars.filter((c) => !isMirror(c));
  const [target, setTarget] = useState<string>('__new');
  const [newName, setNewName] = useState(calendarName || fileName.replace(/\.ics$/i, '') || 'Importada');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (target === '__new') onImport({ newName: newName.trim() || 'Importada' });
    else onImport({ calendarId: target });
  };

  return (
    <Sheet
      title="Importar agenda (.ics)"
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button type="button" className="cal-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="cal-btn cal-btn--primary" disabled={count === 0}>
            Importar {count} {count === 1 ? 'item' : 'itens'}
          </button>
        </>
      }
    >
      <p className="cal-ics-summary">
        <strong>{fileName}</strong>
        <br />
        {count === 0 ? 'Nenhum evento encontrado no arquivo.' : `${count} ${count === 1 ? 'evento' : 'eventos'} (repetições contam uma vez)`}
        {skipped > 0 && ` · ${skipped} ignorado${skipped === 1 ? '' : 's'} por não poder ser lido`}
      </p>
      <div className="cal-contact-fields">
        <label>
          <span>Colocar em</span>
          <select className="cal-input" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="__new">Nova agenda…</option>
            {own.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {target === '__new' && (
          <label>
            <span>Nome da nova agenda</span>
            <input className="cal-input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} />
          </label>
        )}
      </div>
      <p className="cal-hint">Importar de novo o mesmo arquivo atualiza os eventos em vez de duplicar.</p>
    </Sheet>
  );
}
