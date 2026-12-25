import '../styles/lazy-modals.css';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import {
  CONSTELLATION_COLORS,
  CORE_GLOW,
  CORE_STAR_COLOR,
  LINK_REST,
  LOCKED_STAR_COLOR,
  makeTwinklers,
  nebulaSprite,
  paintSky,
  paintStarLayer,
  rgba,
  rootFolderId,
  seedGalaxy,
  spikeSprite,
  starSprite,
  stepGalaxy,
  unitHash,
  warmupSteps,
  type GalaxyBody,
  type GalaxyLink,
  type Rgb,
} from '../lib/galaxyGraph';
import { buildKnowledgeGraph } from '../lib/knowledgeGraph';
import type { Note, WorkspaceFolder } from '../types/note';
import { CloseIcon, SearchIcon, SparklesIcon } from './Icons';
import { SegmentedControl } from './SegmentedControl';

interface KnowledgeGraphModalProps {
  open: boolean;
  notes: Note[];
  folders: WorkspaceFolder[];
  unlockedIds: Set<string>;
  activeNoteId: string | null;
  onSelectNote: (id: string) => void;
  onOpenSideBySide?: (id: string) => void;
  onClose: () => void;
}

/** Constellation id for notes outside any folder (the galactic core). */
const CORE_ID = '__core__';
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4;
const LINK_NEUTRAL: Rgb = [168, 186, 255];

interface Star extends GalaxyBody {
  label: string;
  degree: number;
  pinned: boolean;
  locked: boolean;
  radius: number;
  phase: number;
  twinkle: number;
  sprite: HTMLCanvasElement;
  spikes: HTMLCanvasElement;
  /** Measured label width in px; -1 until measured. */
  labelWidth: number;
}

interface Link extends GalaxyLink {
  a: Star;
  b: Star;
  kind: 'wikilink' | 'subpage';
  phase: number;
}

interface Constellation {
  id: string;
  name: string;
  color: Rgb;
  count: number;
}

interface Camera {
  panX: number;
  panY: number;
  zoom: number;
}

interface GalaxySim {
  stars: Star[];
  starById: Map<string, Star>;
  links: Link[];
  neighbors: Map<string, Set<string>>;
  groupColors: Map<string, Rgb>;
  groupNames: Map<string, string>;
  /** Layout heat: 1 = forming, 0 = settled (physics paused). */
  energy: number;
  cam: Camera;
  camTarget: Camera | null;
  pointers: Map<number, { x: number; y: number }>;
  pinch: { dist: number; zoom: number; midX: number; midY: number } | null;
  downStar: Star | null;
  dragging: Star | null;
  panning: boolean;
  lastX: number;
  lastY: number;
  moved: number;
  // Mirrors of React state, read by the render loop.
  hoverId: string | null;
  selectedId: string | null;
  activeId: string | null;
  soloGroup: string | null;
  matchIds: Set<string> | null;
}

function createSim(): GalaxySim {
  return {
    stars: [],
    starById: new Map(),
    links: [],
    neighbors: new Map(),
    groupColors: new Map(),
    groupNames: new Map(),
    energy: 0,
    cam: { panX: 0, panY: 0, zoom: 1 },
    camTarget: null,
    pointers: new Map(),
    pinch: null,
    downStar: null,
    dragging: null,
    panning: false,
    lastX: 0,
    lastY: 0,
    moved: 0,
    hoverId: null,
    selectedId: null,
    activeId: null,
    soloGroup: null,
    matchIds: null,
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mod = (a: number, m: number) => ((a % m) + m) % m;
const shortLabel = (label: string) => (label.length > 28 ? `${label.slice(0, 27)}…` : label);

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function screenToWorld(canvas: HTMLCanvasElement, cam: Camera, clientX: number, clientY: number) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left - rect.width / 2 - cam.panX) / cam.zoom,
    y: (clientY - rect.top - rect.height / 2 - cam.panY) / cam.zoom,
  };
}

/** Zoom keeping the point under the cursor (or pinch center) fixed. */
function zoomAt(canvas: HTMLCanvasElement, sim: GalaxySim, clientX: number, clientY: number, nextZoom: number) {
  const rect = canvas.getBoundingClientRect();
  const sx = clientX - rect.left - rect.width / 2;
  const sy = clientY - rect.top - rect.height / 2;
  const { cam } = sim;
  const wx = (sx - cam.panX) / cam.zoom;
  const wy = (sy - cam.panY) / cam.zoom;
  cam.zoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
  cam.panX = sx - wx * cam.zoom;
  cam.panY = sy - wy * cam.zoom;
}

