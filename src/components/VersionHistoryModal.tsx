import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import {
  clearActivities,
  computeLineDiff,
  getSafeActivityNoteLabel,
  listActivities,
  recordActivity,
  subscribeActivities,
  type ActivityCategory,
  type ActivityLogEntry,
} from '../lib/activityLog';
import { formatRelativeTime, getTextStats } from '../lib/storage';
import {
  listNoteVersionSnapshots,
  saveNoteVersionSnapshot,
  type DecodedVersionSnapshot,
  type VersionSnapshotReason,
} from '../lib/versionHistory';
import type { Note } from '../types/note';
import {
  ActivityLogIcon,
  CloseIcon,
  DownloadIcon,
  HistoryIcon,
  RedoIcon,
  SearchIcon,
  TrashIcon,
  UndoIcon,
} from './Icons';
import { SegmentedControl } from './SegmentedControl';

interface VersionHistoryModalProps {
  open: boolean;
  note: Note | null;
  allNotes?: Note[];
  unlockedIds?: Set<string>;
  readOnly?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onSelectNote?: (noteId: string) => void;
  onRestoreVersion: (snap: DecodedVersionSnapshot) => Promise<void>;
  onClose: () => void;
}

type ModalTab = 'versions' | 'noteLog' | 'globalLog';

const REASON_LABELS: Record<VersionSnapshotReason, string> = {
  auto: 'Auto',
  manual: 'Manual',
  'pre-restore': 'Pré-restauração',
  'pre-image-edit': 'Pré-imagem',
  'drive-conflict': 'Conflito Drive',
};

const CATEGORY_LABELS: Record<'all' | ActivityCategory, string> = {
  all: 'Tudo',
  note: 'Páginas',
  edit: 'Edições',
  media: 'Mídia',
  style: 'Aparência',
  workspace: 'Espaço',
};

const CATEGORIES: ('all' | ActivityCategory)[] = [
  'all',
  'note',
  'edit',
  'media',
  'style',
  'workspace',
];

function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return formatRelativeTime(ts);
  }
}

