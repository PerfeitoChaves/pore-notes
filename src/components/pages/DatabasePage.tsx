import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { useBackLayer } from '../../hooks/useBackLayer';
import { isSafeLinkUrl } from '../../lib/markdown';
import {
  convertDatabaseColumnType,
  createDefaultDatabaseOptions,
  decodeCsvBytes,
  exportDatabaseToCsv,
  formatDatabaseCellDisplay,
  importCsvIntoDatabase,
  makePageItemId,
  parseDatabaseData,
  type DatabaseCellValue,
  type DatabaseColumn,
  type DatabaseColumnType,
  type DatabaseOption,
  type DatabaseOptionColor,
  type DatabaseRow,
  type DatabaseSummaryKind,
  type DatabaseViewMode,
} from '../../lib/pageTypes';
import type { Note } from '../../types/note';
import { EmptyStateArt } from '../EmptyStateArt';
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CalendarIcon,
  CheckIcon,
  CheckSquareIcon,
  ChevronDownIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileDocIcon,
  FilePlusIcon,
  HashFeedIcon,
  LinkIcon,
  PlusIcon,
  SearchIcon,
  SortIcon,
  SquareIcon,
  TagMarkIcon,
  TargetIcon,
  TrashIcon,
  TypeIcon,
  UploadIcon,
} from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import { SubpageFooterStrip, useNoteJsonState } from './useNoteJsonState';

interface DatabasePageProps {
  note: Note;
  allNotes?: Note[];
  childSubpages: Note[];
  readOnly?: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
  onSelectNote: (id: string) => void;
  /** Creates the page and opens it; returns its id. */
  onCreateLinkedNote?: (title: string) => string | undefined;
  onNotify?: (msg: string) => void;
}

const COLUMN_TYPE_LABELS: { type: DatabaseColumnType; label: string }[] = [
  { type: 'text', label: 'Texto' },
  { type: 'status', label: 'Status' },
  { type: 'select', label: 'Tag / Seleção' },
  { type: 'number', label: 'Número' },
  { type: 'date', label: 'Data' },
  { type: 'checkbox', label: 'Caixa de seleção' },
  { type: 'url', label: 'Link URL' },
];

const COLUMN_TYPE_ICONS: Record<DatabaseColumnType, typeof TypeIcon> = {
  title: FileDocIcon,
  text: TypeIcon,
  status: TargetIcon,
  select: TagMarkIcon,
  number: HashFeedIcon,
  date: CalendarIcon,
  checkbox: CheckSquareIcon,
  url: LinkIcon,
};

const OPTION_COLORS: { id: DatabaseOptionColor; label: string }[] = [
  { id: 'blue', label: 'Azul' },
  { id: 'emerald', label: 'Esmeralda' },
  { id: 'amber', label: 'Âmbar' },
  { id: 'rose', label: 'Rosa' },
  { id: 'violet', label: 'Violeta' },
  { id: 'slate', label: 'Neutro' },
];

const SUMMARY_LABELS: { id: DatabaseSummaryKind; label: string }[] = [
  { id: 'none', label: 'Sem cálculo' },
  { id: 'count', label: 'Total de linhas' },
  { id: 'filled', label: 'Preenchidos' },
  { id: 'checked', label: 'Concluídos (%)' },
  { id: 'sum', label: 'Soma' },
  { id: 'avg', label: 'Média' },
];

function computeSummaryText(col: DatabaseColumn, rows: DatabaseRow[]): string {
  const mode = col.summary ?? 'none';
  if (mode === 'none') return '';
  if (mode === 'count') return `${rows.length} ${rows.length === 1 ? 'item' : 'itens'}`;

  if (mode === 'filled') {
    const filled = rows.filter((r) => {
      const v = r.cells[col.id];
      if (typeof v === 'boolean') return v;
      if (typeof v === 'number') return Number.isFinite(v);
      return typeof v === 'string' && v.trim() !== '';
    }).length;
    return `${filled}/${rows.length}`;
  }

  if (mode === 'checked') {
    if (rows.length === 0) return '0%';
    const checked = rows.filter((r) => Boolean(r.cells[col.id])).length;
    const pct = Math.round((checked / rows.length) * 100);
    return `${checked}/${rows.length} (${pct}%)`;
  }

  const nums = rows
    .map((r) => r.cells[col.id])
    .map((v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN))
    .filter((n) => Number.isFinite(n));

  if (mode === 'sum') {
    const sum = nums.reduce((acc, n) => acc + n, 0);
    return `Σ ${Number(sum.toFixed(2))}`;
  }

  if (mode === 'avg') {
    if (nums.length === 0) return '∅ —';
    const avg = nums.reduce((acc, n) => acc + n, 0) / nums.length;
    return `μ ${Number(avg.toFixed(2))}`;
  }

  return '';
}

