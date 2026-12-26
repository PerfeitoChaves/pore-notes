/**
 * Reads the slides of a PPTX: where each text and picture sits, and how it
 * looks, as far as a preview needs. A slide says little about itself; what it
 * leaves out comes from its layout, and what that leaves out from the master.
 */
import { strFromU8 } from 'fflate';
import {
  MAX_SLIDES_BYTES,
  findZipEntry,
  getAllDescendantsByLocalName as all,
  getDirectChildrenByLocalName as children,
  getFirstDescendantByLocalName as find,
  officePicture,
  parseRelationships,
  safeUnzipXml,
} from './officeParsers.ts';

export interface SlideRun {
  text: string;
  bold: boolean;
  italic: boolean;
  /** In points. */
  size: number;
  color: string | null;
}

export interface SlideParagraph {
  align: 'left' | 'center' | 'right' | 'justify';
  level: number;
  bullet: boolean;
  runs: SlideRun[];
}

/** Position and size are parts of the slide, from 0 to 1. */
export interface SlideBox {
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string | null;
  round: boolean;
  picture: Blob | null;
  anchor: 'start' | 'center' | 'end';
  paragraphs: SlideParagraph[];
  rows: string[][] | null;
}

export interface Slide {
  background: string | null;
  boxes: SlideBox[];
}

export interface SlideDeck {
  /** Width over height. */
  ratio: number;
  /** Width in points, which text sizes are measured against. */
  points: number;
  slides: Slide[];
}

const EMU_PER_POINT = 12_700;

type Entries = Record<string, Uint8Array>;
interface Part {
  root: Element;
  targets: Map<string, string>;
}

function openPart(entries: Entries, path: string | undefined): Part | null {
  const bytes = path ? findZipEntry(entries, path) : null;
  if (!path || !bytes) return null;
  const cut = path.lastIndexOf('/');
  return {
    root: new DOMParser().parseFromString(strFromU8(bytes), 'application/xml').documentElement,
    targets: parseRelationships(
      findZipEntry(entries, `${path.slice(0, cut)}/_rels/${path.slice(cut + 1)}.rels`),
      path.slice(0, cut),
    ),
  };
}

const targetLike = (part: Part | null, pattern: RegExp) =>
  part ? [...part.targets.values()].find((target) => pattern.test(target)) : undefined;

/** The colours a deck is drawn with, by the names its slides use. */
function themeColors(theme: Part | null): Map<string, string> {
  const colors = new Map<string, string>();
  const scheme = theme && find(theme.root, 'clrScheme');
  for (const el of scheme ? Array.from(scheme.children) : []) {
    const value = el.children[0];
    const hex = value?.getAttribute('lastClr') ?? value?.getAttribute('val');
    if (hex && /^[0-9a-f]{6}$/i.test(hex)) colors.set(el.localName, `#${hex}`);
  }
  for (const [name, same] of [['tx1', 'dk1'], ['bg1', 'lt1'], ['tx2', 'dk2'], ['bg2', 'lt2']]) {
    const color = colors.get(same);
    if (color) colors.set(name, color);
  }
  return colors;
}

/** The colour of a fill, or null when it has none this preview draws. */
function colorOf(holder: Element | undefined, theme: Map<string, string>): string | null {
  const fill = holder && children(holder, 'solidFill')[0];
  const value = fill?.children[0];
  if (!value) return null;
  const hex = value.localName === 'srgbClr' ? `#${value.getAttribute('val')}` : theme.get(value.getAttribute('val') ?? '');
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const part = (name: string) => {
    const el = children(value, name)[0];
    return el ? Number(el.getAttribute('val')) / 100_000 : null;
  };
  // "Lighter 80%" is written as keeping 20% of the light and adding 80%.
  const keep = part('lumMod') ?? 1;
  const add = part('lumOff') ?? 0;
  const alpha = part('alpha') ?? 1;
  // Tint mixes with white and shade with black, both in light rather than in screen values.
  const tint = part('tint') ?? 1;
  const shade = part('shade') ?? 1;
  const channel = (at: number) => {
    const plain = (parseInt(hex.slice(at, at + 2), 16) / 255) ** 2.2;
    const mixed = (plain * shade * tint + 1 - tint) ** (1 / 2.2);
    return Math.round(255 * Math.min(1, mixed * keep + add));
  };
  return `rgb(${channel(1)} ${channel(3)} ${channel(5)} / ${alpha})`;
}

/** What a placeholder is for ("title", "body"…), to find it again in the layout. */
function placeholderOf(shape: Element): { type: string; idx: string } | null {
  const ph = find(shape, 'ph');
  return ph && { type: ph.getAttribute('type') ?? 'body', idx: ph.getAttribute('idx') ?? '' };
}

