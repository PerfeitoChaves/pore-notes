import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DriveStatus } from '../hooks/useDriveSync';
import type { SupabaseStatus } from '../hooks/useSupabaseSync';
import {
  enterAccount,
  eraseAccount,
  joinNotes,
  leaveAccount,
  startWithTheirs,
  turnAway,
  type Newcomer,
} from '../lib/account';
import { onlyHere } from '../lib/driveShared';
import { loadDriveState } from '../lib/driveSync';
import { formatRelativeTime } from '../lib/storage';
import { loadSupabaseState, type RefusedPage } from '../lib/supabaseSync';
import { GoogleSignIn } from './GoogleSignIn';
import { CheckIcon, RefreshCwIcon } from './Icons';

interface AccountPanelProps {
  status: SupabaseStatus;
  driveStatus: DriveStatus;
  /** Whether one sign-in with Google is enough. Without it, only who came by hand is shown. */
  open: boolean;
  /** Someone who is not who the notes here belong to. */
  newcomer: Newcomer | null;
  onNewcomer: (newcomer: Newcomer | null) => void;
  /** What went wrong on the way back from Google's page. */
  arrivalError: Error | null;
  pendingConflictsCount: number;
  onOpenConflictResolver?: () => void;
  onSyncNow: () => Promise<boolean>;
  onDriveSyncNow: (opts: { forceFull?: boolean }) => Promise<boolean>;
  onChanged: () => void;
  onDriveChanged: () => void;
  onEmptyWorkspace: () => Promise<void>;
  onExportBackup: () => void;
}

/** Google has the same address, and shows it when someone signs in. */
const PRIVACY_PAGE = 'https://perfeitochaves.github.io/pore-notes/privacidade.html';

