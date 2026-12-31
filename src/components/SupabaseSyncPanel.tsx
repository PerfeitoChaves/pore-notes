import '../styles/lazy-modals.css';
import { useState, type FormEvent } from 'react';
import type { Newcomer } from '../lib/account';
import type { SupabaseStatus } from '../hooks/useSupabaseSync';
import { SUPABASE_SCHEMA_SQL } from '../lib/supabaseSchema';
import {
  loadSupabaseConfig,
  loadSupabaseState,
  OtherAccountError,
  signInWithSupabase,
  signUpWithSupabase,
} from '../lib/supabaseSync';
import { CheckIcon, CopyIcon, DatabaseIcon } from './Icons';

/**
 * For whoever brings a server of their own: its address, its key, and an account made by hand. Once
 * in, it is an account as any other, and AccountPanel shows it.
 */
interface SupabaseSyncPanelProps {
  status: SupabaseStatus;
  onSyncNow: () => Promise<boolean>;
  onChanged: () => void;
  /** The account is not the one the notes here belong to. */
  onNewcomer: (newcomer: Newcomer) => void;
}

export function SupabaseSyncPanel({
  status,
  onSyncNow,
  onChanged,
  onNewcomer,
}: SupabaseSyncPanelProps) {
  const existingCfg = loadSupabaseConfig();
  const state = loadSupabaseState();

  const [url, setUrl] = useState(existingCfg?.url ?? '');
  const [anonKey, setAnonKey] = useState(existingCfg?.anonKey ?? '');
  const [email, setEmail] = useState(status.accountEmail ?? state.accountEmail ?? '');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      setSqlCopied(true);
      window.setTimeout(() => setSqlCopied(false), 2_000);
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione o bloco SQL abaixo.');
      setShowSql(true);
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const cfg = { url, anonKey };
      if (authMode === 'signup') {
        const res = await signUpWithSupabase(cfg, email, password);
        if (res.needsEmailConfirmation) {
          setNotice(
            `Conta criada para ${res.email}. Confirme o e-mail no link enviado pelo Supabase e clique em Entrar.`,
          );
          setAuthMode('signin');
          return;
        }
      } else {
        await signInWithSupabase(cfg, email, password);
      }
      setPassword('');
      onChanged();
      await onSyncNow();
    } catch (err) {
      if (err instanceof OtherAccountError) onNewcomer({ error: err, drive: false });
      else setError(err instanceof Error ? err.message : 'Falha ao conectar ao Supabase.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="sb-panel" aria-label="Supabase (Textos)">
        <form className="drive-form" onSubmit={handleAuthSubmit}>
          <p className="drive-text">
            Os textos ficam num projeto Supabase que é seu, e não no servidor do pore. Rode antes nele o SQL das
            tabelas.
          </p>

          <div className="sb-mode-row" role="tablist" aria-label="Modo de acesso Supabase">
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signin'}
              className={`sb-mode-btn${authMode === 'signin' ? ' is-active' : ''}`}
              onClick={() => {
                setAuthMode('signin');
                setError(null);
              }}
            >
              Entrar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signup'}
              className={`sb-mode-btn${authMode === 'signup' ? ' is-active' : ''}`}
              onClick={() => {
                setAuthMode('signup');
                setError(null);
              }}
            >
              Criar conta
            </button>
          </div>

          <label className="drive-field">
            <span>URL do projeto Supabase</span>
            <input
              className="drive-input"
              type="url"
              placeholder="https://seu-projeto.supabase.co"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              autoComplete="url"
            />
          </label>

          <label className="drive-field">
            <span>Chave pública (anon / publishable — nunca service_role)</span>
            <input
              className="drive-input"
              type="password"
              placeholder="sb_publishable_… ou eyJ…"
              value={anonKey}
              onChange={(e) => setAnonKey(e.target.value)}
              required
              autoComplete="off"
            />
          </label>

          <div className="sb-cred-grid">
            <label className="drive-field">
              <span>E-mail</span>
              <input
                className="drive-input"
                type="email"
                placeholder="voce@exemplo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </label>

            <label className="drive-field">
              <span>Senha</span>
              <input
                className="drive-input"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
              />
            </label>
          </div>

          {notice && (
            <p className="drive-ok" role="status">
              <CheckIcon size={12} /> {notice}
            </p>
          )}
          {error && (
            <p className="drive-error" role="alert">
              {error}
            </p>
          )}

          <div className="drive-actions">
            <button
              type="button"
              className="drive-btn"
              onClick={() => setShowSql((v) => !v)}
              disabled={busy}
            >
              <DatabaseIcon size={14} />
              <span>{showSql ? 'Ocultar SQL' : 'SQL das tabelas (RLS)'}</span>
            </button>
            <button type="submit" className="drive-btn drive-btn--primary" disabled={busy}>
              {busy
                ? 'Conectando…'
                : authMode === 'signup'
                  ? 'Criar conta e ligar'
                  : 'Entrar e sincronizar'}
            </button>
          </div>
        </form>

      {showSql && (
        <div className="sb-sql-box">
          <div className="sb-sql-head">
            <span>Execute no SQL Editor do seu projeto Supabase:</span>
            <button type="button" className="drive-link" onClick={() => void handleCopySql()}>
              {sqlCopied ? (
                <>
                  <CheckIcon size={12} /> Copiado!
                </>
              ) : (
                <>
                  <CopyIcon size={12} /> Copiar SQL
                </>
              )}
            </button>
          </div>
          <pre className="sb-sql-code">{SUPABASE_SCHEMA_SQL}</pre>
        </div>
      )}
    </section>
  );
}
