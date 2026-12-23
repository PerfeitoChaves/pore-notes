import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  checkDriveAuthReady,
  disableDriveSync,
  enableDriveSync,
  inspectDrive,
  loadDriveState,
  signInWithGoogle,
  type DriveSetupInfo,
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
  onSyncNow,
  onChanged,
}: {
  status: DriveStatus;
  onSyncNow: (opts: { interactive?: boolean; forceFull?: boolean }) => Promise<boolean>;
  onChanged: () => void;
}) {
  const enabled = status.phase !== 'off';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  /** What the account's Drive has. With it, the person is in and only has to turn the sync on. */
  const [info, setInfo] = useState<DriveSetupInfo | null>(null);
  const [encrypt, setEncrypt] = useState(true);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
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

  /** `another`: picks the account again, even when there is one in already. */
  const enter = (another = false) =>
    void guard(async () => {
      setInfo(null);
      if (another || !(await checkDriveAuthReady()).ready) await signIn(true);
      setInfo(await inspectDrive());
    });

  /** The session ended with the sync on: the notes here are of that account, and no other will do. */
  const comeBack = () =>
    void guard(async () => {
      await signIn(false);
      onChanged();
      await onSyncNow({ forceFull: true });
    });

  const activate = (e: FormEvent) => {
    e.preventDefault();
    void guard(async () => {
      const joining = Boolean(info?.existing);
      let secret: string | null = null;
      if (joining ? info?.encrypted : encrypt) {
        secret = pass;
        if (!joining) {
          if (pass.length < 8) throw new Error('Use pelo menos 8 caracteres na frase-senha.');
          if (pass !== pass2) throw new Error('As duas frases-senha não são iguais.');
        }
      }
      await enableDriveSync(secret);
      setPass('');
      setPass2('');
      onChanged();
      await onSyncNow({ interactive: true, forceFull: true });
    });
  };

  const turnOff = () =>
    void guard(async () => {
      await disableDriveSync();
      setConfirmOff(false);
      setInfo(null);
      onChanged();
    });

  const state = loadDriveState();
  const accountEmail = status.accountEmail || state.accountEmail;

  return (
    <section className="drive-panel" aria-label="Google Drive">
      <div className="drive-panel-head">
        <span className={`drive-dot drive-dot--${status.phase}`} aria-hidden="true" />
        <h3>Google Drive</h3>
        {enabled && (
          <span className="drive-badge">{state.encrypted ? 'Criptografado · Tempo real' : 'Tempo real'}</span>
        )}
      </div>

      {!enabled && !info && (
        <div className="drive-form">
          <p className="drive-text">Entre com a sua conta e as notas ficam iguais no PC e no celular.</p>
          <GoogleSignIn
            busy={busy}
            authUrl={authUrl}
            error={error}
            onEnter={() => enter()}
            onCancel={() => abortRef.current?.abort()}
          />
          <p className="drive-hint">O pore. só enxerga a pasta dele no seu Drive, nada do resto.</p>
        </div>
      )}

      {!enabled && info && (
        <form onSubmit={activate} className="drive-form">
          <div className="drive-row">
            <span className="drive-account-pill">
              <CheckIcon size={12} />
              <span>{state.accountEmail ?? 'Conta do Google conectada'}</span>
            </span>
            <button type="button" className="drive-link" onClick={() => enter(true)} disabled={busy}>
              Usar outra conta
            </button>
          </div>
          {info.existing ? (
            <p className="drive-text">
              Este Drive já tem {info.noteCount} {info.noteCount === 1 ? 'nota' : 'notas'} do pore. de outro aparelho.
              Elas serão <strong>juntadas</strong> com as deste aparelho; nada é apagado.
            </p>
          ) : (
            <p className="drive-text">Primeira vez neste Drive: as notas deste aparelho serão enviadas.</p>
          )}

          {info.existing ? (
            info.encrypted && (
              <label className="drive-field">
                <span>Frase-senha usada no outro aparelho</span>
                <input
                  className="drive-input"
                  type="password"
                  value={pass}
                  onChange={(e) => setPass(e.target.value)}
                  autoComplete="current-password"
                  autoFocus
                />
              </label>
            )
          ) : (
            <>
              <label className="drive-check">
                <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} />
                <span>
                  <strong>Criptografar antes de enviar</strong> (recomendado). Nem o Google consegue ler suas notas.
                </span>
              </label>
              {!encrypt && (
                <p className="drive-hint">
                  Sem isso, as notas ficam na sua conta do Google, protegidas só pela senha dela.
                </p>
              )}
              {encrypt && (
                <>
                  <label className="drive-field">
                    <span>Frase-senha da sincronização</span>
                    <input
                      className="drive-input"
                      type="password"
                      value={pass}
                      onChange={(e) => setPass(e.target.value)}
                      autoComplete="new-password"
                      autoFocus
                    />
                  </label>
                  <label className="drive-field">
                    <span>Repita a frase-senha</span>
                    <input
                      className="drive-input"
                      type="password"
                      value={pass2}
                      onChange={(e) => setPass2(e.target.value)}
                      autoComplete="new-password"
                    />
                  </label>
                  <p className="drive-warn">
                    Você digita esta frase uma vez em cada aparelho.{' '}
                    <strong>Se esquecê-la, os dados do Drive não podem ser recuperados</strong> (as notas continuam
                    neste aparelho).
                  </p>
                </>
              )}
            </>
          )}
          {error && (
            <p className="drive-error" role="alert">
              {error.message}
            </p>
          )}
          <div className="drive-actions">
            <button type="submit" className="drive-btn drive-btn--primary" disabled={busy}>
              {busy ? 'Preparando… (alguns segundos)' : 'Ativar sincronização'}
            </button>
          </div>
        </form>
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
              <p className="drive-hint">
                Cada mudança sobe em segundos. Se a mesma nota mudar em dois aparelhos, fica a edição mais recente, e
                a outra vai para o histórico de versões.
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
