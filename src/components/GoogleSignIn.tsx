import { useEffect, useState, type FormEvent } from 'react';
import {
  configureBackendGoogle,
  getAndroidGoogleStatus,
  getBackendGoogleStatus,
  getDriveClientId,
  GoogleSignInError,
  isAndroidDriveRuntime,
  isValidClientId,
  setDriveClientId,
  type AndroidGoogleStatus,
  type BackendGoogleStatus,
} from '../lib/driveSync';
import { GoogleOffError } from '../lib/driveShared';
import { CopyIcon, ExternalLinkIcon } from './Icons';

/**
 * "Entrar com o Google": the button, the wait for Google's page on the PC, and what to do when it
 * says no. The registration of the app at Google only shows when that is what is missing.
 */
export function GoogleSignIn({
  label = 'Entrar com o Google',
  busy,
  authUrl,
  error,
  onEnter,
  onCancel,
}: {
  label?: string;
  busy: boolean;
  /** Google's page, while it is open in the PC's browser. */
  authUrl: string | null;
  error: Error | null;
  onEnter: () => void;
  onCancel: () => void;
}) {
  /** Why the registration is on screen. It stays there until the person is in. */
  const [registration, setRegistration] = useState<string | null>(null);
  const reason = error instanceof GoogleSignInError ? error.reason : undefined;

  useEffect(() => {
    if (error && reason === 'unregistered') setRegistration(error.message);
  }, [error, reason]);

  return (
    <>
      {registration && <GoogleRegistration title={registration} busy={busy} onRegistered={onEnter} />}

      {authUrl ? (
        <div className="drive-pending-box" role="status">
          <p className="drive-text">
            Escolha a conta na aba que abriu no navegador. O pore. continua sozinho depois.
          </p>
          <div className="drive-row">
            <a href={authUrl} target="_blank" rel="noopener noreferrer" className="drive-link">
              Abrir de novo
            </a>
            <button type="button" className="drive-btn" onClick={onCancel}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="google-btn" onClick={onEnter} disabled={busy}>
          <img src="/google-g.svg" alt="" />
          <span>{busy ? 'Esperando o Google…' : label}</span>
        </button>
      )}

      {error && reason !== 'unregistered' && (
        <p className={reason === 'cancelled' ? 'drive-hint' : 'drive-error'} role="alert">
          {error.message}
          {error instanceof GoogleOffError && (
            <>
              {' '}
              <a href={error.url} target="_blank" rel="noopener noreferrer" className="drive-link">
                Ligue na página do Google
              </a>
              , espere uns minutos e entre de novo.
            </>
          )}
        </p>
      )}
      {/* Google shows most refusals on its own page, and for the app it is as if the person had left. */}
      {error instanceof GoogleSignInError && !registration && reason !== 'offline' && reason !== 'unregistered' && (
        <button
          type="button"
          className="drive-link"
          onClick={() => setRegistration('Registro do pore. no Google')}
        >
          O Google recusou? Confira o registro do app
        </button>
      )}
    </>
  );
}

/** Why what is at Google could not be read, and what to do about it. */
export function GoogleProblem({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <p className="drive-error" role="alert">
      {error.message}{' '}
      {error instanceof GoogleOffError && (
        <>
          <a className="drive-link" href={error.url} target="_blank" rel="noopener noreferrer">
            Ligue na página do Google
          </a>
          {' e espere uns minutos. '}
        </>
      )}
      <button type="button" className="drive-link" onClick={onRetry}>
        Tentar de novo
      </button>
    </p>
  );
}

