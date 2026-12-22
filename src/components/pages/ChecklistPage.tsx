import { useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  makePageItemId,
  parseChecklistData,
  type ChecklistItem,
} from '../../lib/pageTypes';
import { extractWikiLinks, resolveWikiLinkNote } from '../../lib/storage';
import type { Note } from '../../types/note';
import { Collapsible } from '../Collapsible';
import {
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  FilePlusIcon,
  FlagIcon,
  GripIcon,
  PlusIcon,
} from '../Icons';
import { PoreMeter } from '../PoreMeter';
import { SegmentedControl } from '../SegmentedControl';
import { SubpageFooterStrip, useNoteJsonState } from './useNoteJsonState';

interface ChecklistPageProps {
  note: Note;
  allNotes?: Note[];
  childSubpages: Note[];
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
  onSelectNote: (id: string) => void;
  onCreateLinkedNote?: (title: string) => void;
}

type ChecklistFilter = 'all' | 'pending' | 'done';

export function ChecklistPage({
  note,
  allNotes = [],
  childSubpages,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
  onSelectNote,
  onCreateLinkedNote,
}: ChecklistPageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseChecklistData,
    onUpdateContent,
  );
  const [filter, setFilter] = useState<ChecklistFilter>('all');
  const [sectionDrafts, setSectionDrafts] = useState<Record<string, string>>({});
  const [dragInfo, setDragInfo] = useState<{ sectionId: string; itemId: string } | null>(
    null,
  );
  const itemInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const stats = useMemo(() => {
    const all = data.sections.flatMap((s) => s.items);
    const done = all.filter((i) => i.done).length;
    const total = all.length;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);
    return { done, total, pct };
  }, [data.sections]);

  const addSection = () => {
    commit((prev) => ({
      sections: [
        ...prev.sections,
        { id: makePageItemId('sec'), title: `Seção ${prev.sections.length + 1}`, items: [] },
      ],
    }));
  };

  const updateSectionTitle = (sectionId: string, title: string) => {
    commit((prev) => ({
      sections: prev.sections.map((s) => (s.id === sectionId ? { ...s, title } : s)),
    }));
  };

  const toggleSectionCollapsed = (sectionId: string) => {
    commit((prev) => ({
      sections: prev.sections.map((s) =>
        s.id === sectionId ? { ...s, collapsed: !s.collapsed } : s,
      ),
    }));
  };

  const deleteSection = (sectionId: string) => {
    if (data.sections.length <= 1) return;
    const section = data.sections.find((sec) => sec.id === sectionId);
    const count = section?.items.length ?? 0;
    if (
      count > 0 &&
      !window.confirm(
        `Excluir a seção "${section?.title || 'sem nome'}" e ${count === 1 ? 'o item dentro dela' : `os ${count} itens dentro dela`}? (Ctrl+Z desfaz)`,
      )
    ) {
      return;
    }
    commit((prev) => ({
      sections: prev.sections.filter((s) => s.id !== sectionId),
    }));
  };

  const addItem = (
    sectionId: string,
    text: string,
    insertAfterItemId?: string,
    indent: 0 | 1 = 0,
  ) => {
    const item: ChecklistItem = {
      id: makePageItemId('chk'),
      text,
      done: false,
      indent,
    };
    // A new item is pending: under the "Concluídas" filter it would vanish as soon as it was added.
    if (filter === 'done') setFilter('all');
    commit((prev) => ({
      sections: prev.sections.map((s) => {
        if (s.id !== sectionId) return s;
        if (!insertAfterItemId) {
          return { ...s, collapsed: false, items: [...s.items, item] };
        }
        const idx = s.items.findIndex((i) => i.id === insertAfterItemId);
        const nextItems = [...s.items];
        nextItems.splice(idx === -1 ? nextItems.length : idx + 1, 0, item);
        return { ...s, items: nextItems };
      }),
    }));
    window.requestAnimationFrame(() => {
      itemInputRefs.current.get(item.id)?.focus();
    });
  };

  const handleDraftSubmit = (e: FormEvent, sectionId: string) => {
    e.preventDefault();
    const text = (sectionDrafts[sectionId] ?? '').trim();
    if (!text) return;
    addItem(sectionId, text);
    setSectionDrafts((prev) => ({ ...prev, [sectionId]: '' }));
  };

  const updateItem = (
    sectionId: string,
    itemId: string,
    patch: Partial<ChecklistItem>,
  ) => {
    commit((prev) => ({
      sections: prev.sections.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              items: s.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
            }
          : s,
      ),
    }));
  };

  const deleteItem = (sectionId: string, itemId: string) => {
    commit((prev) => ({
      sections: prev.sections.map((s) =>
        s.id === sectionId
          ? { ...s, items: s.items.filter((it) => it.id !== itemId) }
          : s,
      ),
    }));
  };

  const uncheckAll = () => {
    commit((prev) => ({
      sections: prev.sections.map((s) => ({
        ...s,
        items: s.items.map((it) => ({ ...it, done: false })),
      })),
    }));
  };

  const clearCompleted = () => {
    commit((prev) => ({
      sections: prev.sections.map((s) => ({
        ...s,
        items: s.items.filter((it) => !it.done),
      })),
    }));
  };

  const handleDropOnItem = (e: DragEvent, targetSectionId: string, targetItemId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragInfo) return;
    const { sectionId: fromSec, itemId: dragId } = dragInfo;
    setDragInfo(null);
    if (fromSec === targetSectionId && dragId === targetItemId) return;

    commit((prev) => {
      let moving: ChecklistItem | null = null;
      const stripped = prev.sections.map((s) => {
        if (s.id !== fromSec) return s;
        const found = s.items.find((it) => it.id === dragId);
        if (found) moving = found;
        return { ...s, items: s.items.filter((it) => it.id !== dragId) };
      });
      if (!moving) return prev;

      return {
        sections: stripped.map((s) => {
          if (s.id !== targetSectionId) return s;
          const nextItems = [...s.items];
          if (!targetItemId) {
            nextItems.push(moving!);
          } else {
            const idx = nextItems.findIndex((it) => it.id === targetItemId);
            nextItems.splice(idx === -1 ? nextItems.length : idx, 0, moving!);
          }
          return { ...s, items: nextItems };
        }),
      };
    });
  };

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container spec-page-container--narrow">
        <header className="spec-page-header">
          <div className="spec-page-title-row">
            <input
              type="text"
              className="spec-title-input"
              value={note.title}
              placeholder="Checklist sem título"
              onChange={(e) => onUpdateTitle(e.target.value)}
              aria-label="Título da checklist"
            />
            <button
              type="button"
              className="spec-ghost-btn spec-subpage-btn"
              onClick={onCreateSubpage}
              title="Criar subpágina"
            >
              <FilePlusIcon size={13} />
              <span>Subpágina</span>
            </button>
          </div>

          <div className="checklist-progress-wrap">
            <PoreMeter
              done={stats.done}
              total={stats.total}
              label={`${stats.done} de ${stats.total} concluídas`}
            />
            <span className="checklist-progress-label" aria-hidden="true">
              {stats.total === 0
                ? 'Nenhum item ainda'
                : stats.done === stats.total
                  ? 'Tudo feito'
                  : `${stats.done} de ${stats.total}`}
            </span>
          </div>

          <div className="checklist-toolbar">
            <SegmentedControl<ChecklistFilter>
              options={[
                { value: 'all', label: 'Todas' },
                { value: 'pending', label: 'Pendentes' },
                { value: 'done', label: 'Concluídas' },
              ]}
              value={filter}
              onChange={setFilter}
              ariaLabel="Filtrar itens"
            />

            <div className="checklist-toolbar-actions">
              <button type="button" className="spec-primary-btn" onClick={addSection}>
                <PlusIcon size={13} />
                <span>Seção</span>
              </button>
            </div>
          </div>
        </header>

        <div className="checklist-sections">
          {data.sections.map((section) => {
            const secDone = section.items.filter((i) => i.done).length;
            const visibleItems = section.items.filter((item) => {
              if (filter === 'pending') return !item.done;
              if (filter === 'done') return item.done;
              return true;
            });

            return (
              <section
                key={section.id}
                className="checklist-section"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleDropOnItem(e, section.id)}
              >
                <div className="checklist-section-head">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => toggleSectionCollapsed(section.id)}
                    aria-label={section.collapsed ? 'Expandir seção' : 'Recolher seção'}
                    aria-expanded={!section.collapsed}
                  >
                    <span className={`pore-chevron${!section.collapsed ? ' pore-chevron--open' : ''}`}>
                      <ChevronRightIcon size={14} />
                    </span>
                  </button>

                  <input
                    type="text"
                    className="checklist-section-title"
                    value={section.title}
                    onChange={(e) => updateSectionTitle(section.id, e.target.value)}
                    aria-label="Nome da seção"
                  />

                  <span className="checklist-section-count">
                    {secDone}/{section.items.length}
                  </span>

                  {data.sections.length > 1 && (
                    <button
                      type="button"
                      className="pore-block-remove"
                      onClick={() => deleteSection(section.id)}
                      aria-label="Excluir seção"
                    >
                      <CloseIcon size={12} />
                    </button>
                  )}
                </div>

                <Collapsible open={!section.collapsed}>
                  <div className="checklist-items-body">
                    {visibleItems.map((item) => (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={() =>
                          setDragInfo({ sectionId: section.id, itemId: item.id })
                        }
                        onDragEnd={() => setDragInfo(null)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => handleDropOnItem(e, section.id, item.id)}
                        data-item={item.id}
                        className={`checklist-row${item.done ? ' checklist-row--done' : ''}${
                          item.indent === 1 ? ' checklist-row--sub' : ''
                        }`}
                      >
                        <span className="checklist-grip" title="Arrastar item">
                          <GripIcon size={12} />
                        </span>

                        <button
                          type="button"
                          className={`spec-check-box${item.done ? ' spec-check-box--on' : ''}`}
                          onClick={() =>
                            updateItem(section.id, item.id, { done: !item.done })
                          }
                          aria-label={item.done ? 'Desmarcar item' : 'Marcar item'}
                        >
                          {item.done && <CheckIcon size={11} />}
                        </button>

                        <input
                          ref={(el) => {
                            if (el) itemInputRefs.current.set(item.id, el);
                            else itemInputRefs.current.delete(item.id);
                          }}
                          type="text"
                          className="checklist-item-input"
                          value={item.text}
                          placeholder="Item da checklist…"
                          onChange={(e) =>
                            updateItem(section.id, item.id, { text: e.target.value })
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addItem(section.id, '', item.id, item.indent);
                            } else if (e.key === 'Tab') {
                              e.preventDefault();
                              updateItem(section.id, item.id, {
                                indent: e.shiftKey ? 0 : 1,
                              });
                            } else if (e.key === 'Backspace' && item.text === '') {
                              e.preventDefault();
                              deleteItem(section.id, item.id);
                            }
                          }}
                          aria-label="Texto do item"
                        />

                        {extractWikiLinks(item.text).length > 0 && (
                          <div className="checklist-wikilinks">
                            {extractWikiLinks(item.text).map((target) => {
                              const resolved = resolveWikiLinkNote(target, allNotes);
                              return (
                                <button
                                  key={target}
                                  type="button"
                                  className={`checklist-wikilink-chip${
                                    resolved ? '' : ' md-wikilink--missing'
                                  }`}
                                  onClick={() => {
                                    if (resolved) onSelectNote(resolved.id);
                                    else onCreateLinkedNote?.(target);
                                  }}
                                  title={
                                    resolved
                                      ? `Abrir "${resolved.title.trim() || target}"`
                                      : `Criar página "${target}"`
                                  }
                                >
                                  [[{resolved ? resolved.title.trim() || target : target}]]
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <button
                          type="button"
                          className={`checklist-flag-btn${
                            item.priority ? ' checklist-flag-btn--on' : ''
                          }`}
                          onClick={() =>
                            updateItem(section.id, item.id, { priority: !item.priority })
                          }
                          title="Prioridade alta"
                          aria-label="Alternar prioridade alta"
                        >
                          <FlagIcon size={12} />
                        </button>

                        <button
                          type="button"
                          className="pore-block-remove"
                          onClick={() => deleteItem(section.id, item.id)}
                          aria-label="Excluir item"
                        >
                          <CloseIcon size={12} />
                        </button>
                      </div>
                    ))}

                    <form
                      className="checklist-add-form"
                      onSubmit={(e) => handleDraftSubmit(e, section.id)}
                    >
                      <input
                        type="text"
                        className="checklist-add-input"
                        placeholder="Adicionar item"
                        value={sectionDrafts[section.id] ?? ''}
                        onChange={(e) =>
                          setSectionDrafts((prev) => ({
                            ...prev,
                            [section.id]: e.target.value,
                          }))
                        }
                        aria-label={`Adicionar item em ${section.title}`}
                      />
                    </form>
                  </div>
                </Collapsible>
              </section>
            );
          })}
        </div>

        {stats.done > 0 && (
          <div className="checklist-foot">
            <button type="button" className="spec-subtle-btn" onClick={uncheckAll}>
              Desmarcar tudo
            </button>
            <button type="button" className="spec-subtle-btn" onClick={clearCompleted}>
              Apagar concluídas
            </button>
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
