import { lazy, Suspense } from 'react';
import { toggleChecklistLine } from '../lib/markdown';
import { getNotePageType } from '../lib/pageTypes';
import type { EditorFont, Note } from '../types/note';
import { EditorPane } from './EditorPane';
import { CloseIcon, ColumnsWidthIcon } from './Icons';
import { MarkdownPreview } from './MarkdownPreview';
import { PageTypeIcon } from './PageTypeIcon';

const BrowserPage = lazy(() =>
  import('./pages/BrowserPage').then((m) => ({ default: m.BrowserPage })),
);

interface SecondaryNotePaneProps {
  note: Note;
  allNotes: Note[];
  unlockedIds?: Set<string>;
  font: EditorFont;
  fontSize: number;
  spellCheck?: boolean;
  spellLang?: string;
  disableExtensions?: boolean;
  readOnly?: boolean;
  mode: 'read' | 'edit';
  onChangeMode: (mode: 'read' | 'edit') => void;
  onSwapWithPrimary: () => void;
  onPromoteToPrimary: () => void;
  onClose: () => void;
  onUpdateTitle: (id: string, title: string) => void;
  onUpdateContent: (id: string, content: string) => void;
  onSelectTag: (tag: string) => void;
  onSelectNote: (id: string) => void;
  onCreateLinkedNote: (title: string) => void;
  onOpenNewNote: (title: string, content: string) => void;
  onAppendToPrimary?: (markdown: string) => void;
  onNotify: (msg: string) => void;
}

/**
 * True dual-note split pane allowing reference reading or editing alongside the primary note.
 */
export function SecondaryNotePane({
  note,
  allNotes,
  unlockedIds,
  font,
  fontSize,
  spellCheck = true,
  spellLang,
  disableExtensions = false,
  readOnly = false,
  mode,
  onChangeMode,
  onSwapWithPrimary,
  onPromoteToPrimary,
  onClose,
  onUpdateTitle,
  onUpdateContent,
  onSelectTag,
  onSelectNote,
  onCreateLinkedNote,
  onOpenNewNote,
  onAppendToPrimary,
  onNotify,
}: SecondaryNotePaneProps) {
  const pageType = getNotePageType(note);
  const canEditInline = !readOnly && pageType === 'note';
  const effectiveMode = canEditInline ? mode : 'read';
  const effectiveFont = note.pageFont ?? font;
  const title = note.title.trim() || 'Sem título';

  return (
    <aside
      className="secondary-note-pane"
      data-page-theme={note.pageTheme}
      aria-label={`Painel auxiliar: ${title}`}
    >
      <div className="secondary-pane-head">
        <button
          type="button"
          className="secondary-pane-title-btn"
          onClick={onPromoteToPrimary}
          title="Abrir como página principal"
        >
          {note.icon ? (
            <span aria-hidden="true">{note.icon}</span>
          ) : (
            <PageTypeIcon type={pageType} size={13} />
          )}
          <span>{title}</span>
        </button>

        <div className="secondary-pane-actions">
          {canEditInline && (
            <button
              type="button"
              className="secondary-pane-chip"
              onClick={() => onChangeMode(effectiveMode === 'read' ? 'edit' : 'read')}
              title={effectiveMode === 'read' ? 'Editar painel lateral' : 'Visualizar leitura'}
            >
              {effectiveMode === 'read' ? 'Editar' : 'Ler'}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onSwapWithPrimary}
            title="Trocar de lado com a nota principal"
            aria-label="Trocar notas de lado"
          >
            <ColumnsWidthIcon size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Fechar painel auxiliar"
            aria-label="Fechar painel auxiliar"
          >
            <CloseIcon size={13} />
          </button>
        </div>
      </div>

      <div className="secondary-pane-scroll">
        {pageType === 'browser' ? (
          <Suspense fallback={null}>
            <BrowserPage
              note={note}
              compact
              onUpdateTitle={(nextTitle) => onUpdateTitle(note.id, nextTitle)}
              onUpdateContent={(nextContent) => onUpdateContent(note.id, nextContent)}
              onOpenAsNewNote={onOpenNewNote}
              onAppendToPrimary={onAppendToPrimary}
              onNotify={onNotify}
            />
          </Suspense>
        ) : effectiveMode === 'edit' ? (
          <EditorPane
            note={note}
            font={effectiveFont}
            fontSize={fontSize}
            spellCheck={spellCheck}
            spellLang={spellLang}
            disableExtensions={disableExtensions}
            focusTitleToken={0}
            onUpdateTitle={(nextTitle) => onUpdateTitle(note.id, nextTitle)}
            onUpdateContent={(nextContent) => onUpdateContent(note.id, nextContent)}
            onTypingActivity={() => {}}
            onNotify={onNotify}
          />
        ) : (
          <MarkdownPreview
            note={note}
            allNotes={allNotes}
            unlockedIds={unlockedIds}
            font={effectiveFont}
            fontSize={fontSize}
            onToggleTask={(lineIdx) => {
              if (readOnly) return;
              const next = toggleChecklistLine(note.content, lineIdx);
              if (next !== note.content) onUpdateContent(note.id, next);
            }}
            onSelectTag={onSelectTag}
            onSelectNote={onSelectNote}
            onCreateLinkedNote={onCreateLinkedNote}
            onOpenNewNote={onOpenNewNote}
          />
        )}
      </div>
    </aside>
  );
}
