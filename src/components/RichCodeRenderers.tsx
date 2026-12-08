import { Fragment, useId, useMemo, type ReactNode } from 'react';

export function isDiagramLanguage(lang: string): boolean {
  const clean = (lang || '').trim().toLowerCase();
  return clean === 'mermaid' || clean === 'diagrama' || clean === 'flowchart';
}

export function isMathLanguage(lang: string): boolean {
  const clean = (lang || '').trim().toLowerCase();
  return clean === 'math' || clean === 'latex' || clean === 'formula' || clean === 'tex';
}

/* ─────────────────────────── Typographic LaTeX Math Renderer ─────────────────────────── */

const LATEX_SYMBOLS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  pm: '±',
  mp: '∓',
  times: '×',
  div: '÷',
  cdot: '·',
  ast: '∗',
  star: '⋆',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  neq: '≠',
  ne: '≠',
  approx: '≈',
  equiv: '≡',
  sim: '∼',
  propto: '∝',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  forall: '∀',
  exists: '∃',
  nexists: '∄',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  supset: '⊃',
  supseteq: '⊇',
  cup: '∪',
  cap: '∩',
  emptyset: '∅',
  varnothing: '∅',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  Leftrightarrow: '⇔',
  iff: '⇔',
  implies: '⇒',
  mapsto: '↦',
  therefore: '∴',
  because: '∵',
  dots: '…',
  cdots: '⋯',
  ldots: '…',
  degree: '°',
  angle: '∠',
  perp: '⊥',
  parallel: '∥',
  quad: '\u2003',
  qquad: '\u2003\u2003',
};

const BIG_OPS: Record<string, string> = {
  sum: '∑',
  prod: '∏',
  int: '∫',
  oint: '∮',
  bigcup: '⋃',
  bigcap: '⋂',
  lim: 'lim',
};

type MathNode =
  | { kind: 'text'; value: string; italic?: boolean; bold?: boolean }
  | { kind: 'group'; children: MathNode[] }
  | { kind: 'frac'; num: MathNode; den: MathNode }
  | { kind: 'sqrt'; deg?: MathNode; rad: MathNode }
  | { kind: 'scripts'; base: MathNode; sub?: MathNode; sup?: MathNode; underOver?: boolean }
  | { kind: 'accent'; accent: 'bar' | 'vec' | 'hat'; body: MathNode }
  | { kind: 'matrix'; bracket: 'b' | 'p' | 'none'; rows: MathNode[][][] };

function readBalanced(src: string, pos: number, openCh = '{', closeCh = '}'): [string, number] {
  if (src[pos] !== openCh) return ['', pos];
  let depth = 1;
  let i = pos + 1;
  let out = '';
  while (i < src.length && depth > 0) {
    if (src[i] === '\\' && i + 1 < src.length) {
      out += src[i] + src[i + 1];
      i += 2;
      continue;
    }
    if (src[i] === openCh) depth += 1;
    else if (src[i] === closeCh) depth -= 1;
    if (depth > 0) out += src[i];
    i += 1;
  }
  return [out, i];
}

function skipWs(src: string, pos: number): number {
  let i = pos;
  while (i < src.length && /\s/.test(src[i])) i += 1;
  return i;
}

