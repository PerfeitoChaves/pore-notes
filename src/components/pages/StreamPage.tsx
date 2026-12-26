import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { getMediaBlobUrl, saveMediaFile } from '../../lib/mediaStore';
import {
  getChannelIdsInCategory,
  getChannelIdsInFolder,
  getStreamFolderDescendantIds,
  makePageItemId,
  parseStreamData,
  type StreamMessage,
} from '../../lib/pageTypes';
import type { Note } from '../../types/note';
import {
  ArrowDownIcon,
  CloseIcon,
  CodeIcon,
  FilePlusIcon,
  FolderIcon,
  HashFeedIcon,
  ImageIcon,
  LayersIcon,
  PinIcon,
  ReplyIcon,
  SearchIcon,
  SendIcon,
  SidebarIcon,
} from '../Icons';
import { BackLayer } from '../BackLayer';
import { StreamSidebar, type StreamScope } from './StreamSidebar';
import { useNoteJsonState } from './useNoteJsonState';

interface StreamPageProps {
  note: Note;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
}

const QUICK_REACTIONS = ['👍', '🔥', '✅', '💡'];
const PAGE_BATCH = 60;
const BLOCK_GROUP_WINDOW_MS = 7 * 60_000;

interface StreamBlock {
  id: string;
  dayKey: string;
  showDayDivider: boolean;
  messages: StreamMessage[];
}

function StreamMediaImage({ url }: { url: string }) {
  const [resolved, setResolved] = useState<string | null>(() =>
    url.startsWith('media:') ? null : url,
  );

  useEffect(() => {
    if (!url.startsWith('media:')) {
      setResolved(url);
      return;
    }
    const id = url.slice('media:'.length);
    let active = true;
    void getMediaBlobUrl(id).then((blobUrl) => {
      if (active) setResolved(blobUrl);
    });
    return () => {
      active = false;
    };
  }, [url]);

  if (!resolved) {
    return <div className="stream-img-loading">Carregando imagem…</div>;
  }
  return <img src={resolved} alt="Anexo no feed" className="stream-msg-image" />;
}

function renderInlineRich(text: string): ReactNode[] {
  const regex = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s]+)/g;
  const out: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out.push(text.slice(lastIndex, match.index));
    }
    const tok = match[0];
    if (tok.startsWith('`') && tok.endsWith('`')) {
      out.push(
        <code key={keyIdx++} className="md-inline-code">
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      out.push(<strong key={keyIdx++}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      out.push(<em key={keyIdx++}>{tok.slice(1, -1)}</em>);
    } else {
      out.push(
        <a
          key={keyIdx++}
          href={tok}
          target="_blank"
          rel="noopener noreferrer"
          className="md-link"
        >
          {tok}
        </a>,
      );
    }
    lastIndex = match.index + tok.length;
  }
  if (lastIndex < text.length) {
    out.push(text.slice(lastIndex));
  }
  return out;
}

function StreamMessageBody({ text }: { text: string }) {
  const parts = text.split(/(```[\s\S]*?```)/g);
  return (
    <span className="stream-msg-text">
      {parts.map((part, idx) => {
        if (part.startsWith('```') && part.endsWith('```') && part.length >= 6) {
          const inner = part.slice(3, -3).replace(/^[a-z0-9_-]*\n/i, '');
          return (
            <code key={idx} className="stream-code-block stream-code-block--box">
              {inner}
            </code>
          );
        }
        return (
          <span key={idx} className="stream-text-segment">
            {renderInlineRich(part)}
          </span>
        );
      })}
    </span>
  );
}

function getDayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

function formatDayHeading(ts: number): string {
  const todayKey = getDayKey(Date.now());
  const yestKey = getDayKey(Date.now() - 86_400_000);
  const key = getDayKey(ts);
  if (key === todayKey) return 'Hoje';
  if (key === yestKey) return 'Ontem';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatHoverDateTime(ts: number): string {
  const d = new Date(ts);
  const datePart = d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  });
  return `${datePart} ${formatClock(ts)}`;
}

