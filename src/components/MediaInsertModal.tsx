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
import { ensureNativeAudioPermission } from '../lib/poreNative';
import type { AttachmentKind } from '../types/note';
import {
  CheckIcon,
  CloseIcon,
  MicIcon,
  PauseIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';
import { SegmentedControl } from './SegmentedControl';

export type MediaModalKind =
  | 'image'
  | 'audio'
  | 'voice'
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
  voice: 'Gravar nota de voz',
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
  voice: 'audio/*,.mp3,.wav,.ogg,.m4a',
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

const WAVE_BAR_COUNT = 28;
const IDLE_WAVE = Array.from({ length: WAVE_BAR_COUNT }, (_, i) =>
  0.14 + Math.sin(i * 0.55) * 0.05,
);

function buildDefaultVoiceTitle(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `Nota de voz · ${hh}:${mm}`;
}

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

  // Audio recorder & WebAudio waveform state
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [waveBars, setWaveBars] = useState<number[]>(IDLE_WAVE);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardOnStopRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const stopRecorderCleanup = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setRecording(false);
    setPaused(false);
    setWaveBars(IDLE_WAVE);
  };

  useEffect(() => {
    if (kind) {
      setTab(
        kind === 'voice'
          ? 'record'
          : kind === 'link' || kind === 'video'
            ? 'url'
            : 'upload',
      );
      setUrlInput('');
      setLabelInput(kind === 'voice' ? buildDefaultVoiceTitle() : '');
      setDescInput('');
      setLinkStyle('card');
      setErrorMsg(null);
      setSaving(false);
      setElapsedSec(0);
    } else {
      discardOnStopRef.current = true;
      stopRecorderCleanup();
    }
    return () => {
      discardOnStopRef.current = true;
      stopRecorderCleanup();
    };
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

  const isAudioFamily = activeKind === 'audio' || activeKind === 'voice';

  const handleSelectedFile = async (file: File) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const meta = await saveMediaFile(file, undefined, ownerNoteId);
      const src = `media:${meta.id}`;
      const sizeLabel = formatFileSize(meta.size);

      if (activeKind === 'image') {
        onInsert({ kind: 'image', url: src, alt: labelInput.trim() || file.name.replace(/\.[^.]+$/, '') });
      } else if (isAudioFamily) {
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
    } else if (isAudioFamily) {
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

  const attachWaveformAnalyser = (stream: MediaStream) => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      const freq = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!recorderRef.current || recorderRef.current.state === 'inactive') return;
        if (recorderRef.current.state === 'paused') {
          rafRef.current = window.requestAnimationFrame(tick);
          return;
        }
        analyser.getByteFrequencyData(freq);
        const nextBars: number[] = [];
        const step = Math.max(1, Math.floor(freq.length / WAVE_BAR_COUNT));
        for (let i = 0; i < WAVE_BAR_COUNT; i += 1) {
          const val = freq[Math.min(freq.length - 1, i * step)] / 255;
          nextBars.push(Math.max(0.12, Math.min(1, val * 1.15)));
        }
        setWaveBars(nextBars);
        rafRef.current = window.requestAnimationFrame(tick);
      };
      rafRef.current = window.requestAnimationFrame(tick);
    } catch {
      // Optional visual enhancement
    }
  };

  const startRecording = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Gravação de áudio não suportada neste ambiente.');
      return;
    }
    setErrorMsg(null);
    const allowed = await ensureNativeAudioPermission();
    if (!allowed) {
      setErrorMsg('Permissão de microfone negada no dispositivo.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      discardOnStopRef.current = false;

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const shouldDiscard = discardOnStopRef.current;
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        stopRecorderCleanup();
        if (!shouldDiscard && blob.size > 0) {
          const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'webm';
          const meta = await saveMediaFile(blob, `gravacao-${Date.now()}.${ext}`, ownerNoteId);
          onInsert({
            kind: 'audio',
            src: `media:${meta.id}`,
            title: labelInput.trim() || buildDefaultVoiceTitle(),
            sizeLabel: formatFileSize(meta.size),
          });
          onClose();
        }
      };

      recorder.start(250);
      attachWaveformAnalyser(stream);
      setRecording(true);
      setPaused(false);
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => {
        if (recorderRef.current?.state === 'recording') {
          setElapsedSec((s) => s + 1);
        }
      }, 1000);
    } catch {
      setErrorMsg('Permissão de microfone negada ou indisponível.');
      stopRecorderCleanup();
    }
  };

  const togglePauseRecording = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording' && typeof rec.pause === 'function') {
      rec.pause();
      setPaused(true);
    } else if (rec.state === 'paused' && typeof rec.resume === 'function') {
      rec.resume();
      setPaused(false);
    }
  };

  const discardRecording = () => {
    discardOnStopRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopRecorderCleanup();
    }
    setElapsedSec(0);
  };

  const stopAndSaveRecording = () => {
    discardOnStopRef.current = false;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const supportsUrlTab =
    activeKind === 'image' || isAudioFamily || activeKind === 'video' || activeKind === 'pdf';

  const formattedClock = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(
    elapsedSec % 60,
  ).padStart(2, '0')}`;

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
            {isAudioFamily && (
              <button
                type="button"
                className={`picker-tab${tab === 'record' ? ' picker-tab--active' : ''}`}
                onClick={() => {
                  setTab('record');
                  if (!labelInput.trim()) setLabelInput(buildDefaultVoiceTitle());
                  setErrorMsg(null);
                }}
              >
                Gravar voz
              </button>
            )}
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
              <small>Persistido localmente no cofre de mídia (IndexedDB / Drive)</small>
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
              <span>Título da nota de voz</span>
              <input
                type="text"
                className="picker-text-input"
                placeholder="Nota de voz"
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
              />
            </label>

            <div
              className={`pore-recorder-studio${recording ? ' is-recording' : ''}${
                paused ? ' is-paused' : ''
              }`}
            >
              <div className="pore-recorder-status-row">
                <span className="pore-recorder-badge">
                  <span className="pore-recorder-dot" aria-hidden="true" />
                  <span>
                    {!recording ? 'Pronto para gravar' : paused ? 'Pausado' : 'Gravando ao vivo'}
                  </span>
                </span>
                <span className="pore-recorder-clock">{formattedClock}</span>
              </div>

              <div className="pore-recorder-waveform" aria-hidden="true">
                {waveBars.map((level, i) => (
                  <span
                    key={i}
                    className="pore-recorder-bar"
                    style={{ height: `${Math.round(level * 100)}%` }}
                  />
                ))}
              </div>

              <div className="pore-recorder-controls">
                {!recording ? (
                  <button
                    type="button"
                    className="primary-mono-btn pore-recorder-start-btn"
                    onClick={startRecording}
                  >
                    <MicIcon size={16} />
                    <span>Iniciar gravação</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      onClick={discardRecording}
                      title="Descartar gravação"
                    >
                      <TrashIcon size={14} />
                      <span>Descartar</span>
                    </button>
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      onClick={togglePauseRecording}
                    >
                      {paused ? <MicIcon size={14} /> : <PauseIcon size={14} />}
                      <span>{paused ? 'Retomar' : 'Pausar'}</span>
                    </button>
                    <button
                      type="button"
                      className="primary-mono-btn"
                      onClick={stopAndSaveRecording}
                    >
                      <CheckIcon size={14} />
                      <span>Inserir áudio</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {errorMsg && <p className="picker-error">{errorMsg}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
