import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  cancelGoogleBackendConnect,
  configureBackendGoogle,
  connectGoogle,
  connectGoogleAndroid,
  connectGoogleBackend,
  disableDriveSync,
  enableDriveSync,
  getAndroidGoogleStatus,
  getBackendGoogleStatus,
  getDriveClientId,
  inspectDrive,
  isAndroidDriveRuntime,
  isValidClientId,
  loadDriveState,
  setDriveClientId,
  type AndroidGoogleStatus,
  type BackendGoogleStatus,
  type DriveSetupInfo,
} from '../lib/driveSync';
import { formatRelativeTime } from '../lib/storage';
import type { DriveStatus } from '../hooks/useDriveSync';
import { CheckIcon, CopyIcon, RefreshCwIcon } from './Icons';

type Step = 'client' | 'setup' | 'on';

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
  const isAndroid = isAndroidDriveRuntime();
  const [step, setStep] = useState<Step>(enabled ? 'on' : 'client');
  const [androidInfo, setAndroidInfo] = useState<AndroidGoogleStatus | null>(null);
  const [copiedField, setCopiedField] = useState<'pkg' | 'sha1' | null>(null);
  const [backend, setBackend] = useState<BackendGoogleStatus | null>(null);
  const [clientId, setClientId] = useState(getDriveClientId);
  const [clientSecret, setClientSecret] = useState('');
  const [showCredFields, setShowCredFields] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAuthUrl, setPendingAuthUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<DriveSetupInfo | null>(null);
  const [encrypt, setEncrypt] = useState(true);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [helpOpen, setHelpOpen] = useState(!getDriveClientId());
  const [confirmOff, setConfirmOff] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const useAndroidMode = isAndroid && Boolean(androidInfo?.available);
  const useBackendMode = !isAndroid && Boolean(backend?.available);
  const currentStep: Step = enabled ? 'on' : step === 'on' ? 'client' : step;

  useEffect(() => {
    let active = true;
    if (isAndroid) {
      void getAndroidGoogleStatus().then((st) => {
        if (!active) return;
        setAndroidInfo(st);
        setHelpOpen(!st.connected);
      });
    } else {
      void getBackendGoogleStatus().then((st) => {
        if (!active) return;
        setBackend(st);
        if (st.available) {
          if (st.clientId) setClientId(st.clientId);
          if (st.configured) {
            setShowCredFields(false);
            setHelpOpen(false);
          } else {
            setShowCredFields(true);
            setHelpOpen(true);
          }
        }
      });
    }
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [isAndroid]);

  const copyText = (value: string, field: 'pkg' | 'sha1') => {
    if (!value) return;
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedField(field);
      window.setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1800);
    });
  };

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setPendingAuthUrl(null);
      abortRef.current = null;
    }
  };

  const importCredentialsFile = async (file: File) => {
    await guard(async () => {
      const text = await file.text();
      const updated = await configureBackendGoogle({ credentialsJson: text });
      setBackend(updated);
      if (updated.clientId) setClientId(updated.clientId);
      setClientSecret('');
      setShowCredFields(false);
      setHelpOpen(false);
      setNotice('Credenciais importadas e salvas no PC. Clique em Conectar ao Google.');
    });
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void importCredentialsFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void importCredentialsFile(file);
  };

  const cancelPendingConnect = () => {
    abortRef.current?.abort();
    void cancelGoogleBackendConnect();
  };

  const connect = (e: FormEvent) => {
    e.preventDefault();
    void guard(async () => {
      if (useAndroidMode) {
        const { accountEmail } = await connectGoogleAndroid();
        setAndroidInfo((prev) =>
          prev ? { ...prev, connected: true, accountEmail: accountEmail ?? prev.accountEmail } : prev,
        );
        setInfo(await inspectDrive());
        setStep('setup');
        return;
      }

      if (useBackendMode) {
        const sendingNewCreds = showCredFields || !backend?.configured;
        if (sendingNewCreds) {
          if (!isValidClientId(clientId)) throw new Error('O ID do cliente termina em .apps.googleusercontent.com');
          if (clientSecret.trim().length < 8) {
            throw new Error('Cole a chave secreta do cliente (Client Secret) ou importe o JSON do Google Cloud.');
          }
          const updated = await configureBackendGoogle({
            clientId: clientId.trim(),
            clientSecret: clientSecret.trim(),
          });
          setBackend(updated);
          setClientSecret('');
          setShowCredFields(false);
        }

        const controller = new AbortController();
        abortRef.current = controller;
        const { accountEmail } = await connectGoogleBackend({
          onAuthUrl: (url) => setPendingAuthUrl(url),
          signal: controller.signal,
        });
        setBackend((prev) => (prev ? { ...prev, connected: true, accountEmail: accountEmail ?? prev.accountEmail } : prev));
        setInfo(await inspectDrive());
        setStep('setup');
        return;
      }

      if (!isValidClientId(clientId)) throw new Error('O ID do cliente termina em .apps.googleusercontent.com');
      setDriveClientId(clientId);
      await connectGoogle();
      setInfo(await inspectDrive());
      setStep('setup');
    });
  };

  const reconnect = () => {
    if (useAndroidMode) {
      void guard(async () => {
        const { accountEmail } = await connectGoogleAndroid();
        setAndroidInfo((prev) =>
          prev ? { ...prev, connected: true, accountEmail: accountEmail ?? prev.accountEmail } : prev,
        );
        onChanged();
        await onSyncNow({ interactive: false, forceFull: true });
      });
      return;
    }
    if (!useBackendMode || !backend?.configured) {
      void onSyncNow({ interactive: true, forceFull: true });
      return;
    }
    void guard(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      const { accountEmail } = await connectGoogleBackend({
        onAuthUrl: (url) => setPendingAuthUrl(url),
        signal: controller.signal,
      });
      setBackend((prev) => (prev ? { ...prev, connected: true, accountEmail: accountEmail ?? prev.accountEmail } : prev));
      onChanged();
      await onSyncNow({ interactive: false, forceFull: true });
    });
  };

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
      setStep('on');
      await onSyncNow({ interactive: true, forceFull: true });
    });
  };

  const turnOff = () =>
    void guard(async () => {
      await disableDriveSync();
      setConfirmOff(false);
      setInfo(null);
      setStep('client');
      if (isAndroid) {
        setAndroidInfo(await getAndroidGoogleStatus());
      } else {
        const st = await getBackendGoogleStatus();
        setBackend(st);
        if (st.available && st.configured) setShowCredFields(false);
      }
      onChanged();
    });

  const state = loadDriveState();
  const accountEmail =
    status.accountEmail || state.accountEmail || androidInfo?.accountEmail || backend?.accountEmail || null;
  const isPersistentSession = useAndroidMode || useBackendMode || state.authMode === 'backend' || state.authMode === 'android';

  return (
    <section className="drive-panel" aria-label="Google Drive">
      <div className="drive-panel-head">
        <span className={`drive-dot drive-dot--${status.phase}`} aria-hidden="true" />
        <h3>Google Drive</h3>
        {enabled && (
          <span className="drive-badge">{state.encrypted ? 'Criptografado · Tempo real' : 'Tempo real'}</span>
        )}
      </div>

      {currentStep === 'client' && (
        <form onSubmit={connect} className="drive-form">
          <p className="drive-text">
            {useAndroidMode
              ? 'Sincroniza em tempo real com o seu PC usando a conta Google nativa do Android — sem digitar chaves nem relogar a cada hora.'
              : useBackendMode
                ? 'Sincroniza notas, pastas, calendário e mídias em tempo real numa pasta oculta do seu Drive, mantendo a sessão conectada automaticamente sem precisar relogar.'
                : 'Guarda cada nota como um arquivo numa pasta oculta do seu Drive, que só o pore. enxerga. Funciona em qualquer aparelho conectado à mesma conta.'}
          </p>

          {useAndroidMode ? (
            <>
              <div className="drive-android-id-card">
                <div className="drive-row">
                  <span className="drive-hint">Pacote Android</span>
                  <button
                    type="button"
                    className="drive-copy-btn"
                    onClick={() => copyText(androidInfo?.packageName || 'app.pore.notes', 'pkg')}
                  >
                    <CopyIcon size={12} />
                    <span>{copiedField === 'pkg' ? 'Copiado!' : 'Copiar'}</span>
                  </button>
                </div>
                <code className="drive-code">{androidInfo?.packageName || 'app.pore.notes'}</code>

                {androidInfo?.sha1 && (
                  <>
                    <div className="drive-row" style={{ marginTop: 8 }}>
                      <span className="drive-hint">Impressão digital SHA-1 deste APK</span>
                      <button
                        type="button"
                        className="drive-copy-btn"
                        onClick={() => copyText(androidInfo.sha1, 'sha1')}
                      >
                        <CopyIcon size={12} />
                        <span>{copiedField === 'sha1' ? 'Copiado!' : 'Copiar'}</span>
                      </button>
                    </div>
                    <code className="drive-code">{androidInfo.sha1}</code>
                  </>
                )}
              </div>

              <button
                type="button"
                className="drive-link"
                onClick={() => setHelpOpen((v) => !v)}
                aria-expanded={helpOpen}
              >
                {helpOpen ? 'Esconder passo a passo' : 'Como liberar este APK no Google Cloud (1 vez só)'}
              </button>
              {helpOpen && (
                <ol className="drive-help">
                  <li>
                    Já configurou o PC? Use <strong>o mesmo projeto</strong> do Google Cloud e pule para o passo 4: o
                    Drive separa os dados por projeto, então outro projeto não enxerga as notas do PC.
                  </li>
                  <li>
                    Sem projeto ainda: em <strong>console.cloud.google.com</strong> crie um (ex.: <em>pore</em>) e em{' '}
                    <em>APIs e serviços → Biblioteca</em> ative a <strong>Google Drive API</strong>.
                  </li>
                  <li>
                    Em <em>Google Auth Platform</em>: dê o nome <em>pore.</em>, escolha o público{' '}
                    <strong>Externo</strong>, adicione o escopo <code>…/auth/drive.appdata</code> em{' '}
                    <em>Acesso a dados</em> e clique em <strong>Publicar app</strong> (em modo de teste o login expira
                    em 7 dias).
                  </li>
                  <li>
                    Em <em>Clientes → Criar cliente</em> escolha <strong>Android</strong>, cole o{' '}
                    <strong>Pacote Android</strong> e o <strong>SHA-1</strong> acima e salve. A liberação pode levar
                    alguns minutos.
                  </li>
                  <li>
                    Toque em <strong>Conectar ao Google</strong> abaixo e escolha sua conta na janela nativa do Android.
                  </li>
                </ol>
              )}
            </>
          ) : useBackendMode ? (
            <>
              {backend?.configured && !showCredFields ? (
                <div className="drive-row">
                  <span className="drive-account-pill">
                    <CheckIcon size={12} />
                    <span>Credenciais do Google salvas no PC</span>
                  </span>
                  <button
                    type="button"
                    className="drive-link"
                    onClick={() => setShowCredFields(true)}
                    disabled={busy}
                  >
                    Alterar credenciais
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className={`drive-file-drop${dragOver ? ' drive-file-drop--active' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,application/json"
                      hidden
                      onChange={handleFileChange}
                    />
                    <span className="drive-hint">
                      Solte o arquivo <strong>client_secret_*.json</strong> aqui ou
                    </span>
                    <button
                      type="button"
                      className="drive-btn"
                      disabled={busy}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Importar JSON do Google Cloud
                    </button>
                  </div>

                  <label className="drive-field">
                    <span>ID do cliente (Desktop app)</span>
                    <input
                      className="drive-input"
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      placeholder="123456789-abc….apps.googleusercontent.com"
                      spellCheck={false}
                      autoComplete="off"
                    />
                  </label>
                  <label className="drive-field">
                    <span>Chave secreta do cliente (Client Secret)</span>
                    <input
                      className="drive-input"
                      type="password"
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      placeholder="GOCSPX-…"
                      spellCheck={false}
                      autoComplete="off"
                    />
                  </label>
                </>
              )}

              <button
                type="button"
                className="drive-link"
                onClick={() => setHelpOpen((v) => !v)}
                aria-expanded={helpOpen}
              >
                {helpOpen ? 'Esconder passo a passo' : 'Como configurar no Google Cloud (1 vez só)'}
              </button>
              {helpOpen && (
                <ol className="drive-help">
                  <li>
                    Abra <strong>console.cloud.google.com</strong>, crie um projeto (ex.: <em>pore</em>) e em{' '}
                    <em>APIs e serviços → Biblioteca</em> ative a <strong>Google Drive API</strong>.
                  </li>
                  <li>
                    Em <em>Google Auth Platform</em>: dê o nome <em>pore.</em>; em <em>Público-alvo</em> escolha{' '}
                    <strong>Externo</strong> e clique em <strong>Publicar app</strong>{' '}
                    <em>(evita expirar em 7 dias; o escopo drive.appdata não pede revisão do Google)</em>.
                  </li>
                  <li>
                    Em <em>Acesso a dados</em> adicione o escopo <code>…/auth/drive.appdata</code>.
                  </li>
                  <li>
                    Em <em>Clientes → Criar cliente</em> escolha <strong>Aplicativo para computador</strong> (Desktop
                    app), clique em <strong>Fazer download do JSON</strong> e importe acima.
                  </li>
                </ol>
              )}
            </>
          ) : (
            <>
              <label className="drive-field">
                <span>ID do cliente do Google</span>
                <input
                  className="drive-input"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="123456789-abc….apps.googleusercontent.com"
                  spellCheck={false}
                  autoComplete="off"
                />
              </label>
              <button
                type="button"
                className="drive-link"
                onClick={() => setHelpOpen((v) => !v)}
                aria-expanded={helpOpen}
              >
                {helpOpen ? 'Esconder' : 'Como conseguir o ID do cliente'}
              </button>
              {helpOpen && (
                <ol className="drive-help">
                  <li>
                    Abra <strong>console.cloud.google.com</strong> e crie um projeto <em>pore</em>.
                  </li>
                  <li>
                    <em>APIs e serviços → Biblioteca</em>: ative a <strong>Google Drive API</strong>.
                  </li>
                  <li>
                    <em>Google Auth Platform</em>: em <em>Branding</em> dê o nome <em>pore.</em>; em{' '}
                    <em>Público-alvo</em> escolha Externo e <strong>Publicar app</strong>; em <em>Acesso a dados</em>{' '}
                    adicione <code>…/auth/drive.appdata</code>.
                  </li>
                  <li>
                    <em>Clientes → Criar cliente</em> → <strong>Aplicativo da Web</strong>, com a origem{' '}
                    <code>{window.location.origin}</code>.
                  </li>
                  <li>Copie o ID do cliente e cole acima. A chave secreta não é usada no modo navegador estático.</li>
                </ol>
              )}
            </>
          )}

          {pendingAuthUrl && (
            <div className="drive-pending-box">
              <p className="drive-text">
                Conclua o login na aba aberta no seu navegador. O pore. continua automaticamente assim que você
                autorizar.
              </p>
              <div className="drive-row">
                <a
                  href={pendingAuthUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="drive-link"
                >
                  Abrir página de login manualmente
                </a>
                <button type="button" className="drive-btn" onClick={cancelPendingConnect}>
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {notice && <p className="drive-ok">{notice}</p>}
          {error && <p className="drive-error">{error}</p>}

          <div className="drive-actions">
            {useBackendMode && backend?.configured && showCredFields && (
              <button
                type="button"
                className="drive-btn"
                onClick={() => setShowCredFields(false)}
                disabled={busy}
              >
                Cancelar alteração
              </button>
            )}
            <button
              type="submit"
              className="drive-btn drive-btn--primary"
              disabled={
                busy ||
                (!useAndroidMode &&
                  (useBackendMode
                    ? (showCredFields || !backend?.configured) && (!clientId.trim() || !clientSecret.trim())
                    : !clientId.trim()))
              }
            >
              {busy ? 'Aguardando Google…' : 'Conectar ao Google'}
            </button>
          </div>
        </form>
      )}

      {currentStep === 'setup' && info && (
        <form onSubmit={activate} className="drive-form">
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
          {error && <p className="drive-error">{error}</p>}
          <div className="drive-actions">
            <button type="button" className="drive-btn" onClick={() => setStep('client')} disabled={busy}>
              Voltar
            </button>
            <button type="submit" className="drive-btn drive-btn--primary" disabled={busy}>
              {busy ? 'Preparando… (alguns segundos)' : 'Ativar sincronização'}
            </button>
          </div>
        </form>
      )}

      {currentStep === 'on' && (
        <div className="drive-form">
          {accountEmail && (
            <span className="drive-account-pill">
              <CheckIcon size={12} />
              <span>
                {accountEmail}
                {useAndroidMode
                  ? ' · Sessão nativa Android'
                  : isPersistentSession
                    ? ' · Sessão contínua'
                    : ''}
              </span>
            </span>
          )}

          <p className="drive-text" role="status">
            {status.phase === 'syncing' && 'Sincronizando…'}
            {status.phase === 'idle' &&
              (status.lastSyncAt
                ? `Sincronizado ${formatRelativeTime(status.lastSyncAt)}. ${describeResult(status)}`
                : 'Pronto para sincronizar.')}
            {status.phase === 'needs-auth' &&
              (isPersistentSession
                ? status.lastError || 'Sessão do Google desconectada. Clique em Reconectar para continuar.'
                : 'A conexão com o Google expirou (dura cerca de 1 hora). Clique em Reconectar para continuar.')}
            {status.phase === 'error' && (status.lastError ?? 'Falha ao sincronizar.')}
          </p>

          <p className="drive-hint">
            {isPersistentSession
              ? 'Sincroniza em tempo real (~1,5s após editar e a cada 10s em segundo plano), mantendo a sessão ativa automaticamente. Em conflitos, a edição mais recente fica ativa e a outra vai para o histórico de versões.'
              : 'Sincroniza em tempo real (~1,5s após editar e a cada 10s em segundo plano). Em conflitos, a edição mais recente fica ativa e a outra vai para o histórico de versões.'}
          </p>

          {pendingAuthUrl && (
            <div className="drive-pending-box">
              <p className="drive-text">Conclua o login na aba aberta no seu navegador…</p>
              <div className="drive-row">
                <a
                  href={pendingAuthUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="drive-link"
                >
                  Abrir página de login manualmente
                </a>
                <button type="button" className="drive-btn" onClick={cancelPendingConnect}>
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {error && <p className="drive-error">{error}</p>}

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
                <button
                  type="button"
                  className="drive-btn drive-btn--primary"
                  disabled={status.phase === 'syncing' || busy}
                  onClick={() =>
                    status.phase === 'needs-auth'
                      ? reconnect()
                      : void onSyncNow({ interactive: true, forceFull: true })
                  }
                >
                  {status.phase === 'needs-auth' ? (
                    busy ? (
                      'Aguardando Google…'
                    ) : (
                      'Reconectar'
                    )
                  ) : status.phase === 'syncing' ? (
                    'Sincronizando…'
                  ) : (
                    <>
                      <RefreshCwIcon size={14} /> Sincronizar agora
                    </>
                  )}
                </button>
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
