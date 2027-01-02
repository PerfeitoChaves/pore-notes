import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLatestValue, usePresence } from '../hooks/usePresence';
import { decryptEncryptedBackup, type RestorableBackup } from '../lib/backupArchive';
import { CloseIcon } from './Icons';

export type BackupModalState =
  | { kind: 'export' }
  | { kind: 'decrypt'; buffer: ArrayBuffer; filename: string }
  | { kind: 'confirm'; parsed: RestorableBackup }
  | null;

interface BackupModalProps {
  state: BackupModalState;
  noteCount: number;
  folderCount: number;
  /** Whether what is here now is copied before the restore. */
  keepsCurrent: boolean;
  /** Whether other devices take what changes here. */
  synced: boolean;
  onConfirmDownload: () => void;
  onExport: (options: { includeMedia: boolean; password?: string }) => Promise<void>;
  onDecrypted: (parsed: RestorableBackup) => void;
  onConfirmRestore: (parsed: RestorableBackup) => Promise<void>;
  onClose: () => void;
}

export function BackupModal({
  state,
  noteCount,
  folderCount,
  keepsCurrent,
  synced,
  onExport,
  onConfirmDownload,
  onDecrypted,
  onConfirmRestore,
  onClose,
}: BackupModalProps) {
  const { mounted, stage } = usePresence(Boolean(state), 210);
  const activeState = useLatestValue(state);
  const [includeMedia, setIncludeMedia] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [decryptPassword, setDecryptPassword] = useState('');
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, Boolean(state));

  useEffect(() => {
    if (state) {
      setDownloadStarted(false);
      setIncludeMedia(true);
      setPassword('');
      setConfirmPassword('');
      setDecryptPassword('');
      setBusy(false);
      setError(null);
    }
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [state, onClose, busy]);

  if (!mounted || !activeState) return null;

  const handleExportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = password.trim();
    if (trimmed) {
      if (trimmed.length < 6) {
        setError('Use uma senha com pelo menos 6 caracteres.');
        return;
      }
      if (trimmed !== confirmPassword.trim()) {
        setError('As duas senhas não conferem.');
        return;
      }
    }
    setBusy(true);
    try {
      await onExport({ includeMedia, password: trimmed || undefined });
      setDownloadStarted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao exportar o backup.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecryptSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (activeState.kind !== 'decrypt') return;
    setError(null);
    if (!decryptPassword) {
      setError('Informe a senha do arquivo.');
      return;
    }
    setBusy(true);
    const parsed = await decryptEncryptedBackup(activeState.buffer, decryptPassword);
    setBusy(false);
    if (!parsed) {
      setError('Senha incorreta ou arquivo de backup corrompido.');
      return;
    }
    onDecrypted(parsed);
  };

  const handleRestoreClick = async () => {
    if (activeState.kind !== 'confirm') return;
    setBusy(true);
    try {
      await onConfirmRestore(activeState.parsed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível restaurar o backup.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="palette-overlay"
      data-motion={stage}
      role="presentation"
      onClick={busy ? undefined : onClose}
    >
      <div
        ref={dialogRef}
        className="backup-confirm-modal backup-modal"
        data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label={
          activeState.kind === 'export'
            ? 'Exportar backup do espaço'
            : activeState.kind === 'decrypt'
              ? 'Desbloquear backup criptografado'
              : 'Restaurar backup'
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="picker-header">
          <h2 className="backup-confirm-title">
            {activeState.kind === 'export'
              ? 'Exportar backup do espaço'
              : activeState.kind === 'decrypt'
                ? 'Backup criptografado (.pore)'
                : 'Restaurar backup do espaço?'}
          </h2>
          <button type="button" className="icon-btn" disabled={busy} onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="backup-modal-body">
          {activeState.kind === 'export' && downloadStarted && (
            <>
              <p className="backup-confirm-desc" role="status">
                Download solicitado. Verifique se o arquivo foi salvo antes de confirmar.
                Se você cancelar o download, o lembrete de backup continuará ativo.
              </p>
              <div className="backup-confirm-actions">
                <button type="button" className="spec-chip" onClick={() => setDownloadStarted(false)}>
                  Tentar novamente
                </button>
                <button type="button" className="primary-mono-btn" onClick={() => {
                  onConfirmDownload();
                  onClose();
                }}>Arquivo salvo</button>
              </div>
            </>
          )}
          {activeState.kind === 'export' && !downloadStarted && (
            <form className="picker-form" onSubmit={handleExportSubmit}>
              <p className="backup-confirm-desc">
                Espaço atual: <strong>{noteCount}</strong>{' '}
                {noteCount === 1 ? 'página' : 'páginas'} e <strong>{folderCount}</strong>{' '}
                {folderCount === 1 ? 'pasta' : 'pastas'}. Páginas com PIN permanecem criptografadas.
              </p>

              <label className="pin-checkbox-row">
                <input
                  type="checkbox"
                  className="task-checkbox"
                  checked={includeMedia}
                  onChange={(e) => setIncludeMedia(e.target.checked)}
                />
                <span>Incluir imagens, áudios, vídeos e PDFs locais (.zip)</span>
              </label>

              <label className="picker-field">
                <span>Senha para criptografar arquivo inteiro (opcional · .pore)</span>
                <input
                  type="password"
                  className="picker-text-input"
                  placeholder="Deixe vazio para exportar sem senha"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                />
              </label>

              {password.trim().length > 0 && (
                <label className="picker-field">
                  <span>Confirmar senha do backup</span>
                  <input
                    type="password"
                    className="picker-text-input"
                    placeholder="Repita a senha"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setError(null);
                    }}
                  />
                </label>
              )}

              {error && <p className="pin-error-msg" role="alert">{error}</p>}

              <div className="backup-confirm-actions">
                <button type="button" className="spec-chip" onClick={onClose} disabled={busy}>
                  Cancelar
                </button>
                <button type="submit" className="primary-mono-btn" disabled={busy}>
                  {busy
                    ? 'Gerando…'
                    : password.trim()
                      ? 'Exportar (.pore)'
                      : includeMedia
                        ? 'Exportar (.zip)'
                        : 'Exportar (.json)'}
                </button>
              </div>
            </form>
          )}

          {activeState.kind === 'decrypt' && (
            <form className="picker-form" onSubmit={handleDecryptSubmit}>
              <p className="backup-confirm-desc">
                O arquivo <strong>{activeState.filename}</strong> está protegido com criptografia AES-256.
              </p>

              <label className="picker-field">
                <span>Senha do backup</span>
                <input
                  type="password"
                  className="picker-text-input"
                  placeholder="Digite a senha…"
                  value={decryptPassword}
                  onChange={(e) => {
                    setDecryptPassword(e.target.value);
                    setError(null);
                  }}
                  autoFocus
                />
              </label>

              {error && <p className="pin-error-msg" role="alert">{error}</p>}

              <div className="backup-confirm-actions">
                <button type="button" className="spec-chip" onClick={onClose} disabled={busy}>
                  Cancelar
                </button>
                <button type="submit" className="primary-mono-btn" disabled={busy}>
                  {busy ? 'Desbloqueando…' : 'Abrir backup'}
                </button>
              </div>
            </form>
          )}

          {activeState.kind === 'confirm' && (
            <>
              <p className="backup-confirm-desc">
                Isso substituirá o espaço atual por{' '}
                <strong>{activeState.parsed.notes.length}</strong>{' '}
                {activeState.parsed.notes.length === 1 ? 'página' : 'páginas'},{' '}
                <strong>{activeState.parsed.structure.folders.length}</strong>{' '}
                {activeState.parsed.structure.folders.length === 1 ? 'pasta' : 'pastas'} e{' '}
                <strong>{activeState.parsed.mediaRecords.length}</strong>{' '}
                {activeState.parsed.mediaRecords.length === 1 ? 'mídia local' : 'mídias locais'}.
                {keepsCurrent
                  ? 'O que está aqui agora é guardado antes, em Cópia automática: dá para voltar.'
                  : 'Faça um backup antes se desejar preservar o estado atual.'}
                {synced && ' Os outros aparelhos da sua conta ficam iguais a este.'}
              </p>

              {error && <p className="pin-error-msg" role="alert">{error}</p>}

              <div className="backup-confirm-actions">
                <button type="button" className="spec-chip" onClick={onClose} disabled={busy}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="primary-mono-btn"
                  onClick={() => void handleRestoreClick()}
                  disabled={busy}
                >
                  {busy ? 'Restaurando…' : 'Restaurar backup'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