export function DatabasePage({
  note,
  allNotes = [],
  childSubpages,
  readOnly = false,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
  onSelectNote,
  onCreateLinkedNote,
  onNotify,
}: DatabasePageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseDatabaseData,
    onUpdateContent,
  );

  const [query, setQuery] = useState('');
  const [chosenFilterId, setFilterOptionId] = useState<string>('all');
  const [openColMenuId, setOpenColMenuId] = useState<string | null>(null);
  // Android's back closes the column menu, like Escape.
  useBackLayer(Boolean(openColMenuId), () => setOpenColMenuId(null));
  const [newOptionDraft, setNewOptionDraft] = useState('');
  const [newOptionColor, setNewOptionColor] = useState<DatabaseOptionColor>('blue');
  const [boardDrafts, setBoardDrafts] = useState<Record<string, string>>({});
  const [dragRowId, setDragRowId] = useState<string | null>(null);
  const [dropBucketId, setDropBucketId] = useState<string | null>(null);

  const csvInputRef = useRef<HTMLInputElement>(null);
  const colMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openColMenuId) return;
    const onDown = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setOpenColMenuId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenColMenuId(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [openColMenuId]);

  const activeView: DatabaseViewMode = data.activeView ?? 'table';
  const titleCol = data.columns[0];
  const groupableCols = useMemo(
    () => data.columns.filter((c) => c.type === 'status' || c.type === 'select'),
    [data.columns],
  );
  const activeGroupCol = useMemo(
    () =>
      groupableCols.find((c) => c.id === data.groupByColId) ??
      groupableCols[0] ??
      null,
    [groupableCols, data.groupByColId],
  );

  const filterCol = activeGroupCol;
  // A filter whose option is gone (deleted, or the board groups by another column) would
  // hide every row with no pill to turn it off.
  const filterOptionId = filterCol?.options?.some((o) => o.id === chosenFilterId) ? chosenFilterId : 'all';

  const normalizedQuery = query.trim().toLowerCase();

  const visibleRows = useMemo(() => {
    let list = data.rows.filter((row) => {
      if (filterCol && filterOptionId !== 'all') {
        if ((row.cells[filterCol.id] ?? '') !== filterOptionId) return false;
      }
      if (!normalizedQuery) return true;
      return data.columns.some((col) =>
        formatDatabaseCellDisplay(col, row.cells[col.id] ?? '')
          .toLowerCase()
          .includes(normalizedQuery),
      );
    });

    if (data.sortColId) {
      const sortCol = data.columns.find((c) => c.id === data.sortColId);
      if (sortCol) {
        const mult = data.sortDir === 'desc' ? -1 : 1;
        list = [...list].sort((a, b) => {
          const va = a.cells[sortCol.id];
          const vb = b.cells[sortCol.id];
          if (sortCol.type === 'number') {
            const na = typeof va === 'number' ? va : Number.NEGATIVE_INFINITY;
            const nb = typeof vb === 'number' ? vb : Number.NEGATIVE_INFINITY;
            return (na - nb) * mult;
          }
          if (sortCol.type === 'checkbox') {
            return ((va ? 1 : 0) - (vb ? 1 : 0)) * mult;
          }
          const sa = formatDatabaseCellDisplay(sortCol, va ?? '');
          const sb = formatDatabaseCellDisplay(sortCol, vb ?? '');
          return sa.localeCompare(sb, 'pt-BR', { numeric: true }) * mult;
        });
      }
    }

    return list;
  }, [data.columns, data.rows, data.sortColId, data.sortDir, filterCol, filterOptionId, normalizedQuery]);

  const setView = (view: DatabaseViewMode) => {
    if (readOnly) return;
    commit((prev) => ({ ...prev, activeView: view }));
  };

  const addRow = (presetCells?: Record<string, DatabaseCellValue>) => {
    if (readOnly) return;
    // The new row must be visible: it takes the filter's option, and a text search is cleared.
    const preset: Record<string, DatabaseCellValue> = { ...presetCells };
    if (filterCol && filterOptionId !== 'all') {
      if (!(filterCol.id in preset)) preset[filterCol.id] = filterOptionId;
      else if (preset[filterCol.id] !== filterOptionId) setFilterOptionId('all');
    }
    if (normalizedQuery) setQuery('');
    commit((prev) => {
      const cells: Record<string, DatabaseCellValue> = {};
      for (const col of prev.columns) {
        if (col.id in preset) {
          cells[col.id] = preset[col.id];
        } else if (col.type === 'checkbox') {
          cells[col.id] = false;
        } else if (col.type === 'number') {
          cells[col.id] = null;
        } else if (col.type === 'status' && col.options && col.options.length > 0) {
          cells[col.id] = col.options[0].id;
        } else {
          cells[col.id] = '';
        }
      }
      return {
        ...prev,
        rows: [
          ...prev.rows,
          {
            id: makePageItemId('row'),
            cells,
            createdAt: Date.now(),
          },
        ],
      };
    });
  };

  const updateCell = (rowId: string, colId: string, value: DatabaseCellValue) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      rows: prev.rows.map((r) =>
        r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r,
      ),
    }));
  };

  const duplicateRow = (rowId: string) => {
    if (readOnly) return;
    commit((prev) => {
      const idx = prev.rows.findIndex((r) => r.id === rowId);
      if (idx === -1) return prev;
      const src = prev.rows[idx];
      const copy: DatabaseRow = {
        id: makePageItemId('row'),
        cells: { ...src.cells },
        createdAt: Date.now(),
      };
      const nextRows = [...prev.rows];
      nextRows.splice(idx + 1, 0, copy);
      return { ...prev, rows: nextRows };
    });
  };

  const deleteRow = (rowId: string) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      rows: prev.rows.filter((r) => r.id !== rowId),
    }));
  };

  const addColumn = (type: DatabaseColumnType = 'text') => {
    if (readOnly) return;
    const newId = makePageItemId('col');
    const typeLabel = COLUMN_TYPE_LABELS.find((t) => t.type === type)?.label ?? 'Coluna';
    commit((prev) => {
      const newCol: DatabaseColumn = {
        id: newId,
        name: `${typeLabel} ${prev.columns.length}`,
        type,
        ...(type === 'status' || type === 'select'
          ? { options: createDefaultDatabaseOptions(type) }
          : {}),
        summary: type === 'number' ? 'sum' : type === 'checkbox' ? 'checked' : 'none',
      };
      const defaultVal: DatabaseCellValue =
        type === 'checkbox'
          ? false
          : type === 'number'
            ? null
            : type === 'status' && newCol.options?.[0]
              ? newCol.options[0].id
              : '';
      return {
        ...prev,
        columns: [...prev.columns, newCol],
        rows: prev.rows.map((r) => ({
          ...r,
          cells: { ...r.cells, [newId]: defaultVal },
        })),
        groupByColId:
          prev.groupByColId ?? (type === 'status' || type === 'select' ? newId : prev.groupByColId),
      };
    });
    setOpenColMenuId(newId);
  };

  const changeColumnType = (colId: string, nextType: DatabaseColumnType) => {
    if (readOnly) return;
    const preview = convertDatabaseColumnType(data, colId, nextType);
    if (!preview) return;
    if (
      preview.lost > 0 &&
      !window.confirm(
        `${preview.lost} ${preview.lost === 1 ? 'valor não pode ser convertido e será apagado' : 'valores não podem ser convertidos e serão apagados'} nesta coluna. Continuar?`,
      )
    ) {
      return;
    }
    commit((prev) => {
      const converted = convertDatabaseColumnType(prev, colId, nextType);
      if (!converted) return prev;
      return {
        ...prev,
        columns: prev.columns.map((c) => (c.id === colId ? converted.column : c)),
        rows: converted.rows,
      };
    });
  };

  const updateColumn = (colId: string, patch: Partial<DatabaseColumn>) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      columns: prev.columns.map((c) => {
        if (c.id !== colId) return c;
        const nextType = patch.type ?? c.type;
        const nextOptions =
          patch.options ??
          ((nextType === 'status' || nextType === 'select') && !c.options
            ? createDefaultDatabaseOptions(nextType)
            : c.options);
        return { ...c, ...patch, options: nextOptions };
      }),
    }));
  };

  const moveColumn = (colId: string, delta: -1 | 1) => {
    if (readOnly) return;
    commit((prev) => {
      const idx = prev.columns.findIndex((c) => c.id === colId);
      const target = idx + delta;
      // Keep column 0 as the primary title column
      if (idx <= 0 || target <= 0 || target >= prev.columns.length) return prev;
      const cols = [...prev.columns];
      const [moved] = cols.splice(idx, 1);
      cols.splice(target, 0, moved);
      return { ...prev, columns: cols };
    });
  };

  const deleteColumn = (colId: string) => {
    if (readOnly) return;
    commit((prev) => {
      if (prev.columns[0]?.id === colId) return prev;
      const nextCols = prev.columns.filter((c) => c.id !== colId);
      const nextRows = prev.rows.map((r) => {
        const nextCells = { ...r.cells };
        delete nextCells[colId];
        return { ...r, cells: nextCells };
      });
      return {
        ...prev,
        columns: nextCols,
        rows: nextRows,
        sortColId: prev.sortColId === colId ? null : prev.sortColId,
        groupByColId: prev.groupByColId === colId ? undefined : prev.groupByColId,
      };
    });
    setOpenColMenuId(null);
  };

  const addOptionToColumn = (colId: string) => {
    if (readOnly) return;
    const clean = newOptionDraft.trim();
    if (!clean) return;
    const opt: DatabaseOption = {
      id: makePageItemId('opt'),
      label: clean,
      color: newOptionColor,
    };
    commit((prev) => ({
      ...prev,
      columns: prev.columns.map((c) =>
        c.id === colId ? { ...c, options: [...(c.options ?? []), opt] } : c,
      ),
    }));
    setNewOptionDraft('');
  };

  const removeOptionFromColumn = (colId: string, optId: string) => {
    if (readOnly) return;
    commit((prev) => ({
      ...prev,
      columns: prev.columns.map((c) =>
        c.id === colId
          ? { ...c, options: (c.options ?? []).filter((o) => o.id !== optId) }
          : c,
      ),
      rows: prev.rows.map((r) =>
        r.cells[colId] === optId ? { ...r, cells: { ...r.cells, [colId]: '' } } : r,
      ),
    }));
  };

  const toggleSort = (colId: string) => {
    commit((prev) => {
      if (prev.sortColId !== colId) {
        return { ...prev, sortColId: colId, sortDir: 'asc' };
      }
      if (prev.sortDir === 'asc') {
        return { ...prev, sortDir: 'desc' };
      }
      return { ...prev, sortColId: null, sortDir: 'asc' };
    });
  };

  const handleExportCsv = () => {
    const csv = exportDatabaseToCsv(data);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (note.title.trim() || 'base-de-dados')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/gi, '-');
    a.href = url;
    a.download = `${safeName}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify?.('CSV exportado com sucesso');
  };

  const handleImportCsv = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;
    const imported = importCsvIntoDatabase(decodeCsvBytes(await file.arrayBuffer()));
    if (!imported) {
      onNotify?.('Este CSV está vazio: nada foi alterado');
      return;
    }
    if (
      data.rows.length > 0 &&
      !window.confirm(
        `Importar substitui a base inteira: ${data.rows.length} ${data.rows.length === 1 ? 'registro sai' : 'registros saem'} e ${imported.rows.length} ${imported.rows.length === 1 ? 'entra' : 'entram'}. Continuar?`,
      )
    ) {
      return;
    }
    commit(imported);
    onNotify?.(`CSV importado (${imported.rows.length} registros)`);
  };

  const handleOpenRowNote = (row: DatabaseRow) => {
    if (row.linkedNoteId) {
      const exists = allNotes.find((n) => n.id === row.linkedNoteId && !n.trashedAt);
      if (exists) {
        onSelectNote(exists.id);
        return;
      }
    }
    const linkRow = (noteId: string) =>
      commit((prev) => ({
        ...prev,
        rows: prev.rows.map((r) => (r.id === row.id ? { ...r, linkedNoteId: noteId } : r)),
      }));
    const typed = String(row.cells[titleCol.id] ?? '').trim();
    const rowTitle = typed || 'Novo item';
    const matchByTitle = typed
      ? allNotes.find(
          (n) => n.id !== note.id && !n.trashedAt && n.title.trim().toLowerCase() === typed.toLowerCase(),
        )
      : undefined;
    if (matchByTitle) {
      linkRow(matchByTitle.id);
      onSelectNote(matchByTitle.id);
      return;
    }
    if (onCreateLinkedNote) {
      // Keep the link by id, so renaming the row or the page later does not lose it.
      const createdId = onCreateLinkedNote(rowTitle);
      if (createdId) linkRow(createdId);
    }
  };

  const handleBoardDrop = (e: DragEvent, targetOptId: string) => {
    e.preventDefault();
    setDropBucketId(null);
    if (!dragRowId || !activeGroupCol || readOnly) return;
    updateCell(dragRowId, activeGroupCol.id, targetOptId === '__empty__' ? '' : targetOptId);
    setDragRowId(null);
  };

  const hasAnySummary = data.columns.some((c) => c.summary && c.summary !== 'none');

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container spec-page-container--board db-page">
        <header className="spec-page-header">
          <div className="spec-page-title-row">
            <input
              type="text"
              className="spec-title-input"
              value={note.title}
              readOnly={readOnly}
              placeholder="Base de Dados sem título"
              onChange={(e) => onUpdateTitle(e.target.value)}
              aria-label="Título da Base de Dados"
            />
            <div className="spec-header-actions">
              <div className="kanban-search-box">
                <SearchIcon size={14} />
                <input
                  type="text"
                  placeholder="Filtrar registros…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Filtrar registros da base"
                />
              </div>

              <SegmentedControl
                options={[
                  { value: 'table' as const, label: 'Tabela' },
                  { value: 'board' as const, label: 'Quadro' },
                ]}
                value={activeView}
                onChange={setView}
                ariaLabel="Modo de visualização da base"
                role="group"
              />

              {!readOnly && (
                <>
                  <button type="button" className="spec-primary-btn" onClick={() => addRow()}>
                    <PlusIcon size={14} />
                    <span>Registro</span>
                  </button>

                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() => addColumn('text')}
                    title="Adicionar nova coluna"
                  >
                    <PlusIcon size={14} />
                    <span>Coluna</span>
                  </button>

                  <input
                    ref={csvInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    hidden
                    onChange={handleImportCsv}
                  />
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() => csvInputRef.current?.click()}
                    title="Importar planilha CSV"
                  >
                    <UploadIcon size={14} />
                    <span>Importar</span>
                  </button>
                </>
              )}

              <button
                type="button"
                className="spec-ghost-btn"
                onClick={handleExportCsv}
                title="Exportar CSV"
              >
                <DownloadIcon size={14} />
                <span>CSV</span>
              </button>

              {!readOnly && (
                <button
                  type="button"
                  className="spec-ghost-btn spec-subpage-btn"
                  onClick={onCreateSubpage}
                  title="Criar subpágina"
                >
                  <FilePlusIcon size={14} />
                  <span>Subpágina</span>
                </button>
              )}
            </div>
          </div>

          <div className="db-toolbar-row">
            <div className="db-filter-pills">
              {filterCol && filterCol.options && filterCol.options.length > 0 && (
                <>
                  <button
                    type="button"
                    className={`db-filter-pill${filterOptionId === 'all' ? ' is-active' : ''}`}
                    onClick={() => setFilterOptionId('all')}
                  >
                    Todos ({data.rows.length})
                  </button>
                  {filterCol.options.map((opt) => {
                    const count = data.rows.filter((r) => r.cells[filterCol.id] === opt.id).length;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`db-filter-pill db-opt--${opt.color}${
                          filterOptionId === opt.id ? ' is-active' : ''
                        }`}
                        onClick={() =>
                          setFilterOptionId((prev) => (prev === opt.id ? 'all' : opt.id))
                        }
                      >
                        <span className="db-opt-dot" />
                        <span>{opt.label}</span>
                        <span className="db-filter-count">{count}</span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>

            <div className="db-toolbar-right">
              {activeView === 'board' && groupableCols.length > 1 && (
                <label className="db-inline-select">
                  <span>Agrupar:</span>
                  <select
                    value={activeGroupCol?.id ?? ''}
                    onChange={(e) =>
                      commit((prev) => ({ ...prev, groupByColId: e.target.value }))
                    }
                  >
                    {groupableCols.map((col) => (
                      <option key={col.id} value={col.id}>
                        {col.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="db-inline-select">
                <span>Ordenar:</span>
                <select
                  value={data.sortColId ?? ''}
                  onChange={(e) =>
                    commit((prev) => ({
                      ...prev,
                      sortColId: e.target.value || null,
                    }))
                  }
                >
                  <option value="">Manual</option>
                  {data.columns.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.name}
                    </option>
                  ))}
                </select>
              </label>

              {data.sortColId && (
                <button
                  type="button"
                  className="db-sort-dir-btn"
                  onClick={() =>
                    commit((prev) => ({
                      ...prev,
                      sortDir: prev.sortDir === 'desc' ? 'asc' : 'desc',
                    }))
                  }
                  title="Alternar direção da ordenação"
                >
                  {data.sortDir === 'desc' ? '↓ Z–A' : '↑ A–Z'}
                </button>
              )}
            </div>
          </div>
        </header>

        {activeView === 'table' ? (
          <div className="db-table-wrap">
            <table className="db-table">
              <thead>
                <tr>
                  {data.columns.map((col, colIdx) => {
                    const isSorted = data.sortColId === col.id;
                    const isMenuOpen = openColMenuId === col.id;
                    const ColumnIcon = COLUMN_TYPE_ICONS[col.type] ?? TypeIcon;
                    return (
                      <th
                        key={col.id}
                        className={`db-th${col.type === 'number' ? ' db-th--num' : ''}${
                          col.type === 'checkbox' ? ' db-th--check' : ''
                        }`}
                      >
                        <div className="db-th-inner">
                          <button
                            type="button"
                            className="db-th-btn"
                            onClick={() => setOpenColMenuId(isMenuOpen ? null : col.id)}
                            title="Configurar coluna"
                          >
                            <span className="db-th-glyph" aria-hidden="true">
                              <ColumnIcon size={12} />
                            </span>
                            <span className="db-th-name">{col.name}</span>
                            <ChevronDownIcon size={12} />
                          </button>
                          <button
                            type="button"
                            className={`db-th-sort${isSorted ? ' is-sorted' : ''}`}
                            onClick={() => toggleSort(col.id)}
                            title={`Ordenar por ${col.name}`}
                            aria-label={`Ordenar por ${col.name}`}
                          >
                            {isSorted ? (
                              data.sortDir === 'desc' ? <ArrowDownIcon size={12} /> : <ArrowUpIcon size={12} />
                            ) : (
                              <SortIcon size={12} />
                            )}
                          </button>
                        </div>

                        {isMenuOpen && !readOnly && (
                          <div ref={colMenuRef} className="db-col-popover" role="dialog">
                            <label className="db-pop-field">
                              <span>Nome da coluna</span>
                              <input
                                type="text"
                                value={col.name}
                                onChange={(e) => updateColumn(col.id, { name: e.target.value })}
                              />
                            </label>

                            {colIdx > 0 && (
                              <label className="db-pop-field">
                                <span>Tipo de dado</span>
                                <select
                                  value={col.type}
                                  onChange={(e) =>
                                    changeColumnType(col.id, e.target.value as DatabaseColumnType)
                                  }
                                >
                                  {COLUMN_TYPE_LABELS.map((item) => (
                                    <option key={item.type} value={item.type}>
                                      {item.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}

                            <label className="db-pop-field">
                              <span>Cálculo no rodapé</span>
                              <select
                                value={col.summary ?? 'none'}
                                onChange={(e) =>
                                  updateColumn(col.id, {
                                    summary: e.target.value as DatabaseSummaryKind,
                                  })
                                }
                              >
                                {SUMMARY_LABELS.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.label}
                                  </option>
                                ))}
                              </select>
                            </label>

                            {(col.type === 'status' || col.type === 'select') && (
                              <div className="db-pop-options">
                                <span className="db-pop-subtitle">Opções</span>
                                <div className="db-pop-opt-list">
                                  {(col.options ?? []).map((opt) => (
                                    <div key={opt.id} className="db-pop-opt-row">
                                      <span className={`db-badge db-opt--${opt.color}`}>
                                        <span className="db-opt-dot" />
                                        {opt.label}
                                      </span>
                                      <button
                                        type="button"
                                        className="icon-btn"
                                        onClick={() => removeOptionFromColumn(col.id, opt.id)}
                                        aria-label={`Remover opção ${opt.label}`}
                                      >
                                        <CloseIcon size={12} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                                <div className="db-pop-opt-add">
                                  <input
                                    type="text"
                                    placeholder="Nova opção…"
                                    value={newOptionDraft}
                                    onChange={(e) => setNewOptionDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        addOptionToColumn(col.id);
                                      }
                                    }}
                                  />
                                  <select
                                    value={newOptionColor}
                                    onChange={(e) =>
                                      setNewOptionColor(e.target.value as DatabaseOptionColor)
                                    }
                                    aria-label="Cor da opção"
                                  >
                                    {OPTION_COLORS.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.label}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    className="spec-primary-btn"
                                    onClick={() => addOptionToColumn(col.id)}
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            )}

                            {colIdx > 0 && (
                              <div className="db-pop-foot">
                                <div className="db-pop-move">
                                  <button
                                    type="button"
                                    className="spec-ghost-btn"
                                    disabled={colIdx <= 1}
                                    onClick={() => moveColumn(col.id, -1)}
                                    title="Mover coluna para a esquerda"
                                  >
                                    <ArrowLeftIcon size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    className="spec-ghost-btn"
                                    disabled={colIdx >= data.columns.length - 1}
                                    onClick={() => moveColumn(col.id, 1)}
                                    title="Mover coluna para a direita"
                                  >
                                    <ArrowRightIcon size={12} />
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  className="db-danger-btn"
                                  onClick={() => deleteColumn(col.id)}
                                >
                                  <TrashIcon size={12} />
                                  <span>Excluir</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </th>
                    );
                  })}
                  {!readOnly && (
                    <th className="db-th db-th--actions">
                      <button
                        type="button"
                        className="db-add-col-btn"
                        onClick={() => addColumn('text')}
                        title="Nova coluna"
                        aria-label="Nova coluna"
                      >
                        <PlusIcon size={12} />
                      </button>
                    </th>
                  )}
                </tr>
              </thead>

              <tbody>
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={data.columns.length + (readOnly ? 0 : 1)} className="db-empty-cell">
                      <EmptyStateArt
                        kind={normalizedQuery || filterOptionId !== 'all' ? 'search-empty' : 'blank-page'}
                        size={74}
                      />
                      <span>
                        {normalizedQuery || filterOptionId !== 'all'
                          ? 'Nenhum registro corresponde ao filtro atual.'
                          : 'Esta base ainda não possui registros.'}
                      </span>
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row) => (
                    <tr key={row.id} className="db-tr">
                      {data.columns.map((col) => {
                        const rawVal = row.cells[col.id];
                        if (col.type === 'title') {
                          return (
                            <td key={col.id} className="db-td db-td--title">
                              <div className="db-title-cell">
                                <input
                                  type="text"
                                  className="db-cell-input db-cell-input--title"
                                  readOnly={readOnly}
                                  placeholder="Sem título"
                                  value={typeof rawVal === 'string' ? rawVal : ''}
                                  onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                                />
                                {onCreateLinkedNote && (
                                  <button
                                    type="button"
                                    className="db-open-page-btn"
                                    onClick={() => handleOpenRowNote(row)}
                                    title="Abrir página vinculada"
                                  >
                                    <FileDocIcon size={12} />
                                    <span>Abrir</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        }

                        if (col.type === 'checkbox') {
                          const checked = Boolean(rawVal);
                          return (
                            <td key={col.id} className="db-td db-td--check">
                              <button
                                type="button"
                                disabled={readOnly}
                                className={`routine-check${checked ? ' is-checked' : ''}`}
                                onClick={() => updateCell(row.id, col.id, !checked)}
                                aria-label={col.name}
                                aria-pressed={checked}
                              >
                                {checked && <CheckIcon size={12} />}
                              </button>
                            </td>
                          );
                        }

                        if (col.type === 'number') {
                          return (
                            <td key={col.id} className="db-td db-td--num">
                              <input
                                type="number"
                                step="any"
                                className="db-cell-input db-cell-input--num"
                                readOnly={readOnly}
                                placeholder="—"
                                value={typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : ''}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  updateCell(
                                    row.id,
                                    col.id,
                                    v === '' ? null : Number(v),
                                  );
                                }}
                              />
                            </td>
                          );
                        }

                        if (col.type === 'date') {
                          return (
                            <td key={col.id} className="db-td">
                              <input
                                type="date"
                                className="db-cell-input db-cell-input--date"
                                aria-label={col.name}
                                readOnly={readOnly}
                                value={typeof rawVal === 'string' ? rawVal : ''}
                                onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                              />
                            </td>
                          );
                        }

                        if (col.type === 'status' || col.type === 'select') {
                          const selectedOpt = col.options?.find((o) => o.id === rawVal);
                          return (
                            <td key={col.id} className="db-td">
                              <div className="db-select-cell">
                                <span
                                  className={`db-badge ${
                                    selectedOpt ? `db-opt--${selectedOpt.color}` : 'db-opt--empty'
                                  }`}
                                >
                                  {selectedOpt && <span className="db-opt-dot" />}
                                  <span>{selectedOpt ? selectedOpt.label : 'Selecionar…'}</span>
                                </span>
                                {!readOnly && (
                                  <select
                                    className="db-native-overlay-select"
                                    value={typeof rawVal === 'string' ? rawVal : ''}
                                    onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                                    aria-label={col.name}
                                  >
                                    <option value="">— Vazio —</option>
                                    {(col.options ?? []).map((o) => (
                                      <option key={o.id} value={o.id}>
                                        {o.label}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            </td>
                          );
                        }

                        if (col.type === 'url') {
                          const urlStr = typeof rawVal === 'string' ? rawVal.trim() : '';
                          const validHref = urlStr && isSafeLinkUrl(urlStr) ? urlStr : null;
                          return (
                            <td key={col.id} className="db-td">
                              <div className="db-url-cell">
                                <input
                                  type="url"
                                  className="db-cell-input"
                                  readOnly={readOnly}
                                  placeholder="https://…"
                                  value={typeof rawVal === 'string' ? rawVal : ''}
                                  onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                                />
                                {validHref && (
                                  <a
                                    href={validHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="db-url-open"
                                    title="Abrir link"
                                  >
                                    <ExternalLinkIcon size={12} />
                                  </a>
                                )}
                              </div>
                            </td>
                          );
                        }

                        return (
                          <td key={col.id} className="db-td">
                            <input
                              type="text"
                              className="db-cell-input"
                              readOnly={readOnly}
                              placeholder="—"
                              value={typeof rawVal === 'string' ? rawVal : ''}
                              onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                            />
                          </td>
                        );
                      })}

                      {!readOnly && (
                        <td className="db-td db-td--actions">
                          <div className="db-row-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => duplicateRow(row.id)}
                              title="Duplicar registro"
                              aria-label="Duplicar registro"
                            >
                              <CopyIcon size={12} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              onClick={() => deleteRow(row.id)}
                              title="Excluir registro"
                              aria-label="Excluir registro"
                            >
                              <TrashIcon size={12} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>

              {hasAnySummary && (
                <tfoot>
                  <tr className="db-tfoot-row">
                    {data.columns.map((col) => (
                      <td
                        key={col.id}
                        className={`db-tfoot-td${col.type === 'number' ? ' db-tfoot-td--num' : ''}`}
                      >
                        {computeSummaryText(col, visibleRows)}
                      </td>
                    ))}
                    {!readOnly && <td className="db-tfoot-td" />}
                  </tr>
                </tfoot>
              )}
            </table>

            {!readOnly && (
              <button type="button" className="db-add-row-bar" onClick={() => addRow()}>
                <PlusIcon size={12} />
                <span>Novo registro</span>
              </button>
            )}
          </div>
        ) : !activeGroupCol ? (
          <div className="folder-empty-box">
            <EmptyStateArt kind="project-folder" size={92} />
            <p className="folder-empty-title">Adicione uma coluna de Status ou Tag</p>
            <p className="folder-empty-sub">
              A visualização em Quadro agrupa seus registros automaticamente por qualquer coluna de Status ou Tag.
            </p>
            {!readOnly && (
              <button
                type="button"
                className="spec-primary-btn"
                onClick={() => addColumn('status')}
              >
                <PlusIcon size={12} />
                <span>Criar coluna de Status</span>
              </button>
            )}
          </div>
        ) : (
          <div className="kanban-board db-board" role="region" aria-label="Quadro da Base de Dados">
            {[
              ...(activeGroupCol.options ?? []),
              ...(visibleRows.some((r) => !r.cells[activeGroupCol.id])
                ? [{ id: '__empty__', label: 'Sem classificação', color: 'slate' as const }]
                : []),
            ].map((bucket) => {
              const bucketRows = visibleRows.filter((r) => {
                const val = r.cells[activeGroupCol.id];
                return bucket.id === '__empty__' ? !val : val === bucket.id;
              });
              const draftText = boardDrafts[bucket.id] ?? '';
              return (
                <section
                  key={bucket.id}
                  className={`kanban-column${dropBucketId === bucket.id ? ' kanban-column--drop' : ''}`}
                  onDragOver={(e) => {
                    if (readOnly) return;
                    e.preventDefault();
                    setDropBucketId(bucket.id);
                  }}
                  onDragLeave={() => {
                    if (dropBucketId === bucket.id) setDropBucketId(null);
                  }}
                  onDrop={(e) => handleBoardDrop(e, bucket.id)}
                >
                  <div className="kanban-col-header">
                    <span className={`db-badge db-opt--${bucket.color}`}>
                      <span className="db-opt-dot" />
                      <span>{bucket.label}</span>
                    </span>
                    <span className="kanban-col-count">{bucketRows.length}</span>
                  </div>

                  <div className="kanban-cards">
                    {bucketRows.map((row) => {
                      const rowTitle = String(row.cells[titleCol.id] ?? '').trim() || 'Sem título';
                      return (
                        <article
                          key={row.id}
                          data-item={row.id}
                          className="kanban-card db-board-card"
                          draggable={!readOnly}
                          onDragStart={() => setDragRowId(row.id)}
                          onDragEnd={() => {
                            setDragRowId(null);
                            setDropBucketId(null);
                          }}
                        >
                          <div className="db-board-card-top">
                            <input
                              type="text"
                              readOnly={readOnly}
                              className="db-board-card-title"
                              value={String(row.cells[titleCol.id] ?? '')}
                              placeholder="Sem título"
                              onChange={(e) => updateCell(row.id, titleCol.id, e.target.value)}
                            />
                            {!readOnly && (
                              <button
                                type="button"
                                className="icon-btn"
                                onClick={() => deleteRow(row.id)}
                                title={`Remover ${rowTitle}`}
                              >
                                <CloseIcon size={12} />
                              </button>
                            )}
                          </div>

                          <div className="db-board-card-props">
                            {data.columns.slice(1).map((col) => {
                              if (col.id === activeGroupCol.id) return null;
                              const v = row.cells[col.id];
                              if (col.type === 'checkbox') {
                                return (
                                  <button
                                    key={col.id}
                                    type="button"
                                    disabled={readOnly}
                                    className={`db-board-prop-chip${v ? ' is-checked' : ''}`}
                                    onClick={() => updateCell(row.id, col.id, !v)}
                                  >
                                    {v ? <CheckSquareIcon size={12} /> : <SquareIcon size={12} />}
                                    <span>{col.name}</span>
                                  </button>
                                );
                              }
                              const display = formatDatabaseCellDisplay(col, v ?? '');
                              if (!display) return null;
                              if (col.type === 'select' || col.type === 'status') {
                                const opt = col.options?.find((o) => o.id === v);
                                return (
                                  <span
                                    key={col.id}
                                    className={`db-badge db-opt--${opt?.color ?? 'slate'}`}
                                  >
                                    {display}
                                  </span>
                                );
                              }
                              return (
                                <span key={col.id} className="db-board-prop-chip">
                                  <span className="db-board-prop-name">{col.name}:</span>
                                  <span>{display}</span>
                                </span>
                              );
                            })}
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {!readOnly && (
                    <form
                      className="kanban-add-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const text = draftText.trim();
                        if (!text) return;
                        addRow({
                          [titleCol.id]: text,
                          [activeGroupCol.id]: bucket.id === '__empty__' ? '' : bucket.id,
                        });
                        setBoardDrafts((prev) => ({ ...prev, [bucket.id]: '' }));
                      }}
                    >
                      <input
                        type="text"
                        className="kanban-add-input"
                        placeholder="+ Novo registro…"
                        value={draftText}
                        onChange={(e) =>
                          setBoardDrafts((prev) => ({ ...prev, [bucket.id]: e.target.value }))
                        }
                      />
                    </form>
                  )}
                </section>
              );
            })}
          </div>
        )}

        <SubpageFooterStrip
          subpages={childSubpages}
          onSelectNote={onSelectNote}
          onCreateSubpage={onCreateSubpage}
        />
      </div>
    </div>
  );
}
