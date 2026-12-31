import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import {
  disconnectMirrorDirectory,
  getSavedMirrorDirectory,
  isAndroidAppRuntime,
  isDesktopAppRuntime,
  isFileSystemAccessSupported,
  pickMirrorDirectory,
  requestMirrorPermission,
} from '../lib/desktopSync';
import {
  getNativeVaultInfo,
  openNativeVaultFolder,
  refreshNativeVaultInfo,
  type NativeVaultInfo,
} from '../lib/persistence';
import { formatRelativeTime } from '../lib/storage';
import { CheckIcon, CloseIcon, CloudIcon, FolderIcon } from './Icons';
import { DriveSyncPanel } from './DriveSyncPanel';
import { AccountPanel } from './AccountPanel';
import { SupabaseSyncPanel } from './SupabaseSyncPanel';
import { accountsOpen, arrivalTold, getArrival, type Newcomer } from '../lib/account';
import type { DriveStatus } from '../hooks/useDriveSync';
import type { SupabaseStatus } from '../hooks/useSupabaseSync';

interface DesktopSyncModalProps {
  open: boolean;
  lastSyncedAt: number | null;
  lastSyncCount: number | null;
  onSyncNow: () => Promise<{ ok: boolean; writtenCount: number; error?: string }>;
  onFolderChanged: () => void;
  onClose: () => void;
  driveStatus: DriveStatus;
  pendingConflictsCount?: number;
  onDriveSyncNow: (opts: { interactive?: boolean; forceFull?: boolean }) => Promise<boolean>;
  onDriveChanged: () => void;
  supabaseStatus: SupabaseStatus;
  onSupabaseSyncNow: () => Promise<boolean>;
  onSupabaseChanged: () => void;
  onOpenConflictResolver?: () => void;
  /** Takes every page and file from this device. The sync has to be off. */
  onEmptyWorkspace: () => Promise<void>;
  onExportBackup: () => void;
}

