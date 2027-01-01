import '../../styles/canvas.css';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import { saveMediaFile } from '../../lib/mediaStore';
import {
  makePageItemId,
  parseCanvasData,
  type CanvasData,
  type CanvasItem,
  type CanvasItemKind,
} from '../../lib/pageTypes';
import type { Note, PostitColor } from '../../types/note';
import {
  CheckIcon,
  CloseIcon,
  ConnectIcon,
  CopyIcon,
  CursorIcon,
  FilePlusIcon,
  FrameIcon,
  HandIcon,
  ImageIcon,
  ListChecksIcon,
  MaximizeIcon,
  PenIcon,
  PlusIcon,
  RedoIcon,
  StickyNoteIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../Icons';

interface CanvasPageProps {
  note: Note;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
}

type CanvasTool = 'select' | 'pan' | 'connect' | 'pen';

const POSTIT_COLORS: { id: PostitColor; label: string }[] = [
  { id: 'amarelo', label: 'Amarelo' },
  { id: 'cinza', label: 'Cinza' },
  { id: 'preto', label: 'Preto' },
  { id: 'verde', label: 'Verde' },
  { id: 'rosa', label: 'Rosa' },
  { id: 'azul', label: 'Azul' },
];

type DragInteraction =
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: 'move';
      itemId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      moved: boolean;
    }
  | {
      kind: 'resize';
      itemId: string;
      startClientX: number;
      startClientY: number;
      origW: number;
      origH: number;
    }
  | {
      kind: 'draw';
      points: [number, number][];
    };

