import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLatestValue, usePresence } from '../hooks/usePresence';
import { isSafeLinkUrl, isSafeMediaUrl } from '../lib/markdown';
import { formatFileSize, saveMediaFile } from '../lib/mediaStore';
import type { AttachmentKind } from '../types/note';
import { CloseIcon, MicIcon, UploadIcon } from './Icons';
import { SegmentedControl } from './SegmentedControl';

export type MediaModalKind =
  | 'image'
  | 'audio'
  | 'video'
  | 'pdf'
  | 'docx'
  | 'excel'
  | 'md'
  | 'link';

export type MediaInsertResult =
  | { kind: 'image'; url: string; alt: string }
  | { kind: 'audio'; src: string; title: string; sizeLabel: string }
  | { kind: 'video'; src: string; title: string }
  | { kind: 'attachment'; fileKind: AttachmentKind; src: string; name: string; sizeLabel: string }
  | { kind: 'linkInline'; label: string; url: string }
  | { kind: 'linkCard'; url: string; title: string; description: string };

interface MediaInsertModalProps {
  kind: MediaModalKind | null;
  ownerNoteId?: string;
  onInsert: (result: MediaInsertResult) => void;
  onClose: () => void;
}

const MODAL_TITLES: Record<MediaModalKind, string> = {
  image: 'Inserir imagem',
  audio: 'Inserir áudio',
  video: 'Inserir vídeo',
  pdf: 'Anexar PDF',
  docx: 'Anexar documento Word (.docx)',
  excel: 'Anexar planilha (.xlsx / .csv)',
  md: 'Anexar Markdown (.md)',
  link: 'Inserir link',
};

const FILE_ACCEPTS: Record<Exclude<MediaModalKind, 'link'>, string> = {
  image: 'image/*',
  audio: 'audio/*,.mp3,.wav,.ogg,.m4a',
  video: 'video/*,.mp4,.webm,.mov',
  pdf: '.pdf,application/pdf',
  docx: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  excel: '.xlsx,.xls,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  md: '.md,.markdown,.txt,text/markdown,text/plain',
};

const LINK_STYLE_OPTIONS = [
  { value: 'card' as const, label: 'Cartão de link' },
  { value: 'inline' as const, label: 'Link no texto' },
];