function samePlaceholder(part: Part | null, wanted: { type: string; idx: string }): Element | null {
  if (!part) return null;
  const kind = (type: string) => (type === 'ctrTitle' ? 'title' : type === 'subTitle' || type === 'obj' ? 'body' : type);
  const shapes = all(part.root, 'sp').map((sp) => ({ sp, ph: placeholderOf(sp) }));
  return (
    shapes.find(({ ph }) => ph && wanted.idx && ph.idx === wanted.idx)?.sp ??
    shapes.find(({ ph }) => ph && kind(ph.type) === kind(wanted.type))?.sp ??
    null
  );
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectOf(shape: Element): Rect | null {
  const xfrm = find(shape, 'xfrm');
  const off = xfrm && children(xfrm, 'off')[0];
  const ext = xfrm && children(xfrm, 'ext')[0];
  if (!off || !ext) return null;
  const n = (el: Element, name: string) => Number(el.getAttribute(name)) || 0;
  return { x: n(off, 'x'), y: n(off, 'y'), width: n(ext, 'cx'), height: n(ext, 'cy') };
}

/** Size, weight and colour text has before its own say, for one level of a list. */
function defaultsFrom(holders: (Element | null | undefined)[], level: number, theme: Map<string, string>) {
  const found: { size?: number; bold?: boolean; color?: string; align?: string; bullet?: boolean } = {};
  for (const holder of holders) {
    const pPr = holder && find(holder, `lvl${level + 1}pPr`);
    if (!pPr) continue;
    const rPr = children(pPr, 'defRPr')[0];
    const size = Number(rPr?.getAttribute('sz'));
    if (!found.size && size) found.size = size / 100;
    if (found.bold === undefined && rPr?.hasAttribute('b')) found.bold = rPr.getAttribute('b') === '1';
    found.color ??= colorOf(rPr, theme) ?? undefined;
    found.align ??= pPr.getAttribute('algn') ?? undefined;
    if (found.bullet === undefined) {
      if (children(pPr, 'buNone')[0]) found.bullet = false;
      else if (children(pPr, 'buChar')[0] || children(pPr, 'buAutoNum')[0]) found.bullet = true;
    }
  }
  return found;
}

const ALIGN = { ctr: 'center', r: 'right', just: 'justify' } as const;

function readText(body: Element, holders: (Element | null | undefined)[], theme: Map<string, string>): SlideParagraph[] {
  // Text that did not fit its box was shrunk by the program that made it.
  const shrink = Number(find(body, 'normAutofit')?.getAttribute('fontScale') ?? 100_000) / 100_000;
  return children(body, 'p').map((p) => {
    const pPr = children(p, 'pPr')[0];
    const level = Number(pPr?.getAttribute('lvl') ?? 0) || 0;
    const base = defaultsFrom([find(body, 'lstStyle'), ...holders], level, theme);
    const runs: SlideRun[] = [];
    for (const el of Array.from(p.children)) {
      if (el.localName === 'br') runs.push({ text: '\n', bold: false, italic: false, size: 1, color: null });
      if (el.localName !== 'r' && el.localName !== 'fld') continue;
      const rPr = children(el, 'rPr')[0];
      const text = children(el, 't')[0]?.textContent ?? '';
      if (!text) continue;
      runs.push({
        text,
        bold: rPr?.hasAttribute('b') ? rPr.getAttribute('b') === '1' : (base.bold ?? false),
        italic: rPr?.getAttribute('i') === '1',
        size: (Number(rPr?.getAttribute('sz')) / 100 || base.size || 18) * shrink,
        color: colorOf(rPr, theme) ?? base.color ?? null,
      });
    }
    const align = pPr?.getAttribute('algn') ?? base.align ?? 'l';
    const own = pPr && (children(pPr, 'buNone')[0] ? false : children(pPr, 'buChar')[0] || children(pPr, 'buAutoNum')[0] ? true : null);
    return {
      align: ALIGN[align as keyof typeof ALIGN] ?? 'left',
      level,
      bullet: (own ?? base.bullet ?? false) && runs.length > 0,
      runs,
    };
  });
}

function backgroundOf(parts: (Part | null)[], theme: Map<string, string>): string | null {
  for (const part of parts) {
    const bg = part && find(part.root, 'bg');
    if (!bg) continue;
    const own = colorOf(children(bg, 'bgPr')[0], theme);
    if (own) return own;
    const named = children(bg, 'bgRef')[0]?.children[0]?.getAttribute('val');
    if (named && theme.get(named)) return theme.get(named)!;
  }
  return null;
}

function readSlide(file: Blob, entries: Entries, path: string, width: number, height: number): Slide {
  const slide = openPart(entries, path);
  if (!slide) return { background: null, boxes: [] };
  const layout = openPart(entries, targetLike(slide, /slideLayouts\//i));
  const master = openPart(entries, targetLike(layout, /slideMasters\//i));
  const theme = themeColors(openPart(entries, targetLike(master, /theme\//i)));
  const boxes: SlideBox[] = [];

  const add = (el: Element, part: Part, decoration: boolean) => {
    const wanted = placeholderOf(el);
    // On a layout, a placeholder is only the hint "click to add a title".
    if (decoration && wanted) return;
    if (wanted && /^(dt|ftr|sldNum)$/.test(wanted.type) && !rectOf(el)) return;
    const fromLayout = wanted && samePlaceholder(layout, wanted);
    const fromMaster = wanted && samePlaceholder(master, wanted);
    const rect = rectOf(el) ?? (fromLayout && rectOf(fromLayout)) ?? (fromMaster && rectOf(fromMaster));
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    const spPr = children(el, 'spPr')[0];
    const body = children(el, 'txBody')[0];
    const blip = find(el, 'blip');
    const table = el.localName === 'graphicFrame' ? find(el, 'tbl') : null;
    const styles = master && find(master.root, 'txStyles');
    const style =
      styles &&
      find(styles, wanted ? (/title/i.test(wanted.type) ? 'titleStyle' : 'bodyStyle') : 'otherStyle');
    const paragraphs = body ? readText(body, [fromLayout, fromMaster, style], theme) : [];
    const anchor = [el, fromLayout, fromMaster]
      .map((source) => source && find(source, 'bodyPr')?.getAttribute('anchor'))
      .find(Boolean);
    const geometry = spPr && children(spPr, 'prstGeom')[0]?.getAttribute('prst');
    const box: SlideBox = {
      x: rect.x / width,
      y: rect.y / height,
      width: rect.width / width,
      height: rect.height / height,
      fill: colorOf(spPr, theme),
      round: geometry === 'ellipse',
      picture: officePicture(file, entries, part.targets.get(blip?.getAttribute('r:embed') ?? '')),
      anchor: anchor === 'ctr' ? 'center' : anchor === 'b' ? 'end' : 'start',
      paragraphs: paragraphs.some((p) => p.runs.length > 0) ? paragraphs : [],
      rows: table
        ? children(table, 'tr').map((tr) =>
            children(tr, 'tc').map((tc) => all(tc, 't').map((t) => t.textContent ?? '').join('')),
          )
        : null,
    };
    if (box.fill || box.picture || box.paragraphs.length > 0 || box.rows) boxes.push(box);
  };

  const addAll = (part: Part | null, decoration: boolean) => {
    const tree = part && find(part.root, 'spTree');
    if (!part || !tree) return;
    // Groups keep their members' own coordinates in all but rare cases.
    const walk = (parent: Element) => {
      for (const el of Array.from(parent.children)) {
        if (el.localName === 'grpSp') walk(el);
        else if (/^(sp|pic|graphicFrame)$/.test(el.localName)) add(el, part, decoration);
      }
    };
    walk(tree);
  };
  if (slide.root.getAttribute('showMasterSp') !== '0') {
    addAll(master, true);
    addAll(layout, true);
  }
  addAll(slide, false);
  return { background: backgroundOf([slide, layout, master], theme), boxes };
}

/** Reads a deck, or only its first slides. */
export async function parseSlides(blob: Blob, limit = Infinity): Promise<SlideDeck> {
  const entries = safeUnzipXml(
    new Uint8Array(await blob.arrayBuffer()),
    (path) =>
      /^ppt\/(presentation\.xml|_rels\/|slides\/|slidelayouts\/|slidemasters\/|theme\/)/.test(path) ||
      /^ppt\/media\/.+\.(png|jpe?g|gif|webp|bmp)$/.test(path),
    MAX_SLIDES_BYTES,
  );
  const deck = openPart(entries, 'ppt/presentation.xml');
  if (!deck) throw new Error('Esta apresentação está incompleta ou danificada.');
  const size = find(deck.root, 'sldSz');
  const width = Number(size?.getAttribute('cx')) || 12_192_000;
  const height = Number(size?.getAttribute('cy')) || 6_858_000;
  const paths = all(deck.root, 'sldId')
    .map((el) => deck.targets.get(el.getAttribute('r:id') ?? ''))
    .filter((path): path is string => Boolean(path));
  return {
    ratio: width / height,
    points: width / EMU_PER_POINT,
    slides: paths.slice(0, limit).map((path) => readSlide(blob, entries, path, width, height)),
  };
}