function findStarAt(canvas: HTMLCanvasElement, sim: GalaxySim, clientX: number, clientY: number, touch: boolean) {
  const { x, y } = screenToWorld(canvas, sim.cam, clientX, clientY);
  const zoom = sim.cam.zoom;
  const slop = (touch ? 18 : 9) / zoom;
  let best: Star | null = null;
  let bestDist = Infinity;
  for (const s of sim.stars) {
    const hit = Math.max(s.radius, 1.4 / zoom) + slop;
    const d = (x - s.x) ** 2 + (y - s.y) ** 2;
    if (d <= hit * hit && d < bestDist) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Knowledge graph as a galaxy: notes are stars (bigger and brighter the more
 * connected), [[links]] are light filaments, and each top-level folder is a
 * constellation with its own color and nebula.
 */
export function KnowledgeGraphModal({
  open,
  notes,
  folders,
  unlockedIds,
  activeNoteId,
  onSelectNote,
  onOpenSideBySide,
  onClose,
}: KnowledgeGraphModalProps) {
  const { mounted, stage } = usePresence(open, 190);
  const [scope, setScope] = useState<'all' | 'local'>('all');
  const [includeOrphans, setIncludeOrphans] = useState(true);
  const [query, setQuery] = useState('');
  const [hoverId, setHoverIdState] = useState<string | null>(null);
  const [selectedId, setSelectedIdState] = useState<string | null>(null);
  const [soloGroup, setSoloGroup] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const simRef = useRef<GalaxySim>(createSim());
  const introPendingRef = useRef(true);

  useFocusTrap(dialogRef, open);

  const graph = useMemo(
    () =>
      buildKnowledgeGraph(notes, unlockedIds, {
        centerNoteId: scope === 'local' ? activeNoteId : null,
        localDepth: 2,
        includeOrphans,
      }),
    [activeNoteId, includeOrphans, notes, scope, unlockedIds],
  );

  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);

  // One stable color per top-level folder, in sidebar order.
  const constellationColor = useMemo(() => {
    const map = new Map<string, Rgb>();
    folders
      .filter((f) => !f.parentId || !folderById.has(f.parentId))
      .forEach((f, i) => map.set(f.id, CONSTELLATION_COLORS[i % CONSTELLATION_COLORS.length]));
    return map;
  }, [folderById, folders]);

  const groupOf = useMemo(
    () => new Map(graph.nodes.map((n) => [n.id, rootFolderId(n.folderId, folderById)])),
    [folderById, graph.nodes],
  );

  const constellations = useMemo<Constellation[]>(() => {
    const counts = new Map<string, number>();
    for (const n of graph.nodes) {
      const g = groupOf.get(n.id) ?? CORE_ID;
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    const list: Constellation[] = [];
    for (const f of folders) {
      const count = counts.get(f.id);
      if (count) {
        list.push({
          id: f.id,
          name: f.name.trim() || 'Pasta sem nome',
          color: constellationColor.get(f.id) ?? CORE_STAR_COLOR,
          count,
        });
      }
    }
    const core = counts.get(CORE_ID);
    if (core) list.push({ id: CORE_ID, name: 'Núcleo · sem pasta', color: CORE_STAR_COLOR, count: core });
    return list;
  }, [constellationColor, folders, graph.nodes, groupOf]);

  const trimmedQuery = query.trim().toLowerCase();
  const matches = useMemo(
    () => (trimmedQuery ? graph.nodes.filter((n) => n.label.toLowerCase().includes(trimmedQuery)) : graph.nodes),
    [graph.nodes, trimmedQuery],
  );
  const effectiveSolo = soloGroup && constellations.some((c) => c.id === soloGroup) ? soloGroup : null;

  const setHover = useCallback((id: string | null) => {
    simRef.current.hoverId = id;
    setHoverIdState(id);
  }, []);
  const setSelected = useCallback((id: string | null) => {
    simRef.current.selectedId = id;
    setSelectedIdState(id);
  }, []);

  // Keep the render loop's view of the React state current.
  useEffect(() => {
    const sim = simRef.current;
    sim.activeId = activeNoteId;
    sim.soloGroup = effectiveSolo;
    sim.matchIds = trimmedQuery ? new Set(matches.map((n) => n.id)) : null;
    sim.groupColors = constellationColor;
    sim.groupNames = new Map(constellations.map((c) => [c.id, c.name]));
  });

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
    if (open) return;
    introPendingRef.current = true;
    const sim = simRef.current;
    sim.pointers.clear();
    sim.pinch = null;
    sim.downStar = null;
    sim.dragging = null;
    sim.panning = false;
    setHover(null);
    setSelected(null);
  }, [open, setHover, setSelected]);

  // Turn graph nodes into stars, keeping the position of stars already on screen.
  useEffect(() => {
    if (!mounted) return;
    const sim = simRef.current;
    const prev = sim.starById;
    const firstLayout = prev.size === 0;
    const seeds = firstLayout
      ? seedGalaxy(graph.nodes.map((n) => ({ id: n.id, group: groupOf.get(n.id) ?? null })))
      : null;

    // A star that just appeared starts next to a linked star, or inside its constellation.
    const anchorFor = (id: string, group: string | null) => {
      for (const e of graph.edges) {
        const other = e.source === id ? e.target : e.target === id ? e.source : null;
        const known = other ? prev.get(other) : undefined;
        if (known) return known;
      }
      let sx = 0;
      let sy = 0;
      let k = 0;
      for (const s of prev.values()) {
        if (s.group === group) {
          sx += s.x;
          sy += s.y;
          k += 1;
        }
      }
      return k ? { x: sx / k, y: sy / k } : { x: 0, y: 0 };
    };

    const stars: Star[] = graph.nodes.map((n) => {
      const group = groupOf.get(n.id) ?? null;
      const old = prev.get(n.id);
      let x: number;
      let y: number;
      if (old) {
        x = old.x;
        y = old.y;
      } else if (seeds?.has(n.id)) {
        const p = seeds.get(n.id)!;
        x = p.x;
        y = p.y;
      } else {
        const anchor = anchorFor(n.id, group);
        const angle = unitHash(n.id) * Math.PI * 2;
        x = anchor.x + Math.cos(angle) * 30;
        y = anchor.y + Math.sin(angle) * 30;
      }
      const color = n.locked
        ? LOCKED_STAR_COLOR
        : group
          ? (constellationColor.get(group) ?? CORE_STAR_COLOR)
          : CORE_STAR_COLOR;
      return {
        id: n.id,
        x,
        y,
        vx: old?.vx ?? 0,
        vy: old?.vy ?? 0,
        group,
        label: n.label,
        degree: n.degree,
        pinned: n.pinned,
        locked: n.locked,
        radius: Math.min(9, 2.4 + Math.sqrt(n.degree) * 1.7),
        phase: unitHash(n.id) * Math.PI * 2,
        twinkle: 0.6 + unitHash(`${n.id}:t`) * 1.4,
        sprite: starSprite(color),
        spikes: spikeSprite(color),
        labelWidth: old && old.label === n.label ? old.labelWidth : -1,
      };
    });

    const starById = new Map(stars.map((s) => [s.id, s]));
    const links: Link[] = [];
    const neighbors = new Map<string, Set<string>>();
    const addNeighbor = (from: string, to: string) => {
      const set = neighbors.get(from);
      if (set) set.add(to);
      else neighbors.set(from, new Set([to]));
    };
    for (const e of graph.edges) {
      const a = starById.get(e.source);
      const b = starById.get(e.target);
      if (!a || !b) continue;
      links.push({ a, b, kind: e.kind, rest: LINK_REST[e.kind], phase: unitHash(`${e.source}>${e.target}`) });
      addNeighbor(a.id, b.id);
      addNeighbor(b.id, a.id);
    }

    sim.stars = stars;
    sim.starById = starById;
    sim.links = links;
    sim.neighbors = neighbors;
    sim.downStar = sim.downStar ? (starById.get(sim.downStar.id) ?? null) : null;
    sim.dragging = sim.dragging ? (starById.get(sim.dragging.id) ?? null) : null;

    if (firstLayout) {
      // Open with the galaxy already formed; it finishes settling on screen.
      const steps = warmupSteps(stars.length);
      for (let i = 0; i < steps; i += 1) stepGalaxy(stars, links, 1 - (i / steps) * 0.6);
      sim.energy = 0.4;
    } else {
      sim.energy = Math.max(sim.energy, 0.5);
    }
  }, [constellationColor, graph, groupOf, mounted]);

  /** Frame some stars (all by default), easing the camera there. */
  const fitCamera = useCallback((ids: Set<string> | null, animate: boolean) => {
    const sim = simRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const list = ids ? sim.stars.filter((s) => ids.has(s.id)) : sim.stars;
    if (list.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of list) {
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x);
      maxY = Math.max(maxY, s.y);
    }
    const w = canvas.clientWidth || 800;
    const h = canvas.clientHeight || 600;
    const zoom = clamp(
      Math.min((w - 160) / Math.max(80, maxX - minX), (h - 220) / Math.max(80, maxY - minY)),
      0.25,
      1.8,
    );
    // Nudged down a little: the header floats over the top of the sky.
    const target = { zoom, panX: -((minX + maxX) / 2) * zoom, panY: -((minY + maxY) / 2) * zoom + 24 };
    if (animate && !prefersReducedMotion()) {
      sim.camTarget = target;
    } else {
      sim.cam = { ...target };
      sim.camTarget = null;
    }
  }, []);

  const flyToStar = useCallback((id: string) => {
    const sim = simRef.current;
    const s = sim.starById.get(id);
    if (!s) return;
    const zoom = Math.max(sim.cam.zoom, 1.1);
    const target = { zoom, panX: -s.x * zoom, panY: -s.y * zoom };
    if (prefersReducedMotion()) {
      sim.cam = target;
      sim.camTarget = null;
    } else {
      sim.camTarget = target;
    }
  }, []);

  // Frame the galaxy on open (arriving from afar) and when the scope changes.
  useEffect(() => {
    if (!mounted) return;
    const sim = simRef.current;
    fitCamera(null, true);
    if (introPendingRef.current) {
      introPendingRef.current = false;
      const t = sim.camTarget;
      if (t) sim.cam = { zoom: t.zoom * 0.3, panX: t.panX * 0.3, panY: t.panY * 0.3 };
    }
  }, [fitCamera, includeOrphans, mounted, scope]);

  // Wheel zoom needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    if (!mounted) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const sim = simRef.current;
      sim.camTarget = null;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(canvas, sim, e.clientX, e.clientY, sim.cam.zoom * Math.exp(-clamp(dy, -120, 120) * 0.0018));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [mounted]);

  // Render loop.
  useEffect(() => {
    if (!mounted) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const reduce = prefersReducedMotion();
    const sky = document.createElement('canvas');
    const dust = document.createElement('canvas');
    const coreGlow = nebulaSprite(CORE_GLOW);
    let twinklers = makeTwinklers(1, 1, 23);
    let twinkleSprites: HTMLCanvasElement[] = [];
    let w = 1;
    let h = 1;
    let dpr = 1;

    const resize = () => {
      w = Math.max(1, canvas.clientWidth);
      h = Math.max(1, canvas.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      paintSky(sky, w, h, dpr);
      paintStarLayer(dust, w, h, dpr, 7);
      twinklers = makeTwinklers(w, h, 23);
      twinkleSprites = twinklers.map((t) => starSprite(t.color));
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const meteor = { start: -1, next: performance.now() + 3000 + Math.random() * 5000, x: 0, y: 0, dx: 0, dy: 0, len: 0 };
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const overlaps = (r: { x: number; y: number; w: number; h: number }) =>
      placed.some((p) => r.x < p.x + p.w && r.x + r.w > p.x && r.y < p.y + p.h && r.y + r.h > p.y);
    const ctxLs = ctx as CanvasRenderingContext2D & { letterSpacing?: string };

    const draw = (now: number) => {
      const sim = simRef.current;
      const { zoom, panX, panY } = sim.cam;
      const t = reduce ? 0 : now;
      const focusId = sim.hoverId ?? sim.selectedId;
      const focusStar = focusId ? sim.starById.get(focusId) : undefined;
      const focusNeighbors = focusId ? sim.neighbors.get(focusId) : undefined;
      const solo = sim.soloGroup;
      const matchIds = sim.matchIds;
      const groupKey = (s: Star) => s.group ?? CORE_ID;
      // How lit a star is, given the hovered star, the highlighted constellation and the search.
      const presence = (s: Star) => {
        if (focusStar) {
          if (s.id === focusId || focusNeighbors?.has(s.id)) return 1;
          // While stepping through search results, the other results stay visible.
          return matchIds?.has(s.id) ? 0.6 : 0.16;
        }
        let p = 1;
        if (solo && groupKey(s) !== solo) p *= 0.14;
        if (matchIds && !matchIds.has(s.id)) p *= 0.14;
        return p;
      };

      // Sky, then distant stars drifting slower than the galaxy (parallax).
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.drawImage(sky, 0, 0, w, h);
      const ox = mod(panX * 0.08, w);
      const oy = mod(panY * 0.08, h);
      ctx.drawImage(dust, ox - w, oy - h, w, h);
      ctx.drawImage(dust, ox, oy - h, w, h);
      ctx.drawImage(dust, ox - w, oy, w, h);
      ctx.drawImage(dust, ox, oy, w, h);

      ctx.globalCompositeOperation = 'lighter';
      twinklers.forEach((tw, i) => {
        const size = tw.r * 7;
        ctx.globalAlpha = reduce ? 0.55 : 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 0.0012 * tw.speed + tw.phase));
        ctx.drawImage(twinkleSprites[i], mod(tw.x + panX * 0.14, w) - size / 2, mod(tw.y + panY * 0.14, h) - size / 2, size, size);
      });

      // An occasional shooting star, far behind the galaxy.
      if (!reduce) {
        if (meteor.start < 0 && now >= meteor.next) {
          const dir = Math.random() < 0.5 ? -1 : 1;
          const dx = dir * (0.75 + Math.random() * 0.25);
          const dy = 0.4 + Math.random() * 0.35;
          const norm = Math.hypot(dx, dy);
          Object.assign(meteor, {
            start: now,
            x: w * (0.2 + Math.random() * 0.6),
            y: h * (0.08 + Math.random() * 0.3),
            dx: dx / norm,
            dy: dy / norm,
            len: 240 + Math.random() * 220,
          });
        }
        if (meteor.start >= 0) {
          const p = (now - meteor.start) / 900;
          if (p >= 1) {
            meteor.start = -1;
            meteor.next = now + 7000 + Math.random() * 11000;
          } else {
            const glow = Math.sin(p * Math.PI);
            const hx = meteor.x + meteor.dx * meteor.len * p;
            const hy = meteor.y + meteor.dy * meteor.len * p;
            const tail = 20 + 100 * glow;
            const grad = ctx.createLinearGradient(hx - meteor.dx * tail, hy - meteor.dy * tail, hx, hy);
            grad.addColorStop(0, 'rgba(255,255,255,0)');
            grad.addColorStop(1, `rgba(235,240,255,${0.8 * glow})`);
            ctx.globalAlpha = 1;
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.moveTo(hx - meteor.dx * tail, hy - meteor.dy * tail);
            ctx.lineTo(hx, hy);
            ctx.stroke();
          }
        }
      }

      // --- World space -----------------------------------------------------
      const cx = w / 2 + panX;
      const cy = h / 2 + panY;
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * cx, dpr * cy);
      const thin = 1 / zoom;

      ctx.globalAlpha = focusStar ? 0.25 : 0.45;
      ctx.drawImage(coreGlow, -190, -190, 380, 380);

      // Constellations: centroid and spread, for the nebula and the name.
      const groups = new Map<string, { x: number; y: number; n: number; spread: number }>();
      for (const s of sim.stars) {
        if (!s.group) continue;
        const g = groups.get(s.group);
        if (g) {
          g.x += s.x;
          g.y += s.y;
          g.n += 1;
        } else {
          groups.set(s.group, { x: s.x, y: s.y, n: 1, spread: 0 });
        }
      }
      for (const g of groups.values()) {
        g.x /= g.n;
        g.y /= g.n;
      }
      for (const s of sim.stars) {
        const g = s.group ? groups.get(s.group) : undefined;
        if (g) g.spread += ((s.x - g.x) ** 2 + (s.y - g.y) ** 2) / g.n;
      }
      for (const [id, g] of groups) {
        g.spread = Math.sqrt(g.spread);
        const color = sim.groupColors.get(id) ?? CORE_STAR_COLOR;
        const sprite = nebulaSprite(color);
        const r = g.spread * 1.7 + 80;
        const lit = focusStar ? 0.3 : solo ? (solo === id ? 1 : 0.18) : 0.75;
        ctx.globalAlpha = lit;
        ctx.drawImage(sprite, g.x - r, g.y - r, r * 2, r * 2);
        const angle = unitHash(id) * Math.PI * 2;
        const r2 = r * 0.7;
        ctx.globalAlpha = lit * 0.7;
        ctx.drawImage(sprite, g.x + Math.cos(angle) * r * 0.35 - r2, g.y + Math.sin(angle) * r * 0.35 - r2, r2 * 2, r2 * 2);
      }

      // Light filaments, batched by color so a big vault stays cheap to draw.
      const focusLinks: Link[] = [];
      const batches = new Map<string, Path2D>();
      for (const l of sim.links) {
        if (focusStar && (l.a.id === focusId || l.b.id === focusId)) {
          focusLinks.push(l);
          continue;
        }
        const lit = Math.min(presence(l.a), presence(l.b)) >= 1;
        const sameGroup = l.a.group !== null && l.a.group === l.b.group ? l.a.group : '';
        const key = `${sameGroup}|${lit ? 'l' : 'd'}|${l.kind}`;
        let path = batches.get(key);
        if (!path) {
          path = new Path2D();
          batches.set(key, path);
        }
        path.moveTo(l.a.x, l.a.y);
        path.lineTo(l.b.x, l.b.y);
      }
      ctx.globalAlpha = 1;
      ctx.lineCap = 'round';
      ctx.lineWidth = thin;
      for (const [key, path] of batches) {
        const [group, lit, kind] = key.split('|');
        const color = group ? (sim.groupColors.get(group) ?? LINK_NEUTRAL) : LINK_NEUTRAL;
        ctx.strokeStyle = rgba(color, lit === 'd' ? 0.035 : kind === 'subpage' ? 0.12 : 0.18);
        ctx.setLineDash(kind === 'subpage' ? [3 * thin, 4 * thin] : []);
        ctx.stroke(path);
      }
      ctx.setLineDash([]);

      if (focusStar && focusLinks.length > 0) {
        ctx.strokeStyle = rgba(sim.groupColors.get(focusStar.group ?? '') ?? CORE_STAR_COLOR, 0.6);
        ctx.lineWidth = 1.4 * thin;
        ctx.beginPath();
        for (const l of focusLinks) {
          ctx.moveTo(l.a.x, l.a.y);
          ctx.lineTo(l.b.x, l.b.y);
        }
        ctx.stroke();
        if (!reduce) {
          // Light travelling out from the hovered star along its links.
          const size = 9 * thin;
          for (const l of focusLinks) {
            const from = l.a.id === focusId ? l.a : l.b;
            const to = from === l.a ? l.b : l.a;
            for (const offset of [0, 0.5]) {
              const p = (t * 0.00032 + l.phase + offset) % 1;
              ctx.globalAlpha = Math.sin(p * Math.PI);
              ctx.drawImage(focusStar.sprite, from.x + (to.x - from.x) * p - size / 2, from.y + (to.y - from.y) * p - size / 2, size, size);
            }
          }
        }
      }

      // Stars.
      for (const s of sim.stars) {
        const isFocus = s.id === focusId;
        const isCurrent = s.id === sim.activeId;
        let a = (s.degree === 0 ? 0.6 : 1) * (s.locked ? 0.65 : 1) * presence(s);
        if (!reduce) a *= 0.8 + 0.2 * Math.sin(t * 0.0021 * s.twinkle + s.phase);
        const r = Math.max(s.radius * (isFocus ? 1.3 : 1), 1.4 * thin);
        const size = r * 7;
        ctx.globalAlpha = Math.min(1, a);
        ctx.drawImage(s.sprite, s.x - size / 2, s.y - size / 2, size, size);
        if (isFocus || isCurrent || s.pinned || s.degree >= 5) {
          const len = r * (isFocus ? 16 : 11);
          ctx.globalAlpha = Math.min(1, a) * 0.55;
          ctx.drawImage(s.spikes, s.x - len / 2, s.y - len / 2, len, len);
        }
        if (isCurrent) {
          const pulse = reduce ? 0.5 : 0.5 + 0.5 * Math.sin(t * 0.003);
          ctx.globalAlpha = 0.22 + 0.25 * pulse;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.1 * thin;
          ctx.beginPath();
          ctx.arc(s.x, s.y, r * 2.4 + 3 * thin * pulse, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // --- Screen space: names ---------------------------------------------
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      placed.length = 0;
      const toSx = (x: number) => cx + x * zoom;
      const toSy = (y: number) => cy + y * zoom;

      if (!focusStar && !matchIds) {
        // Constellation names float above their clusters, stronger when zoomed out.
        ctx.font = '600 10px Inter, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctxLs.letterSpacing = '2px';
        for (const [id, g] of groups) {
          if (g.n < 2 && solo !== id) continue;
          const name = sim.groupNames.get(id);
          if (!name) continue;
          const text = name.toUpperCase();
          const sx = toSx(g.x);
          const sy = toSy(g.y) - (g.spread * 1.15 + 24) * zoom - 6;
          const tw = ctx.measureText(text).width;
          ctx.globalAlpha = solo ? (solo === id ? 0.85 : 0.1) : clamp(1.25 - zoom * 0.75, 0.2, 0.6);
          ctx.fillStyle = rgba(sim.groupColors.get(id) ?? CORE_STAR_COLOR, 1);
          ctx.fillText(text, sx, sy);
          placed.push({ x: sx - tw / 2, y: sy - 11, w: tw, h: 14 });
        }
        ctxLs.letterSpacing = '0px';
      }

      ctx.font = '500 11.5px Inter, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(3,5,16,0.9)';
      // Busier skies show fewer names until you zoom in.
      const minDegree = zoom >= 1.5 ? 0 : zoom >= 1.05 ? 2 : zoom >= 0.65 ? 4 : 8;
      const candidates: { s: Star; prio: number }[] = [];
      for (const s of sim.stars) {
        let prio = -1;
        if (s.id === focusId) prio = 1000;
        else if (s.id === sim.activeId) prio = 900;
        else if (focusStar) {
          prio = focusNeighbors?.has(s.id) ? 500 + s.degree : matchIds?.has(s.id) ? 450 + s.degree : -1;
        }
        else if (matchIds) prio = matchIds.has(s.id) ? 600 + s.degree : -1;
        else if (solo && groupKey(s) !== solo) prio = -1;
        else if (s.pinned && zoom >= 0.5) prio = 300 + s.degree;
        else if (s.degree >= minDegree) prio = s.degree;
        if (prio >= 0) candidates.push({ s, prio });
      }
      candidates.sort((x, y) => y.prio - x.prio);
      let labels = 0;
      for (const { s, prio } of candidates) {
        if (labels >= 160) break;
        const sx = toSx(s.x);
        const sy = toSy(s.y) + Math.max(s.radius * zoom, 1.4) + 6;
        if (sx < -120 || sx > w + 120 || sy < -20 || sy > h + 20) continue;
        const text = shortLabel(s.label);
        if (s.labelWidth < 0) s.labelWidth = ctx.measureText(text).width;
        const rect = { x: sx - s.labelWidth / 2 - 3, y: sy - 1, w: s.labelWidth + 6, h: 15 };
        if (prio < 900 && overlaps(rect)) continue;
        placed.push(rect);
        ctx.globalAlpha = prio >= 500 ? 1 : 0.78;
        ctx.strokeText(text, sx, sy);
        ctx.fillStyle = prio >= 900 ? '#ffffff' : '#dfe6ff';
        ctx.fillText(text, sx, sy);
        labels += 1;
      }
      ctx.globalAlpha = 1;

      // Info card follows its star.
      const card = cardRef.current;
      if (card) {
        if (!focusStar) {
          card.style.opacity = '0';
        } else {
          const sx = toSx(focusStar.x);
          const sy = toSy(focusStar.y);
          const cw = card.offsetWidth;
          const ch = card.offsetHeight;
          const r = Math.max(focusStar.radius * zoom, 1.4);
          let x = sx + 16;
          if (x + cw > w - 12) x = sx - 16 - cw;
          x = clamp(x, 8, Math.max(8, w - cw - 8));
          // Above the star, clear of its name underneath; below the name if there is no room.
          let y = sy - r - 10 - ch;
          if (y < 64) y = sy + r + 28;
          y = clamp(y, 64, Math.max(64, h - ch - 12));
          card.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
          card.style.opacity = sx > -20 && sx < w + 20 && sy > -20 && sy < h + 20 ? '1' : '0';
        }
      }
    };

    let raf = 0;
    let frame = 0;
    const loop = (now: number) => {
      raf = window.requestAnimationFrame(loop);
      const sim = simRef.current;
      const busy =
        sim.energy > 0 || sim.dragging !== null || sim.camTarget !== null || sim.pointers.size > 0 || meteor.start >= 0;
      frame += 1;
      // Settled sky: ~30 fps is plenty for twinkling and spares the battery.
      if (!busy && frame % 2 === 1) return;

      if (sim.energy > 0 || sim.dragging) {
        if (sim.dragging) sim.energy = Math.max(sim.energy, 0.25);
        stepGalaxy(sim.stars, sim.links, sim.energy, sim.dragging);
        sim.energy *= 0.99;
        if (sim.energy < 0.006 && !sim.dragging) {
          sim.energy = 0;
          for (const s of sim.stars) {
            s.vx = 0;
            s.vy = 0;
          }
        }
      }
      if (sim.camTarget) {
        const c = sim.cam;
        const target = sim.camTarget;
        c.zoom += (target.zoom - c.zoom) * 0.14;
        c.panX += (target.panX - c.panX) * 0.14;
        c.panY += (target.panY - c.panY) * 0.14;
        if (Math.abs(target.zoom - c.zoom) < 0.001 && Math.abs(target.panX - c.panX) < 0.5 && Math.abs(target.panY - c.panY) < 0.5) {
          sim.cam = { ...target };
          sim.camTarget = null;
        }
      }
      draw(now);
    };
    raf = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [mounted]);

  if (!mounted) return null;

  const openStar = (id: string, sideBySide: boolean) => {
    if (sideBySide && onOpenSideBySide) {
      onOpenSideBySide(id);
    } else {
      onSelectNote(id);
    }
    onClose();
  };

  const selectAndFly = (id: string) => {
    setSelected(id);
    flyToStar(id);
  };

  const toggleSolo = (id: string) => {
    const next = effectiveSolo === id ? null : id;
    setSoloGroup(next);
    if (next) {
      const sim = simRef.current;
      fitCamera(new Set(sim.stars.filter((s) => (s.group ?? CORE_ID) === next).map((s) => s.id)), true);
    } else {
      fitCamera(null, true);
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    const canvas = e.currentTarget;
    sim.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    sim.camTarget = null;
    if (sim.pointers.size === 2) {
      const [p1, p2] = [...sim.pointers.values()];
      sim.pinch = {
        dist: Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1,
        zoom: sim.cam.zoom,
        midX: (p1.x + p2.x) / 2,
        midY: (p1.y + p2.y) / 2,
      };
      sim.downStar = null;
      sim.dragging = null;
      sim.panning = false;
      sim.moved = Infinity;
      return;
    }
    if (sim.pointers.size > 2) return;
    sim.lastX = e.clientX;
    sim.lastY = e.clientY;
    sim.moved = 0;
    sim.downStar = findStarAt(canvas, sim, e.clientX, e.clientY, e.pointerType === 'touch');
    sim.panning = !sim.downStar;
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const sim = simRef.current;
    const canvas = e.currentTarget;
    if (sim.pointers.has(e.pointerId)) sim.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (sim.pinch && sim.pointers.size >= 2) {
      const [p1, p2] = [...sim.pointers.values()];
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      sim.cam.panX += midX - sim.pinch.midX;
      sim.cam.panY += midY - sim.pinch.midY;
      sim.pinch.midX = midX;
      sim.pinch.midY = midY;
      zoomAt(canvas, sim, midX, midY, sim.pinch.zoom * ((Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1) / sim.pinch.dist));
      return;
    }

    if (sim.pointers.size === 0) {
      if (e.pointerType !== 'mouse') return;
      const hit = findStarAt(canvas, sim, e.clientX, e.clientY, false);
      const id = hit?.id ?? null;
      if (id !== sim.hoverId) setHover(id);
      canvas.style.cursor = hit ? 'pointer' : '';
      return;
    }

    const dx = e.clientX - sim.lastX;
    const dy = e.clientY - sim.lastY;
    sim.moved += Math.hypot(dx, dy);
    sim.lastX = e.clientX;
    sim.lastY = e.clientY;
    if (sim.downStar) {
      if (!sim.dragging && sim.moved > 4) {
        sim.dragging = sim.downStar;
        sim.energy = Math.max(sim.energy, 0.3);
      }
      if (sim.dragging) {
        const p = screenToWorld(canvas, sim.cam, e.clientX, e.clientY);
        sim.dragging.x = p.x;
        sim.dragging.y = p.y;
      }
    } else if (sim.panning) {
      sim.cam.panX += dx;
      sim.cam.panY += dy;
    }
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    const sim = simRef.current;
    if (!sim.pointers.has(e.pointerId)) return;
    sim.pointers.delete(e.pointerId);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (sim.pinch) {
      if (sim.pointers.size < 2) sim.pinch = null;
      const rest = [...sim.pointers.values()][0];
      if (rest) {
        // The finger left on screen keeps panning, without a jump.
        sim.lastX = rest.x;
        sim.lastY = rest.y;
        sim.panning = true;
      }
      return;
    }
    if (sim.pointers.size > 0) return;

    const star = sim.downStar;
    const isTap = !cancelled && sim.moved < 6;
    sim.downStar = null;
    sim.dragging = null;
    sim.panning = false;
    if (!isTap) return;
    if (!star) {
      setSelected(null);
      return;
    }
    if (e.pointerType === 'touch') {
      // Touch: first tap shows the star's card, a second tap opens it.
      if (sim.selectedId === star.id) openStar(star.id, false);
      else selectAndFly(star.id);
    } else {
      openStar(star.id, e.shiftKey);
    }
  };

  const focusId = hoverId ?? selectedId;
  const focusNode = focusId ? graph.nodes.find((n) => n.id === focusId) : undefined;
  const focusConstellation = focusNode
    ? constellations.find((c) => c.id === (groupOf.get(focusNode.id) ?? CORE_ID))
    : undefined;
  const focusColor = focusNode?.locked ? LOCKED_STAR_COLOR : (focusConstellation?.color ?? CORE_STAR_COLOR);
  const cardInteractive = !hoverId && selectedId !== null && focusId === selectedId;
  const starCount = graph.nodes.length;

  return (
    <div className="page-settings-backdrop galaxy-backdrop" data-motion={stage} onClick={onClose} role="presentation">
      <div
        ref={dialogRef}
        className="knowledge-graph-modal galaxy-modal"
        data-theme="dark"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Galáxia de notas"
      >
        <div className="knowledge-graph-canvas-wrap">
          <canvas
            data-opens="*graph"
            ref={canvasRef}
            className="knowledge-graph-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(e) => handlePointerEnd(e, false)}
            onPointerCancel={(e) => handlePointerEnd(e, true)}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse' && simRef.current.pointers.size === 0 && simRef.current.hoverId) {
                setHover(null);
              }
            }}
          />

          {focusNode && (
            <div
              ref={cardRef}
              className={`galaxy-card${cardInteractive ? ' is-interactive' : ''}`}
              style={{ '--star-rgb': focusColor.join(',') } as CSSProperties}
            >
              <div className="galaxy-card-title">
                <span className="galaxy-dot" aria-hidden="true" />
                <span>{focusNode.label}</span>
              </div>
              <div className="galaxy-card-meta">
                {focusConstellation?.name ?? 'Núcleo · sem pasta'} · {focusNode.degree}{' '}
                {focusNode.degree === 1 ? 'conexão' : 'conexões'}
                {focusNode.id === activeNoteId ? ' · nota atual' : ''}
              </div>
              {cardInteractive ? (
                <div className="galaxy-card-actions">
                  <button type="button" className="galaxy-card-btn is-primary" onClick={() => openStar(focusNode.id, false)}>
                    Abrir
                  </button>
                  {onOpenSideBySide && (
                    <button type="button" className="galaxy-card-btn" onClick={() => openStar(focusNode.id, true)}>
                      Abrir ao lado
                    </button>
                  )}
                </div>
              ) : (
                <div className="galaxy-card-hint">Clique para abrir · Shift+Clique abre ao lado</div>
              )}
            </div>
          )}

          {starCount === 0 && (
            <div className="knowledge-graph-empty">Nenhuma estrela visível com os filtros atuais.</div>
          )}
        </div>

        <div className="galaxy-head">
          <div className="galaxy-title">
            <SparklesIcon size={16} />
            <h2>Galáxia</h2>
            <span className="galaxy-stats">
              {trimmedQuery ? `${matches.length} de ${starCount}` : starCount} {starCount === 1 ? 'estrela' : 'estrelas'} ·{' '}
              {graph.edges.length} {graph.edges.length === 1 ? 'conexão' : 'conexões'}
            </span>
          </div>

          <div className="galaxy-controls">
            <div className="knowledge-graph-search">
              <SearchIcon size={14} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (matches.length === 0) return;
                  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    const cur = matches.findIndex((n) => n.id === selectedId);
                    const next =
                      cur < 0
                        ? e.key === 'ArrowDown'
                          ? 0
                          : matches.length - 1
                        : (cur + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
                    selectAndFly(matches[next].id);
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const target = matches.some((n) => n.id === selectedId) ? selectedId : matches[0].id;
                    if (target) openStar(target, e.shiftKey);
                  }
                }}
                placeholder="Buscar estrela (↑/↓/Enter)…"
                aria-label="Buscar nota na galáxia"
              />
            </div>

            <SegmentedControl<'all' | 'local'>
              options={[
                { value: 'all', label: 'Galáxia inteira' },
                { value: 'local', label: 'Vizinhança' },
              ]}
              value={scope}
              onChange={setScope}
              ariaLabel="Escopo da galáxia"
            />

            <button
              type="button"
              className={`spec-chip${includeOrphans ? ' is-active' : ''}`}
              onClick={() => setIncludeOrphans((v) => !v)}
              title="Mostrar notas sem conexões"
            >
              Órfãs
            </button>

            <button
              type="button"
              className="spec-ghost-btn"
              onClick={() => {
                setSoloGroup(null);
                fitCamera(null, true);
              }}
            >
              Centralizar
            </button>

            <button type="button" className="icon-btn galaxy-close" onClick={onClose} aria-label="Fechar galáxia">
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        {constellations.length > 0 && (
          <div className="galaxy-legend" role="group" aria-label="Constelações (pastas)">
            <div className="galaxy-legend-title">Constelações</div>
            {constellations.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`galaxy-legend-item${effectiveSolo === c.id ? ' is-active' : ''}${
                  effectiveSolo && effectiveSolo !== c.id ? ' is-muted' : ''
                }`}
                style={{ '--star-rgb': c.color.join(',') } as CSSProperties}
                onClick={() => toggleSolo(c.id)}
                aria-pressed={effectiveSolo === c.id}
                title={effectiveSolo === c.id ? 'Voltar à galáxia inteira' : `Destacar ${c.name}`}
              >
                <span className="galaxy-dot" aria-hidden="true" />
                <span className="galaxy-legend-name">{c.name}</span>
                <span className="galaxy-legend-count">{c.count}</span>
              </button>
            ))}
          </div>
        )}

        <div className="galaxy-hint" aria-hidden="true">
          <span className="galaxy-hint-fine">Arraste para navegar · Role para zoom · Clique abre · Shift+Clique abre ao lado</span>
          <span className="galaxy-hint-coarse">Toque seleciona · Toque de novo abre · Pinça para zoom</span>
        </div>

        {matches.length > 0 && (
          <nav className="galaxy-a11y-list" aria-label="Estrelas visíveis na galáxia">
            {matches.slice(0, 300).map((node) => (
              <button
                key={node.id}
                type="button"
                className={`knowledge-graph-node-chip${node.id === focusId ? ' is-highlighted' : ''}${
                  node.id === activeNoteId ? ' is-current' : ''
                }`}
                onFocus={() => selectAndFly(node.id)}
                onClick={(e) => openStar(node.id, e.shiftKey)}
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
