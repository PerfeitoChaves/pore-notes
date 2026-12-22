import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useBackLayer } from '../../hooks/useBackLayer';
import {
  getChannelIdsInCategory,
  getChannelIdsInFolder,
  getStreamFolderDescendantIds,
  type StreamCategory,
  type StreamChannel,
  type StreamData,
  type StreamFolder,
} from '../../lib/pageTypes';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  EditIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  HashFeedIcon,
  LayersIcon,
  PlusIcon,
} from '../Icons';

export type StreamScope =
  | { kind: 'all' }
  | { kind: 'folder'; id: string }
  | { kind: 'category'; id: string }
  | { kind: 'channel'; id: string };

interface CreateDraft {
  kind: 'folder' | 'category' | 'channel';
  folderId: string | null;
  categoryId: string | null;
}

interface RenameDraft {
  kind: 'folder' | 'category' | 'channel';
  id: string;
  value: string;
}

type DragPayload =
  | { type: 'folder'; id: string }
  | { type: 'category'; id: string }
  | { type: 'channel'; id: string };

interface StreamSidebarProps {
  open: boolean;
  data: StreamData;
  scope: StreamScope;
  onSelectScope: (scope: StreamScope) => void;
  onCreateFolder: (name: string, parentFolderId?: string | null) => void;
  onRenameFolder: (id: string, name: string) => void;
  onToggleFolderCollapse: (id: string) => void;
  onDeleteFolder: (id: string) => void;
  onCreateCategory: (name: string, folderId?: string | null) => void;
  onRenameCategory: (id: string, name: string) => void;
  onToggleCategoryCollapse: (id: string) => void;
  onDeleteCategory: (id: string) => void;
  onCreateChannel: (
    name: string,
    target: { folderId?: string | null; categoryId?: string | null },
  ) => void;
  onRenameChannel: (id: string, name: string) => void;
  onDeleteChannel: (id: string) => void;
  onMoveFolder: (folderId: string, targetParentFolderId: string | null) => void;
  onMoveCategory: (categoryId: string, targetFolderId: string | null) => void;
  onMoveChannel: (
    channelId: string,
    target: { folderId: string | null; categoryId: string | null },
  ) => void;
}