export function MediaInsertModal({ kind, ownerNoteId, onInsert, onClose }: MediaInsertModalProps) {
  const { mounted, stage } = usePresence(Boolean(kind), 210);
  const activeKind = useLatestValue(kind);
  const [tab, setTab] = useState<'upload' | 'url' | 'record'>('upload');
  const [urlInput, setUrlInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [linkStyle, setLinkStyle] = useState<'inline' | 'card'>('card');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragHover, setDragHover] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, Boolean(kind));

  // Audio recorder state
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stopRecorderCleanup = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setRecording(false);
  };

  useEffect(() => {
    if (kind) {
      setTab(kind === 'link' || kind === 'video' ? 'url' : 'upload');
      setUrlInput('');
      setLabelInput('');
      setDescInput('');
      setLinkStyle('card');
      setErrorMsg(null);
      setSaving(false);
      setElapsedSec(0);
    } else {
      stopRecorderCleanup();
    }
    return () => stopRecorderCleanup();
  }, [kind]);

  useEffect(() => {
    if (!kind) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [kind, onClose]);

  if (!mounted || !activeKind) return null;

  const handleSelectedFile = async (file: File) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const meta = await saveMediaFile(file, undefined, ownerNoteId);
      const src = `media:${meta.id}`;
      const sizeLabel = formatFileSize(meta.size);

      if (activeKind === 'image') {
        onInsert({ kind: 'image', url: src, alt: labelInput.trim() || file.name.replace(/\.[^.]+$/, '') });
      } else if (activeKind === 'audio') {
        onInsert({ kind: 'audio', src, title: labelInput.trim() || file.name, sizeLabel });
      } else if (activeKind === 'video') {
        onInsert({ kind: 'video', src, title: labelInput.trim() || file.name });
      } else if (activeKind === 'pdf' || activeKind === 'docx' || activeKind === 'excel' || activeKind === 'md') {
        onInsert({ kind: 'attachment', fileKind: activeKind, src, name: file.name, sizeLabel });
      }
      onClose();
    } catch {
      setErrorMsg('Não foi possível salvar o arquivo no navegador.');
    } finally {
      setSaving(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleSelectedFile(file);
  };

  const handleDropFile = (e: DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setDragHover(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleSelectedFile(file);
  };

  const handleUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    let normalized = urlInput.trim();
    if (!normalized) {
      setErrorMsg('Informe uma URL válida.');
      return;
    }
    if (activeKind === 'link' && !/^https?:\/\//i.test(normalized) && !/^mailto:/i.test(normalized)) {
      normalized = `https://${normalized}`;
    }

    if (activeKind === 'link') {
      if (!isSafeLinkUrl(normalized)) {
        setErrorMsg('URL inválida. Use https://, http:// ou mailto:.');
        return;
      }
      if (linkStyle === 'inline') {
        onInsert({ kind: 'linkInline', label: labelInput.trim() || normalized, url: normalized });
      } else {
        onInsert({
          kind: 'linkCard',
          url: normalized,
          title: labelInput.trim() || normalized,
          description: descInput.trim(),
        });
      }
      onClose();
      return;
    }

    if (!isSafeMediaUrl(normalized)) {
      setErrorMsg('Use uma URL começando com https:// ou http://.');
      return;
    }

    if (activeKind === 'image') {
      onInsert({ kind: 'image', url: normalized, alt: labelInput.trim() || 'Imagem' });
    } else if (activeKind === 'audio') {
      onInsert({ kind: 'audio', src: normalized, title: labelInput.trim() || 'Áudio', sizeLabel: '' });
    } else if (activeKind === 'video') {
      onInsert({ kind: 'video', src: normalized, title: labelInput.trim() });
    } else if (activeKind === 'pdf') {
      onInsert({
        kind: 'attachment',
        fileKind: 'pdf',
        src: normalized,
        name: labelInput.trim() || 'documento.pdf',
        sizeLabel: '',
      });
    }
    onClose();
  };

  const startRecording = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Gravação de áudio não suportada neste navegador.');
      return;
    }
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        stopRecorderCleanup();
        if (blob.size > 0) {
          const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'webm';
          const meta = await saveMediaFile(blob, `gravacao-${Date.now()}.${ext}`, ownerNoteId);
          onInsert({
            kind: 'audio',
            src: `media:${meta.id}`,
            title: labelInput.trim() || 'Nota de voz',
            sizeLabel: formatFileSize(meta.size),
          });
          onClose();
        }
      };

      recorder.start();
      setRecording(true);
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    } catch {
      setErrorMsg('Permissão de microfone negada ou indisponível.');
      stopRecorderCleanup();
    }
  };

  const stopAndSaveRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const supportsUrlTab =
    activeKind === 'image' || activeKind === 'audio' || activeKind === 'video' || activeKind === 'pdf';

  return (
    <div
      className="picker-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="picker-popover picker-popover--wide"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={MODAL_TITLES[activeKind]}
      >
        <div className="picker-header">
          <span className="modal-title-text">{MODAL_TITLES[activeKind]}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        {activeKind !== 'link' && (
          <div className="modal-tabs-bar">
            <button
              type="button"
              className={`picker-tab${tab === 'upload' ? ' picker-tab--active' : ''}`}
              onClick={() => {
                setTab('upload');
                setErrorMsg(null);
              }}
            >
              Arquivo
            </button>
            {supportsUrlTab && (
              <button
                type="button"
                className={`picker-tab${tab === 'url' ? ' picker-tab--active' : ''}`}
                onClick={() => {
                  setTab('url');
                  setErrorMsg(null);
                }}
              >
                URL / Link
              </button>
            )}
            {activeKind === 'audio' && (
              <button
                type="button"
                className={`picker-tab${tab === 'record' ? ' picker-tab--active' : ''}`}
                onClick={() => {
                  setTab('record');
                  setErrorMsg(null);
                }}
              >
                Gravar voz
              </button>
            )}
          </div>
        )}

        {activeKind === 'link' ? (
          <form className="picker-form" onSubmit={handleUrlSubmit}>
            <label className="picker-field">
              <span>Endereço (URL)</span>
              <input
                type="text"
                className="picker-text-input"
                placeholder="https://exemplo.com/artigo"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setErrorMsg(null);
                }}
                autoFocus
              />
            </label>
            <label className="picker-field">
              <span>Título / Rótulo</span>
              <input
                type="text"
                className="picker-text-input"
                placeholder="Nome exibido do link"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
              />
            </label>
            <div className="picker-field">
              <span>Formato</span>
              <SegmentedControl
                options={LINK_STYLE_OPTIONS}
                value={linkStyle}
                onChange={setLinkStyle}
                ariaLabel="Formato do link"
                role="group"
              />
            </div>
            {linkStyle === 'card' && (
              <label className="picker-field">
                <span>Descrição (opcional)</span>
                <input
                  type="text"
                  className="picker-text-input"
                  placeholder="Resumo curto do recurso"
                  value={descInput}
                  onChange={(e) => setDescInput(e.target.value)}
                />
              </label>
            )}
            {errorMsg && <p className="picker-error">{errorMsg}</p>}
            <div className="picker-form-actions">
              <button type="submit" className="primary-mono-btn">
                Inserir link
              </button>
            </div>
          </form>
        ) : tab === 'upload' ? (
          <div className="picker-upload">
            <button
              type="button"
              className={`picker-upload-drop${dragHover ? ' picker-upload-drop--hover' : ''}`}
              disabled={saving}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragHover(true);
              }}
              onDragLeave={() => setDragHover(false)}
              onDrop={handleDropFile}
            >
              <UploadIcon size={20} />
              <span>{saving ? 'Salvando no cofre local…' : 'Clique ou arraste o arquivo aqui'}</span>
              <small>Persistido localmente no navegador (IndexedDB)</small>
            </button>
            {errorMsg && <p className="picker-error">{errorMsg}</p>}
            <input
              ref={fileInputRef}
              type="file"
              accept={FILE_ACCEPTS[activeKind]}
              hidden
              onChange={handleFileChange}
            />
          </div>
        ) : tab === 'url' ? (
          <form className="picker-form" onSubmit={handleUrlSubmit}>
            <label className="picker-field">
              <span>
                {activeKind === 'video'
                  ? 'URL do vídeo (YouTube, Vimeo ou .mp4/.webm)'
                  : 'URL do arquivo'}
              </span>
              <input
                type="url"
                className="picker-text-input"
                placeholder={
                  activeKind === 'video' ? 'https://www.youtube.com/watch?v=...' : 'https://...'
                }
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setErrorMsg(null);
                }}
                autoFocus
              />
            </label>
            <label className="picker-field">
              <span>Título / Legenda (opcional)</span>
              <input
                type="text"
                className="picker-text-input"
                placeholder="Descrição curta"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
              />
            </label>
            {errorMsg && <p className="picker-error">{errorMsg}</p>}
            <div className="picker-form-actions">
              <button type="submit" className="primary-mono-btn">
                Inserir
              </button>
            </div>
          </form>
        ) : (
          <div className="picker-form">
            <label className="picker-field">
              <span>Título da gravação (opcional)</span>
              <input
                type="text"
                className="picker-text-input"
                placeholder="Nota de voz"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
              />
            </label>
            <div className="pore-recorder-box">
              {recording ? (
                <>
                  <span className="pore-recorder-time">
                    Gravando · {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:
                    {String(elapsedSec % 60).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    className="primary-mono-btn"
                    onClick={stopAndSaveRecording}
                  >
                    Parar e inserir
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="primary-mono-btn"
                  onClick={startRecording}
                >
                  <MicIcon size={14} />
                  <span>Iniciar gravação</span>
                </button>
              )}
            </div>
            {errorMsg && <p className="picker-error">{errorMsg}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
