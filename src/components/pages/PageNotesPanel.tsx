import { useState } from 'react';
import { getPlainExcerpt } from '../../lib/plainExcerpt';
import { isWritableTextNote, type BrowserNotesBridge, type WebHighlight } from '../../lib/webNotes';
import type { Note } from '../../types/note';
import { CloseIcon } from '../Icons';

/**
 * Painel lateral "Notas desta página": fica ao lado do site aberto.
 * A primeira nota ligada à página pode ser editada aqui mesmo.
 */
interface PageNotesPanelProps {
  bridge: BrowserNotesBridge;
  pageTitle: string;
  pageNotes: Note[];
  highlights: WebHighlight[];
  isNative: boolean;
  isQueuedToRead: boolean;
  onCreatePageNote: () => void;
  onReadLater: () => void;
  onRemoveHighlight: (id: string) => void;
  onClose: () => void;
}

export function PageNotesPanel({
  bridge,
  pageTitle,
  pageNotes,
  highlights,
  isNative,
  isQueuedToRead,
  onCreatePageNote,
  onReadLater,
  onRemoveHighlight,
  onClose,
}: PageNotesPanelProps) {
  const [mainId, setMainId] = useState<string | null>(null);
  const main = pageNotes.find((n) => n.id === mainId) ?? pageNotes[0];
  const others = pageNotes.filter((n) => n.id !== main?.id);
  const editable = main ? isWritableTextNote(main) : false;

  return (
    <aside className="pore-browser-sidepanel pore-pagenotes" aria-label="Notas desta página">
      <div className="pore-sidepanel-head">
        <div className="pore-pagenotes-title">
          <strong>Notas desta página</strong>
          <small title={pageTitle}>{pageTitle}</small>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          title="Fechar painel"
          aria-label="Fechar notas da página"
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <div className="pore-sidepanel-scroll pore-pagenotes-scroll">
        {main ? (
          <div className="pore-pagenotes-main">
            <div className="pore-pagenotes-main-head">
              <span className="pore-pagenotes-note-name">
                {main.icon || '📄'} {main.title.trim() || 'Sem título'}
              </span>
              <div className="pore-pagenotes-actions">
                <button type="button" onClick={() => bridge.openBeside(main.id)}>
                  Ao lado
                </button>
                <button type="button" onClick={() => bridge.openNote(main.id)}>
                  Abrir
                </button>
              </div>
            </div>
            {editable ? (
              <textarea
                className="pore-pagenotes-editor"
                value={main.content}
                onChange={(e) => bridge.updateNoteContent(main.id, e.target.value)}
                spellCheck
                aria-label={`Editar ${main.title || 'nota'}`}
              />
            ) : (
              <p className="pore-pagenotes-readonly">
                {getPlainExcerpt(main.content, 400) || 'Nota vazia.'}
                <br />
                <small>Esta nota é protegida ou não é de texto; abra para editar.</small>
              </p>
            )}
          </div>
        ) : (
          <div className="pore-pagenotes-empty">
            <p>Nada anotado sobre esta página ainda.</p>
            <button type="button" className="spec-primary-btn" onClick={onCreatePageNote}>
              Criar nota desta página
            </button>
          </div>
        )}

        {others.length > 0 && (
          <section className="pore-pagenotes-section">
            <h4>Outras notas que citam esta página</h4>
            {others.map((n) => (
              <div key={n.id} className="pore-pagenotes-other">
                <button type="button" onClick={() => setMainId(n.id)} title="Editar aqui">
                  {n.icon || '📄'} {n.title.trim() || 'Sem título'}
                </button>
                <button type="button" onClick={() => bridge.openBeside(n.id)}>
                  Ao lado
                </button>
              </div>
            ))}
          </section>
        )}

        <section className="pore-pagenotes-section">
          <h4>Destaques {highlights.length > 0 && <span>{highlights.length}</span>}</h4>
          {highlights.length === 0 ? (
            <p className="pore-pagenotes-hint">
              {isNative
                ? 'Selecione um texto no site, clique com o botão direito e escolha “Destacar no pore.”.'
                : 'Destaques funcionam no app de desktop (navegador integrado).'}
            </p>
          ) : (
            <ul className="pore-pagenotes-highlights">
              {highlights.map((h) => (
                <li key={h.id}>
                  <mark>{h.text}</mark>
                  <button
                    type="button"
                    onClick={() => onRemoveHighlight(h.id)}
                    title="Remover destaque"
                    aria-label="Remover destaque"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <button
          type="button"
          className="pore-pagenotes-readlater"
          onClick={onReadLater}
          disabled={isQueuedToRead}
        >
          {isQueuedToRead ? '✓ Na lista Ler depois' : '+ Ler depois'}
        </button>
      </div>
    </aside>
  );
}
