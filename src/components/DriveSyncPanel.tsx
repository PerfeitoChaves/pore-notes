import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  checkDriveAuthReady,
  disableDriveSync,
  DriveLockedError,
  enableDriveSync,
  loadDriveState,
  signInWithGoogle,
} from '../lib/driveSync';
import { formatRelativeTime } from '../lib/storage';
import type { DriveStatus } from '../hooks/useDriveSync';
import { GoogleSignIn } from './GoogleSignIn';
import { CheckIcon, RefreshCwIcon } from './Icons';

function describeResult(status: DriveStatus): string {
  const r = status.lastResult;
  if (!r) return '';
  const parts: string[] = [];
  if (r.uploaded) parts.push(`${r.uploaded} enviada${r.uploaded === 1 ? '' : 's'}`);
  if (r.downloaded) parts.push(`${r.downloaded} recebida${r.downloaded === 1 ? '' : 's'}`);
  if (r.deletedLocal + r.deletedRemote) {
    parts.push(`${r.deletedLocal + r.deletedRemote} removida${r.deletedLocal + r.deletedRemote === 1 ? '' : 's'}`);
  }
  if (r.conflicts) {
    parts.push(`${r.conflicts} conflito${r.conflicts === 1 ? '' : 's'} resolvido${r.conflicts === 1 ? '' : 's'} (versão anterior no histórico)`);
  }
  return parts.length ? `Última vez: ${parts.join(', ')}.` : 'Tudo em dia.';
}