function buildStrokePath(points: [number, number][]): string {
  if (points.length === 0) return '';
  return points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`)
    .join(' ');
}

function clampZoom(z: number): number {
  return Math.min(2.5, Math.max(0.25, Math.round(z * 100) / 100));
}

function CanvasImageNodeBody({
  item,
  onChangeTitle,
}: {
  item: CanvasItem;
  onChangeTitle: (title: string) => void;
}) {
  const { url, loading, error } = useMediaUrl(item.imageUrl ?? '');
  return (
    <div className="canvas-image-inner">
      <div className="canvas-image-stage">
        {loading ? (
          <span className="canvas-image-status">Carregando…</span>
        ) : error || !url ? (
          <span className="canvas-image-status">Imagem indisponível</span>
        ) : (
          <img src={url} alt={item.title || 'Imagem'} draggable={false} />
        )}
      </div>
      <input
        type="text"
        className="canvas-card-title"
        value={item.title}
        placeholder="Legenda da imagem…"
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => onChangeTitle(e.target.value)}
      />
    </div>
  );
}

export function CanvasPage({
  note,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
}: CanvasPageProps) {
  const [data, setData] = useState<CanvasData>(() => parseCanvasData(note.content));
  const lastEmittedRef = useRef<string | null>(null);
  const lastNoteIdRef = useRef(note.id);
  const historyRef = useRef<CanvasData[]>([]);
  const futureRef = useRef<CanvasData[]>([]);
  const copiedItemRef = useRef<CanvasItem | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [tool, setTool] = useState<CanvasTool>('select');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [pointerWorld, setPointerWorld] = useState<{ x: number; y: number } | null>(null);
  const [activeStroke, setActiveStroke] = useState<[number, number][] | null>(null);
  const [checklistDrafts, setChecklistDrafts] = useState<Record<string, string>>({});

  const viewportElRef = useRef<HTMLDivElement>(null);
  const interactionRef = useRef<DragInteraction | null>(null);
  const latestDataRef = useRef<CanvasData>(data);
  latestDataRef.current = data;

  useEffect(() => {
    if (lastNoteIdRef.current !== note.id) {
      lastNoteIdRef.current = note.id;
      lastEmittedRef.current = null;
      historyRef.current = [];
      futureRef.current = [];
      setSelectedItemId(null);
      setConnectFromId(null);
      setData(parseCanvasData(note.content));
      return;
    }
    if (note.content !== lastEmittedRef.current) {
      setData(parseCanvasData(note.content));
    }
  }, [note.id, note.content]);

  const commitData = useCallback((next: CanvasData, recordUndo = true) => {
    if (recordUndo) {
      historyRef.current = [...historyRef.current.slice(-24), latestDataRef.current];
      futureRef.current = [];
    }
    const serialized = JSON.stringify(next);
    lastEmittedRef.current = serialized;
    setData(next);
    onUpdateContent(serialized);
  }, [onUpdateContent]);

  const handleUndo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    futureRef.current.push(latestDataRef.current);
    const serialized = JSON.stringify(prev);
    lastEmittedRef.current = serialized;
    setData(prev);
    onUpdateContent(serialized);
  }, [onUpdateContent]);

  const handleRedo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current = [...historyRef.current.slice(-24), latestDataRef.current];
    const serialized = JSON.stringify(next);
    lastEmittedRef.current = serialized;
    setData(next);
    onUpdateContent(serialized);
  }, [onUpdateContent]);

  const addImagesFromFiles = useCallback(async (
    files: FileList | File[],
    worldPos?: { x: number; y: number },
  ) => {
    const imageFiles = Array.from(files).filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(f.name),
    );
    if (imageFiles.length === 0) return;

    const rect = viewportElRef.current?.getBoundingClientRect();
    const { x: vx, y: vy, zoom } = latestDataRef.current.viewport;
    const baseX = worldPos
      ? worldPos.x
      : ((rect?.width ?? 900) / 2 - vx) / zoom - 140;
    const baseY = worldPos
      ? worldPos.y
      : ((rect?.height ?? 600) / 2 - vy) / zoom - 110;

    const created: CanvasItem[] = [];
    for (let i = 0; i < imageFiles.length; i += 1) {
      const f = imageFiles[i];
      const meta = await saveMediaFile(f, f.name, note.id);
      created.push({
        id: makePageItemId('node'),
        kind: 'image',
        x: Math.round(baseX + i * 24),
        y: Math.round(baseY + i * 24),
        width: 280,
        height: 220,
        title: f.name.replace(/\.[^.]+$/, '') || 'Imagem',
        body: '',
        imageUrl: `media:${meta.id}`,
      });
    }
    if (created.length > 0) {
      commitData({
        ...latestDataRef.current,
        items: [...latestDataRef.current.items, ...created],
      });
      setSelectedItemId(created[created.length - 1].id);
    }
  }, [commitData, note.id]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (e.key === 'Escape') {
        setConnectFromId(null);
        setTool('select');
        return;
      }
      if (inInput) return;

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && !e.altKey) {
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if ((key === 'c' && e.shiftKey) || (key === 'z' && e.shiftKey) || key === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
        if (key === 'c' && !e.shiftKey && selectedItemId) {
          const item = latestDataRef.current.items.find((i) => i.id === selectedItemId);
          if (item) {
            copiedItemRef.current = { ...item };
          }
          return;
        }
      }

      if (mod || e.altKey || e.shiftKey) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedItemId) {
        e.preventDefault();
        const next: CanvasData = {
          ...latestDataRef.current,
          items: latestDataRef.current.items.filter((i) => i.id !== selectedItemId),
          edges: latestDataRef.current.edges.filter(
            (ed) => ed.from !== selectedItemId && ed.to !== selectedItemId,
          ),
        };
        setSelectedItemId(null);
        commitData(next);
      } else if (key === 'v') {
        setTool('select');
      } else if (key === 'h') {
        setTool('pan');
      } else if (key === 'c') {
        setTool('connect');
      } else if (key === 'p') {
        setTool('pen');
      }
    };

    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (inInput) return;

      const clipFiles = Array.from(e.clipboardData?.items ?? [])
        .filter((it) => it.kind === 'file')
        .map((it) => it.getAsFile())
        .filter((f): f is File => f !== null);

      if (clipFiles.length > 0) {
        e.preventDefault();
        void addImagesFromFiles(clipFiles);
        return;
      }

      if (copiedItemRef.current) {
        e.preventDefault();
        const copy: CanvasItem = {
          ...copiedItemRef.current,
          id: makePageItemId('node'),
          x: copiedItemRef.current.x + 28,
          y: copiedItemRef.current.y + 28,
        };
        copiedItemRef.current = copy;
        commitData({
          ...latestDataRef.current,
          items: [...latestDataRef.current.items, copy],
        });
        setSelectedItemId(copy.id);
      }
    };

    window.addEventListener('keydown', handleKey);
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('paste', handlePaste);
    };
  }, [addImagesFromFiles, commitData, handleRedo, handleUndo, selectedItemId]);

  const clientToWorld = (clientX: number, clientY: number) => {
    const rect = viewportElRef.current?.getBoundingClientRect();
    const lx = clientX - (rect?.left ?? 0);
    const ly = clientY - (rect?.top ?? 0);
    const { x, y, zoom } = latestDataRef.current.viewport;
    return {
      x: (lx - x) / zoom,
      y: (ly - y) / zoom,
    };
  };

  const addItemAtCenter = (
    kind: CanvasItemKind,
    worldPos?: { x: number; y: number },
  ) => {
    const rect = viewportElRef.current?.getBoundingClientRect();
    const { x: vx, y: vy, zoom } = latestDataRef.current.viewport;
    const cx = worldPos
      ? worldPos.x
      : ((rect?.width ?? 900) / 2 - vx) / zoom - 110;
    const cy = worldPos
      ? worldPos.y
      : ((rect?.height ?? 600) / 2 - vy) / zoom - 75;

    const jitter = ((latestDataRef.current.items.length % 5) - 2) * 16;
    const newItem: CanvasItem =
      kind === 'sticky'
        ? {
            id: makePageItemId('node'),
            kind: 'sticky',
            x: Math.round(cx + jitter),
            y: Math.round(cy + jitter),
            width: 220,
            height: 150,
            title: '',
            body: '',
            color: 'amarelo',
          }
        : kind === 'card'
          ? {
              id: makePageItemId('node'),
              kind: 'card',
              x: Math.round(cx + jitter),
              y: Math.round(cy + jitter),
              width: 260,
              height: 170,
              title: 'Novo cartão',
              body: '',
            }
          : kind === 'checklist'
            ? {
                id: makePageItemId('node'),
                kind: 'checklist',
                x: Math.round(cx + jitter),
                y: Math.round(cy + jitter),
                width: 250,
                height: 190,
                title: 'Checklist',
                body: '',
                items: [{ id: makePageItemId('row'), text: 'Primeiro passo', done: false }],
              }
            : {
                id: makePageItemId('node'),
                kind: 'frame',
                x: Math.round(cx - 80 + jitter),
                y: Math.round(cy - 60 + jitter),
                width: 440,
                height: 300,
                title: 'Área / Grupo',
                body: '',
              };

    commitData({
      ...latestDataRef.current,
      items: [...latestDataRef.current.items, newItem],
    });
    setSelectedItemId(newItem.id);
    setTool('select');
  };

  const updateItem = (id: string, patch: Partial<CanvasItem>, recordUndo = false) => {
    commitData(
      {
        ...latestDataRef.current,
        items: latestDataRef.current.items.map((it) =>
          it.id === id ? { ...it, ...patch } : it,
        ),
      },
      recordUndo,
    );
  };

  const duplicateItem = (id: string) => {
    const src = latestDataRef.current.items.find((i) => i.id === id);
    if (!src) return;
    const copy: CanvasItem = {
      ...src,
      id: makePageItemId('node'),
      x: src.x + 28,
      y: src.y + 28,
      items: src.items?.map((r) => ({ ...r, id: makePageItemId('row') })),
    };
    commitData({
      ...latestDataRef.current,
      items: [...latestDataRef.current.items, copy],
    });
    setSelectedItemId(copy.id);
  };

  const deleteItem = (id: string) => {
    commitData({
      ...latestDataRef.current,
      items: latestDataRef.current.items.filter((i) => i.id !== id),
      edges: latestDataRef.current.edges.filter((e) => e.from !== id && e.to !== id),
    });
    if (selectedItemId === id) setSelectedItemId(null);
  };

  const deleteEdge = (edgeId: string) => {
    commitData({
      ...latestDataRef.current,
      edges: latestDataRef.current.edges.filter((e) => e.id !== edgeId),
    });
  };

  const handleViewportPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.target !== viewportElRef.current && !(e.target as HTMLElement).dataset.canvasBg) {
      return;
    }

    if (tool === 'pen' && e.button === 0) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = clientToWorld(e.clientX, e.clientY);
      interactionRef.current = { kind: 'draw', points: [[pt.x, pt.y]] };
      setActiveStroke([[pt.x, pt.y]]);
      return;
    }

    if (e.button === 0 || e.button === 1) {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (tool === 'select') {
        setSelectedItemId(null);
        setConnectFromId(null);
      }
      interactionRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: data.viewport.x,
        origY: data.viewport.y,
      };
    }
  };

  const handleViewportPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (connectFromId) {
      setPointerWorld(clientToWorld(e.clientX, e.clientY));
    }

    const active = interactionRef.current;
    if (!active) return;

    if (active.kind === 'pan') {
      const dx = e.clientX - active.startClientX;
      const dy = e.clientY - active.startClientY;
      setData((prev) => ({
        ...prev,
        viewport: { ...prev.viewport, x: active.origX + dx, y: active.origY + dy },
      }));
    } else if (active.kind === 'move') {
      const dx = (e.clientX - active.startClientX) / latestDataRef.current.viewport.zoom;
      const dy = (e.clientY - active.startClientY) / latestDataRef.current.viewport.zoom;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) active.moved = true;
      setData((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === active.itemId
            ? { ...it, x: Math.round(active.origX + dx), y: Math.round(active.origY + dy) }
            : it,
        ),
      }));
    } else if (active.kind === 'resize') {
      const dx = (e.clientX - active.startClientX) / latestDataRef.current.viewport.zoom;
      const dy = (e.clientY - active.startClientY) / latestDataRef.current.viewport.zoom;
      setData((prev) => ({
        ...prev,
        items: prev.items.map((it) =>
          it.id === active.itemId
            ? {
                ...it,
                width: Math.max(160, Math.round(active.origW + dx)),
                height: Math.max(110, Math.round(active.origH + dy)),
              }
            : it,
        ),
      }));
    } else if (active.kind === 'draw') {
      const pt = clientToWorld(e.clientX, e.clientY);
      active.points.push([pt.x, pt.y]);
      setActiveStroke([...active.points]);
    }
  };

  const handleViewportPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const active = interactionRef.current;
    if (!active) return;
    interactionRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (active.kind === 'pan' || active.kind === 'move' || active.kind === 'resize') {
      commitData(latestDataRef.current, active.kind !== 'pan');
    } else if (active.kind === 'draw') {
      const pts = active.points;
      setActiveStroke(null);
      if (pts.length >= 2) {
        commitData({
          ...latestDataRef.current,
          strokes: [
            ...latestDataRef.current.strokes,
            { id: makePageItemId('stk'), points: pts },
          ],
        });
      }
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    const rect = viewportElRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.09 : 0.92;
    const prevVp = latestDataRef.current.viewport;
    const nextZoom = clampZoom(prevVp.zoom * factor);
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const worldX = (lx - prevVp.x) / prevVp.zoom;
    const worldY = (ly - prevVp.y) / prevVp.zoom;
    commitData(
      {
        ...latestDataRef.current,
        viewport: {
          x: Math.round(lx - worldX * nextZoom),
          y: Math.round(ly - worldY * nextZoom),
          zoom: nextZoom,
        },
      },
      false,
    );
  };

  const handleDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.target !== viewportElRef.current && !(e.target as HTMLElement).dataset.canvasBg) {
      return;
    }
    const world = clientToWorld(e.clientX, e.clientY);
    addItemAtCenter('sticky', { x: world.x - 110, y: world.y - 75 });
  };

  const handleNodeHeaderPointerDown = (
    e: ReactPointerEvent<HTMLElement>,
    item: CanvasItem,
  ) => {
    if (tool === 'pan') return;
    e.stopPropagation();

    if (tool === 'connect') {
      if (!connectFromId) {
        setConnectFromId(item.id);
        setSelectedItemId(item.id);
      } else if (connectFromId !== item.id) {
        const exists = data.edges.some(
          (ed) =>
            (ed.from === connectFromId && ed.to === item.id) ||
            (ed.from === item.id && ed.to === connectFromId),
        );
        if (!exists) {
          commitData({
            ...latestDataRef.current,
            edges: [
              ...latestDataRef.current.edges,
              { id: makePageItemId('edge'), from: connectFromId, to: item.id },
            ],
          });
        }
        setConnectFromId(null);
        setPointerWorld(null);
      }
      return;
    }

    setSelectedItemId(item.id);
    viewportElRef.current?.setPointerCapture(e.pointerId);
    interactionRef.current = {
      kind: 'move',
      itemId: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: item.x,
      origY: item.y,
      moved: false,
    };
  };

  const stepZoom = (delta: number) => {
    const rect = viewportElRef.current?.getBoundingClientRect();
    const prevVp = latestDataRef.current.viewport;
    const nextZoom = clampZoom(prevVp.zoom + delta);
    const cx = (rect?.width ?? 900) / 2;
    const cy = (rect?.height ?? 600) / 2;
    const wx = (cx - prevVp.x) / prevVp.zoom;
    const wy = (cy - prevVp.y) / prevVp.zoom;
    commitData(
      {
        ...latestDataRef.current,
        viewport: {
          x: Math.round(cx - wx * nextZoom),
          y: Math.round(cy - wy * nextZoom),
          zoom: nextZoom,
        },
      },
      false,
    );
  };

  const fitToScreen = () => {
    const rect = viewportElRef.current?.getBoundingClientRect();
    if (!rect || data.items.length === 0) {
      commitData(
        { ...latestDataRef.current, viewport: { x: 80, y: 60, zoom: 1 } },
        false,
      );
      return;
    }
    const minX = Math.min(...data.items.map((i) => i.x));
    const minY = Math.min(...data.items.map((i) => i.y));
    const maxX = Math.max(...data.items.map((i) => i.x + i.width));
    const maxY = Math.max(...data.items.map((i) => i.y + i.height));
    const contentW = Math.max(200, maxX - minX);
    const contentH = Math.max(200, maxY - minY);
    const pad = 96;
    const z = clampZoom(
      Math.min((rect.width - pad * 2) / contentW, (rect.height - pad * 2) / contentH, 1.15),
    );
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    commitData(
      {
        ...latestDataRef.current,
        viewport: {
          x: Math.round(rect.width / 2 - centerX * z),
          y: Math.round(rect.height / 2 - centerY * z),
          zoom: z,
        },
      },
      false,
    );
  };

  const itemMap = new Map(data.items.map((i) => [i.id, i]));
  const selectedItem = selectedItemId ? itemMap.get(selectedItemId) : undefined;
  const gridStep = Math.max(12, 24 * data.viewport.zoom);

  // Order frames behind normal cards
  const orderedItems = [...data.items].sort((a, b) => {
    if (a.kind === 'frame' && b.kind !== 'frame') return -1;
    if (a.kind !== 'frame' && b.kind === 'frame') return 1;
    return 0;
  });

  return (
    <div
      ref={viewportElRef}
      className={`canvas-viewport canvas-tool--${tool}`}
      style={{
        backgroundPosition: `${data.viewport.x}px ${data.viewport.y}px`,
        backgroundSize: `${gridStep}px ${gridStep}px`,
      }}
      onPointerDown={handleViewportPointerDown}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={handleViewportPointerUp}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      onDragOver={(e: ReactDragEvent<HTMLDivElement>) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
          e.preventDefault();
        }
      }}
      onDrop={(e: ReactDragEvent<HTMLDivElement>) => {
        const files = e.dataTransfer?.files;
        if (!files || files.length === 0) return;
        e.preventDefault();
        void addImagesFromFiles(files, clientToWorld(e.clientX, e.clientY));
      }}
      role="application"
      aria-label="Quadro infinito"
    >
      <div className="canvas-bg-capture" data-canvas-bg="true" />

      {/* Infinite World Layer */}
      <div
        className="canvas-world"
        style={{
          transform: `translate(${data.viewport.x}px, ${data.viewport.y}px) scale(${data.viewport.zoom})`,
        }}
      >
        <svg className="canvas-svg-layer" aria-hidden="true">
          <defs>
            <marker
              id="canvas-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="currentColor" />
            </marker>
          </defs>

          {data.edges.map((edge) => {
            const from = itemMap.get(edge.from);
            const to = itemMap.get(edge.to);
            if (!from || !to) return null;
            const x1 = from.x + from.width / 2;
            const y1 = from.y + from.height / 2;
            const x2 = to.x + to.width / 2;
            const y2 = to.y + to.height / 2;
            const mx = (x1 + x2) / 2;
            const d = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
            return (
              <g key={edge.id} className="canvas-edge-group">
                <path
                  d={d}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  markerEnd="url(#canvas-arrow)"
                />
                <circle
                  cx={(x1 + x2) / 2}
                  cy={(y1 + y2) / 2}
                  r={7}
                  className="canvas-edge-handle"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteEdge(edge.id);
                  }}
                >
                  <title>Clique para remover conexão</title>
                </circle>
              </g>
            );
          })}

          {connectFromId && pointerWorld && (() => {
            const src = itemMap.get(connectFromId);
            if (!src) return null;
            const sx = src.x + src.width / 2;
            const sy = src.y + src.height / 2;
            return (
              <line
                x1={sx}
                y1={sy}
                x2={pointerWorld.x}
                y2={pointerWorld.y}
                stroke="currentColor"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            );
          })()}

          {data.strokes.map((st) => (
            <path
              key={st.id}
              d={buildStrokePath(st.points)}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {activeStroke && (
            <path
              d={buildStrokePath(activeStroke)}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>

        {orderedItems.map((item) => {
          const isSelected = selectedItemId === item.id;
          const isConnectSource = connectFromId === item.id;
          const postitClass =
            item.kind === 'sticky'
              ? ` pore-postit--${item.color ?? 'amarelo'}`
              : '';

          return (
            <div
              key={item.id}
              className={`canvas-node canvas-node--${item.kind}${postitClass}${
                isSelected ? ' is-selected' : ''
              }${isConnectSource ? ' is-connect-src' : ''}`}
              style={{
                left: `${item.x}px`,
                top: `${item.y}px`,
                width: `${item.width}px`,
                height: `${item.height}px`,
              }}
              onPointerDown={(e) => {
                if (tool === 'connect') {
                  handleNodeHeaderPointerDown(e, item);
                } else {
                  e.stopPropagation();
                  setSelectedItemId(item.id);
                }
              }}
            >
              <div
                className="canvas-node-dragbar"
                onPointerDown={(e) => handleNodeHeaderPointerDown(e, item)}
              >
                <span className="canvas-node-kind">
                  {item.kind === 'sticky'
                    ? 'Post-it'
                    : item.kind === 'frame'
                      ? 'Quadro'
                      : item.kind === 'checklist'
                        ? 'Checklist'
                        : item.kind === 'image'
                          ? 'Imagem'
                          : 'Cartão'}
                </span>
                <button
                  type="button"
                  className="canvas-node-del"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => deleteItem(item.id)}
                  aria-label="Excluir item do quadro"
                >
                  <CloseIcon size={12} />
                </button>
              </div>

              {item.kind === 'sticky' && (
                <textarea
                  className="canvas-sticky-body"
                  value={item.body}
                  placeholder="Escreva uma ideia…"
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => updateItem(item.id, { body: e.target.value })}
                />
              )}

              {item.kind === 'frame' && (
                <input
                  type="text"
                  className="canvas-frame-title"
                  value={item.title}
                  placeholder="Nome da área…"
                  onPointerDown={(e) => e.stopPropagation()}
                  onChange={(e) => updateItem(item.id, { title: e.target.value })}
                />
              )}

              {item.kind === 'image' && (
                <CanvasImageNodeBody
                  item={item}
                  onChangeTitle={(title) => updateItem(item.id, { title })}
                />
              )}

              {item.kind === 'card' && (
                <div className="canvas-card-inner">
                  <input
                    type="text"
                    className="canvas-card-title"
                    value={item.title}
                    placeholder="Título do cartão"
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => updateItem(item.id, { title: e.target.value })}
                  />
                  <textarea
                    className="canvas-card-body"
                    value={item.body}
                    placeholder="Detalhes…"
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => updateItem(item.id, { body: e.target.value })}
                  />
                </div>
              )}

              {item.kind === 'checklist' && (
                <div className="canvas-card-inner">
                  <input
                    type="text"
                    className="canvas-card-title"
                    value={item.title}
                    placeholder="Checklist"
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => updateItem(item.id, { title: e.target.value })}
                  />
                  <div className="canvas-chk-list">
                    {(item.items ?? []).map((row) => (
                      <div key={row.id} className="canvas-chk-row">
                        <button
                          type="button"
                          className={`spec-check-box${row.done ? ' spec-check-box--on' : ''}`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() =>
                            updateItem(item.id, {
                              items: (item.items ?? []).map((r) =>
                                r.id === row.id ? { ...r, done: !r.done } : r,
                              ),
                            })
                          }
                          aria-label="Alternar item"
                        >
                          {row.done && <CheckIcon size={12} />}
                        </button>
                        <input
                          type="text"
                          className={`canvas-chk-input${row.done ? ' is-done' : ''}`}
                          value={row.text}
                          onPointerDown={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            updateItem(item.id, {
                              items: (item.items ?? []).map((r) =>
                                r.id === row.id ? { ...r, text: e.target.value } : r,
                              ),
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                  <form
                    className="canvas-chk-add"
                    onPointerDown={(e) => e.stopPropagation()}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const text = (checklistDrafts[item.id] ?? '').trim();
                      if (!text) return;
                      updateItem(item.id, {
                        items: [
                          ...(item.items ?? []),
                          { id: makePageItemId('row'), text, done: false },
                        ],
                      });
                      setChecklistDrafts((prev) => ({ ...prev, [item.id]: '' }));
                    }}
                  >
                    <input
                      type="text"
                      placeholder="+ Item…"
                      value={checklistDrafts[item.id] ?? ''}
                      onChange={(e) =>
                        setChecklistDrafts((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                    />
                  </form>
                </div>
              )}

              <div
                className="canvas-resize-handle"
                title="Redimensionar"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  viewportElRef.current?.setPointerCapture(e.pointerId);
                  interactionRef.current = {
                    kind: 'resize',
                    itemId: item.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origW: item.width,
                    origH: item.height,
                  };
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Top-Left Title HUD */}
      <div className="canvas-hud canvas-hud--tl" onPointerDown={(e) => e.stopPropagation()}>
        <input
          type="text"
          className="canvas-hud-title"
          value={note.title}
          placeholder="Quadro infinito"
          onChange={(e) => onUpdateTitle(e.target.value)}
          aria-label="Título do quadro infinito"
        />
        <span className="canvas-hud-stats">
          {data.items.length} {data.items.length === 1 ? 'item' : 'itens'} ·{' '}
          {data.edges.length} {data.edges.length === 1 ? 'conexão' : 'conexões'}
        </span>
        <button
          type="button"
          className="icon-btn"
          onClick={onCreateSubpage}
          title="Criar subpágina"
          aria-label="Criar subpágina"
        >
          <FilePlusIcon size={14} />
        </button>
      </div>

      {/* Top-Right Zoom HUD */}
      <div className="canvas-hud canvas-hud--tr" onPointerDown={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="icon-btn"
          onClick={() => stepZoom(-0.15)}
          title="Diminuir zoom"
          aria-label="Diminuir zoom"
        >
          <ZoomOutIcon size={14} />
        </button>
        <span className="canvas-zoom-pct">{Math.round(data.viewport.zoom * 100)}%</span>
        <button
          type="button"
          className="icon-btn"
          onClick={() => stepZoom(0.15)}
          title="Aumentar zoom"
          aria-label="Aumentar zoom"
        >
          <ZoomInIcon size={14} />
        </button>
        <button type="button" className="spec-subtle-btn canvas-fit-btn" onClick={fitToScreen} aria-label="Ajustar">
          <MaximizeIcon size={14} />
          <span>Ajustar</span>
        </button>
        {data.strokes.length > 0 && (
          <button
            type="button"
            className="spec-subtle-btn"
            onClick={() => commitData({ ...latestDataRef.current, strokes: [] })}
          >
            Limpar traços
          </button>
        )}
      </div>

      {/* Selected Item Contextual Bar */}
      {selectedItem && (
        <div
          className="canvas-hud canvas-hud--sel"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {selectedItem.kind === 'sticky' && (
            <div className="canvas-swatch-row">
              {POSTIT_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`canvas-swatch pore-postit--${c.id}${
                    selectedItem.color === c.id ? ' is-active' : ''
                  }`}
                  title={c.label}
                  aria-label={`Cor ${c.label}`}
                  onClick={() => updateItem(selectedItem.id, { color: c.id }, true)}
                />
              ))}
            </div>
          )}
          <button
            type="button"
            className="spec-subtle-btn"
            onClick={() => {
              setTool('connect');
              setConnectFromId(selectedItem.id);
            }}
          >
            <ConnectIcon size={12} />
            <span>Conectar</span>
          </button>
          <button
            type="button"
            className="spec-subtle-btn"
            onClick={() => duplicateItem(selectedItem.id)}
          >
            <CopyIcon size={12} />
            <span>Duplicar</span>
          </button>
          <button
            type="button"
            className="spec-subtle-btn"
            onClick={() => deleteItem(selectedItem.id)}
          >
            <CloseIcon size={12} />
            <span>Excluir</span>
          </button>
        </div>
      )}

      {tool === 'connect' && (
        <div className="canvas-connect-hint">
          {connectFromId
            ? 'Clique em outro item para criar a seta (Esc cancela)'
            : 'Modo Conectar: clique no item de origem e depois no destino'}
        </div>
      )}

      {/* Bottom Floating Miro Dock */}
      <div
        className="canvas-dock"
        role="toolbar"
        aria-label="Ferramentas do quadro"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className={`canvas-dock-btn${tool === 'select' ? ' is-active' : ''}`}
          onClick={() => {
            setTool('select');
            setConnectFromId(null);
          }}
          title="Selecionar (V)"
        >
          <CursorIcon size={14} />
          <span>Selecionar</span>
        </button>

        <button
          type="button"
          className={`canvas-dock-btn${tool === 'pan' ? ' is-active' : ''}`}
          onClick={() => {
            setTool('pan');
            setConnectFromId(null);
          }}
          title="Mover quadro (H)"
        >
          <HandIcon size={14} />
          <span>Mover</span>
        </button>

        <span className="canvas-dock-sep" aria-hidden="true" />

        <button
          type="button"
          className="canvas-dock-btn"
          onClick={() => addItemAtCenter('sticky')}
          title="Adicionar post-it"
        >
          <StickyNoteIcon size={14} />
          <span>Post-it</span>
        </button>

        <button
          type="button"
          className="canvas-dock-btn"
          onClick={() => addItemAtCenter('card')}
          title="Adicionar cartão"
        >
          <PlusIcon size={14} />
          <span>Cartão</span>
        </button>

        <button
          type="button"
          className="canvas-dock-btn"
          onClick={() => addItemAtCenter('checklist')}
          title="Adicionar checklist"
        >
          <ListChecksIcon size={14} />
          <span>Checklist</span>
        </button>

        <button
          type="button"
          className="canvas-dock-btn"
          onClick={() => addItemAtCenter('frame')}
          title="Adicionar área / frame"
        >
          <FrameIcon size={14} />
          <span>Frame</span>
        </button>

        <button
          type="button"
          className="canvas-dock-btn"
          onClick={() => imageInputRef.current?.click()}
          title="Inserir imagem no quadro (ou cole com Ctrl+V)"
        >
          <ImageIcon size={14} />
          <span>Imagem</span>
        </button>

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) {
              void addImagesFromFiles(e.target.files);
            }
            e.target.value = '';
          }}
        />

        <span className="canvas-dock-sep" aria-hidden="true" />

        <button
          type="button"
          className={`canvas-dock-btn${tool === 'connect' ? ' is-active' : ''}`}
          onClick={() => {
            setTool((prev) => (prev === 'connect' ? 'select' : 'connect'));
            setConnectFromId(null);
          }}
          title="Conectar itens com seta (C)"
        >
          <ConnectIcon size={14} />
          <span>Conectar</span>
        </button>

        <button
          type="button"
          className={`canvas-dock-btn${tool === 'pen' ? ' is-active' : ''}`}
          onClick={() => {
            setTool((prev) => (prev === 'pen' ? 'select' : 'pen'));
            setConnectFromId(null);
          }}
          title="Desenhar livremente (P)"
        >
          <PenIcon size={14} />
          <span>Caneta</span>
        </button>

        <button
          type="button"
          className="canvas-dock-btn"
          onClick={handleUndo}
          title="Desfazer (Ctrl+Z)"
        >
          <UndoIcon size={14} />
          <span>Desfazer</span>
        </button>

        <button
          type="button"
          className="canvas-dock-btn"
          onClick={handleRedo}
          title="Refazer / Voltar o que foi desfeito (Ctrl+Shift+C)"
        >
          <RedoIcon size={14} />
          <span>Refazer</span>
        </button>
      </div>
    </div>
  );
}
