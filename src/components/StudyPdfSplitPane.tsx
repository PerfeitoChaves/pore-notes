import { Suspense, lazy, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { resolveSrcToBlob, saveMediaFile } from '../lib/mediaStore';
import {
  CloseIcon,
  FlashcardsIcon,
  PdfIcon,
  PlusIcon,
  UploadIcon,
} from './Icons';

const PdfReader = lazy(() => import('./readers/PdfReader').then((m) => ({ default: m.PdfReader })));

export const OPEN_STUDY_PDF_EVENT = 'pore-open-study-pdf';

export interface StudyPdfTarget {
  src: string;
  name: string;
}

const PDF_PAGES_KEY = 'pore.study.pdfPages.v1';

/** Last page read in each PDF, so reopening one resumes where you stopped. */
function readSavedPdfPage(src: string): number {
  try {
    const map = JSON.parse(localStorage.getItem(PDF_PAGES_KEY) ?? '{}') as Record<string, number>;
    const page = map[src];
    return typeof page === 'number' && page >= 1 ? Math.floor(page) : 1;
  } catch {
    return 1;
  }
}

function savePdfPage(src: string, page: number): void {
  try {
    const map = JSON.parse(localStorage.getItem(PDF_PAGES_KEY) ?? '{}') as Record<string, number>;
    delete map[src];
    map[src] = page;
    const entries = Object.entries(map).slice(-60); // keep the most recent PDFs
    localStorage.setItem(PDF_PAGES_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

export function dispatchOpenStudyPdf(target: StudyPdfTarget): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<StudyPdfTarget>(OPEN_STUDY_PDF_EVENT, { detail: target }));
  }
}

interface StudyPdfSplitPaneProps {
  target: StudyPdfTarget;
  ownerNoteId?: string;
  canAppendToNote: boolean;
  onChangeTarget: (next: StudyPdfTarget) => void;
  onAppendMarkdownToNote: (markdownSnippet: string) => void;
  onClose: () => void;
}

export function StudyPdfSplitPane({
  target,
  ownerNoteId,
  canAppendToNote,
  onChangeTarget,
  onAppendMarkdownToNote,
  onClose,
}: StudyPdfSplitPaneProps) {
  const file = useMemo(
    () => ({ key: target.src, name: target.name, mime: 'application/pdf', size: 0, load: () => resolveSrcToBlob(target.src) }),
    [target.name, target.src],
  );
  // The page belongs to the open PDF: opening another one (from a note, or "Trocar")
  // must not carry the old page number into the new file and its citations.
  const [page, setPage] = useState(() => readSavedPdfPage(target.src));
  const [pageSrc, setPageSrc] = useState(target.src);
  if (pageSrc !== target.src) {
    setPageSrc(target.src);
    setPage(readSavedPdfPage(target.src));
  }
  useEffect(() => {
    savePdfPage(pageSrc, page);
  }, [pageSrc, page]);
  const [captureMode, setCaptureMode] = useState<'quote' | 'card'>('quote');
  const [excerptText, setExcerptText] = useState('');
  const [answerText, setAnswerText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // What is selected on the page is what there is to quote, but never over words typed by hand.
  const filled = useRef({ excerpt: '', answer: '' });
  const takeSelection = (text: string) => {
    if (!excerptText || excerptText === filled.current.excerpt) {
      filled.current.excerpt = text;
      setExcerptText(text);
    } else if (captureMode === 'card' && (!answerText || answerText === filled.current.answer)) {
      filled.current.answer = text;
      setAnswerText(text);
    }
  };

  const shortSource = target.name.replace(/\.pdf$/i, '').trim() || 'PDF';

  const handlePickPdf = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const meta = await saveMediaFile(file, file.name, ownerNoteId);
      onChangeTarget({ src: `media:${meta.id}`, name: file.name });
    } catch {
      // ignore
    }
  };

  const handleCaptureSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canAppendToNote) return;
    const cleanMain = excerptText.trim();
    if (!cleanMain) return;

    if (captureMode === 'card') {
      const cleanAns = answerText.trim();
      if (!cleanAns) return;
      onAppendMarkdownToNote(`- ${cleanMain} *(p. ${page})* >> ${cleanAns}`);
      setExcerptText('');
      setAnswerText('');
      return;
    }

    onAppendMarkdownToNote(`> "${cleanMain}" *(${shortSource}, p. ${page})*`);
    setExcerptText('');
  };

  return (
    <aside className="secondary-note-pane study-pdf-pane" aria-label={`Leitor de estudo: ${target.name}`}>
      <div className="secondary-pane-head study-pdf-head">
        <div className="study-pdf-title-group">
          <span className="pore-file-badge">
            <PdfIcon size={12} />
            <span>PDF</span>
          </span>
          <span className="study-pdf-filename" title={target.name}>
            {target.name}
          </span>
        </div>

        <div className="secondary-pane-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            hidden
            onChange={handlePickPdf}
          />
          <button
            type="button"
            className="secondary-pane-chip"
            onClick={() => fileInputRef.current?.click()}
            title="Abrir outro arquivo PDF"
          >
            <UploadIcon size={12} />
            <span>Trocar</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Fechar leitor lateral de PDF"
            aria-label="Fechar leitor lateral de PDF"
          >
            <CloseIcon size={14} />
          </button>
        </div>
      </div>

      {canAppendToNote && (
        <form className="study-pdf-capture-bar" onSubmit={handleCaptureSubmit}>
          <div className="study-pdf-capture-modes">
            <button
              type="button"
              className={`study-capture-tab${captureMode === 'quote' ? ' is-active' : ''}`}
              onClick={() => setCaptureMode('quote')}
            >
              <span>Citação (p. {page})</span>
            </button>
            <button
              type="button"
              className={`study-capture-tab${captureMode === 'card' ? ' is-active' : ''}`}
              onClick={() => setCaptureMode('card')}
            >
              <FlashcardsIcon size={12} />
              <span>Flashcard &gt;&gt;</span>
            </button>
          </div>

          <div className="study-pdf-capture-inputs">
            <input
              type="text"
              placeholder={
                captureMode === 'quote'
                  ? `Selecione um trecho no PDF, ou resuma a p. ${page}…`
                  : `Pergunta sobre a p. ${page}…`
              }
              value={excerptText}
              onChange={(e) => setExcerptText(e.target.value)}
            />
            {captureMode === 'card' && (
              <input
                type="text"
                placeholder="Resposta do flashcard…"
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
              />
            )}
            <button
              type="submit"
              className="spec-primary-btn"
              disabled={
                !excerptText.trim() || (captureMode === 'card' && !answerText.trim())
              }
            >
              <PlusIcon size={12} />
              <span>{captureMode === 'quote' ? 'Fichar' : 'Criar cartão'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="study-pdf-body">
        <Suspense fallback={<div className="pore-media-placeholder">Carregando PDF para estudo…</div>}>
          <PdfReader
            file={file}
            page={page}
            onPage={setPage}
            onSelectText={canAppendToNote ? takeSelection : undefined}
          />
        </Suspense>
      </div>
    </aside>
  );
}
