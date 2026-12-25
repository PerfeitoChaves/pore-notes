import '../styles/lazy-modals.css';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLatestValue, usePresence } from '../hooks/usePresence';
import { formatFileSize } from '../lib/mediaStore';
import {
  decryptProjectFile,
  type ParsedProjectArchive,
  type ProjectExportPreview,
} from '../lib/projectArchive';
import type { WorkspaceFolder } from '../types/note';
import { CloseIcon, DownloadIcon, FolderIcon, LockIcon, UploadIcon } from './Icons';

export type ProjectTransferModalState =
  | {
      kind: 'decrypt';
      buffer: ArrayBuffer;
      filename: string;
      targetParentFolderId?: string | null;
    }
  | {
      kind: 'preview';
      parsed: ParsedProjectArchive;
      filename?: string;
      targetParentFolderId?: string | null;
    }
  | {
      kind: 'export';
      rootFolderId: string;
      summary: ProjectExportPreview;
    }
  | null;

interface ProjectTransferModalProps {
  state: ProjectTransferModalState;
  folders: WorkspaceFolder[];
  onDecrypted: (parsed: ParsedProjectArchive, targetParentFolderId?: string | null, filename?: string) => void;
  onConfirmImport: (parsed: ParsedProjectArchive, targetParentFolderId?: string | null) => Promise<void>;
  onConfirmExport: (options: {
    rootFolderId: string;
    includeMedia: boolean;
    password?: string;
  }) => Promise<void>;
  onClose: () => void;
}

