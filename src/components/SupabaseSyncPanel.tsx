import '../styles/lazy-modals.css';
import { useState, type FormEvent } from 'react';
import type { SupabaseStatus } from '../hooks/useSupabaseSync';
import { formatRelativeTime } from '../lib/storage';
import { SUPABASE_SCHEMA_SQL } from '../lib/supabaseSchema';
import {
  disableSupabaseSync,
  loadSupabaseConfig,
  loadSupabaseState,
  signInWithSupabase,
  signUpWithSupabase,
} from '../lib/supabaseSync';
import { CheckIcon, CopyIcon, DatabaseIcon, RefreshCwIcon } from './Icons';

function describeSupabaseResult(status: SupabaseStatus): string {
  const r = status.lastResult;
  if (!r) return '';
  const parts: string[] = [];
  if (r.uploaded) parts.push(`${r.uploaded} enviada${r.uploaded === 1 ? '' : 's'}`);
  if (r.downloaded) parts.push(`${r.downloaded} recebida${r.downloaded === 1 ? '' : 's'}`);
  if (r.deletedLocal + r.deletedRemote) {
    parts.push(
      `${r.deletedLocal + r.deletedRemote} removida${
        r.deletedLocal + r.deletedRemote === 1 ? '' : 's'
      }`,
    );
  }
  if (r.conflicts) {
    parts.push(`${r.conflicts} conflito${r.conflicts === 1 ? '' : 's'}`);
  }
  return parts.length ? `Última vez: ${parts.join(', ')}.` : 'Tudo em dia.';
}

interface SupabaseSyncPanelProps {
  status: SupabaseStatus;
  pendingConflictsCount?: number;
  onSyncNow: () => Promise<boolean>;
  onChanged: () => void;
  onOpenConflictResolver?: () => void;
}

export function SupabaseSyncPanel({
  status,
  pendingConflictsCount = 0,
  onSyncNow,
  onChanged,
  onOpenConflictResolver,
}: SupabaseSyncPanelProps) {
  const existingCfg = loadSupabaseConfig();
  const state = loadSupabaseState();
  const enabled = status.phase !== 'off';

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
  const [confirmOff, setConfirmOff] = useState(false);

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
      setError(err instanceof Error ? err.message : 'Falha ao conectar ao Supabase.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await disableSupabaseSync();
      setConfirmOff(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao desconectar.');
    } finally {
      setBusy(false);
    }
  };

  const accountEmail = status.accountEmail || state.accountEmail;

  return (
    <section className="sb-panel" aria-label="Supabase (Textos)">
      <div className="drive-panel-head">
        <span className={`drive-dot drive-dot--${status.phase}`} aria-hidden="true" />
        <h3>Supabase</h3>
        <span className="drive-badge">
          {enabled && status.realtimeConnected ? 'Textos · Tempo real' : 'Somente textos'}
        </span>
      </div>

      {(!enabled || status.phase === 'needs-auth') && (
        <form className="drive-form" onSubmit={handleAuthSubmit}>
          <p className="drive-text">
            {status.phase === 'needs-auth'
              ? status.lastError || 'A sessão do Supabase expirou. Entre novamente para continuar.'
              : 'Sincroniza notas, pastas, finanças e estudos em tempo real. Imagens, vídeos, PDFs e áudios seguem no Google Drive.'}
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
      )}

      {enabled && status.phase !== 'needs-auth' && (
        <div className="drive-form">
          {accountEmail && (
            <span className="drive-account-pill">
              <CheckIcon size={12} />
              <span>{accountEmail}</span>
            </span>
          )}

          <p className="drive-text" role="status">
            {status.phase === 'syncing' && 'Sincronizando textos…'}
            {status.phase === 'idle' &&
              (status.lastSyncAt
                ? `Sincronizado ${formatRelativeTime(status.lastSyncAt)}. ${describeSupabaseResult(status)}`
                : 'Pronto para sincronizar textos.')}
            {status.phase === 'error' && (status.lastError ?? 'Falha ao sincronizar.')}
          </p>

          {pendingConflictsCount > 0 && onOpenConflictResolver && (
            <div className="drive-conflict-card" role="alert">
              <span>
                <strong>
                  {pendingConflictsCount === 1
                    ? '1 conflito aguardando comparação'
                    : `${pendingConflictsCount} conflitos aguardando comparação`}
                </strong>
                <span>Compare local e nuvem lado a lado e resolva em 1 clique.</span>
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
            Textos, pastas, finanças e estudos sobem para o Supabase com RLS por usuário. Imagens,
            vídeos, PDFs e áudios continuam exclusivamente no dispositivo e no Google Drive.
          </p>

          {error && (
            <p className="drive-error" role="alert">
              {error}
            </p>
          )}

          <div className="drive-actions">
            {confirmOff ? (
              <>
                <span className="drive-hint drive-hint--inline">
                  Desligar? Os textos continuam aqui e no Supabase.
                </span>
                <button type="button" className="drive-btn" onClick={() => setConfirmOff(false)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="drive-btn drive-btn--danger"
                  onClick={() => void handleDisconnect()}
                  disabled={busy}
                >
                  Desligar
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="drive-btn"
                  onClick={() => setConfirmOff(true)}
                  disabled={busy}
                >
                  Desligar
                </button>
                <button
                  type="button"
                  className="drive-btn"
                  onClick={() => setShowSql((v) => !v)}
                  disabled={busy}
                >
                  <DatabaseIcon size={14} />
                  <span>{showSql ? 'Ocultar SQL' : 'SQL'}</span>
                </button>
                <button
                  type="button"
                  className="drive-btn drive-btn--primary"
                  disabled={busy}
                  onClick={() => void onSyncNow()}
                >
                  {status.phase === 'syncing' ? (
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
              <CheckIcon size={12} /> Textos, pastas, finanças e estudos
              {status.realtimeConnected ? ' · Realtime ativo' : ''}
            </span>
          )}
        </div>
      )}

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