/** What someone does once at Google, so that it lets the app in. */
function GoogleRegistration({
  title,
  busy,
  onRegistered,
}: {
  title: string;
  busy: boolean;
  onRegistered: () => void;
}) {
  const [phone, setPhone] = useState<AndroidGoogleStatus | null>(null);
  const [pc, setPc] = useState<BackendGoogleStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isAndroidDriveRuntime()) void getAndroidGoogleStatus().then(setPhone);
    else void getBackendGoogleStatus().then(setPc);
  }, []);

  /** Google's name for the kind of app this is. */
  const kind = phone ? 'android' : pc?.available ? 'desktop' : pc ? 'web' : null;
  if (!kind) return null;

  const register = async (registration: Parameters<typeof configureBackendGoogle>[0]) => {
    setError(null);
    try {
      await configureBackendGoogle(registration);
      onRegistered();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="google-registration" aria-label="Registro do pore. no Google">
      <strong>{title}</strong>
      <p className="drive-text">O Google só deixa entrar em apps registrados. É de graça, e uma vez só.</p>
      <ol>
        <li>
          <p className="drive-text">Use a conta que vai guardar as notas: só ela vai conseguir entrar.</p>
          <a
            className="drive-btn"
            href={`https://console.cloud.google.com/auth/overview/personal?apis=ws&clientType=${kind}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir a página do Google <ExternalLinkIcon size={12} />
          </a>
          <p className="drive-hint">
            O pore. já sincroniza em outro aparelho? Crie este no mesmo projeto, em{' '}
            <a
              className="drive-link"
              href="https://console.cloud.google.com/auth/clients"
              target="_blank"
              rel="noopener noreferrer"
            >
              Clientes
            </a>
            , senão um não vê as notas do outro.
          </p>
        </li>
        {phone && (
          <>
            <li>
              <p className="drive-text">Cole lá estes dois códigos e crie o cliente.</p>
              <Copyable label="Nome do pacote" what="o pacote" value={phone.packageName} />
              <Copyable label="Impressão digital SHA-1" what="o SHA-1" value={phone.sha1} />
            </li>
            <li>
              <p className="drive-text">Espere uns 5 minutos e toque em Entrar com o Google.</p>
            </li>
          </>
        )}
        {kind === 'desktop' && (
          <li>
            <p className="drive-text">Crie o cliente, baixe o JSON e traga para cá. O login começa sozinho.</p>
            <CredentialsFile busy={busy} onFile={(credentialsJson) => void register({ credentialsJson })} />
            <CredentialsFields busy={busy} onFields={(fields) => void register(fields)} />
          </li>
        )}
        {kind === 'web' && (
          <li>
            <p className="drive-text">
              Crie o cliente para o endereço <code>{window.location.origin}</code> e cole aqui o ID dele.
            </p>
            <ClientIdField
              busy={busy}
              onClientId={(id) => {
                setDriveClientId(id);
                onRegistered();
              }}
            />
          </li>
        )}
      </ol>
      {pc?.ownClient && pc.builtIn && (
        <button type="button" className="drive-link" disabled={busy} onClick={() => void register({ builtIn: true })}>
          Usar o registro que vem no app
        </button>
      )}
      {error && (
        <p className="drive-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function Copyable({ label, what, value }: { label: string; what: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="google-code">
      <span className="drive-hint">{label}</span>
      <button type="button" className="drive-copy-btn" onClick={() => void copy()}>
        <CopyIcon size={12} />
        <span>
          {copied ? 'Copiado' : 'Copiar'}
          <span className="sr-only"> {what}</span>
        </span>
      </button>
      <code className="drive-code">{value}</code>
    </div>
  );
}

/** The file that Google gives when the app is registered: dropped here, or picked. */
function CredentialsFile({ busy, onFile }: { busy: boolean; onFile: (text: string) => void }) {
  const [over, setOver] = useState(false);
  const take = (file: File | undefined) => {
    if (file && !busy) void file.text().then(onFile);
  };
  return (
    <label
      className={`drive-file-drop${over ? ' drive-file-drop--active' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files[0]);
      }}
    >
      <input
        type="file"
        className="sr-only"
        accept=".json,application/json"
        disabled={busy}
        onChange={(e) => {
          take(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <span className="drive-hint">Solte o arquivo aqui ou</span>
      <span className="drive-btn">Escolher arquivo</span>
    </label>
  );
}

/** For whoever has the two codes, and no longer the file. */
function CredentialsFields({
  busy,
  onFields,
}: {
  busy: boolean;
  onFields: (fields: { clientId: string; clientSecret: string }) => void;
}) {
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onFields({ clientId: clientId.trim(), clientSecret: clientSecret.trim() });
  };
  return (
    <details className="google-fields">
      <summary>Tenho só o ID e a chave secreta</summary>
      <form className="drive-form" onSubmit={submit}>
        <label className="drive-field">
          <span>ID do cliente</span>
          <input
            className="drive-input"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            required
          />
        </label>
        <label className="drive-field">
          <span>Chave secreta</span>
          <input
            className="drive-input"
            type="password"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            autoComplete="off"
            required
          />
        </label>
        <button type="submit" className="drive-btn" disabled={busy}>
          Usar e entrar
        </button>
      </form>
    </details>
  );
}

/** In a browser with no app around it, Google only asks for the ID. */
function ClientIdField({ busy, onClientId }: { busy: boolean; onClientId: (id: string) => void }) {
  const [clientId, setClientId] = useState(getDriveClientId);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onClientId(clientId);
  };
  return (
    <form className="drive-row" onSubmit={submit}>
      <input
        className="drive-input"
        aria-label="ID do cliente do Google"
        placeholder="….apps.googleusercontent.com"
        value={clientId}
        onChange={(e) => setClientId(e.target.value)}
        spellCheck={false}
        autoComplete="off"
      />
      <button type="submit" className="drive-btn" disabled={busy || !isValidClientId(clientId)}>
        Usar e entrar
      </button>
    </form>
  );
}