function formatFullDateTime(ts: number): string {
  const d = new Date(ts);
  const datePart = d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return `${datePart} às ${timePart}`;
}

function formatHeaderDateTime(ts: number): string {
  const todayKey = getDayKey(Date.now());
  const yestKey = getDayKey(Date.now() - 86_400_000);
  const key = getDayKey(ts);
  if (key === todayKey) return `Hoje às ${formatClock(ts)}`;
  if (key === yestKey) return `Ontem às ${formatClock(ts)}`;
  return `${new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })} ${formatClock(ts)}`;
}

export function StreamPage({
  note,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
}: StreamPageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseStreamData,
    onUpdateContent,
  );
  const [railOpen, setRailOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 820 : true,
  );
  const [scope, setScope] = useState<StreamScope>(() => ({
    kind: 'channel',
    id: data.activeChannelId,
  }));
  const [composerChannelId, setComposerChannelId] = useState<string>(() => data.activeChannelId);
  const [search, setSearch] = useState('');
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [onlyCode, setOnlyCode] = useState(false);
  const [onlyMedia, setOnlyMedia] = useState(false);
  const [draft, setDraft] = useState('');
  const [pendingMediaUrl, setPendingMediaUrl] = useState<string | undefined>(undefined);
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [visibleLimit, setVisibleLimit] = useState<number>(80);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const feedRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const channelMap = useMemo(
    () => new Map(data.channels.map((c) => [c.id, c])),
    [data.channels],
  );
  const folderMap = useMemo(
    () => new Map(data.folders.map((f) => [f.id, f])),
    [data.folders],
  );
  const categoryMap = useMemo(
    () => new Map(data.categories.map((c) => [c.id, c])),
    [data.categories],
  );

  // Sync scope cleanly on note switch or deleted item
  useEffect(() => {
    setScope({ kind: 'channel', id: data.activeChannelId });
    setComposerChannelId(data.activeChannelId);
  }, [note.id]);

  const resolvedScope = useMemo<StreamScope>(() => {
    if (scope.kind === 'folder' && !folderMap.has(scope.id)) {
      return { kind: 'all' };
    }
    if (scope.kind === 'category' && !categoryMap.has(scope.id)) {
      return { kind: 'all' };
    }
    if (scope.kind === 'channel' && !channelMap.has(scope.id)) {
      return { kind: 'channel', id: data.channels[0].id };
    }
    return scope;
  }, [scope, folderMap, categoryMap, channelMap, data.channels]);

  const scopedChannelIds = useMemo<Set<string> | null>(() => {
    if (resolvedScope.kind === 'all') return null;
    if (resolvedScope.kind === 'folder') {
      return getChannelIdsInFolder(data, resolvedScope.id);
    }
    if (resolvedScope.kind === 'category') {
      return getChannelIdsInCategory(data, resolvedScope.id);
    }
    return new Set([resolvedScope.id]);
  }, [resolvedScope, data]);

  const channelsInScope = useMemo(() => {
    if (!scopedChannelIds) return data.channels;
    const list = data.channels.filter((c) => scopedChannelIds.has(c.id));
    return list.length > 0 ? list : data.channels;
  }, [scopedChannelIds, data.channels]);

  const activeComposeChannel = useMemo(() => {
    if (resolvedScope.kind === 'channel') {
      return channelMap.get(resolvedScope.id) ?? data.channels[0];
    }
    return (
      channelsInScope.find((c) => c.id === composerChannelId) ??
      channelsInScope[0] ??
      data.channels[0]
    );
  }, [resolvedScope, channelMap, channelsInScope, composerChannelId, data.channels]);

  const channelMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.messages.filter((m) => {
      if (scopedChannelIds && !scopedChannelIds.has(m.channelId)) return false;
      if (onlyPinned && !m.pinned) return false;
      if (onlyCode && !m.text.includes('`')) return false;
      if (onlyMedia && !m.mediaUrl) return false;
      if (q && !m.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data.messages, scopedChannelIds, onlyPinned, onlyCode, onlyMedia, search]);

  const hiddenCount = Math.max(0, channelMessages.length - visibleLimit);
  const visibleMessages = useMemo(
    () => channelMessages.slice(hiddenCount),
    [channelMessages, hiddenCount],
  );

  const messageBlocks = useMemo<StreamBlock[]>(() => {
    const blocks: StreamBlock[] = [];
    for (const msg of visibleMessages) {
      const dayKey = getDayKey(msg.createdAt);
      const lastBlock = blocks[blocks.length - 1];
      const prevMsg = lastBlock
        ? lastBlock.messages[lastBlock.messages.length - 1]
        : null;

      const canGroup =
        lastBlock !== undefined &&
        prevMsg !== null &&
        lastBlock.dayKey === dayKey &&
        prevMsg.channelId === msg.channelId &&
        !msg.replyToId &&
        msg.createdAt - prevMsg.createdAt < BLOCK_GROUP_WINDOW_MS;

      if (canGroup) {
        lastBlock.messages.push(msg);
      } else {
        blocks.push({
          id: msg.id,
          dayKey,
          showDayDivider: !lastBlock || lastBlock.dayKey !== dayKey,
          messages: [msg],
        });
      }
    }
    return blocks;
  }, [visibleMessages]);

  const messageMap = useMemo(
    () => new Map(data.messages.map((m) => [m.id, m])),
    [data.messages],
  );

  const scrollToBottom = (smooth = false) => {
    const el = feedRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  };

  useEffect(() => {
    setVisibleLimit(80);
    window.requestAnimationFrame(() => scrollToBottom(false));
  }, [note.id, resolvedScope]);

  useEffect(() => {
    const ta = composerRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(180, Math.max(40, ta.scrollHeight))}px`;
  }, [draft]);

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    if (el.scrollTop < 100 && hiddenCount > 0) {
      const prevHeight = el.scrollHeight;
      setVisibleLimit((prev) => prev + PAGE_BATCH);
      window.requestAnimationFrame(() => {
        const diff = el.scrollHeight - prevHeight;
        el.scrollTop += diff;
      });
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 140);
  };

  const handleSelectScope = (nextScope: StreamScope) => {
    setScope(nextScope);
    if (nextScope.kind === 'channel') {
      setComposerChannelId(nextScope.id);
      if (data.activeChannelId !== nextScope.id) {
        commit((prev) => ({ ...prev, activeChannelId: nextScope.id }));
      }
    } else if (nextScope.kind === 'folder') {
      const ids = getChannelIdsInFolder(data, nextScope.id);
      const first = data.channels.find((c) => ids.has(c.id));
      if (first) setComposerChannelId(first.id);
    } else if (nextScope.kind === 'category') {
      const ids = getChannelIdsInCategory(data, nextScope.id);
      const first = data.channels.find((c) => ids.has(c.id));
      if (first) setComposerChannelId(first.id);
    }
  };

  const createFolder = (name: string, parentFolderId: string | null = null) => {
    const cleaned = name.trim();
    if (!cleaned) return;
    const id = makePageItemId('fld');
    commit((prev) => ({
      ...prev,
      folders: [...prev.folders, { id, name: cleaned, parentFolderId }],
    }));
    setScope({ kind: 'folder', id });
  };

  const renameFolder = (id: string, name: string) => {
    const cleaned = name.trim();
    if (!cleaned) return;
    commit((prev) => ({
      ...prev,
      folders: prev.folders.map((f) => (f.id === id ? { ...f, name: cleaned } : f)),
    }));
  };

  const toggleFolderCollapse = (id: string) => {
    commit((prev) => ({
      ...prev,
      folders: prev.folders.map((f) =>
        f.id === id ? { ...f, collapsed: !f.collapsed } : f,
      ),
    }));
  };

  const deleteFolder = (id: string) => {
    commit((prev) => {
      const target = prev.folders.find((f) => f.id === id);
      const fallbackParent = target?.parentFolderId ?? null;
      return {
        ...prev,
        folders: prev.folders
          .filter((f) => f.id !== id)
          .map((f) =>
            f.parentFolderId === id ? { ...f, parentFolderId: fallbackParent } : f,
          ),
        categories: prev.categories.map((c) =>
          c.folderId === id ? { ...c, folderId: fallbackParent } : c,
        ),
        channels: prev.channels.map((ch) =>
          ch.folderId === id ? { ...ch, folderId: fallbackParent } : ch,
        ),
      };
    });
    if (scope.kind === 'folder' && scope.id === id) {
      const target = folderMap.get(id);
      setScope(
        target?.parentFolderId
          ? { kind: 'folder', id: target.parentFolderId }
          : { kind: 'all' },
      );
    }
  };

  const createCategory = (name: string, folderId: string | null = null) => {
    const cleaned = name.trim();
    if (!cleaned) return;
    const id = makePageItemId('cat');
    commit((prev) => ({
      ...prev,
      categories: [...prev.categories, { id, name: cleaned, folderId }],
    }));
    setScope({ kind: 'category', id });
  };

  const renameCategory = (id: string, name: string) => {
    const cleaned = name.trim();
    if (!cleaned) return;
    commit((prev) => ({
      ...prev,
      categories: prev.categories.map((c) => (c.id === id ? { ...c, name: cleaned } : c)),
    }));
  };

  const toggleCategoryCollapse = (id: string) => {
    commit((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === id ? { ...c, collapsed: !c.collapsed } : c,
      ),
    }));
  };

  const deleteCategory = (id: string) => {
    commit((prev) => {
      const target = prev.categories.find((c) => c.id === id);
      const fallbackFolder = target?.folderId ?? null;
      return {
        ...prev,
        categories: prev.categories.filter((c) => c.id !== id),
        channels: prev.channels.map((ch) =>
          ch.categoryId === id
            ? { ...ch, categoryId: null, folderId: fallbackFolder }
            : ch,
        ),
      };
    });
    if (scope.kind === 'category' && scope.id === id) {
      const target = categoryMap.get(id);
      setScope(
        target?.folderId ? { kind: 'folder', id: target.folderId } : { kind: 'all' },
      );
    }
  };

  const createChannel = (
    name: string,
    target: { folderId?: string | null; categoryId?: string | null },
  ) => {
    const cleaned = name
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/\s+/g, '-');
    if (!cleaned) return;
    const id = makePageItemId('ch');
    const categoryId = target.categoryId ?? null;
    const folderId = categoryId ? null : target.folderId ?? null;
    commit((prev) => ({
      ...prev,
      channels: [...prev.channels, { id, name: cleaned, folderId, categoryId }],
      activeChannelId: id,
    }));
    setScope({ kind: 'channel', id });
    setComposerChannelId(id);
  };

  const renameChannel = (id: string, name: string) => {
    const cleaned = name
      .trim()
      .toLowerCase()
      .replace(/^#+/, '')
      .replace(/\s+/g, '-');
    if (!cleaned) return;
    commit((prev) => ({
      ...prev,
      channels: prev.channels.map((c) => (c.id === id ? { ...c, name: cleaned } : c)),
    }));
  };

  const deleteChannel = (channelId: string) => {
    if (data.channels.length <= 1) return;
    commit((prev) => {
      const nextChannels = prev.channels.filter((c) => c.id !== channelId);
      const nextActive =
        prev.activeChannelId === channelId ? nextChannels[0].id : prev.activeChannelId;
      return {
        ...prev,
        channels: nextChannels,
        activeChannelId: nextActive,
        messages: prev.messages.filter((m) => m.channelId !== channelId),
      };
    });
  };

  const moveFolder = (folderId: string, targetParentFolderId: string | null) => {
    commit((prev) => {
      if (targetParentFolderId) {
        const descendants = getStreamFolderDescendantIds(prev.folders, folderId);
        if (descendants.has(targetParentFolderId)) return prev;
      }
      return {
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === folderId ? { ...f, parentFolderId: targetParentFolderId } : f,
        ),
      };
    });
  };

  const moveCategory = (categoryId: string, targetFolderId: string | null) => {
    commit((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === categoryId ? { ...c, folderId: targetFolderId } : c,
      ),
    }));
  };

  const moveChannel = (
    channelId: string,
    target: { folderId: string | null; categoryId: string | null },
  ) => {
    commit((prev) => ({
      ...prev,
      channels: prev.channels.map((ch) =>
        ch.id === channelId
          ? {
              ...ch,
              categoryId: target.categoryId,
              folderId: target.categoryId ? null : target.folderId,
            }
          : ch,
      ),
    }));
  };

  const sendMessage = () => {
    const text = draft.trim();
    if (!text && !pendingMediaUrl) return;
    const msg: StreamMessage = {
      id: makePageItemId('msg'),
      channelId: activeComposeChannel.id,
      text,
      createdAt: Date.now(),
      replyToId: replyToId ?? undefined,
      mediaUrl: pendingMediaUrl,
    };
    commit((prev) => ({
      ...prev,
      activeChannelId: activeComposeChannel.id,
      messages: [...prev.messages, msg],
    }));
    setDraft('');
    setPendingMediaUrl(undefined);
    setReplyToId(null);
    window.requestAnimationFrame(() => scrollToBottom(true));
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleComposerPaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = e.clipboardData?.files;
    if (files && files.length > 0 && files[0].type.startsWith('image/')) {
      e.preventDefault();
      const meta = await saveMediaFile(files[0], undefined, note.id);
      setPendingMediaUrl(`media:${meta.id}`);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const meta = await saveMediaFile(file, undefined, note.id);
    setPendingMediaUrl(`media:${meta.id}`);
  };

  const toggleReaction = (msgId: string, emoji: string) => {
    commit((prev) => ({
      ...prev,
      messages: prev.messages.map((m) => {
        if (m.id !== msgId) return m;
        const existing = m.reactions ?? [];
        const found = existing.find((r) => r.emoji === emoji);
        const nextReactions = found
          ? existing
              .map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1 } : r))
              .filter((r) => r.count > 0)
          : [...existing, { emoji, count: 1 }];
        return {
          ...m,
          reactions: nextReactions.length > 0 ? nextReactions : undefined,
        };
      }),
    }));
  };

  const togglePinMsg = (msgId: string) => {
    commit((prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.id === msgId ? { ...m, pinned: !m.pinned } : m,
      ),
    }));
  };

  const saveEdit = (msgId: string) => {
    const text = editingText.trim();
    if (!text) return;
    commit((prev) => ({
      ...prev,
      messages: prev.messages.map((m) =>
        m.id === msgId ? { ...m, text, editedAt: Date.now() } : m,
      ),
    }));
    setEditingId(null);
    setEditingText('');
  };

  const deleteMsg = (msgId: string) => {
    commit((prev) => ({
      ...prev,
      messages: prev.messages.filter((m) => m.id !== msgId),
    }));
  };

  const replyTarget = replyToId ? messageMap.get(replyToId) : undefined;
  const scopeTitle =
    resolvedScope.kind === 'all'
      ? 'Todos os canais'
      : resolvedScope.kind === 'folder'
        ? folderMap.get(resolvedScope.id)?.name ?? 'Pasta'
        : resolvedScope.kind === 'category'
          ? categoryMap.get(resolvedScope.id)?.name ?? 'Categoria'
          : `#${channelMap.get(resolvedScope.id)?.name ?? activeComposeChannel.name}`;

  return (
    <div className="stream-shell">
      <header className="stream-topbar">
        <div className="stream-title-wrap">
          <button
            type="button"
            className={`icon-btn${railOpen ? ' icon-btn--active' : ''}`}
            onClick={() => setRailOpen((prev) => !prev)}
            title={railOpen ? 'Ocultar pastas e canais' : 'Mostrar pastas e canais'}
            aria-label={railOpen ? 'Ocultar pastas e canais' : 'Mostrar pastas e canais'}
          >
            <SidebarIcon size={16} />
          </button>

          <input
            type="text"
            className="stream-title-input"
            value={note.title}
            placeholder="Feed sem título"
            onChange={(e) => onUpdateTitle(e.target.value)}
            aria-label="Título do feed"
          />

          <span className="stream-scope-pill" title="Escopo visualizado no feed">
            {resolvedScope.kind === 'folder' ? (
              <FolderIcon size={12} />
            ) : resolvedScope.kind === 'category' ? (
              <LayersIcon size={12} />
            ) : resolvedScope.kind === 'all' ? (
              <HashFeedIcon size={12} />
            ) : null}
            <span>{scopeTitle}</span>
          </span>
        </div>

        <div className="stream-topbar-tools">
          <div className="kanban-search-box">
            <SearchIcon size={14} />
            <input
              type="text"
              placeholder={`Buscar em ${scopeTitle}…`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Buscar mensagens"
            />
          </div>
          <button
            type="button"
            className={`spec-ghost-btn${onlyPinned ? ' is-active' : ''}`}
            onClick={() => setOnlyPinned((prev) => !prev)}
            title="Filtrar apenas mensagens fixadas"
          >
            <PinIcon size={14} filled={onlyPinned} />
            <span>Fixadas</span>
          </button>
          <button
            type="button"
            className={`spec-ghost-btn${onlyCode ? ' is-active' : ''}`}
            onClick={() => setOnlyCode((prev) => !prev)}
            title="Filtrar apenas trechos de código"
          >
            <CodeIcon size={14} />
            <span>Código</span>
          </button>
          <button
            type="button"
            className={`spec-ghost-btn${onlyMedia ? ' is-active' : ''}`}
            onClick={() => setOnlyMedia((prev) => !prev)}
            title="Filtrar apenas mensagens com imagens"
          >
            <ImageIcon size={14} />
            <span>Mídia</span>
          </button>
          <button
            type="button"
            className="spec-ghost-btn spec-subpage-btn"
            onClick={onCreateSubpage}
            title="Criar subpágina"
          >
            <FilePlusIcon size={14} />
          </button>
        </div>
      </header>

      <div className="stream-workspace">
        <StreamSidebar
          open={railOpen}
          data={data}
          scope={resolvedScope}
          onSelectScope={handleSelectScope}
          onCreateFolder={createFolder}
          onRenameFolder={renameFolder}
          onToggleFolderCollapse={toggleFolderCollapse}
          onDeleteFolder={deleteFolder}
          onCreateCategory={createCategory}
          onRenameCategory={renameCategory}
          onToggleCategoryCollapse={toggleCategoryCollapse}
          onDeleteCategory={deleteCategory}
          onCreateChannel={createChannel}
          onRenameChannel={renameChannel}
          onDeleteChannel={deleteChannel}
          onMoveFolder={moveFolder}
          onMoveCategory={moveCategory}
          onMoveChannel={moveChannel}
        />

        <div className="stream-main">
          <div className="stream-feed-area">
            <div
              ref={feedRef}
              className="stream-feed-scroll"
              onScroll={handleFeedScroll}
              role="log"
              aria-label={`Mensagens em ${scopeTitle}`}
            >
              {hiddenCount > 0 && (
                <div className="stream-load-older">
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() => setVisibleLimit((prev) => prev + PAGE_BATCH)}
                  >
                    Carregar {Math.min(PAGE_BATCH, hiddenCount)} mensagens anteriores ({hiddenCount}{' '}
                    restantes)
                  </button>
                </div>
              )}

              {messageBlocks.length === 0 ? (
                <div className="stream-empty">
                  <span className="stream-empty-hash">{scopeTitle}</span>
                  <p>
                    {onlyPinned || onlyCode || onlyMedia
                      ? 'Nenhuma mensagem corresponde aos filtros selecionados.'
                      : search.trim()
                        ? 'Nenhuma mensagem encontrada para sua busca.'
                        : `Nenhuma mensagem em ${scopeTitle}. Envie pensamentos, código, links ou imagens abaixo.`}
                  </p>
                </div>
              ) : (
                messageBlocks.map((block, blockIdx) => {
                  const firstMsg = block.messages[0];
                  const firstTs = firstMsg.createdAt;
                  const blockChannel = channelMap.get(firstMsg.channelId);

                  return (
                    <div
                      key={block.id}
                      className={
                        blockIdx === 0 && !block.showDayDivider
                          ? 'stream-group-wrap stream-group-wrap--first'
                          : 'stream-group-wrap'
                      }
                    >
                      {block.showDayDivider && (
                        <div className="stream-day-divider">
                          <span>{formatDayHeading(firstTs)}</span>
                        </div>
                      )}

                      <section className="stream-msg-group">
                        {block.messages.map((msg, msgIdx) => {
                          const isHead = msgIdx === 0;
                          const repliedTo = msg.replyToId
                            ? messageMap.get(msg.replyToId)
                            : undefined;

                          return (
                            <article
                              key={msg.id}
                              className={`stream-msg${!isHead ? ' stream-msg--grouped' : ''}${
                                msg.pinned ? ' stream-msg--pinned' : ''
                              }`}
                            >
                              {isHead && repliedTo && (
                                <div className="stream-reply-preview">
                                  <ReplyIcon size={12} />
                                  <span>
                                    {repliedTo.text.slice(0, 72)}
                                    {repliedTo.text.length > 72 ? '…' : ''}
                                  </span>
                                </div>
                              )}

                              {isHead && (
                                <div className="stream-msg-meta">
                                  {blockChannel ? (
                                    <button
                                      type="button"
                                      className="stream-msg-channel stream-msg-channel-btn"
                                      onClick={() =>
                                        handleSelectScope({
                                          kind: 'channel',
                                          id: blockChannel.id,
                                        })
                                      }
                                      title={`Abrir #${blockChannel.name}`}
                                    >
                                      #{blockChannel.name}
                                    </button>
                                  ) : (
                                    <span className="stream-msg-channel">#canal</span>
                                  )}
                                  <time
                                    className="stream-msg-time"
                                    dateTime={new Date(msg.createdAt).toISOString()}
                                  >
                                    {formatHeaderDateTime(msg.createdAt)}
                                  </time>
                                  {msg.pinned && <span className="stream-pin-tag">Fixada</span>}
                                </div>
                              )}

                              <div className="stream-msg-content">
                                {editingId === msg.id ? (
                                  <div className="stream-edit-box">
                                    {/* Android's back cancels the edit, like Escape, before it can leave the page. */}
                                    <BackLayer onBack={() => setEditingId(null)} />
                                    <textarea
                                      rows={2}
                                      value={editingText}
                                      onChange={(e) => setEditingText(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                          e.preventDefault();
                                          saveEdit(msg.id);
                                        } else if (e.key === 'Escape') {
                                          setEditingId(null);
                                        }
                                      }}
                                      autoFocus
                                    />
                                    <div className="stream-edit-actions">
                                      <button
                                        type="button"
                                        className="spec-ghost-btn"
                                        onClick={() => setEditingId(null)}
                                      >
                                        Cancelar
                                      </button>
                                      <button
                                        type="button"
                                        className="spec-primary-btn"
                                        onClick={() => saveEdit(msg.id)}
                                      >
                                        Salvar
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <div className="stream-msg-inline-row">
                                      {!isHead && msg.pinned && (
                                        <span className="stream-pin-tag stream-pin-tag--inline">
                                          Fixada
                                        </span>
                                      )}
                                      {msg.text && <StreamMessageBody text={msg.text} />}
                                      {msg.editedAt && (
                                        <span className="stream-edited">(editado)</span>
                                      )}
                                      <time
                                        className="stream-msg-hover-ts"
                                        dateTime={new Date(msg.createdAt).toISOString()}
                                        title={formatFullDateTime(msg.createdAt)}
                                      >
                                        {formatHoverDateTime(msg.createdAt)}
                                      </time>
                                    </div>
                                    {msg.mediaUrl && (
                                      <div className="stream-msg-media">
                                        <StreamMediaImage url={msg.mediaUrl} />
                                      </div>
                                    )}
                                  </>
                                )}

                                {msg.reactions && msg.reactions.length > 0 && (
                                  <div className="stream-reactions-row">
                                    {msg.reactions.map((r) => (
                                      <button
                                        key={r.emoji}
                                        type="button"
                                        className="stream-reaction-chip"
                                        onClick={() => toggleReaction(msg.id, r.emoji)}
                                      >
                                        <span>{r.emoji}</span>
                                        <span>{r.count}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="stream-msg-actions" aria-label="Ações da mensagem">
                                {QUICK_REACTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => toggleReaction(msg.id, emoji)}
                                    title={`Reagir com ${emoji}`}
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyToId(msg.id);
                                    composerRef.current?.focus();
                                  }}
                                  title="Responder"
                                  aria-label="Responder mensagem"
                                >
                                  <ReplyIcon size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => togglePinMsg(msg.id)}
                                  title={msg.pinned ? 'Desafixar' : 'Fixar'}
                                  aria-label={
                                    msg.pinned ? 'Desafixar mensagem' : 'Fixar mensagem'
                                  }
                                >
                                  <PinIcon size={12} filled={msg.pinned} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingId(msg.id);
                                    setEditingText(msg.text);
                                  }}
                                  title="Editar"
                                >
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteMsg(msg.id)}
                                  title="Excluir mensagem"
                                  aria-label="Excluir mensagem"
                                >
                                  <CloseIcon size={12} />
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </section>
                    </div>
                  );
                })
              )}
            </div>

            {showScrollBottom && (
              <button
                type="button"
                className="stream-jump-bottom"
                onClick={() => scrollToBottom(true)}
              >
                <ArrowDownIcon size={14} />
                <span>Ir para o fim</span>
              </button>
            )}
          </div>

          <footer className="stream-composer-wrap">
            {replyTarget && (
              <div className="stream-composer-banner">
                <span>
                  Respondendo: <strong>{replyTarget.text.slice(0, 64) || '[imagem]'}</strong>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setReplyToId(null)}
                  aria-label="Cancelar resposta"
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            )}

            {pendingMediaUrl && (
              <div className="stream-composer-banner">
                <span className="stream-pending-media">
                  <ImageIcon size={14} /> Imagem pronta para envio
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setPendingMediaUrl(undefined)}
                  aria-label="Remover imagem"
                >
                  <CloseIcon size={12} />
                </button>
              </div>
            )}

            <div className="stream-composer-box">
              <button
                type="button"
                className="icon-btn"
                onClick={() => fileInputRef.current?.click()}
                title="Anexar imagem"
                aria-label="Anexar imagem"
              >
                <ImageIcon size={16} />
              </button>

              {resolvedScope.kind !== 'channel' && (
                <select
                  className="stream-composer-channel-select"
                  value={activeComposeChannel.id}
                  onChange={(e) => setComposerChannelId(e.target.value)}
                  aria-label="Canal de destino da mensagem"
                  title="Canal de destino"
                >
                  {channelsInScope.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      #{ch.name}
                    </option>
                  ))}
                </select>
              )}

              <textarea
                ref={composerRef}
                rows={1}
                className="stream-composer-input"
                value={draft}
                placeholder={`Escrever em #${activeComposeChannel.name}…`}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                onPaste={handleComposerPaste}
                aria-label={`Escrever mensagem em #${activeComposeChannel.name}`}
              />

              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setDraft(
                    (prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}\`\`\`\n\n\`\`\``,
                  );
                  composerRef.current?.focus();
                }}
                title="Inserir bloco de código"
                aria-label="Inserir bloco de código"
              >
                <CodeIcon size={16} />
              </button>

              <button
                type="button"
                className="spec-primary-btn stream-send-btn"
                onClick={sendMessage}
                disabled={!draft.trim() && !pendingMediaUrl}
                aria-label="Enviar mensagem"
              >
                <SendIcon size={14} />
                <span>Enviar</span>
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handleFileChange}
            />
          </footer>
        </div>
      </div>
    </div>
  );
}