export function VersionHistoryModal({
  open,
  note,
  allNotes = [],
  unlockedIds,
  readOnly = false,
  onUndo,
  onRedo,
  onSelectNote,
  onRestoreVersion,
  onClose,
}: VersionHistoryModalProps) {
  const { mounted, stage } = usePresence(open, 210);
  const [tab, setTab] = useState<ModalTab>(note ? 'versions' : 'globalLog');
  const [snapshots, setSnapshots] = useState<DecodedVersionSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [diffMode, setDiffMode] = useState<'diff' | 'full'>('diff');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [activities, setActivities] = useState<ActivityLogEntry[]>([]);
  const [logCategory, setLogCategory] = useState<'all' | ActivityCategory>('all');
  const [logQuery, setLogQuery] = useState('');
  const [loadingLog, setLoadingLog] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (open) {
      setTab(note ? 'versions' : 'globalLog');
    }
  }, [open, note]);

  const loadVersions = useCallback(async () => {
    if (!note) {
      setSnapshots([]);
      return;
    }
    setLoading(true);
    const list = await listNoteVersionSnapshots(note.id);
    setSnapshots(list);
    setSelectedId((prev) =>
      prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null,
    );
    setLoading(false);
  }, [note]);

  const loadLogEntries = useCallback(async () => {
    setLoadingLog(true);
    const list = await listActivities({
      category: logCategory,
      noteId: tab === 'noteLog' && note ? note.id : undefined,
      query: logQuery,
    });
    setActivities(list);
    setLoadingLog(false);
  }, [logCategory, logQuery, note, tab]);

  useEffect(() => {
    if (!open) return;
    if (tab === 'versions') {
      void loadVersions();
    } else {
      void loadLogEntries();
    }
  }, [loadLogEntries, loadVersions, open, tab]);

  useEffect(() => {
    if (!open || tab === 'versions') return;
    return subscribeActivities(() => {
      void loadLogEntries();
    });
  }, [loadLogEntries, open, tab]);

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

  const activeSnap = useMemo(
    () => snapshots.find((s) => s.id === selectedId) ?? snapshots[0] ?? null,
    [selectedId, snapshots],
  );

  const diffLines = useMemo(() => {
    if (!note || !activeSnap || activeSnap.lockedUnavailable || diffMode !== 'diff') {
      return [];
    }
    return computeLineDiff(activeSnap.content, note.content);
  }, [activeSnap, diffMode, note]);

  const activeNoteIds = useMemo(
    () => new Set(allNotes.filter((n) => !n.trashedAt).map((n) => n.id)),
    [allNotes],
  );

  if (!mounted) return null;

  const tabOptions: { value: ModalTab; label: string }[] = note
    ? [
        { value: 'versions', label: 'História da página' },
        { value: 'noteLog', label: 'Log da página' },
        { value: 'globalLog', label: 'Log geral' },
      ]
    : [{ value: 'globalLog', label: 'Log geral' }];

  const handleSaveManual = async () => {
    if (!note || readOnly || busy) return;
    setBusy(true);
    await saveNoteVersionSnapshot(note, 'manual');
    recordActivity({
      category: 'note',
      action: 'Ponto de restauração salvo',
      noteId: note.id,
      noteTitle: getSafeActivityNoteLabel(note, unlockedIds),
    });
    await loadVersions();
    setBusy(false);
  };

  const handleRestore = async () => {
    if (!activeSnap || activeSnap.lockedUnavailable || readOnly || busy) return;
    setBusy(true);
    await onRestoreVersion(activeSnap);
    setBusy(false);
    onClose();
  };

  const handleExportLogMarkdown = () => {
    const lines = [
      `# Log de Atividades — pore.`,
      `Exportado em ${new Date().toLocaleString('pt-BR')}`,
      '',
      ...activities.map((entry) => {
        const titlePart = entry.noteTitle ? ` · **${entry.noteTitle}**` : '';
        const detailPart = entry.detail ? ` — ${entry.detail}` : '';
        return `- [${formatDateTime(entry.timestamp)}] \`${CATEGORY_LABELS[entry.category]}\` ${entry.action}${titlePart}${detailPart}`;
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pore-log-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const currentWords = note ? getTextStats(note.title, note.content).words : 0;

  return (
    <div
      className="picker-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="picker-popover version-modal"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Log de atividades e histórico de versões"
      >
        <div className="picker-header">
          <span className="version-modal-title">
            {tab === 'versions' ? <HistoryIcon size={14} /> : <ActivityLogIcon size={14} />}
            <span className="modal-title-text">
              {note
                ? `Log e História · ${getSafeActivityNoteLabel(note, unlockedIds)}`
                : 'Log de Atividades · pore.'}
            </span>
          </span>

          <div className="picker-header-right">
            {!readOnly && onUndo && (
              <button
                type="button"
                className="spec-chip"
                onClick={onUndo}
                title="Desfazer última alteração (Ctrl+Z)"
              >
                <UndoIcon size={12} />
                <span>Desfazer</span>
              </button>
            )}
            {!readOnly && onRedo && (
              <button
                type="button"
                className="spec-chip"
                onClick={onRedo}
                title="Voltar o que foi desfeito (Ctrl+Shift+C)"
              >
                <RedoIcon size={12} />
                <span>Refazer</span>
              </button>
            )}
            {!readOnly && tab === 'versions' && note && (
              <button
                type="button"
                className="spec-chip"
                onClick={() => void handleSaveManual()}
                disabled={busy}
              >
                Salvar ponto agora
              </button>
            )}
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
              <CloseIcon size={14} />
            </button>
          </div>
        </div>

        <div className="version-modal-subbar">
          <SegmentedControl
            options={tabOptions}
            value={tab}
            onChange={setTab}
            ariaLabel="Seção de log e histórico"
          />
          {tab === 'versions' && activeSnap && !activeSnap.lockedUnavailable && (
            <SegmentedControl
              options={[
                { value: 'diff' as const, label: 'Comparar (Diff)' },
                { value: 'full' as const, label: 'Texto completo' },
              ]}
              value={diffMode}
              onChange={setDiffMode}
              ariaLabel="Modo de visualização da versão"
            />
          )}
        </div>

        {tab === 'versions' ? (
          <div className="version-modal-body">
            <div className="version-list-col" role="listbox" aria-label="Versões salvas">
              {loading ? (
                <div className="picker-empty">Carregando histórico…</div>
              ) : snapshots.length === 0 ? (
                <div className="picker-empty">
                  Nenhuma versão salva ainda. Salve um ponto manual ou edite a nota ao longo do tempo.
                </div>
              ) : (
                snapshots.map((snap) => {
                  const isSelected = activeSnap?.id === snap.id;
                  const delta = snap.wordCount - currentWords;
                  return (
                    <button
                      key={snap.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`version-item${isSelected ? ' is-active' : ''}`}
                      onClick={() => setSelectedId(snap.id)}
                    >
                      <div className="version-item-top">
                        <span className="version-item-time">{formatDateTime(snap.createdAt)}</span>
                        <span className="version-reason-pill">{REASON_LABELS[snap.reason]}</span>
                      </div>
                      <div className="version-item-meta">
                        {formatRelativeTime(snap.createdAt)} · {snap.wordCount} pal.
                        {delta !== 0 && (
                          <span className="version-word-delta">
                            {' '}
                            ({delta > 0 ? `+${delta}` : delta} vs atual)
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="version-preview-col">
              {activeSnap ? (
                activeSnap.lockedUnavailable ? (
                  <div className="picker-empty">
                    Versão criptografada com outra sessão de PIN.
                  </div>
                ) : (
                  <>
                    <div className="version-preview-head">
                      <div className="version-preview-title">
                        {activeSnap.title.trim() || 'Sem título'}
                      </div>
                      {!readOnly && (
                        <button
                          type="button"
                          className="primary-mono-btn"
                          disabled={busy}
                          onClick={() => void handleRestore()}
                        >
                          <UndoIcon size={14} />
                          <span>{busy ? 'Restaurando…' : 'Restaurar esta versão'}</span>
                        </button>
                      )}
                    </div>

                    {diffMode === 'diff' ? (
                      <div className="version-diff-view" aria-label="Diferenças entre a versão salva e o estado atual">
                        {diffLines.length === 0 ? (
                          <div className="picker-empty">Conteúdo vazio.</div>
                        ) : diffLines.every((l) => l.type === 'same') ? (
                          <div className="picker-empty">
                            Idêntico ao conteúdo atual desta página.
                          </div>
                        ) : (
                          diffLines.map((line, idx) => (
                            <div
                              key={idx}
                              className={`version-diff-line version-diff-line--${line.type}`}
                            >
                              <span className="version-diff-sign" aria-hidden="true">
                                {line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '}
                              </span>
                              <span className="version-diff-text">{line.text || ' '}</span>
                            </div>
                          ))
                        )}
                      </div>
                    ) : (
                      <pre className="version-preview-content">
                        {activeSnap.content || '(Conteúdo vazio)'}
                      </pre>
                    )}
                  </>
                )
              ) : (
                <div className="picker-empty">Selecione uma versão para visualizar.</div>
              )}
            </div>
          </div>
        ) : (
          <div className="activity-log-pane">
            <div className="activity-log-toolbar">
              <div className="activity-log-search">
                <SearchIcon size={14} />
                <input
                  type="text"
                  value={logQuery}
                  onChange={(e) => setLogQuery(e.target.value)}
                  placeholder="Filtrar eventos por ação, página ou detalhe…"
                  aria-label="Filtrar log de atividades"
                />
              </div>

              <div className="activity-log-actions">
                <button
                  type="button"
                  className="spec-chip"
                  onClick={handleExportLogMarkdown}
                  disabled={activities.length === 0}
                  title="Exportar log como arquivo Markdown"
                >
                  <DownloadIcon size={12} />
                  <span>Exportar .md</span>
                </button>
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => void clearActivities()}
                  disabled={activities.length === 0}
                  title="Limpar todo o histórico de log"
                >
                  <TrashIcon size={12} />
                  <span>Limpar log</span>
                </button>
              </div>
            </div>

            <div className="activity-log-cats" role="tablist" aria-label="Categorias do log">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={logCategory === cat}
                  className={`spec-chip${logCategory === cat ? ' is-active' : ''}`}
                  onClick={() => setLogCategory(cat)}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            <div className="activity-log-list">
              {loadingLog ? (
                <div className="picker-empty">Carregando eventos…</div>
              ) : activities.length === 0 ? (
                <div className="picker-empty">
                  Nenhum evento registrado neste filtro ainda. Suas edições, criações e edições de imagem aparecerão aqui.
                </div>
              ) : (
                activities.map((entry) => {
                  const canJump =
                    Boolean(onSelectNote) &&
                    Boolean(entry.noteId) &&
                    activeNoteIds.has(entry.noteId!);
                  return (
                    <div key={entry.id} className="activity-log-item">
                      <span className={`activity-cat-badge is-${entry.category}`}>
                        {CATEGORY_LABELS[entry.category]}
                      </span>
                      <div className="activity-log-main">
                        <div className="activity-log-action">{entry.action}</div>
                        {(entry.noteTitle || entry.detail) && (
                          <div className="activity-log-detail">
                            {entry.noteTitle && (
                              <span className="activity-log-note">{entry.noteTitle}</span>
                            )}
                            {entry.noteTitle && entry.detail && ' · '}
                            {entry.detail}
                          </div>
                        )}
                      </div>
                      <div className="activity-log-right">
                        <span className="activity-log-time" title={formatDateTime(entry.timestamp)}>
                          {formatRelativeTime(entry.timestamp)}
                        </span>
                        {canJump && (
                          <button
                            type="button"
                            className="spec-chip"
                            onClick={() => {
                              onSelectNote?.(entry.noteId!);
                              onClose();
                            }}
                          >
                            Abrir
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