export function DesktopSyncModal({
  open,
  lastSyncedAt,
  lastSyncCount,
  onSyncNow,
  onFolderChanged,
  onClose,
  driveStatus,
  pendingConflictsCount = 0,
  onDriveSyncNow,
  onDriveChanged,
  supabaseStatus,
  onSupabaseSyncNow,
  onSupabaseChanged,
  onOpenConflictResolver,
  onEmptyWorkspace,
  onExportBackup,
}: DesktopSyncModalProps) {
  const { mounted, stage } = usePresence(open, 210);
  const [folderName, setFolderName] = useState<string | null>(null);
  const [permission, setPermission] = useState<'granted' | 'prompt' | 'denied'>('prompt');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [vaultInfo, setVaultInfo] = useState<NativeVaultInfo>(() => getNativeVaultInfo());
  const [accounts, setAccounts] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [newcomer, setNewcomer] = useState<Newcomer | null>(() => getArrival()?.newcomer ?? null);
  const [arrivalError, setArrivalError] = useState<Error | null>(() => getArrival()?.error ?? null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  const fsSupported = isFileSystemAccessSupported();
  const isAndroidRuntime = isAndroidAppRuntime();
  const isDesktopRuntime = isDesktopAppRuntime();

  const refreshFolder = useCallback(async () => {
    const [info, native] = await Promise.all([
      getSavedMirrorDirectory(),
      refreshNativeVaultInfo(),
    ]);
    setFolderName(info.name);
    setPermission(info.permission);
    setVaultInfo(native);
  }, []);

  useEffect(() => {
    if (open) {
      setStatusMsg(null);
      void refreshFolder();
      void accountsOpen().then(setAccounts);
      arrivalTold();
    } else {
      setArrivalError(null);
      setAdvanced(false);
    }
  }, [open, refreshFolder]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!mounted) return null;

  const handlePick = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const picked = await pickMirrorDirectory();
      if (picked) {
        await refreshFolder();
        onFolderChanged();
        const res = await onSyncNow();
        if (res.ok) {
          setStatusMsg(`Espelho ativo em "${picked.name}" (${res.writtenCount} arquivos).`);
        } else if (res.error) {
          setStatusMsg(res.error);
        }
      }
    } catch {
      setStatusMsg('Seleção cancelada ou sem permissão.');
    } finally {
      setBusy(false);
    }
  };

  const handleGrantAndSync = async () => {
    setBusy(true);
    setStatusMsg(null);
    const ok = await requestMirrorPermission();
    await refreshFolder();
    if (ok) {
      onFolderChanged();
      const res = await onSyncNow();
      setStatusMsg(
        res.ok
          ? `Sincronizado (${res.writtenCount} arquivos).`
          : res.error ?? 'Erro ao sincronizar.',
      );
    } else {
      setStatusMsg('Permissão recusada pelo sistema.');
    }
    setBusy(false);
  };

  const handleDisconnect = async () => {
    setBusy(true);
    await disconnectMirrorDirectory();
    await refreshFolder();
    onFolderChanged();
    setStatusMsg('Pasta desconectada.');
    setBusy(false);
  };

  const supabaseActive = supabaseStatus.phase !== 'off';
  const signedIn = supabaseActive && supabaseStatus.phase !== 'needs-auth';
  // With an account, it comes along. Without one, whoever only wants the Drive finds it under the rest.
  const showsDrive = !newcomer && (supabaseActive || driveStatus.phase !== 'off' || !accounts);
  const resolveConflicts = onOpenConflictResolver
    ? () => {
        onClose();
        onOpenConflictResolver();
      }
    : undefined;
  const drivePanel = !newcomer && (
    <DriveSyncPanel
      status={driveStatus}
      mediaOnly={supabaseActive}
      pendingConflictsCount={supabaseActive ? 0 : pendingConflictsCount}
      onSyncNow={onDriveSyncNow}
      onChanged={onDriveChanged}
      onOpenConflictResolver={resolveConflicts}
    />
  );

  return (
    <div
      className="palette-overlay"
      data-motion={stage}
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="backup-confirm-modal backup-modal"
        data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label="Sincronização"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="picker-header">
          <h2 className="backup-confirm-title desktop-modal-title">
            <CloudIcon size={16} />
            <span>Sincronização</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="backup-modal-body">
          <AccountPanel
            status={supabaseStatus}
            driveStatus={driveStatus}
            open={accounts}
            newcomer={newcomer}
            onNewcomer={setNewcomer}
            arrivalError={arrivalError}
            pendingConflictsCount={pendingConflictsCount}
            onOpenConflictResolver={resolveConflicts}
            onSyncNow={onSupabaseSyncNow}
            onDriveSyncNow={onDriveSyncNow}
            onChanged={onSupabaseChanged}
            onDriveChanged={onDriveChanged}
            onEmptyWorkspace={onEmptyWorkspace}
            onExportBackup={() => {
              onClose();
              onExportBackup();
            }}
          />

          {showsDrive && drivePanel}

          {(!showsDrive || !signedIn) && !newcomer && (
            // Drawn only once open, or a password manager would fill in a form that nobody sees.
            <details
              className="account-advanced"
              open={advanced}
              onToggle={(e) => setAdvanced(e.currentTarget.open)}
            >
              <summary>Avançado</summary>
              {advanced && !showsDrive && drivePanel}
              {advanced && !signedIn && (
                <SupabaseSyncPanel
                  status={supabaseStatus}
                  onSyncNow={onSupabaseSyncNow}
                  onChanged={onSupabaseChanged}
                  onNewcomer={setNewcomer}
                />
              )}
            </details>
          )}

          {!isAndroidRuntime && !isDesktopRuntime && !supabaseActive && driveStatus.phase === 'off' && (
            <div className="desktop-sync-card">
              <p className="desktop-sync-hint">
                O pore. está aberto no navegador, e as notas ficam guardadas nele. Para ter uma cópia fora daqui, entre
                com o Google, espelhe numa pasta do computador ou exporte um backup.
              </p>
            </div>
          )}

          {vaultInfo.active && (
            <div className="desktop-sync-card">
              <div className="desktop-sync-row">
                <span className="desktop-sync-label">Cópia das notas neste PC (automática)</span>
                <span className="desktop-runtime-badge">
                  <CheckIcon size={12} />
                  <span>Gravando no PC</span>
                </span>
              </div>
              {vaultInfo.vaultDir && (
                <div className="desktop-folder-pill">
                  <FolderIcon size={14} />
                  <strong>{vaultInfo.vaultDir}</strong>
                  <span>
                    · {vaultInfo.snapshotCount}{' '}
                    {vaultInfo.snapshotCount === 1 ? 'snapshot diário' : 'snapshots diários'}
                  </span>
                </div>
              )}
              <p className="desktop-sync-hint">
                Suas notas e a estrutura são gravadas direto no disco deste computador, com cópias
                diárias de segurança em <code>snapshots/</code>.
              </p>
              <div className="backup-confirm-actions">
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => void openNativeVaultFolder()}
                >
                  <FolderIcon size={14} />
                  <span>Abrir pasta das notas</span>
                </button>
              </div>
            </div>
          )}

          {/* Android's WebView has no folder picker, so the PC mirror only exists off the phone. */}
          {!isAndroidRuntime && (
          <div className="desktop-sync-card">
            <div className="desktop-sync-row">
              <span className="desktop-sync-label">Espelhamento automático em pasta do PC</span>
              {folderName && permission === 'granted' && (
                <span className="desktop-runtime-badge">
                  <CheckIcon size={12} />
                  <span>Ativo</span>
                </span>
              )}
            </div>

            {!fsSupported ? (
              <p className="desktop-sync-hint">
                Este navegador não permite gravar numa pasta do computador. Abra o pore. no Chrome,
                Chromium ou Edge para espelhar suas notas como arquivos <code>.md</code> em tempo real.
              </p>
            ) : folderName ? (
              <>
                <div className="desktop-folder-pill">
                  <FolderIcon size={14} />
                  <strong>{folderName}</strong>
                  {lastSyncedAt && (
                    <span>
                      · {formatRelativeTime(lastSyncedAt)}
                      {lastSyncCount !== null ? ` (${lastSyncCount} arq.)` : ''}
                    </span>
                  )}
                </div>
                <p className="desktop-sync-hint">
                  Grava <code>pore-workspace.json</code> e arquivos <code>.md</code> na subpasta{' '}
                  <code>notas/</code>. Arquivos anteriores ou editados fora do pore. são preservados e podem conter texto anterior ao PIN. Em caso de conflito, procure a cópia numerada.
                </p>
                <div className="backup-confirm-actions">
                  <button
                    type="button"
                    className="spec-chip"
                    disabled={busy}
                    onClick={() => void handleDisconnect()}
                  >
                    Desconectar
                  </button>
                  <button
                    type="button"
                    className="spec-chip"
                    disabled={busy}
                    onClick={() => void handlePick()}
                  >
                    Trocar pasta
                  </button>
                  <button
                    type="button"
                    className="primary-mono-btn"
                    disabled={busy}
                    onClick={() => void handleGrantAndSync()}
                  >
                    {busy
                      ? 'Sincronizando…'
                      : permission === 'granted'
                        ? 'Sincronizar agora'
                        : 'Reautorizar e sincronizar'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="desktop-sync-hint">
                  Escolha uma pasta no computador (ex.: <code>Documentos/Pore</code> ou pasta do
                  OneDrive/Google Drive) para salvar automaticamente cópias em Markdown e backup JSON.
                </p>
                <div className="backup-confirm-actions">
                  <button
                    type="button"
                    className="primary-mono-btn"
                    disabled={busy}
                    onClick={() => void handlePick()}
                  >
                    <FolderIcon size={14} />
                    <span>{busy ? 'Abrindo…' : 'Conectar pasta no PC'}</span>
                  </button>
                </div>
              </>
            )}
          </div>
          )}

          {statusMsg && (
            <p className="desktop-sync-status" role="status">
              {statusMsg}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