function parseMathAtom(src: string, startPos: number): [MathNode | null, number] {
  const i = skipWs(src, startPos);
  if (i >= src.length) return [null, i];

  const ch = src[i];
  if (ch === '{') {
    const [inner, nextPos] = readBalanced(src, i, '{', '}');
    return [{ kind: 'group', children: parseMathSequence(inner) }, nextPos];
  }

  if (ch === '\\') {
    const nextCh = src[i + 1] ?? '';
    if (nextCh === '{' || nextCh === '}' || nextCh === '$' || nextCh === '%' || nextCh === '_') {
      return [{ kind: 'text', value: nextCh }, i + 2];
    }
    if (nextCh === ',' || nextCh === ';' || nextCh === ' ') {
      return [{ kind: 'text', value: '\u2009' }, i + 2];
    }
    let j = i + 1;
    while (j < src.length && /[A-Za-z]/.test(src[j])) j += 1;
    const cmd = src.slice(i + 1, j);

    if (cmd === 'left' || cmd === 'right') {
      const k = skipWs(src, j);
      const delim = src[k] === '.' ? '' : src[k] ?? '';
      return [{ kind: 'text', value: delim }, Math.min(src.length, k + 1)];
    }

    if (cmd === 'begin') {
      const k = skipWs(src, j);
      const [envName, afterEnv] = readBalanced(src, k, '{', '}');
      const endMarker = `\\end{${envName}}`;
      const endIdx = src.indexOf(endMarker, afterEnv);
      if (endIdx !== -1) {
        const rawBody = src.slice(afterEnv, endIdx);
        const rows = rawBody
          .split(/\\\\/)
          .map((r) => r.trim())
          .filter(Boolean)
          .map((r) => r.split('&').map((cell) => parseMathSequence(cell.trim())));
        const bracket = envName.startsWith('b')
          ? 'b'
          : envName.startsWith('p')
            ? 'p'
            : 'none';
        return [{ kind: 'matrix', bracket, rows }, endIdx + endMarker.length];
      }
    }

    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
      const p1 = skipWs(src, j);
      const [numNode, p2] = parseMathAtom(src, p1);
      const [denNode, p3] = parseMathAtom(src, p2);
      return [
        {
          kind: 'frac',
          num: numNode ?? { kind: 'text', value: '' },
          den: denNode ?? { kind: 'text', value: '' },
        },
        p3,
      ];
    }

    if (cmd === 'sqrt') {
      let p1 = skipWs(src, j);
      let deg: MathNode | undefined;
      if (src[p1] === '[') {
        const [degRaw, afterDeg] = readBalanced(src, p1, '[', ']');
        deg = { kind: 'group', children: parseMathSequence(degRaw) };
        p1 = skipWs(src, afterDeg);
      }
      const [radNode, p2] = parseMathAtom(src, p1);
      return [{ kind: 'sqrt', deg, rad: radNode ?? { kind: 'text', value: '' } }, p2];
    }

    if (cmd === 'text' || cmd === 'mathrm' || cmd === 'operatorname') {
      const p1 = skipWs(src, j);
      const [txt, p2] = readBalanced(src, p1, '{', '}');
      return [{ kind: 'text', value: txt }, p2];
    }

    if (cmd === 'mathbf' || cmd === 'boldsymbol') {
      const p1 = skipWs(src, j);
      const [txt, p2] = readBalanced(src, p1, '{', '}');
      return [{ kind: 'text', value: txt, bold: true }, p2];
    }

    if (cmd === 'overline' || cmd === 'bar' || cmd === 'vec' || cmd === 'hat') {
      const [body, p2] = parseMathAtom(src, j);
      const accent = cmd === 'vec' ? 'vec' : cmd === 'hat' ? 'hat' : 'bar';
      return [{ kind: 'accent', accent, body: body ?? { kind: 'text', value: '' } }, p2];
    }

    if (cmd in BIG_OPS) {
      return [{ kind: 'text', value: BIG_OPS[cmd] }, j];
    }

    if (cmd in LATEX_SYMBOLS) {
      return [{ kind: 'text', value: LATEX_SYMBOLS[cmd] }, j];
    }

    return [{ kind: 'text', value: cmd || '\\' }, j];
  }

  if (/[A-Za-z]/.test(ch)) {
    return [{ kind: 'text', value: ch, italic: true }, i + 1];
  }

  if (ch === '-' || ch === '+' || ch === '=') {
    return [{ kind: 'text', value: ` ${ch === '-' ? '−' : ch} ` }, i + 1];
  }

  return [{ kind: 'text', value: ch }, i + 1];
}

function parseMathSequence(src: string): MathNode[] {
  const out: MathNode[] = [];
  let pos = 0;
  while (pos < src.length) {
    pos = skipWs(src, pos);
    if (pos >= src.length) break;
    if (src[pos] === '^' || src[pos] === '_') {
      const op = src[pos];
      const [arg, after] = parseMathAtom(src, pos + 1);
      out.push({
        kind: 'scripts',
        base: { kind: 'text', value: '' },
        ...(op === '^' ? { sup: arg ?? undefined } : { sub: arg ?? undefined }),
      });
      pos = after;
      continue;
    }

    const [base, nextPos] = parseMathAtom(src, pos);
    if (!base) break;
    pos = nextPos;

    let sub: MathNode | undefined;
    let sup: MathNode | undefined;
    let scan = skipWs(src, pos);
    while (scan < src.length && (src[scan] === '_' || src[scan] === '^')) {
      const op = src[scan];
      const [scriptNode, afterScript] = parseMathAtom(src, scan + 1);
      if (op === '_' && !sub) sub = scriptNode ?? undefined;
      else if (op === '^' && !sup) sup = scriptNode ?? undefined;
      pos = afterScript;
      scan = skipWs(src, pos);
    }

    if (sub || sup) {
      const isBigOp =
        base.kind === 'text' && Object.values(BIG_OPS).includes(base.value);
      out.push({ kind: 'scripts', base, sub, sup, underOver: isBigOp });
    } else {
      out.push(base);
    }
  }
  return out;
}

