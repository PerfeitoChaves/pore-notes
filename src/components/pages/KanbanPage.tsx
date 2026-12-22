import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { parseInline } from '../../lib/markdown';
import {
  makePageItemId,
  parseKanbanData,
  type KanbanCard,
  type KanbanPriority,
} from '../../lib/pageTypes';
import type { Note } from '../../types/note';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CloseIcon,
  FilePlusIcon,
  PlusIcon,
  SearchIcon,
} from '../Icons';
import { MarkdownInline } from '../MarkdownInline';
import { SegmentedControl } from '../SegmentedControl';
import { SubpageFooterStrip, useNoteJsonState } from './useNoteJsonState';

interface KanbanPageProps {
  note: Note;
  allNotes?: Note[];
  childSubpages: Note[];
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
  onSelectNote: (id: string) => void;
  onCreateLinkedNote?: (title: string) => void;
}

const PRIORITY_LABEL: Record<KanbanPriority, string> = {
  high: 'Alta',
  medium: 'Média',
  low: 'Baixa',
};

export function KanbanPage({
  note,
  allNotes = [],
  childSubpages,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
  onSelectNote,
  onCreateLinkedNote,
}: KanbanPageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseKanbanData,
    onUpdateContent,
  );
  const [priorityFilter, setPriorityFilter] = useState<'all' | KanbanPriority>('all');
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [editingCard, setEditingCard] = useState<{ colId: string; cardId: string } | null>(null);
  const [dragState, setDragState] = useState<{ cardId: string; fromColId: string } | null>(null);
  const [dropColId, setDropColId] = useState<string | null>(null);

  const normalizedQuery = query.trim().toLowerCase();

  const totalCards = useMemo(
    () => data.columns.reduce((sum, c) => sum + c.cards.length, 0),
    [data.columns],
  );

  const addColumn = () => {
    commit((prev) => ({
      columns: [
        ...prev.columns,
        { id: makePageItemId('col'), title: `Coluna ${prev.columns.length + 1}`, cards: [] },
      ],
    }));
  };

  const updateColumnTitle = (colId: string, title: string) => {
    commit((prev) => ({
      columns: prev.columns.map((c) => (c.id === colId ? { ...c, title } : c)),
    }));
  };

  const deleteColumn = (colId: string) => {
    if (data.columns.length <= 1) return;
    const col = data.columns.find((c) => c.id === colId);
    const count = col?.cards.length ?? 0;
    if (
      count > 0 &&
      !window.confirm(
        `Excluir a coluna "${col?.title || 'sem nome'}" e ${count === 1 ? 'o cartão dentro dela' : `os ${count} cartões dentro dela`}? (Ctrl+Z desfaz)`,
      )
    ) {
      return;
    }
    commit((prev) => ({
      columns: prev.columns.filter((c) => c.id !== colId),
    }));
  };

  const handleAddCard = (e: FormEvent, colId: string) => {
    e.preventDefault();
    const title = (drafts[colId] ?? '').trim();
    if (!title) return;
    const card: KanbanCard = {
      id: makePageItemId('card'),
      title,
      priority: 'medium',
    };
    commit((prev) => ({
      columns: prev.columns.map((c) =>
        c.id === colId ? { ...c, cards: [...c.cards, card] } : c,
      ),
    }));
    setDrafts((prev) => ({ ...prev, [colId]: '' }));
  };

  const updateCard = (colId: string, cardId: string, patch: Partial<KanbanCard>) => {
    commit((prev) => ({
      columns: prev.columns.map((c) =>
        c.id === colId
          ? {
              ...c,
              cards: c.cards.map((k) => (k.id === cardId ? { ...k, ...patch } : k)),
            }
          : c,
      ),
    }));
  };

  const deleteCard = (colId: string, cardId: string) => {
    if (editingCard?.cardId === cardId) setEditingCard(null);
    commit((prev) => ({
      columns: prev.columns.map((c) =>
        c.id === colId ? { ...c, cards: c.cards.filter((k) => k.id !== cardId) } : c,
      ),
    }));
  };

  const moveCardToColumn = (
    cardId: string,
    fromColId: string,
    toColId: string,
    beforeCardId?: string,
  ) => {
    if (beforeCardId === cardId) return;
    commit((prev) => {
      let movingCard: KanbanCard | null = null;
      const stripped = prev.columns.map((col) => {
        if (col.id !== fromColId) return col;
        const found = col.cards.find((k) => k.id === cardId);
        if (found) movingCard = found;
        return { ...col, cards: col.cards.filter((k) => k.id !== cardId) };
      });
      if (!movingCard) return prev;

      return {
        columns: stripped.map((col) => {
          if (col.id !== toColId) return col;
          const nextCards = [...col.cards];
          // Index is looked up after removing the dragged card, so it is right even
          // when the drop target is filtered or sits below the card in the same column.
          const targetIdx = beforeCardId ? nextCards.findIndex((k) => k.id === beforeCardId) : -1;
          const insertIdx = targetIdx === -1 ? nextCards.length : targetIdx;
          nextCards.splice(insertIdx, 0, movingCard!);
          return { ...col, cards: nextCards };
        }),
      };
    });
  };

  const handleCardDragStart = (e: DragEvent, cardId: string, fromColId: string) => {
    setDragState({ cardId, fromColId });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', cardId);
  };

  const handleDropOnColumn = (e: DragEvent, toColId: string, beforeCardId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragState) return;
    moveCardToColumn(dragState.cardId, dragState.fromColId, toColId, beforeCardId);
    setDragState(null);
    setDropColId(null);
  };

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container spec-page-container--board">
        <header className="spec-page-header">
          <div className="spec-page-title-row">
            <input
              type="text"
              className="spec-title-input"
              value={note.title}
              placeholder="Quadro Kanban sem título"
              onChange={(e) => onUpdateTitle(e.target.value)}
              aria-label="Título do quadro Kanban"
            />
            <div className="spec-header-actions">
              <div className="kanban-search-box">
                <SearchIcon size={14} />
                <input
                  type="text"
                  placeholder="Filtrar cartões…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Filtrar cartões do Kanban"
                />
              </div>

              <SegmentedControl
                options={[
                  { value: 'all' as const, label: 'Todas' },
                  { value: 'high' as const, label: 'Alta' },
                  { value: 'medium' as const, label: 'Média' },
                  { value: 'low' as const, label: 'Baixa' },
                ]}
                value={priorityFilter}
                onChange={setPriorityFilter}
                ariaLabel="Filtrar prioridade"
                role="group"
              />

              <button type="button" className="spec-primary-btn" onClick={addColumn}>
                <PlusIcon size={14} />
                <span>Coluna</span>
              </button>

              <button
                type="button"
                className="spec-ghost-btn spec-subpage-btn"
                onClick={onCreateSubpage}
                title="Criar subpágina"
              >
                <FilePlusIcon size={14} />
                <span>Subpágina</span>
              </button>
            </div>
          </div>
          <div className="spec-meta-line">
            {data.columns.length} {data.columns.length === 1 ? 'coluna' : 'colunas'},{' '}
            {totalCards} {totalCards === 1 ? 'cartão' : 'cartões'}
          </div>
        </header>

        <div className="kanban-board" role="region" aria-label="Colunas do quadro Kanban">
          {data.columns.map((col, colIndex) => {
            const visibleCards = col.cards.filter((card) => {
              if (priorityFilter !== 'all' && card.priority !== priorityFilter) {
                return false;
              }
              if (normalizedQuery) {
                const hay = `${card.title} ${card.description ?? ''} ${card.tag ?? ''}`.toLowerCase();
                if (!hay.includes(normalizedQuery)) return false;
              }
              return true;
            });

            return (
              <section
                key={col.id}
                className={`kanban-column${dropColId === col.id ? ' kanban-column--drop' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropColId(col.id);
                }}
                onDragLeave={() => {
                  if (dropColId === col.id) setDropColId(null);
                }}
                onDrop={(e) => handleDropOnColumn(e, col.id)}
              >
                <div className="kanban-col-header">
                  <input
                    type="text"
                    className="kanban-col-title"
                    value={col.title}
                    onChange={(e) => updateColumnTitle(col.id, e.target.value)}
                    aria-label="Nome da coluna"
                  />
                  <span
                    className="kanban-col-count"
                    title={
                      visibleCards.length !== col.cards.length
                        ? `${visibleCards.length} de ${col.cards.length} cartões visíveis com o filtro`
                        : undefined
                    }
                  >
                    {visibleCards.length !== col.cards.length
                      ? `${visibleCards.length}/${col.cards.length}`
                      : col.cards.length}
                  </span>
                  {data.columns.length > 1 && (
                    <button
                      type="button"
                      className="pore-block-remove"
                      onClick={() => deleteColumn(col.id)}
                      title="Excluir coluna"
                      aria-label="Excluir coluna"
                    >
                      <CloseIcon size={12} />
                    </button>
                  )}
                </div>

                <div className="kanban-cards">
                  {visibleCards.map((card) => {
                    const isEditing =
                      editingCard?.colId === col.id && editingCard?.cardId === card.id;
                    return (
                      <div
                        key={card.id}
                        draggable={!isEditing}
                        onDragStart={(e) => handleCardDragStart(e, card.id, col.id)}
                        onDragEnd={() => {
                          setDragState(null);
                          setDropColId(null);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropColId(col.id);
                        }}
                        onDrop={(e) => handleDropOnColumn(e, col.id, card.id)}
                        data-item={card.id}
                        className={`kanban-card${
                          dragState?.cardId === card.id ? ' kanban-card--dragging' : ''
                        }`}
                      >
                        {isEditing ? (
                          <div className="kanban-card-editor">
                            <input
                              type="text"
                              className="kanban-edit-input"
                              value={card.title}
                              onChange={(e) =>
                                updateCard(col.id, card.id, { title: e.target.value })
                              }
                              aria-label="Título do cartão"
                            />
                            <textarea
                              rows={2}
                              className="kanban-edit-textarea"
                              placeholder="Descrição opcional…"
                              value={card.description ?? ''}
                              onChange={(e) =>
                                updateCard(col.id, card.id, { description: e.target.value })
                              }
                            />
                            <div className="kanban-edit-row">
                              <select
                                value={card.priority}
                                onChange={(e) =>
                                  updateCard(col.id, card.id, {
                                    priority: e.target.value as KanbanPriority,
                                  })
                                }
                                aria-label="Prioridade"
                              >
                                <option value="low">Baixa</option>
                                <option value="medium">Média</option>
                                <option value="high">Alta</option>
                              </select>
                              <input
                                type="text"
                                placeholder="Tag"
                                value={card.tag ?? ''}
                                onChange={(e) =>
                                  updateCard(col.id, card.id, { tag: e.target.value })
                                }
                                aria-label="Tag"
                              />
                              <input
                                type="date"
                                value={card.dueDate ?? ''}
                                onChange={(e) =>
                                  updateCard(col.id, card.id, { dueDate: e.target.value })
                                }
                                aria-label="Prazo"
                              />
                            </div>
                            <div className="kanban-edit-footer">
                              <button
                                type="button"
                                className="spec-primary-btn"
                                onClick={() => setEditingCard(null)}
                              >
                                Concluir
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="kanban-card-top">
                              <span className="kanban-card-title">
                                <MarkdownInline
                                  nodes={parseInline(card.title)}
                                  allNotes={allNotes}
                                  onSelectNote={onSelectNote}
                                  onCreateLinkedNote={onCreateLinkedNote}
                                  keyPrefix={`kb-title-${card.id}`}
                                />
                              </span>
                              <div className="kanban-card-actions">
                                {colIndex > 0 && (
                                  <button
                                    type="button"
                                    className="spec-icon-mini"
                                    onClick={() =>
                                      moveCardToColumn(
                                        card.id,
                                        col.id,
                                        data.columns[colIndex - 1].id,
                                      )
                                    }
                                    title={`Mover para ${data.columns[colIndex - 1].title}`}
                                    aria-label="Mover cartão para coluna anterior"
                                  >
                                    <ArrowLeftIcon size={12} />
                                  </button>
                                )}
                                {colIndex < data.columns.length - 1 && (
                                  <button
                                    type="button"
                                    className="spec-icon-mini"
                                    onClick={() =>
                                      moveCardToColumn(
                                        card.id,
                                        col.id,
                                        data.columns[colIndex + 1].id,
                                      )
                                    }
                                    title={`Mover para ${data.columns[colIndex + 1].title}`}
                                    aria-label="Mover cartão para próxima coluna"
                                  >
                                    <ArrowRightIcon size={12} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="spec-subtle-btn"
                                  onClick={() => setEditingCard({ colId: col.id, cardId: card.id })}
                                >
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  className="pore-block-remove"
                                  onClick={() => deleteCard(col.id, card.id)}
                                  aria-label="Excluir cartão"
                                >
                                  <CloseIcon size={12} />
                                </button>
                              </div>
                            </div>

                            {card.description && (
                              <p className="kanban-card-desc">
                                <MarkdownInline
                                  nodes={parseInline(card.description)}
                                  allNotes={allNotes}
                                  onSelectNote={onSelectNote}
                                  onCreateLinkedNote={onCreateLinkedNote}
                                  keyPrefix={`kb-desc-${card.id}`}
                                />
                              </p>
                            )}

                            <div className="kanban-card-meta">
                              <span
                                className={`kanban-prio-badge kanban-prio-badge--${card.priority}`}
                              >
                                {PRIORITY_LABEL[card.priority]}
                              </span>
                              {card.tag?.trim() && (
                                <span className="kanban-chip">#{card.tag.trim()}</span>
                              )}
                              {card.dueDate && (
                                <span className="kanban-chip">
                                  {card.dueDate.split('-').reverse().slice(0, 2).join('/')}
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                <form className="kanban-add-form" onSubmit={(e) => handleAddCard(e, col.id)}>
                  <input
                    type="text"
                    className="kanban-add-input"
                    placeholder="Adicionar cartão"
                    value={drafts[col.id] ?? ''}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [col.id]: e.target.value }))
                    }
                    aria-label={`Adicionar cartão em ${col.title}`}
                  />
                </form>
              </section>
            );
          })}
        </div>

        <SubpageFooterStrip
          subpages={childSubpages}
          onSelectNote={onSelectNote}
          onCreateSubpage={onCreateSubpage}
        />
      </div>
    </div>
  );
}
