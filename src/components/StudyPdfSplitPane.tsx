import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { saveMediaFile } from '../lib/mediaStore';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CloseIcon,
  ExternalLinkIcon,
  FlashcardsIcon,
  PdfIcon,
  PlusIcon,
  UploadIcon,
} from './Icons';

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
  const { url, loading, error } = useMediaUrl(target.src, {
    expectedMime: 'application/pdf',
  });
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

  const viewerSrc = url ? `${url}#page=${page}` : '';

  return (
    <aside className="secondary-note-pane study-pdf-pane" aria-label={`Leitor de estudo: ${target.name}`}>
      <div className="secondary-pane-head study-pdf-head">
        <div className="study-pdf-title-group">
          <span className="pore-file-badge">
            <PdfIcon size={12} />
            <span>ESTUDO PDF</span>
          </span>
          <span className="study-pdf-filename" title={target.name}>
            {target.name}
          </span>
        </div>

        <div className="secondary-pane-actions">
          <div className="study-pdf-pager" role="group" aria-label="Navegação de página do PDF">
            <button
              type="button"
              className="icon-btn"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              title="Página anterior"
            >
              <ArrowLeftIcon size={11} />
            </button>
            <label className="study-pdf-page-input">
              <span>p.</span>
              <input
                type="number"
                min={1}
                value={page}
                onChange={(e) => {
                  const v = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(v) && v >= 1) setPage(v);
                }}
              />
            </label>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setPage((p) => p + 1)}
              title="Próxima página"
            >
              <ArrowRightIcon size={11} />
            </button>
          </div>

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
            <UploadIcon size={11} />
            <span>Trocar</span>
          </button>

          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="icon-btn"
              title="Abrir PDF em nova janela"
            >
              <ExternalLinkIcon size={12} />
            </a>
          )}

          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            title="Fechar leitor lateral de PDF"
            aria-label="Fechar leitor lateral de PDF"
          >
            <CloseIcon size={13} />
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
              <FlashcardsIcon size={11} />
              <span>Flashcard &gt;&gt;</span>
            </button>
          </div>

          <div className="study-pdf-capture-inputs">
            <input
              type="text"
              placeholder={
                captureMode === 'quote'
                  ? `Cole ou resuma um trecho da p. ${page} para fichar na nota…`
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
        {loading ? (
          <div className="pore-media-placeholder">Carregando PDF para estudo…</div>
        ) : error || !url ? (
          <div className="pore-media-placeholder">
            Não foi possível carregar este PDF. Clique em "Trocar" para selecionar um arquivo.
          </div>
        ) : (
          <iframe
            key={viewerSrc}
            className="study-pdf-iframe"
            src={viewerSrc}
            title={target.name}
          />
        )}
      </div>
    </aside>
  );
}