export function StreamSidebar({
  open,
  data,
  scope,
  onSelectScope,
  onCreateFolder,
  onRenameFolder,
  onToggleFolderCollapse,
  onDeleteFolder,
  onCreateCategory,
  onRenameCategory,
  onToggleCategoryCollapse,
  onDeleteCategory,
  onCreateChannel,
  onRenameChannel,
  onDeleteChannel,
  onMoveFolder,
  onMoveCategory,
  onMoveChannel,
}: StreamSidebarProps) {
  const [createDraft, setCreateDraft] = useState<CreateDraft | null>(null);
  const [createName, setCreateName] = useState('');
  const [renameDraft, setRenameDraft] = useState<RenameDraft | null>(null);
  const [dragItem, setDragItem] = useState<DragPayload | null>(null);
  const dragItemRef = useRef<DragPayload | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  // Android's back closes the menu, like Escape. It also cancels an inline create or
  // rename, like Escape, before it can leave the page. A closed rail stays mounted
  // but hidden, so nothing in it counts then.
  useBackLayer(open && addMenuOpen, () => setAddMenuOpen(false));
  useBackLayer(open && createDraft !== null, () => {
    setCreateDraft(null);
    setCreateName('');
  });
  useBackLayer(open && renameDraft !== null, () => setRenameDraft(null));
  const addMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!addMenuOpen) return;
    const handleOutside = (e: globalThis.MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setAddMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [addMenuOpen]);

  const msgCountsByChannel = useMemo(() => {
    const map = new Map<string, number>();
    for (const msg of data.messages) {
      map.set(msg.channelId, (map.get(msg.channelId) ?? 0) + 1);
    }
    return map;
  }, [data.messages]);

  const countForChannelIds = (ids: Set<string>): number => {
    let total = 0;
    for (const cid of ids) {
      total += msgCountsByChannel.get(cid) ?? 0;
    }
    return total;
  };

  const openCreator = (
    kind: CreateDraft['kind'],
    folderId: string | null = null,
    categoryId: string | null = null,
  ) => {
    setCreateDraft({ kind, folderId, categoryId });
    setCreateName('');
  };

  const submitCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!createDraft) return;
    const raw = createName.trim();
    if (!raw) {
      setCreateDraft(null);
      return;
    }
    if (createDraft.kind === 'folder') {
      onCreateFolder(raw, createDraft.folderId);
    } else if (createDraft.kind === 'category') {
      onCreateCategory(raw, createDraft.folderId);
    } else {
      onCreateChannel(raw, {
        folderId: createDraft.folderId,
        categoryId: createDraft.categoryId,
      });
    }
    setCreateDraft(null);
    setCreateName('');
  };

  const submitRename = () => {
    if (!renameDraft) return;
    const next = renameDraft.value.trim();
    if (next) {
      if (renameDraft.kind === 'folder') onRenameFolder(renameDraft.id, next);
      else if (renameDraft.kind === 'category') onRenameCategory(renameDraft.id, next);
      else onRenameChannel(renameDraft.id, next);
    }
    setRenameDraft(null);
  };

  const renderInlineCreator = (
    matchKind: CreateDraft['kind'],
    folderId: string | null,
    categoryId: string | null,
    depth: number,
  ) => {
    if (
      !createDraft ||
      createDraft.kind !== matchKind ||
      createDraft.folderId !== folderId ||
      createDraft.categoryId !== categoryId
    ) {
      return null;
    }
    const placeholder =
      matchKind === 'folder'
        ? 'Nome da pasta…'
        : matchKind === 'category'
          ? 'Nome da categoria…'
          : 'nome-do-canal';

    return (
      <form
        className="stream-inline-form"
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        onSubmit={submitCreate}
      >
        <input
          type="text"
          autoFocus
          value={createName}
          placeholder={placeholder}
          onChange={(e) => setCreateName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setCreateDraft(null);
              setCreateName('');
            }
          }}
          aria-label={placeholder}
        />
      </form>
    );
  };

  const handleDragStart = (e: DragEvent, payload: DragPayload) => {
    dragItemRef.current = payload;
    setDragItem(payload);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify(payload));
  };

  const clearDrag = () => {
    dragItemRef.current = null;
    setDragItem(null);
    setDropTargetKey(null);
  };

  const handleRowKeySelect = (e: KeyboardEvent<HTMLDivElement>, action: () => void) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      action();
    }
  };

  const readDragPayload = (e: DragEvent): DragPayload | null => {
    if (dragItemRef.current) return dragItemRef.current;
    try {
      const raw = e.dataTransfer.getData('text/plain');
      const parsed = JSON.parse(raw) as DragPayload;
      if (parsed && typeof parsed.id === 'string' && typeof parsed.type === 'string') {
        return parsed;
      }
    } catch {
      // Ignore invalid payload
    }
    return null;
  };

  const canDropOnFolder = (payload: DragPayload | null, targetFolderId: string): boolean => {
    if (!payload) return false;
    if (payload.type === 'folder') {
      const descendants = getStreamFolderDescendantIds(data.folders, payload.id);
      return !descendants.has(targetFolderId);
    }
    return true;
  };

  const handleDropOnFolder = (e: DragEvent, targetFolderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = readDragPayload(e);
    clearDrag();
    if (!canDropOnFolder(payload, targetFolderId) || !payload) return;

    if (payload.type === 'folder') {
      onMoveFolder(payload.id, targetFolderId);
    } else if (payload.type === 'category') {
      onMoveCategory(payload.id, targetFolderId);
    } else {
      onMoveChannel(payload.id, { folderId: targetFolderId, categoryId: null });
    }
  };

  const handleDropOnCategory = (e: DragEvent, targetCategoryId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = readDragPayload(e);
    clearDrag();
    if (!payload || payload.type !== 'channel') return;
    onMoveChannel(payload.id, { folderId: null, categoryId: targetCategoryId });
  };

  const handleDropOnRoot = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = readDragPayload(e);
    clearDrag();
    if (!payload) return;
    if (payload.type === 'folder') {
      onMoveFolder(payload.id, null);
    } else if (payload.type === 'category') {
      onMoveCategory(payload.id, null);
    } else {
      onMoveChannel(payload.id, { folderId: null, categoryId: null });
    }
  };

  const renderChannelRow = (ch: StreamChannel, depth: number) => {
    const isActive = scope.kind === 'channel' && scope.id === ch.id;
    const isRenaming = renameDraft?.kind === 'channel' && renameDraft.id === ch.id;
    const msgCount = msgCountsByChannel.get(ch.id) ?? 0;

    return (
      <div
        key={ch.id}
        className={`stream-tree-row stream-tree-row--channel${isActive ? ' is-active' : ''}`}
        style={{ paddingLeft: `${10 + depth * 12}px` }}
        draggable={!isRenaming}
        onDragStart={(e) => handleDragStart(e, { type: 'channel', id: ch.id })}
        onDragEnd={clearDrag}
      >
        {isRenaming ? (
          <form
            className="stream-inline-rename"
            onSubmit={(e) => {
              e.preventDefault();
              submitRename();
            }}
          >
            <input
              type="text"
              autoFocus
              value={renameDraft.value}
              onChange={(e) =>
                setRenameDraft((prev) => (prev ? { ...prev, value: e.target.value } : null))
              }
              onBlur={submitRename}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setRenameDraft(null);
              }}
              aria-label="Renomear canal"
            />
          </form>
        ) : (
          <>
            <div
              role="button"
              tabIndex={0}
              className="stream-tree-select"
              onClick={() => onSelectScope({ kind: 'channel', id: ch.id })}
              onKeyDown={(e) =>
                handleRowKeySelect(e, () => onSelectScope({ kind: 'channel', id: ch.id }))
              }
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="stream-tree-hash">#</span>
              <span className="stream-tree-label">{ch.name}</span>
              {msgCount > 0 && <span className="stream-tree-badge">{msgCount}</span>}
            </div>
            <div className="stream-tree-actions">
              <button
                type="button"
                className="stream-tree-act-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenameDraft({ kind: 'channel', id: ch.id, value: ch.name });
                }}
                title="Renomear canal"
                aria-label={`Renomear canal ${ch.name}`}
              >
                <EditIcon size={12} />
              </button>
              {data.channels.length > 1 && (
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteChannel(ch.id);
                  }}
                  title="Excluir canal"
                  aria-label={`Excluir canal ${ch.name}`}
                >
                  <CloseIcon size={12} />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  const renderCategory = (cat: StreamCategory, depth: number) => {
    const isActive = scope.kind === 'category' && scope.id === cat.id;
    const isRenaming = renameDraft?.kind === 'category' && renameDraft.id === cat.id;
    const isDrop = dropTargetKey === `cat:${cat.id}`;
    const channelsHere = data.channels.filter((ch) => ch.categoryId === cat.id);
    const totalMsgs = countForChannelIds(getChannelIdsInCategory(data, cat.id));

    return (
      <div key={cat.id} className="stream-tree-branch">
        <div
          className={`stream-tree-row stream-tree-row--category${isActive ? ' is-active' : ''}${
            isDrop ? ' is-drop-target' : ''
          }`}
          style={{ paddingLeft: `${6 + depth * 12}px` }}
          draggable={!isRenaming}
          onDragStart={(e) => handleDragStart(e, { type: 'category', id: cat.id })}
          onDragEnd={clearDrag}
          onDragOver={(e) => {
            if (dragItemRef.current?.type === 'channel') {
              e.preventDefault();
              setDropTargetKey(`cat:${cat.id}`);
            }
          }}
          onDragLeave={() => {
            if (dropTargetKey === `cat:${cat.id}`) setDropTargetKey(null);
          }}
          onDrop={(e) => handleDropOnCategory(e, cat.id)}
        >
          <button
            type="button"
            className="stream-tree-chevron"
            onClick={() => onToggleCategoryCollapse(cat.id)}
            aria-label={cat.collapsed ? `Expandir ${cat.name}` : `Recolher ${cat.name}`}
          >
            {cat.collapsed ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}
          </button>

          {isRenaming ? (
            <form
              className="stream-inline-rename"
              onSubmit={(e) => {
                e.preventDefault();
                submitRename();
              }}
            >
              <input
                type="text"
                autoFocus
                value={renameDraft.value}
                onChange={(e) =>
                  setRenameDraft((prev) => (prev ? { ...prev, value: e.target.value } : null))
                }
                onBlur={submitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setRenameDraft(null);
                }}
                aria-label="Renomear categoria"
              />
            </form>
          ) : (
            <>
              <div
                role="button"
                tabIndex={0}
                className="stream-tree-select stream-tree-select--cat"
                onClick={() => onSelectScope({ kind: 'category', id: cat.id })}
                onKeyDown={(e) =>
                  handleRowKeySelect(e, () =>
                    onSelectScope({ kind: 'category', id: cat.id }),
                  )
                }
                title={`Ver todas as mensagens da categoria ${cat.name}`}
              >
                <span className="stream-tree-label">{cat.name}</span>
                {totalMsgs > 0 && <span className="stream-tree-badge">{totalMsgs}</span>}
              </div>
              <div className="stream-tree-actions">
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (cat.collapsed) onToggleCategoryCollapse(cat.id);
                    openCreator('channel', null, cat.id);
                  }}
                  title="Novo canal nesta categoria"
                  aria-label={`Novo canal em ${cat.name}`}
                >
                  <PlusIcon size={12} />
                </button>
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenameDraft({ kind: 'category', id: cat.id, value: cat.name });
                  }}
                  title="Renomear categoria"
                  aria-label={`Renomear categoria ${cat.name}`}
                >
                  <EditIcon size={12} />
                </button>
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteCategory(cat.id);
                  }}
                  title="Remover categoria (canais permanecem)"
                  aria-label={`Remover categoria ${cat.name}`}
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            </>
          )}
        </div>

        {!cat.collapsed && (
          <div className="stream-tree-children">
            {channelsHere.map((ch) => renderChannelRow(ch, depth + 1))}
            {renderInlineCreator('channel', null, cat.id, depth + 1)}
          </div>
        )}
      </div>
    );
  };

  const renderFolder = (folder: StreamFolder, depth: number): ReactNode => {
    const isActive = scope.kind === 'folder' && scope.id === folder.id;
    const isRenaming = renameDraft?.kind === 'folder' && renameDraft.id === folder.id;
    const isDrop = dropTargetKey === `folder:${folder.id}`;

    const childFolders = data.folders.filter((f) => f.parentFolderId === folder.id);
    const childCategories = data.categories.filter((c) => c.folderId === folder.id);
    const directChannels = data.channels.filter(
      (ch) => !ch.categoryId && ch.folderId === folder.id,
    );
    const totalMsgs = countForChannelIds(getChannelIdsInFolder(data, folder.id));

    return (
      <div key={folder.id} className="stream-tree-branch">
        <div
          className={`stream-tree-row stream-tree-row--folder${isActive ? ' is-active' : ''}${
            isDrop ? ' is-drop-target' : ''
          }`}
          style={{ paddingLeft: `${6 + depth * 12}px` }}
          draggable={!isRenaming}
          onDragStart={(e) => handleDragStart(e, { type: 'folder', id: folder.id })}
          onDragEnd={clearDrag}
          onDragOver={(e) => {
            if (canDropOnFolder(dragItemRef.current, folder.id)) {
              e.preventDefault();
              setDropTargetKey(`folder:${folder.id}`);
            }
          }}
          onDragLeave={() => {
            if (dropTargetKey === `folder:${folder.id}`) setDropTargetKey(null);
          }}
          onDrop={(e) => handleDropOnFolder(e, folder.id)}
        >
          <button
            type="button"
            className="stream-tree-chevron"
            onClick={() => onToggleFolderCollapse(folder.id)}
            aria-label={
              folder.collapsed ? `Expandir pasta ${folder.name}` : `Recolher pasta ${folder.name}`
            }
          >
            {folder.collapsed ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}
          </button>

          {isRenaming ? (
            <form
              className="stream-inline-rename"
              onSubmit={(e) => {
                e.preventDefault();
                submitRename();
              }}
            >
              <input
                type="text"
                autoFocus
                value={renameDraft.value}
                onChange={(e) =>
                  setRenameDraft((prev) => (prev ? { ...prev, value: e.target.value } : null))
                }
                onBlur={submitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setRenameDraft(null);
                }}
                aria-label="Renomear pasta"
              />
            </form>
          ) : (
            <>
              <div
                role="button"
                tabIndex={0}
                className="stream-tree-select"
                onClick={() => onSelectScope({ kind: 'folder', id: folder.id })}
                onKeyDown={(e) =>
                  handleRowKeySelect(e, () =>
                    onSelectScope({ kind: 'folder', id: folder.id }),
                  )
                }
                title={`Ver todas as mensagens na pasta ${folder.name}`}
              >
                <span className="stream-tree-icon">
                  {folder.collapsed ? <FolderIcon size={14} /> : <FolderOpenIcon size={14} />}
                </span>
                <span className="stream-tree-label">{folder.name}</span>
                {totalMsgs > 0 && <span className="stream-tree-badge">{totalMsgs}</span>}
              </div>
              <div className="stream-tree-actions">
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (folder.collapsed) onToggleFolderCollapse(folder.id);
                    openCreator('folder', folder.id, null);
                  }}
                  title="Nova subpasta"
                  aria-label={`Nova subpasta em ${folder.name}`}
                >
                  <FolderPlusIcon size={12} />
                </button>
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (folder.collapsed) onToggleFolderCollapse(folder.id);
                    openCreator('category', folder.id, null);
                  }}
                  title="Nova categoria nesta pasta"
                  aria-label={`Nova categoria em ${folder.name}`}
                >
                  <LayersIcon size={12} />
                </button>
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (folder.collapsed) onToggleFolderCollapse(folder.id);
                    openCreator('channel', folder.id, null);
                  }}
                  title="Novo canal nesta pasta"
                  aria-label={`Novo canal em ${folder.name}`}
                >
                  <PlusIcon size={12} />
                </button>
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenameDraft({ kind: 'folder', id: folder.id, value: folder.name });
                  }}
                  title="Renomear pasta"
                  aria-label={`Renomear pasta ${folder.name}`}
                >
                  <EditIcon size={12} />
                </button>
                <button
                  type="button"
                  className="stream-tree-act-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteFolder(folder.id);
                  }}
                  title="Remover pasta (itens sobem um nível)"
                  aria-label={`Remover pasta ${folder.name}`}
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            </>
          )}
        </div>

        {!folder.collapsed && (
          <div className="stream-tree-children">
            {renderInlineCreator('folder', folder.id, null, depth + 1)}
            {childFolders.map((sub) => renderFolder(sub, depth + 1))}
            {renderInlineCreator('category', folder.id, null, depth + 1)}
            {childCategories.map((cat) => renderCategory(cat, depth + 1))}
            {directChannels.map((ch) => renderChannelRow(ch, depth + 1))}
            {renderInlineCreator('channel', folder.id, null, depth + 1)}
          </div>
        )}
      </div>
    );
  };

  const rootFolders = data.folders.filter((f) => !f.parentFolderId);
  const rootCategories = data.categories.filter((c) => !c.folderId);
  const rootChannels = data.channels.filter((ch) => !ch.categoryId && !ch.folderId);

  return (
    <aside
      className={`stream-rail${open ? '' : ' stream-rail--closed'}`}
      aria-label="Estrutura de pastas, categorias e canais"
      aria-hidden={!open}
    >
      <div className="stream-rail-inner">
        <div className="stream-rail-create-bar">
          <div className="stream-rail-add-wrap" ref={addMenuRef}>
            <button
              type="button"
              className="stream-rail-add-btn"
              aria-expanded={addMenuOpen}
              aria-haspopup="menu"
              onClick={() => setAddMenuOpen((prev) => !prev)}
            >
              <span className="stream-rail-add-label">
                <PlusIcon size={12} />
                <span>Adicionar</span>
              </span>
              <ChevronDownIcon size={12} />
            </button>

            {addMenuOpen && (
              <div
                className="cascade-menu stream-rail-add-menu"
                role="menu"
                aria-label="Adicionar ao feed"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    setAddMenuOpen(false);
                    openCreator('folder', null, null);
                  }}
                >
                  <FolderPlusIcon size={14} />
                  <span>Nova pasta</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    setAddMenuOpen(false);
                    openCreator('category', null, null);
                  }}
                >
                  <LayersIcon size={14} />
                  <span>Nova categoria</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    setAddMenuOpen(false);
                    openCreator('channel', null, null);
                  }}
                >
                  <HashFeedIcon size={14} />
                  <span>Novo canal</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <nav className="stream-rail-tree" aria-label="Navegação inteligente do feed">
          <div
            className={`stream-tree-row stream-tree-row--all${
              scope.kind === 'all' ? ' is-active' : ''
            }`}
          >
            <button
              type="button"
              className="stream-tree-select"
              onClick={() => onSelectScope({ kind: 'all' })}
            >
              <span className="stream-tree-icon">
                <HashFeedIcon size={12} />
              </span>
              <span className="stream-tree-label">Todos os canais</span>
              {data.messages.length > 0 && (
                <span className="stream-tree-badge">{data.messages.length}</span>
              )}
            </button>
          </div>

          {renderInlineCreator('folder', null, null, 0)}
          {rootFolders.map((folder) => renderFolder(folder, 0))}

          {renderInlineCreator('category', null, null, 0)}
          {rootCategories.map((cat) => renderCategory(cat, 0))}

          {rootChannels.map((ch) => renderChannelRow(ch, 0))}
          {renderInlineCreator('channel', null, null, 0)}

          {dragItem && (
            <div
              className={`stream-root-dropzone${
                dropTargetKey === 'root' ? ' is-drop-target' : ''
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                setDropTargetKey('root');
              }}
              onDragLeave={() => {
                if (dropTargetKey === 'root') setDropTargetKey(null);
              }}
              onDrop={handleDropOnRoot}
            >
              Soltar na raiz
            </div>
          )}
        </nav>
      </div>
    </aside>
  );
}