export function DriveSyncPanel({
  status,
  pendingConflictsCount = 0,
  onSyncNow,
  onChanged,
  onOpenConflictResolver,
}: {
  status: DriveStatus;
  pendingConflictsCount?: number;
  onSyncNow: (opts: { interactive?: boolean; forceFull?: boolean }) => Promise<boolean>;
  onChanged: () => void;
  onOpenConflictResolver?: () => void;
}) {
  const enabled = status.phase !== 'off';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  /**
   * An older version locked this Drive with a passphrase. `other`: the device that has the key can
   * open it. `alone`: there is no such device, and what is left is the passphrase, or starting over.
   */
  const [locked, setLocked] = useState<'other' | 'alone' | null>(null);
  const [pass, setPass] = useState('');
  const [confirmOff, setConfirmOff] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setBusy(false);
      setAuthUrl(null);
    }
  };

  const signIn = async (chooseAccount: boolean) => {
    abortRef.current = new AbortController();
    await signInWithGoogle({ chooseAccount, onAuthUrl: setAuthUrl, signal: abortRef.current.signal });
    setAuthUrl(null);
  };

  const showLocked = (view: typeof locked) => {
    setLocked(view);
    setPass('');
    setError(null);
  };

  const turnOn = async (how?: { passphrase?: string; startOver?: boolean }) => {
    try {
      await enableDriveSync(how);
    } catch (err) {
      if (!(err instanceof DriveLockedError)) throw err;
      showLocked(err.half ? 'alone' : 'other');
      if (err.half) throw err;
      return;
    }
    showLocked(null);
    onChanged();
    await onSyncNow({ interactive: true, forceFull: true });
  };

  /** In and synced, with one tap. `another`: picks the account again, even with one in already. */
  const enter = (another = false) =>
    void guard(async () => {
      if (another || !(await checkDriveAuthReady()).ready) {
        await signIn(true);
        showLocked(null);
      }
      await turnOn();
    });

  /** The session ended with the sync on: the notes here are of that account, and no other will do. */
  const comeBack = () =>
    void guard(async () => {
      await signIn(false);
      onChanged();
      await onSyncNow({ forceFull: true });
    });

  const openWithPass = (e: FormEvent) => {
    e.preventDefault();
    void guard(async () => {
      if (!pass) throw new Error('Digite a frase-senha.');
      await turnOn({ passphrase: pass });
    });
  };

  const turnOff = () =>
    void guard(async () => {
      await disableDriveSync();
      setConfirmOff(false);
      onChanged();
    });

  const state = loadDriveState();
  const accountEmail = status.accountEmail || state.accountEmail;

  return (
    <section className="drive-panel" aria-label="Google Drive">
      <div className="drive-panel-head">
        <span className={`drive-dot drive-dot--${status.phase}`} aria-hidden="true" />
        <h3>Google Drive</h3>
        {enabled && <span className="drive-badge">Tempo real</span>}
      </div>

      {!enabled && !locked && (
        <div className="drive-form">
          <p className="drive-text">Entre com a sua conta e as notas ficam iguais no PC e no celular.</p>
          <GoogleSignIn
            busy={busy}
            authUrl={authUrl}
            error={error}
            onEnter={() => enter()}
            onCancel={() => abortRef.current?.abort()}
          />
          <p className="drive-hint">
            As daqui e as que já estão lá são juntadas, nada é apagado. O pore. só enxerga a pasta dele no seu
            Drive, nada do resto.
          </p>
        </div>
      )}

      {!enabled && locked && (
        <div className="drive-form">
          <div className="drive-row">
            <span className="drive-account-pill">
              <CheckIcon size={12} />
              <span>{state.accountEmail ?? 'Conta do Google conectada'}</span>
            </span>
            <button type="button" className="drive-link" onClick={() => enter(true)} disabled={busy}>
              Usar outra conta
            </button>
          </div>
          {locked === 'other' ? (
            <>
              <p className="drive-text">
                As notas deste Drive foram trancadas por uma versão antiga.{' '}
                <strong>Abra o pore. atualizado no outro aparelho</strong>, com a sincronização ligada, e ele destranca
                sozinho. Depois é só tentar de novo aqui.
              </p>
              <button type="button" className="drive-link" onClick={() => showLocked('alone')} disabled={busy}>
                Não tenho mais o outro aparelho
              </button>
            </>
          ) : (
            <>
              <form className="drive-form" onSubmit={openWithPass}>
                <label className="drive-field">
                  <span>Frase-senha que você criou no outro aparelho (não é a senha do Google)</span>
                  <input
                    className="drive-input"
                    type="password"
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                    autoComplete="current-password"
                  />
                </label>
                <button type="submit" className="drive-btn drive-btn--primary drive-btn--end" disabled={busy}>
                  Destrancar
                </button>
              </form>
              <p className="drive-warn">
                Não lembra? Dá para apagar o que está no Drive e recomeçar com as notas deste aparelho.{' '}
                <strong>As que só existem lá se perdem de vez.</strong> Se ainda usa o pore. em outro aparelho,
                atualize-o antes.
              </p>
            </>
          )}
          {error && (
            <p className="drive-error" role="alert">
              {error.message}
            </p>
          )}
          <div className="drive-actions">
            {locked === 'other' ? (
              <button type="button" className="drive-btn drive-btn--primary" onClick={() => enter()} disabled={busy}>
                {busy ? 'Conferindo…' : 'Tentar de novo'}
              </button>
            ) : (
              <>
                <button type="button" className="drive-btn" onClick={() => showLocked('other')} disabled={busy}>
                  Voltar
                </button>
                <button
                  type="button"
                  className="drive-btn drive-btn--danger"
                  onClick={() => void guard(() => turnOn({ startOver: true }))}
                  disabled={busy}
                >
                  Apagar do Drive e recomeçar
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {enabled && (
        <div className="drive-form">
          {accountEmail && (
            <span className="drive-account-pill">
              <CheckIcon size={12} />
              <span>{accountEmail}</span>
            </span>
          )}

          <p className="drive-text" role="status">
            {status.phase === 'syncing' && 'Sincronizando…'}
            {status.phase === 'idle' &&
              (status.lastSyncAt
                ? `Sincronizado ${formatRelativeTime(status.lastSyncAt)}. ${describeResult(status)}`
                : 'Pronto para sincronizar.')}
            {status.phase === 'needs-auth' &&
              (state.authMode === 'gis'
                ? 'Neste navegador a sessão com o Google dura cerca de 1 hora. Entre de novo para continuar.'
                : status.lastError || 'A sessão com o Google terminou. Entre de novo para continuar.')}
            {status.phase === 'error' && (status.lastError ?? 'Falha ao sincronizar.')}
          </p>

          {status.phase === 'needs-auth' ? (
            <GoogleSignIn
              busy={busy}
              authUrl={authUrl}
              error={error}
              onEnter={comeBack}
              onCancel={() => abortRef.current?.abort()}
            />
          ) : (
            <>
              {pendingConflictsCount > 0 && onOpenConflictResolver && (
                <div className="drive-conflict-card" role="alert">
                  <span>
                    <strong>
                      {pendingConflictsCount === 1
                        ? '1 conflito aguardando comparação'
                        : `${pendingConflictsCount} conflitos aguardando comparação`}
                    </strong>
                    <span>Compare local e nuvem lado a lado e remova a cópia em 1 clique.</span>
                  </span>
                  <button
                    type="button"
                    className="drive-btn drive-btn--primary"
                    onClick={onOpenConflictResolver}
                  >
                    Comparar e resolver
                  </button>
                </div>
              )}

              <p className="drive-hint">
                Cada mudança sobe em segundos. Se a mesma nota mudar em dois aparelhos, fica a edição mais recente, e
                a outra vai para o comparador de conflitos e histórico de versões.
              </p>
              {error && (
                <p className="drive-error" role="alert">
                  {error.message}
                </p>
              )}
            </>
          )}

          <div className="drive-actions">
            {confirmOff ? (
              <>
                <span className="drive-hint drive-hint--inline">
                  Desligar? As notas continuam aqui e no Drive.
                </span>
                <button type="button" className="drive-btn" onClick={() => setConfirmOff(false)}>
                  Cancelar
                </button>
                <button type="button" className="drive-btn drive-btn--danger" onClick={turnOff} disabled={busy}>
                  Desligar
                </button>
              </>
            ) : (
              <>
                <button type="button" className="drive-btn" onClick={() => setConfirmOff(true)} disabled={busy}>
                  Desligar
                </button>
                {status.phase !== 'needs-auth' && (
                  <button
                    type="button"
                    className="drive-btn drive-btn--primary"
                    disabled={status.phase === 'syncing' || busy}
                    onClick={() => void onSyncNow({ interactive: true, forceFull: true })}
                  >
                    {status.phase === 'syncing' ? (
                      'Sincronizando…'
                    ) : (
                      <>
                        <RefreshCwIcon size={14} /> Sincronizar agora
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
          {status.phase === 'idle' && status.lastSyncAt && (
            <span className="drive-ok">
              <CheckIcon size={12} /> Notas, pastas, calendário e mídias
            </span>
          )}
        </div>
      )}
    </section>
  );
}