/** "Sua conta": in, out, and whose notes are on this device. */
export function AccountPanel({
  status,
  driveStatus,
  open,
  newcomer,
  onNewcomer,
  arrivalError,
  pendingConflictsCount,
  onOpenConflictResolver,
  onSyncNow,
  onDriveSyncNow,
  onChanged,
  onDriveChanged,
  onEmptyWorkspace,
  onExportBackup,
}: AccountPanelProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(arrivalError);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const refused = status.refused ?? [];
  const [asking, setAsking] = useState<'leave' | 'erase' | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const guard = (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    void fn()
      .catch((err: unknown) => setError(err instanceof Error ? err : new Error(String(err))))
      .finally(() => {
        setBusy(false);
        setAuthUrl(null);
      });
  };

  const refresh = async () => {
    onChanged();
    await onSyncNow();
    onDriveChanged();
  };

  const enter = () =>
    guard(async () => {
      abortRef.current = new AbortController();
      const entry = await enterAccount({ onAuthUrl: setAuthUrl, signal: abortRef.current.signal });
      if (entry.newcomer) onNewcomer(entry.newcomer);
      else if (!entry.leaving) await refresh();
      onDriveChanged();
    });

  const leave = (withNotes: boolean) =>
    guard(async () => {
      if (withNotes) {
        // What has not gone up yet would be lost.
        const sent = (await onSyncNow()) && (driveStatus.phase === 'off' || (await onDriveSyncNow({ forceFull: true })));
        if (!sent) throw new Error('Nem tudo subiu para a nuvem ainda, e as notas continuam aqui. Confira a internet e tente de novo.');
        if (loadSupabaseState().refused) throw new Error('Nem tudo subiu: a nuvem recusou o que está na lista em Sua conta, e este aparelho tem a única cópia. As notas continuam aqui.');
        if (onlyHere(Object.values(loadDriveState().stuck ?? {}))) throw new Error('Há arquivos que não subiram para o Drive, e este aparelho tem a única cópia. Veja quais são no quadro do Google Drive.');
      }
      await leaveAccount(withNotes ? onEmptyWorkspace : undefined);
      if (withNotes) return window.location.reload();
      setAsking(null);
      onChanged();
      onDriveChanged();
    });

  const erase = () =>
    guard(async () => {
      await eraseAccount();
      setAsking(null);
      onChanged();
      onDriveChanged();
    });

  const failure = error && (
    <p className="drive-error" role="alert">
      {error.message}
    </p>
  );

  if (newcomer) {
    const { email } = newcomer.error.session;
    const owner = newcomer.error.owner ?? 'outra conta';
    return (
      <Card phase="needs-auth">
        <p className="drive-text">
          Você entrou como <strong>{email}</strong>, mas as notas deste aparelho são de <strong>{owner}</strong>. O que
          fazer com elas?
        </p>
        <div className="account-choices">
          <button
            type="button"
            className="account-choice"
            disabled={busy}
            onClick={() =>
              guard(async () => {
                await startWithTheirs(newcomer, onEmptyWorkspace);
                window.location.reload();
              })
            }
          >
            <strong>Somos pessoas diferentes</strong>
            <span>Elas saem deste aparelho, e entram as de {email}. O que não subiu para a outra conta se perde.</span>
          </button>
          <button
            type="button"
            className="account-choice"
            disabled={busy}
            onClick={() =>
              guard(async () => {
                await joinNotes(newcomer);
                onNewcomer(null);
                await refresh();
              })
            }
          >
            <strong>As duas contas são minhas</strong>
            <span>Junta tudo em {email}. A outra conta fica como está.</span>
          </button>
        </div>
        {failure}
        <div className="drive-actions">
          <button type="button" className="drive-link account-start" disabled={busy} onClick={onExportBackup}>
            Salvar uma cópia antes
          </button>
          <button
            type="button"
            className="drive-btn"
            disabled={busy}
            onClick={() =>
              guard(async () => {
                await turnAway();
                onNewcomer(null);
                onDriveChanged();
              })
            }
          >
            Não entrar
          </button>
        </div>
      </Card>
    );
  }

  if (status.phase === 'off' || status.phase === 'needs-auth') {
    if (!open) return null;
    return (
      <Card phase={status.phase}>
        <p className="drive-text">
          {status.phase === 'needs-auth'
            ? `Sua sessão terminou${status.accountEmail ? ` (${status.accountEmail})` : ''}. Entre de novo para continuar sincronizando.`
            : 'Entre com o Google e pronto: a conta é criada na hora, e suas notas ficam iguais em todos os seus aparelhos.'}
        </p>
        <GoogleSignIn
          busy={busy}
          authUrl={authUrl}
          error={error}
          onEnter={enter}
          onCancel={() => abortRef.current?.abort()}
        />
        <p className="drive-hint">
          Os textos ficam no servidor do pore., e fotos e arquivos no seu Google Drive. Quem cuida do servidor
          consegue, em tese, ler os textos. Páginas com PIN, não: elas sobem trancadas.{' '}
          <a className="drive-link" href={PRIVACY_PAGE} target="_blank" rel="noopener noreferrer">
            Política de privacidade
          </a>
        </p>
      </Card>
    );
  }

  return (
    <Card phase={status.phase}>
      <div className="drive-row">
        <span className="drive-account-pill">
          <CheckIcon size={12} />
          <span>{status.accountEmail ?? 'Conectado'}</span>
        </span>
        {!asking && (
          <button type="button" className="drive-link" disabled={busy} onClick={() => setAsking('leave')}>
            Sair
          </button>
        )}
      </div>

      {asking === 'leave' && (
        <>
          <div className="account-choices">
            <button type="button" className="account-choice" disabled={busy} onClick={() => leave(false)}>
              <strong>Sair e deixar as notas aqui</strong>
              <span>Para quando só você usa este aparelho. Elas param de sincronizar.</span>
            </button>
            <button type="button" className="account-choice" disabled={busy} onClick={() => leave(true)}>
              <strong>Sair e tirar as notas daqui</strong>
              <span>
                Para aparelho de mais gente. Elas continuam na sua conta.
                {driveStatus.phase === 'off' && ' As fotos e os arquivos não estão no Drive, e se perdem.'}
              </span>
            </button>
          </div>
          {failure}
          <div className="drive-actions">
            <button type="button" className="drive-btn" disabled={busy} onClick={() => setAsking(null)}>
              Cancelar
            </button>
          </div>
        </>
      )}

      {asking === 'erase' && (
        <>
          <p className="drive-warn">
            <strong>Não tem volta.</strong> A conta e todos os textos dela somem da nuvem. As notas deste aparelho
            ficam, e os arquivos continuam no seu Drive.
          </p>
          {failure}
          <div className="drive-actions">
            <button type="button" className="drive-btn" disabled={busy} onClick={() => setAsking(null)}>
              Cancelar
            </button>
            <button type="button" className="drive-btn drive-btn--danger" disabled={busy} onClick={erase}>
              Apagar para sempre
            </button>
          </div>
        </>
      )}

      {!asking && (
        <>
          <p className="drive-text" role="status">
            {status.phase === 'syncing' && 'Sincronizando…'}
            {status.phase === 'idle' &&
              (status.lastSyncAt
                ? `${refused.length ? '' : 'Tudo em dia. '}Última vez ${formatRelativeTime(status.lastSyncAt)}.`
                : 'Pronto para sincronizar.')}
            {status.phase === 'error' && (status.lastError ?? 'Falha ao sincronizar.')}
          </p>
          {refused.length > 0 && <Refused pages={refused} />}
          {pendingConflictsCount > 0 && onOpenConflictResolver && (
            <div className="drive-conflict-card" role="alert">
              <span>
                <strong>
                  {pendingConflictsCount === 1
                    ? '1 conflito aguardando comparação'
                    : `${pendingConflictsCount} conflitos aguardando comparação`}
                </strong>
                <span>Veja as duas versões lado a lado e escolha.</span>
              </span>
              <button type="button" className="drive-btn drive-btn--primary" onClick={onOpenConflictResolver}>
                Comparar e resolver
              </button>
            </div>
          )}
          {failure}
          <div className="drive-actions">
            <button
              type="button"
              className="drive-link account-start"
              disabled={busy}
              onClick={() => setAsking('erase')}
            >
              Apagar minha conta
            </button>
            <button type="button" className="drive-btn drive-btn--primary" disabled={busy} onClick={() => void onSyncNow()}>
              {status.phase === 'syncing' ? (
                'Sincronizando…'
              ) : (
                <>
                  <RefreshCwIcon size={14} /> Sincronizar agora
                </>
              )}
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

/** What did not go up. The pages that wait for the same reason are told together. */
function Refused({ pages }: { pages: RefusedPage[] }) {
  const groups = new Map<string, string[]>();
  for (const { why, title } of pages) groups.set(why, [...(groups.get(why) ?? []), title || 'Sem título']);
  return (
    <ul className="drive-warn drive-stuck" aria-label="Páginas que não subiram">
      {[...groups].map(([why, titles]) => (
        <li key={why}>
          <strong>
            {titles.slice(0, 3).join(', ')}
            {titles.length > 3 && ` e mais ${titles.length - 3}`}
          </strong>
          <span>
            {titles.length === 1 ? 'Só está' : 'Só estão'} neste aparelho. {why}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Card({ phase, children }: { phase: SupabaseStatus['phase']; children: ReactNode }) {
  return (
    <section className="drive-panel account-panel" aria-label="Sua conta">
      <div className="drive-panel-head">
        <span className={`drive-dot drive-dot--${phase}`} aria-hidden="true" />
        <h3>Sua conta</h3>
      </div>
      <div className="drive-form">{children}</div>
    </section>
  );
}