function renderMathNode(node: MathNode, key: string | number): ReactNode {
  switch (node.kind) {
    case 'text':
      return (
        <span
          key={key}
          className={`pore-math-tok${node.italic ? ' is-var' : ''}${node.bold ? ' is-bold' : ''}`}
        >
          {node.value}
        </span>
      );
    case 'group':
      return (
        <span key={key} className="pore-math-group">
          {node.children.map((c, idx) => renderMathNode(c, idx))}
        </span>
      );
    case 'frac':
      return (
        <span key={key} className="pore-math-frac">
          <span className="pore-math-frac-num">{renderMathNode(node.num, 'n')}</span>
          <span className="pore-math-frac-den">{renderMathNode(node.den, 'd')}</span>
        </span>
      );
    case 'sqrt':
      return (
        <span key={key} className="pore-math-sqrt">
          {node.deg && <sup className="pore-math-sqrt-deg">{renderMathNode(node.deg, 'deg')}</sup>}
          <span className="pore-math-sqrt-sign" aria-hidden="true">
            √
          </span>
          <span className="pore-math-sqrt-rad">{renderMathNode(node.rad, 'rad')}</span>
        </span>
      );
    case 'accent':
      return (
        <span key={key} className={`pore-math-accent pore-math-accent--${node.accent}`}>
          {node.accent === 'vec' && <span className="pore-math-mark">→</span>}
          {node.accent === 'hat' && <span className="pore-math-mark">^</span>}
          <span className="pore-math-accent-body">{renderMathNode(node.body, 'b')}</span>
        </span>
      );
    case 'matrix':
      return (
        <span key={key} className={`pore-math-matrix pore-math-matrix--${node.bracket}`}>
          <span className="pore-math-matrix-grid">
            {node.rows.map((row, rIdx) => (
              <span key={rIdx} className="pore-math-matrix-row">
                {row.map((cell, cIdx) => (
                  <span key={cIdx} className="pore-math-matrix-cell">
                    {cell.map((n, nIdx) => renderMathNode(n, nIdx))}
                  </span>
                ))}
              </span>
            ))}
          </span>
        </span>
      );
    case 'scripts':
      if (node.underOver) {
        return (
          <span key={key} className="pore-math-bigop">
            {node.sup && <span className="pore-math-over">{renderMathNode(node.sup, 'o')}</span>}
            <span className="pore-math-op">{renderMathNode(node.base, 'b')}</span>
            {node.sub && <span className="pore-math-under">{renderMathNode(node.sub, 'u')}</span>}
          </span>
        );
      }
      return (
        <span key={key} className="pore-math-scripts">
          {renderMathNode(node.base, 'b')}
          <span className="pore-math-subsup">
            {node.sup && <sup className="pore-math-sup">{renderMathNode(node.sup, 'sup')}</sup>}
            {node.sub && <sub className="pore-math-sub">{renderMathNode(node.sub, 'sub')}</sub>}
          </span>
        </span>
      );
  }
}

export function MathFormulaRenderer({
  tex,
  displayMode = false,
}: {
  tex: string;
  displayMode?: boolean;
}) {
  const lines = useMemo(() => {
    const cleaned = tex.trim().replace(/^\$\$|\$\$$/g, '').trim();
    const parts = displayMode ? cleaned.split(/\\\\|\r?\n/) : [cleaned];
    return parts
      .map((line) => line.replace(/&=/g, '=').trim())
      .filter(Boolean)
      .map((line) => parseMathSequence(line));
  }, [tex, displayMode]);

  if (lines.length === 0) {
    return <span className="pore-math-empty">Fórmula vazia</span>;
  }

  if (!displayMode) {
    return (
      <span className="pore-math pore-math--inline" title={tex}>
        {lines[0].map((n, idx) => renderMathNode(n, idx))}
      </span>
    );
  }

  return (
    <div className="pore-math pore-math--block" role="math" aria-label={tex}>
      {lines.map((nodes, lIdx) => (
        <div key={lIdx} className="pore-math-line">
          {nodes.map((n, idx) => renderMathNode(n, idx))}
        </div>
      ))}
    </div>
  );
}

