import { useEffect, useState } from 'react';
import {
  DIAGNOSTICS_EVENT,
  buildDiagnosticsReport,
  clearDiagnostics,
  getBuildInfo,
  readDiagnostics,
  redact,
  type DiagEntry,
} from '../lib/diagnostics';
import { loadDriveState } from '../lib/driveSync';
import { downloadBlob } from '../lib/mediaStore';
import { formatRelativeTime } from '../lib/storage';
import { loadSupabaseState } from '../lib/supabaseSync';

const SOURCE_LABEL: Record<DiagEntry['source'], string> = {
  sync: 'Sync',
  auth: 'Login',
  save: 'Salvar',
  app: 'App',
};

/** Sync state without anything personal: no account, no tokens, only counts and times. */
function driveSummary() {
  const s = loadDriveState();
  return {
    enabled: s.enabled,
    supabaseEnabled: loadSupabaseState().enabled,
    encrypted: s.encrypted,
    authMode: s.authMode ?? null,
    lastSyncAt: s.lastSyncAt ? new Date(s.lastSyncAt).toISOString() : null,
    lastFullSyncAt: s.lastFullSyncAt ? new Date(s.lastFullSyncAt).toISOString() : null,
    lastError: s.lastError ? redact(s.lastError) : null,
    trackedNotes: Object.keys(s.notes).length,
    trackedMedia: Object.keys(s.media).length,
    remoteMedia: Object.keys(s.remoteMedia ?? {}).length,
    stuckFiles: Object.values(s.stuck ?? {}).map(({ way, why, tries }) => ({ way, why: redact(why), tries })),
  };
}

/** Settings card: the latest problems logged on this device, to export for a bug report. */
export function DiagnosticsCard({ onNotify }: { onNotify: (msg: string) => void }) {
  const [entries, setEntries] = useState<DiagEntry[]>(readDiagnostics);
  const [showAll, setShowAll] = useState(false);
  const build = getBuildInfo();

  useEffect(() => {
    const reload = () => setEntries(readDiagnostics());
    window.addEventListener(DIAGNOSTICS_EVENT, reload);
    return () => window.removeEventListener(DIAGNOSTICS_EVENT, reload);
  }, []);

  const newestFirst = [...entries].reverse();
  const shown = showAll ? newestFirst : newestFirst.slice(0, 8);
  const problems = entries.filter((e) => e.level !== 'info').length;

  const exportReport = async () => {
    const text = buildDiagnosticsReport({ drive: driveSummary() });
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const ok = await downloadBlob(new Blob([text], { type: 'application/json' }), `pore-diagnostico-${stamp}.json`);
    onNotify(ok ? 'Diagnóstico exportado' : 'Não foi possível exportar o diagnóstico');
  };

  return (
    <div className="page-settings-card diag-card">
      <div className="page-settings-row">
        <div className="page-settings-row-info">
          <span className="page-settings-row-title">Diagnóstico</span>
          <span className="page-settings-row-sub">
            Versão {build.version}
            {build.commit ? ` · ${build.commit}` : ''} ·{' '}
            {entries.length === 0
              ? 'nenhum evento registrado'
              : `${entries.length} evento${entries.length === 1 ? '' : 's'}, ${problems} com problema`}
          </span>
        </div>
        <div className="diag-actions">
          <button type="button" className="spec-ghost-btn" onClick={() => void exportReport()}>
            <span>Exportar</span>
          </button>
          {entries.length > 0 && (
            <button
              type="button"
              className="spec-ghost-btn"
              onClick={() => {
                clearDiagnostics();
                onNotify('Diagnóstico limpo');
              }}
            >
              <span>Limpar</span>
            </button>
          )}
        </div>
      </div>
      <p className="diag-hint">
        Guarda os últimos erros de sincronização, login e gravação deste aparelho, sem o texto das notas. Exporte o
        arquivo e mande junto quando relatar um problema.
      </p>
      {shown.length > 0 && (
        <ul className="diag-list">
          {shown.map((e) => (
            <li key={`${e.t}-${e.message}`} className={`diag-entry diag-entry--${e.level}`}>
              <span className="diag-entry-meta">
                <span className="diag-entry-source">{SOURCE_LABEL[e.source] ?? e.source}</span>
                <span>{formatRelativeTime(e.t)}</span>
              </span>
              <span className="diag-entry-msg">{e.message}</span>
            </li>
          ))}
        </ul>
      )}
      {newestFirst.length > 8 && (
        <button type="button" className="drive-link" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Mostrar menos' : `Mostrar todos (${newestFirst.length})`}
        </button>
      )}
    </div>
  );
}
