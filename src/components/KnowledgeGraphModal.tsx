import { useEffect, useMemo, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import { buildKnowledgeGraph } from '../lib/knowledgeGraph';
import type { Note, ThemeMode } from '../types/note';
import { CloseIcon, GraphNetworkIcon, SearchIcon } from './Icons';
import { SegmentedControl } from './SegmentedControl';

interface KnowledgeGraphModalProps {
  open: boolean;
  notes: Note[];
  unlockedIds: Set<string>;
  activeNoteId: string | null;
  theme: ThemeMode;
  onSelectNote: (id: string) => void;
  onOpenSideBySide?: (id: string) => void;
  onClose: () => void;
}

interface SimNode {
  id: string;
  label: string;
  degree: number;
  pinned: boolean;
  locked: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
}

/**
 * Interactive force-directed Knowledge Graph visualizing wiki-links and subpage hierarchies.
 */
export function KnowledgeGraphModal({
  open,
  notes,
  unlockedIds,
  activeNoteId,
  theme,
  onSelectNote,
  onOpenSideBySide,
  onClose,
}: KnowledgeGraphModalProps) {
  const { mounted, stage } = usePresence(open, 190);
  const [scope, setScope] = useState<'all' | 'local'>('all');
  const [includeOrphans, setIncludeOrphans] = useState(true);
  const [query, setQuery] = useState('');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<{
    nodes: SimNode[];
    map: Map<string, SimNode>;
    panX: number;
    panY: number;
    zoom: number;
    draggingNode: SimNode | null;
    panning: boolean;
    lastMouseX: number;
    lastMouseY: number;
    movedDist: number;
  }>({
    nodes: [],
    map: new Map(),
    panX: 0,
    panY: 0,
    zoom: 1,
    draggingNode: null,
    panning: false,
    lastMouseX: 0,
    lastMouseY: 0,
    movedDist: 0,
  });

  useFocusTrap(dialogRef, open);

  const graph = useMemo(
    () =>
      buildKnowledgeGraph(notes, unlockedIds, {
        centerNoteId: scope === 'local' ? activeNoteId : null,
        localDepth: 2,
        includeOrphans,
        query,
      }),
    [activeNoteId, includeOrphans, notes, query, scope, unlockedIds],
  );

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [onClose, open]);

  useEffect(() => {
    if (!mounted) return;
    const prevMap = simRef.current.map;
    const count = graph.nodes.length || 1;
    const nextNodes: SimNode[] = graph.nodes.map((n, idx) => {
      const prev = prevMap.get(n.id);
      const angle = (idx / count) * Math.PI * 2;
      const dist = n.id === activeNoteId ? 0 : 75 + (idx % 4) * 38;
      return {
        id: n.id,
        label: n.label,
        degree: n.degree,
        pinned: n.pinned,
        locked: n.locked,
        x: prev ? prev.x : Math.cos(angle) * dist,
        y: prev ? prev.y : Math.sin(angle) * dist,
        vx: prev ? prev.vx * 0.4 : 0,
        vy: prev ? prev.vy * 0.4 : 0,
        radius: Math.min(13, 5 + Math.sqrt(n.degree) * 2.4 + (n.id === activeNoteId ? 2 : 0)),
      };
    });
    simRef.current.nodes = nextNodes;
    simRef.current.map = new Map(nextNodes.map((n) => [n.id, n]));
  }, [activeNoteId, graph.nodes, mounted]);

  useEffect(() => {
    if (!mounted) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const stepAndDraw = () => {
      const sim = simRef.current;
      const nodes = sim.nodes;
      const edges = graph.edges;
      const rect = canvas.getBoundingClientRect();
      const width = rect.width || 600;
      const height = rect.height || 400;

      // Force-directed physics step
      for (let i = 0; i < nodes.length; i += 1) {
        const a = nodes[i];
        // Center gravity
        a.vx += -a.x * 0.008;
        a.vy += -a.y * 0.008;

        for (let j = i + 1; j < nodes.length; j += 1) {
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let distSq = dx * dx + dy * dy;
          if (distSq < 1) {
            dx = 0.7;
            dy = -0.5;
            distSq = 1;
          }
          if (distSq < 120000) {
            const rep = 2200 / distSq;
            const invDist = 1 / Math.sqrt(distSq);
            const fx = dx * invDist * rep;
            const fy = dy * invDist * rep;
            a.vx -= fx;
            a.vy -= fy;
            b.vx += fx;
            b.vy += fy;
          }
        }
      }

      for (const edge of edges) {
        const src = sim.map.get(edge.source);
        const dst = sim.map.get(edge.target);
        if (!src || !dst) continue;
        const dx = dst.x - src.x;
        const dy = dst.y - src.y;
        const dist = Math.hypot(dx, dy) || 1;
        const targetDist = edge.kind === 'subpage' ? 76 : 112;
        const pull = (dist - targetDist) * 0.022;
        const fx = (dx / dist) * pull;
        const fy = (dy / dist) * pull;
        src.vx += fx;
        src.vy += fy;
        dst.vx -= fx;
        dst.vy -= fy;
      }

      for (const n of nodes) {
        if (sim.draggingNode === n) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx *= 0.84;
        n.vy *= 0.84;
        n.x += n.vx;
        n.y += n.vy;
      }

      // Render frame
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.translate(width / 2 + sim.panX, height / 2 + sim.panY);
      ctx.scale(sim.zoom, sim.zoom);

      const isDark = theme === 'dark';
      const activeNeighbors = new Set<string>();
      const focusId = hoveredId ?? activeNoteId;
      if (focusId) {
        activeNeighbors.add(focusId);
        for (const e of edges) {
          if (e.source === focusId) activeNeighbors.add(e.target);
          if (e.target === focusId) activeNeighbors.add(e.source);
        }
      }

      // Draw edges
      for (const edge of edges) {
        const src = sim.map.get(edge.source);
        const dst = sim.map.get(edge.target);
        if (!src || !dst) continue;
        const highlighted =
          hoveredId !== null && (edge.source === hoveredId || edge.target === hoveredId);
        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        ctx.lineTo(dst.x, dst.y);
        ctx.setLineDash(edge.kind === 'subpage' ? [4, 3] : []);
        ctx.lineWidth = highlighted ? 1.8 / sim.zoom : 1 / sim.zoom;
        ctx.strokeStyle = highlighted
          ? isDark
            ? 'rgba(250,250,250,0.85)'
            : 'rgba(10,10,10,0.85)'
          : isDark
            ? 'rgba(255,255,255,0.16)'
            : 'rgba(10,10,10,0.16)';
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw nodes + labels
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.font = `500 ${Math.max(10, Math.round(11 / Math.sqrt(sim.zoom)))}px Inter, Segoe UI, sans-serif`;

      for (const n of nodes) {
        const isCurrent = n.id === activeNoteId;
        const isHovered = n.id === hoveredId;
        const dimmed =
          hoveredId !== null && !activeNeighbors.has(n.id);

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        if (isCurrent || isHovered) {
          ctx.fillStyle = isDark ? '#fafafa' : '#0a0a0a';
        } else if (n.degree > 0) {
          ctx.fillStyle = isDark ? '#a3a3a3' : '#525252';
        } else {
          ctx.fillStyle = isDark ? '#4a4a4a' : '#bcbcbc';
        }
        ctx.globalAlpha = dimmed ? 0.25 : 1;
        ctx.fill();

        if (isCurrent) {
          ctx.lineWidth = 2 / sim.zoom;
          ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.28)';
          ctx.stroke();
        }

        const shortLabel = n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label;
        ctx.fillStyle = isDark ? '#e5e5e5' : '#171717';
        ctx.globalAlpha = dimmed ? 0.2 : isCurrent || isHovered ? 1 : 0.78;
        ctx.fillText(shortLabel, n.x, n.y + n.radius + 5);
      }

      ctx.globalAlpha = 1;
      ctx.restore();

      rafId = window.requestAnimationFrame(stepAndDraw);
    };

    rafId = window.requestAnimationFrame(stepAndDraw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [activeNoteId, graph.edges, hoveredId, mounted, theme]);

  if (!mounted) return null;

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const sim = simRef.current;
    return {
      x: (clientX - rect.left - rect.width / 2 - sim.panX) / sim.zoom,
      y: (clientY - rect.top - rect.height / 2 - sim.panY) / sim.zoom,
    };
  };

  const findNodeAt = (wx: number, wy: number): SimNode | null => {
    const nodes = simRef.current.nodes;
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const n = nodes[i];
      const hitRadius = n.radius + 7;
      if ((wx - n.x) ** 2 + (wy - n.y) ** 2 <= hitRadius * hitRadius) {
        return n;
      }
    }
    return null;
  };

  const resetCamera = () => {
    simRef.current.panX = 0;
    simRef.current.panY = 0;
    simRef.current.zoom = 1;
  };

  return (
    <div
      className="page-settings-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="knowledge-graph-modal"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Grafo de Conhecimento"
      >
        <div className="knowledge-graph-head">
          <div className="knowledge-graph-title">
            <GraphNetworkIcon size={15} />
            <h2>Grafo de Conhecimento</h2>
            <span className="knowledge-graph-stats">
              {graph.nodes.length} {graph.nodes.length === 1 ? 'nó' : 'nós'} ·{' '}
              {graph.edges.length} {graph.edges.length === 1 ? 'conexão' : 'conexões'}
            </span>
          </div>

          <div className="knowledge-graph-controls">
            <div className="knowledge-graph-search">
              <SearchIcon size={12} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (graph.nodes.length === 0) return;
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    const curIdx = graph.nodes.findIndex((n) => n.id === hoveredId);
                    const delta = e.key === 'ArrowDown' ? 1 : -1;
                    const nextIdx =
                      curIdx < 0
                        ? e.key === 'ArrowDown'
                          ? 0
                          : graph.nodes.length - 1
                        : (curIdx + delta + graph.nodes.length) % graph.nodes.length;
                    setHoveredId(graph.nodes[nextIdx].id);
                  } else if (e.key === 'Enter') {
                    const targetId = hoveredId ?? graph.nodes[0]?.id;
                    if (targetId) {
                      e.preventDefault();
                      if (e.shiftKey && onOpenSideBySide) {
                        onOpenSideBySide(targetId);
                      } else {
                        onSelectNote(targetId);
                      }
                      onClose();
                    }
                  }
                }}
                placeholder="Filtrar nó (↑/↓/Enter)…"
                aria-label="Filtrar e navegar nós do grafo"
              />
            </div>

            <SegmentedControl<'all' | 'local'>
              options={[
                { value: 'all', label: 'Espaço inteiro' },
                { value: 'local', label: 'Nota atual' },
              ]}
              value={scope}
              onChange={setScope}
              ariaLabel="Escopo do grafo"
            />

            <button
              type="button"
              className={`spec-chip${includeOrphans ? ' is-active' : ''}`}
              onClick={() => setIncludeOrphans((v) => !v)}
              title="Mostrar notas sem vínculos"
            >
              Órfãs
            </button>

            <button type="button" className="spec-ghost-btn" onClick={resetCamera}>
              Centralizar
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Fechar grafo"
            >
              <CloseIcon size={15} />
            </button>
          </div>
        </div>

        <div className="knowledge-graph-canvas-wrap">
          <canvas
            ref={canvasRef}
            className="knowledge-graph-canvas"
            onPointerDown={(e) => {
              const sim = simRef.current;
              const { x, y } = screenToWorld(e.clientX, e.clientY);
              const hit = findNodeAt(x, y);
              sim.lastMouseX = e.clientX;
              sim.lastMouseY = e.clientY;
              sim.movedDist = 0;
              if (hit) {
                sim.draggingNode = hit;
              } else {
                sim.panning = true;
              }
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const sim = simRef.current;
              const dx = e.clientX - sim.lastMouseX;
              const dy = e.clientY - sim.lastMouseY;
              sim.movedDist += Math.hypot(dx, dy);
              sim.lastMouseX = e.clientX;
              sim.lastMouseY = e.clientY;

              if (sim.draggingNode) {
                const { x, y } = screenToWorld(e.clientX, e.clientY);
                sim.draggingNode.x = x;
                sim.draggingNode.y = y;
              } else if (sim.panning) {
                sim.panX += dx;
                sim.panY += dy;
              } else {
                const { x, y } = screenToWorld(e.clientX, e.clientY);
                const hit = findNodeAt(x, y);
                setHoveredId(hit ? hit.id : null);
              }
            }}
            onPointerUp={(e) => {
              const sim = simRef.current;
              const wasDragging = sim.draggingNode;
              const isClick = sim.movedDist < 5;
              sim.draggingNode = null;
              sim.panning = false;
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              if (wasDragging && isClick) {
                if (e.shiftKey && onOpenSideBySide) {
                  onOpenSideBySide(wasDragging.id);
                } else {
                  onSelectNote(wasDragging.id);
                }
                onClose();
              }
            }}
            onWheel={(e) => {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.1 : 0.9;
              const sim = simRef.current;
              sim.zoom = Math.max(0.35, Math.min(2.6, sim.zoom * factor));
            }}
          />

          {graph.nodes.length === 0 && (
            <div className="knowledge-graph-empty">
              Nenhuma nota visível com o filtro atual.
            </div>
          )}

          <div className="knowledge-graph-hint">
            Arraste nós ou fundo · Role para zoom · Clique abre a nota · Shift+Clique abre ao lado
          </div>
        </div>

        {graph.nodes.length > 0 && (
          <nav className="knowledge-graph-a11y-list" aria-label="Nós visíveis no grafo">
            {graph.nodes.map((node) => (
              <button
                key={node.id}
                type="button"
                className={`knowledge-graph-node-chip${
                  node.id === hoveredId ? ' is-highlighted' : ''
                }${node.id === activeNoteId ? ' is-current' : ''}`}
                onMouseEnter={() => setHoveredId(node.id)}
                onFocus={() => setHoveredId(node.id)}
                onClick={(e) => {
                  if (e.shiftKey && onOpenSideBySide) {
                    onOpenSideBySide(node.id);
                  } else {
                    onSelectNote(node.id);
                  }
                  onClose();
                }}
              >
                {node.label}
              </button>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