/* ─────────────────────────── Offline SVG Flowchart & Sequence Diagram Renderer ─────────────────────────── */

type NodeShape = 'rect' | 'round' | 'pill' | 'diamond' | 'circle';

interface FlowNode {
  id: string;
  label: string;
  shape: NodeShape;
}

interface FlowEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
}

interface SequenceMessage {
  from: string;
  to: string;
  text: string;
  dashed: boolean;
}

function parseNodeToken(raw: string): FlowNode | null {
  const s = raw.trim();
  if (!s) return null;

  let m = s.match(/^([A-Za-z0-9_-]+)\(\((.+)\)\)$/);
  if (m) return { id: m[1], label: m[2].replace(/^"|"$/g, '').trim(), shape: 'circle' };

  m = s.match(/^([A-Za-z0-9_-]+)\(\[(.+)\]\)$/);
  if (m) return { id: m[1], label: m[2].replace(/^"|"$/g, '').trim(), shape: 'pill' };

  m = s.match(/^([A-Za-z0-9_-]+)\{(.+)\}$/);
  if (m) return { id: m[1], label: m[2].replace(/^"|"$/g, '').trim(), shape: 'diamond' };

  m = s.match(/^([A-Za-z0-9_-]+)\((.+)\)$/);
  if (m) return { id: m[1], label: m[2].replace(/^"|"$/g, '').trim(), shape: 'round' };

  m = s.match(/^([A-Za-z0-9_-]+)\[(.+)\]$/);
  if (m) return { id: m[1], label: m[2].replace(/^"|"$/g, '').trim(), shape: 'rect' };

  m = s.match(/^([A-Za-z0-9_-]+)$/);
  if (m) return { id: m[1], label: m[1], shape: 'round' };

  return null;
}