function buildFolderOptions(folders: WorkspaceFolder[]): Array<{ id: string; label: string }> {
  const active = folders.filter((f) => !f.archived);
  const byParent = new Map<string | null, WorkspaceFolder[]>();
  for (const f of active) {
    const key = f.parentId ?? null;
    const list = byParent.get(key) ?? [];
    list.push(f);
    byParent.set(key, list);
  }
  const out: Array<{ id: string; label: string }> = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    const children = (byParent.get(parentId) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }),
    );
    for (const f of children) {
      if (visited.has(f.id)) continue;
      visited.add(f.id);
      const prefix = depth > 0 ? `${'  '.repeat(depth)}↳ ` : '';
      out.push({ id: f.id, label: `${prefix}${f.name}` });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function ProjectTransferModal({
  state,
  folders,
  onDecrypted,
  onConfirmImport,
  onConfirmExport,
  onClose,
}: ProjectTransferModalProps) {
  const { mounted, stage } = usePresence(Boolean(state), 210);
  const activeState = useLatestValue(state);
  const dialogRef = useRef<HTMLDivElement>(null);

  const [selectedParentId, setSelectedParentId] = useState<string>('');
  const [includeMedia, setIncludeMedia] = useState(true);
  const [encryptEnabled, setEncryptEnabled] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [decryptPassword, setDecryptPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusTrap(dialogRef, Boolean(state));
  useBackLayer(Boolean(state) && !busy, onClose);

  useEffect(() => {
    if (!state) return;
    setBusy(false);
    setError(null);
    setDecryptPassword('');
    setPassword('');
    setConfirmPassword('');
    setEncryptEnabled(false);
    setIncludeMedia(true);
    if (state.kind === 'preview') {
      setSelectedParentId(state.targetParentFolderId ?? '');
    }
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose, state]);

  const folderOptions = useMemo(() => buildFolderOptions(folders), [folders]);

  if (!mounted || !activeState) return null;

  const handleDecryptSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (activeState.kind !== 'decrypt') return;
    setError(null);
    if (!decryptPassword) {
      setError('Informe a senha do projeto.');
      return;
    }
    setBusy(true);
    try {
      const parsed = await decryptProjectFile(activeState.buffer, decryptPassword);
      if (!parsed) {
        setError('Senha incorreta ou arquivo de projeto corrompido.');
        return;
      }
      onDecrypted(parsed, activeState.targetParentFolderId, activeState.filename);
    } finally {
      setBusy(false);
    }
  };

  const handleImportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (activeState.kind !== 'preview') return;
    setError(null);
    setBusy(true);
    try {
      const targetParent =
        selectedParentId === '__root__'
          ? null
          : selectedParentId
            ? selectedParentId
            : undefined;
      await onConfirmImport(activeState.parsed, targetParent);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível importar o projeto.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (activeState.kind !== 'export') return;
    setError(null);
    const trimmed = encryptEnabled ? password.trim() : '';
    if (encryptEnabled) {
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
      await onConfirmExport({
        rootFolderId: activeState.rootFolderId,
        includeMedia,
        password: trimmed || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível exportar o projeto.');
    } finally {
      setBusy(false);
    }
  };

  const renderPreview = () => {
    if (activeState.kind !== 'preview') return null;
    const { parsed, filename } = activeState;
    const rootFolder = parsed.folders.find((f) => f.id === parsed.rootFolderId) ?? parsed.folders[0];
    const totalMediaBytes = parsed.mediaRecords.reduce(
      (sum, rec) => sum + Math.max(0, rec.size || rec.blob?.size || rec.encrypted?.ciphertext.byteLength || 0),
      0,
    );
    const defaultTargetLabel = parsed.area?.name
      ? `Área padrão (${parsed.area.name})`
      : 'Raiz do espaço de trabalho';

    return (
      <form onSubmit={handleImportSubmit} className="project-transfer-form">
        <div className="backup-modal-header">
          <div className="project-transfer-title-row">
            <UploadIcon size={16} />
            <h2>Importar projeto</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar"
            disabled={busy}
            onClick={onClose}
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="project-transfer-card">
          <div className="project-transfer-name">
            <FolderIcon size={16} />
            <strong>{rootFolder?.name || 'Projeto'}</strong>
          </div>
          {filename && <span className="project-transfer-filename">{filename}</span>}
          <div className="project-transfer-stats">
            <span>{parsed.notes.length} {parsed.notes.length === 1 ? 'página' : 'páginas'}</span>
            <span>{parsed.folders.length} {parsed.folders.length === 1 ? 'pasta' : 'pastas'}</span>
            {parsed.categories.length > 0 && (
              <span>{parsed.categories.length} {parsed.categories.length === 1 ? 'categoria' : 'categorias'}</span>
            )}
            {parsed.mediaRecords.length > 0 && (
              <span>
                {parsed.mediaRecords.length} {parsed.mediaRecords.length === 1 ? 'mídia' : 'mídias'}
                {totalMediaBytes > 0 ? ` (${formatFileSize(totalMediaBytes)})` : ''}
              </span>
            )}
          </div>
        </div>

        <label className="project-transfer-field">
          <span>Pasta de destino</span>
          <select
            value={selectedParentId}
            disabled={busy}
            onChange={(e) => setSelectedParentId(e.target.value)}
          >
            <option value="">{defaultTargetLabel}</option>
            {parsed.area?.name && (
              <option value="__root__">Raiz do espaço de trabalho (sem área)</option>
            )}
            {folderOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <p className="project-transfer-hint">
          Suas notas e pastas atuais não serão sobrescritas. Se já existir um projeto com o mesmo nome, ele será numerado automaticamente.
        </p>

        {error && <p className="backup-modal-error" role="alert">{error}</p>}

        <div className="backup-modal-actions">
          <button type="button" className="library-ghost-btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="primary-mono-btn" disabled={busy}>
            {busy ? 'Importando…' : 'Importar projeto'}
          </button>
        </div>
      </form>
    );
  };

  const renderDecrypt = () => {
    if (activeState.kind !== 'decrypt') return null;
    return (
      <form onSubmit={handleDecryptSubmit} className="project-transfer-form">
        <div className="backup-modal-header">
          <div className="project-transfer-title-row">
            <LockIcon size={16} />
            <h2>Projeto protegido por senha</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar"
            disabled={busy}
            onClick={onClose}
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <p className="project-transfer-hint">
          O arquivo <strong>{activeState.filename}</strong> está criptografado com AES-256-GCM. Digite a senha para abrir a prévia.
        </p>

        <label className="project-transfer-field">
          <span>Senha</span>
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            value={decryptPassword}
            disabled={busy}
            placeholder="Digite a senha do projeto"
            onChange={(e) => setDecryptPassword(e.target.value)}
          />
        </label>

        {error && <p className="backup-modal-error" role="alert">{error}</p>}

        <div className="backup-modal-actions">
          <button type="button" className="library-ghost-btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="primary-mono-btn" disabled={busy || !decryptPassword}>
            {busy ? 'Descriptografando…' : 'Desbloquear'}
          </button>
        </div>
      </form>
    );
  };

  const renderExport = () => {
    if (activeState.kind !== 'export') return null;
    const { summary } = activeState;
    const willBeZip = includeMedia && summary.mediaCount > 0;
    const formatHint = encryptEnabled
      ? 'Arquivo .pore-project.pore criptografado (AES-256-GCM + SHA-256).'
      : willBeZip
        ? 'Pacote .pore-project.zip com páginas, mídias e verificação SHA-256.'
        : 'Arquivo leve .pore-project.json somente com texto e estrutura.';

    return (
      <form onSubmit={handleExportSubmit} className="project-transfer-form">
        <div className="backup-modal-header">
          <div className="project-transfer-title-row">
            <DownloadIcon size={16} />
            <h2>Exportar projeto</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar"
            disabled={busy}
            onClick={onClose}
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="project-transfer-card">
          <div className="project-transfer-name">
            <FolderIcon size={16} />
            <strong>{summary.rootFolderName}</strong>
          </div>
          <div className="project-transfer-stats">
            <span>{summary.noteCount} {summary.noteCount === 1 ? 'página' : 'páginas'}</span>
            <span>{summary.folderCount} {summary.folderCount === 1 ? 'pasta' : 'pastas'}</span>
            {summary.categoryCount > 0 && (
              <span>{summary.categoryCount} {summary.categoryCount === 1 ? 'categoria' : 'categorias'}</span>
            )}
            {summary.mediaCount > 0 && (
              <span>
                {summary.mediaCount} {summary.mediaCount === 1 ? 'mídia' : 'mídias'}
                {summary.totalMediaBytes > 0 ? ` (${formatFileSize(summary.totalMediaBytes)})` : ''}
              </span>
            )}
          </div>
        </div>

        {summary.mediaCount > 0 && (
          <label className="project-transfer-check">
            <input
              type="checkbox"
              checked={includeMedia}
              disabled={busy}
              onChange={(e) => setIncludeMedia(e.target.checked)}
            />
            <span>
              Incluir mídias (imagens, PDFs, áudios — {formatFileSize(summary.totalMediaBytes)})
            </span>
          </label>
        )}

        <label className="project-transfer-check">
          <input
            type="checkbox"
            checked={encryptEnabled}
            disabled={busy}
            onChange={(e) => setEncryptEnabled(e.target.checked)}
          />
          <span>Proteger arquivo com senha (criptografia AES-256)</span>
        </label>

        {encryptEnabled && (
          <div className="project-transfer-passwords">
            <label className="project-transfer-field">
              <span>Senha (mínimo 6 caracteres)</span>
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                disabled={busy}
                placeholder="Nova senha"
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label className="project-transfer-field">
              <span>Confirmar senha</span>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                disabled={busy}
                placeholder="Repita a senha"
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </label>
          </div>
        )}

        <p className="project-transfer-hint">{formatHint}</p>

        {error && <p className="backup-modal-error" role="alert">{error}</p>}

        <div className="backup-modal-actions">
          <button type="button" className="library-ghost-btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="primary-mono-btn" disabled={busy}>
            {busy ? 'Exportando…' : 'Exportar projeto'}
          </button>
        </div>
      </form>
    );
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
        className="backup-confirm-modal backup-modal project-transfer-modal"
        data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label={
          activeState.kind === 'export'
            ? 'Exportar projeto'
            : activeState.kind === 'decrypt'
              ? 'Desbloquear projeto'
              : 'Importar projeto'
        }
        onClick={(e) => e.stopPropagation()}
      >
        {activeState.kind === 'preview' && renderPreview()}
        {activeState.kind === 'decrypt' && renderDecrypt()}
        {activeState.kind === 'export' && renderExport()}
      </div>
    </div>
  );
}