export function DiagramBlockRenderer({ code }: { code: string }) {
  const uid = useId().replace(/:/g, '');
  const arrowId = `diag-arr-${uid}`;

  const parsed = useMemo(() => {
    const rawLines = code
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('%%'));

    if (rawLines.length === 0) return { kind: 'empty' as const };

    const first = rawLines[0];
    if (/^sequenceDiagram\b/i.test(first)) {
      const actors: string[] = [];
      const actorLabels = new Map<string, string>();
      const messages: SequenceMessage[] = [];
      const ensureActor = (id: string, alias?: string) => {
        if (!actorLabels.has(id)) {
          actors.push(id);
          actorLabels.set(id, alias || id);
        } else if (alias) {
          actorLabels.set(id, alias);
        }
      };

      for (const line of rawLines.slice(1)) {
        const partMatch = line.match(/^(?:participant|actor)\s+([^\s]+)(?:\s+as\s+(.+))?$/i);
        if (partMatch) {
          ensureActor(partMatch[1], partMatch[2]?.replace(/^"|"$/g, '').trim());
          continue;
        }
        const msgMatch = line.match(/^([^-:\s]+)\s*(--?>?>?|->>|-->>|->|-->)\s*([^-:\s]+)\s*:\s*(.+)$/);
        if (msgMatch) {
          ensureActor(msgMatch[1]);
          ensureActor(msgMatch[3]);
          messages.push({
            from: msgMatch[1],
            to: msgMatch[3],
            dashed: msgMatch[2].startsWith('--'),
            text: msgMatch[4].trim(),
          });
        }
      }
      return { kind: 'sequence' as const, actors, actorLabels, messages };
    }

    let direction: 'TD' | 'LR' = 'TD';
    let bodyLines = rawLines;
    const dirMatch = first.match(/^(?:flowchart|graph)\s+(TD|TB|LR|RL)\b/i);
    if (dirMatch) {
      const d = dirMatch[1].toUpperCase();
      direction = d === 'LR' || d === 'RL' ? 'LR' : 'TD';
      bodyLines = rawLines.slice(1);
    }

    const nodes = new Map<string, FlowNode>();
    const edges: FlowEdge[] = [];

    const upsertNode = (n: FlowNode) => {
      const prev = nodes.get(n.id);
      if (!prev || (prev.label === prev.id && n.label !== n.id)) {
        nodes.set(n.id, n);
      }
    };

    for (const rawLine of bodyLines) {
      if (/^(?:subgraph|end|style|classDef|class)\b/i.test(rawLine)) continue;
      const edgeMatch = rawLine.match(
        /^(.+?)\s*(-\.->|==>|-->|---)(?:\|([^|]+)\|)?\s*(.+)$/,
      );
      if (edgeMatch) {
        const left = parseNodeToken(edgeMatch[1]);
        const right = parseNodeToken(edgeMatch[4]);
        if (left && right) {
          upsertNode(left);
          upsertNode(right);
          edges.push({
            from: left.id,
            to: right.id,
            label: edgeMatch[3]?.trim(),
            dashed: edgeMatch[2] === '-.->',
          });
          continue;
        }
      }
      const standalone = parseNodeToken(rawLine);
      if (standalone) upsertNode(standalone);
    }

    return {
      kind: 'flow' as const,
      direction,
      nodes: Array.from(nodes.values()),
      edges,
    };
  }, [code]);

  if (parsed.kind === 'empty') {
    return <div className="pore-diagram-empty">Diagrama vazio</div>;
  }

  if (parsed.kind === 'sequence') {
    const colW = 168;
    const padX = 86;
    const width = Math.max(360, padX * 2 + Math.max(0, parsed.actors.length - 1) * colW);
    const rowH = 54;
    const topY = 58;
    const bottomY = topY + Math.max(1, parsed.messages.length) * rowH + 34;
    const height = bottomY + 42;
    const actorX = new Map(parsed.actors.map((a, idx) => [a, padX + idx * colW]));

    return (
      <div className="pore-diagram-wrap">
        <svg viewBox={`0 0 ${width} ${height}`} className="pore-diagram-svg">
          <defs>
            <marker
              id={arrowId}
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--icon-accent)" />
            </marker>
          </defs>

          {parsed.actors.map((a) => {
            const cx = actorX.get(a) ?? padX;
            const label = parsed.actorLabels.get(a) ?? a;
            return (
              <Fragment key={a}>
                <line
                  x1={cx}
                  y1={topY}
                  x2={cx}
                  y2={bottomY}
                  stroke="var(--border-strong)"
                  strokeDasharray="4 4"
                  strokeWidth="1.4"
                />
                <rect
                  x={cx - 58}
                  y={16}
                  width="116"
                  height="34"
                  rx="11"
                  fill="var(--bg-canvas)"
                  stroke="var(--icon-accent)"
                  strokeWidth="1.8"
                />
                <text
                  x={cx}
                  y={37}
                  textAnchor="middle"
                  fill="var(--ink-primary)"
                  fontSize="12"
                  fontWeight="600"
                >
                  {label}
                </text>
              </Fragment>
            );
          })}

          {parsed.messages.map((m, idx) => {
            const x1 = actorX.get(m.from) ?? padX;
            const x2 = actorX.get(m.to) ?? padX;
            const y = topY + 34 + idx * rowH;
            const midX = (x1 + x2) / 2;
            return (
              <g key={idx}>
                <line
                  x1={x1}
                  y1={y}
                  x2={x2}
                  y2={y}
                  stroke="var(--icon-accent)"
                  strokeWidth="1.9"
                  strokeDasharray={m.dashed ? '5 4' : undefined}
                  markerEnd={`url(#${arrowId})`}
                />
                <text
                  x={midX}
                  y={y - 8}
                  textAnchor="middle"
                  fill="var(--ink-secondary)"
                  fontSize="11.5"
                >
                  {m.text}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  if (parsed.nodes.length === 0) {
    return <div className="pore-diagram-empty">Adicione nós como A[Início] --&gt; B[Fim]</div>;
  }

  // Layered graph layout
  const rank = new Map<string, number>();
  for (const n of parsed.nodes) rank.set(n.id, 0);
  for (let pass = 0; pass < parsed.nodes.length; pass += 1) {
    for (const e of parsed.edges) {
      if (e.from === e.to) continue;
      const rFrom = rank.get(e.from) ?? 0;
      const rTo = rank.get(e.to) ?? 0;
      if (rTo < rFrom + 1) rank.set(e.to, Math.min(parsed.nodes.length, rFrom + 1));
    }
  }

  const layers = new Map<number, FlowNode[]>();
  for (const n of parsed.nodes) {
    const r = rank.get(n.id) ?? 0;
    const list = layers.get(r) ?? [];
    list.push(n);
    layers.set(r, list);
  }

  const sortedRanks = Array.from(layers.keys()).sort((a, b) => a - b);
  const maxPerLayer = Math.max(1, ...Array.from(layers.values()).map((l) => l.length));

  const nodeW = 148;
  const nodeH = 44;
  const gapMain = parsed.direction === 'LR' ? 214 : 96;
  const gapCross = parsed.direction === 'LR' ? 76 : 182;

  const totalMain = (sortedRanks.length - 1) * gapMain;
  const totalCross = (maxPerLayer - 1) * gapCross;

  const svgW = (parsed.direction === 'LR' ? totalMain + nodeW : totalCross + nodeW) + 64;
  const svgH = (parsed.direction === 'LR' ? totalCross + nodeH : totalMain + nodeH) + 64;

  const coords = new Map<string, { cx: number; cy: number; node: FlowNode }>();
  sortedRanks.forEach((r, layerIdx) => {
    const group = layers.get(r) ?? [];
    const span = (group.length - 1) * gapCross;
    group.forEach((node, idx) => {
      const mainPos = 32 + (parsed.direction === 'LR' ? nodeW / 2 : nodeH / 2) + layerIdx * gapMain;
      const crossCenter = (parsed.direction === 'LR' ? svgH : svgW) / 2;
      const crossPos = crossCenter - span / 2 + idx * gapCross;
      const cx = parsed.direction === 'LR' ? mainPos : crossPos;
      const cy = parsed.direction === 'LR' ? crossPos : mainPos;
      coords.set(node.id, { cx, cy, node });
    });
  });

  return (
    <div className="pore-diagram-wrap">
      <svg viewBox={`0 0 ${svgW} ${svgH}`} className="pore-diagram-svg">
        <defs>
          <marker
            id={arrowId}
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="6.5"
            markerHeight="6.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--icon-accent)" />
          </marker>
        </defs>

        {parsed.edges.map((edge, idx) => {
          const a = coords.get(edge.from);
          const b = coords.get(edge.to);
          if (!a || !b) return null;
          let x1 = a.cx;
          let y1 = a.cy;
          let x2 = b.cx;
          let y2 = b.cy;
          let dPath = '';

          if (parsed.direction === 'LR') {
            x1 = a.cx + nodeW / 2;
            x2 = b.cx - nodeW / 2 - 3;
            const midX = (x1 + x2) / 2;
            dPath = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
          } else {
            y1 = a.cy + nodeH / 2;
            y2 = b.cy - nodeH / 2 - 3;
            const midY = (y1 + y2) / 2;
            dPath = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
          }

          const lx = (x1 + x2) / 2;
          const ly = (y1 + y2) / 2;

          return (
            <g key={idx}>
              <path
                d={dPath}
                fill="none"
                stroke="var(--icon-accent)"
                strokeOpacity="0.82"
                strokeWidth="2"
                strokeDasharray={edge.dashed ? '5 4' : undefined}
                markerEnd={`url(#${arrowId})`}
              />
              {edge.label && (
                <g>
                  <rect
                    x={lx - Math.max(22, edge.label.length * 3.8)}
                    y={ly - 10}
                    width={Math.max(44, edge.label.length * 7.6)}
                    height="20"
                    rx="10"
                    fill="var(--bg-canvas)"
                    stroke="var(--border-strong)"
                    strokeWidth="1"
                  />
                  <text
                    x={lx}
                    y={ly + 4}
                    textAnchor="middle"
                    fill="var(--ink-secondary)"
                    fontSize="10.5"
                    fontWeight="600"
                  >
                    {edge.label}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {Array.from(coords.values()).map(({ cx, cy, node }) => {
          const label = node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label;
          return (
            <g key={node.id}>
              {node.shape === 'circle' ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={26}
                  fill="var(--bg-canvas)"
                  stroke="var(--icon-accent)"
                  strokeWidth="2"
                />
              ) : node.shape === 'diamond' ? (
                <polygon
                  points={`${cx},${cy - 26} ${cx + 76},${cy} ${cx},${cy + 26} ${cx - 76},${cy}`}
                  fill="var(--icon-accent-soft)"
                  stroke="var(--icon-accent)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              ) : (
                <rect
                  x={cx - nodeW / 2}
                  y={cy - nodeH / 2}
                  width={nodeW}
                  height={nodeH}
                  rx={node.shape === 'pill' ? 22 : node.shape === 'round' ? 14 : 8}
                  fill="var(--bg-canvas)"
                  stroke="var(--icon-accent)"
                  strokeWidth="1.9"
                />
              )}
              <text
                x={cx}
                y={cy + 4}
                textAnchor="middle"
                fill="var(--ink-primary)"
                fontSize="12"
                fontWeight="600"
              >
                {label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
