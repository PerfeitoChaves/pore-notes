/**
 * An e-mail written in HTML, made safe to be shown in a frame of its own. Whoever wrote it is a stranger:
 * it runs nothing and sends nothing. Its pictures are all it may fetch, and not even those for who does
 * not want it: that is how a sender finds out that it was opened. What nobody would see never comes, and
 * neither does anything from inside of the person's own network.
 */

/** What runs, plays, asks or brings something else in. */
const GONE =
  'script, noscript, template, iframe, frame, frameset, object, embed, applet, base, meta, link, title, svg, math, audio, video, source, track, dialog, input, select, textarea';

/** How the names of the sites end where a picture may be sent to from the one it was asked of. */
const COMMON = ['com', 'net', 'org', 'io', 'br'];
/** Endings that only mean something inside of a house or a company. */
const INDOORS = /^(?:local|localhost|localdomain|lan|home|box|internal|intranet|corp|private|domain|workgroup|arpa|test|invalid)$/;

/** How the name of this site ends. Null for a number, and for a name that no site out there has. */
function endingOf(host: string): string | null {
  const ending = /\.([a-z][a-z\d-]+)\.?$/i.exec(host)?.[1].toLowerCase();
  return ending && !INDOORS.test(ending) ? ending : null;
}

/** By how the names end, the browser itself refuses a number, a door and what is indoors, however it is written or reached. */
const rulesOf = (endings: Iterable<string>) =>
  `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:${[...endings].map((one) => ` https://*.${one}`).join('')}; form-action 'none'; base-uri 'none'`;

const BEFORE = `
body { margin: 0; font: 15px/1.55 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #1c1c1c; overflow-wrap: break-word; }
img:not(table img) { max-width: 100%; height: auto; }
a { color: #0b57d0; }
pre { white-space: pre-wrap; }
`;
/** The frame is as tall as what it holds, so what it holds cannot be as tall as the frame. */
const AFTER = `
html:root:root:root { height: auto !important; min-height: 0 !important; overflow-x: auto !important; overflow-y: hidden !important; color-scheme: light; background-color: #fff; }
html.plain:root:root:root { background-color: transparent; }
details.pore-quote { margin: 12px 0 0; }
details.pore-quote > summary { display: inline-block; list-style: none; padding: 2px 10px; border-radius: 8px; background: #ececec; color: #444; font: 600 14px/1.4 system-ui, sans-serif; letter-spacing: 1px; cursor: pointer; }
details.pore-quote > summary:focus-visible { outline: 2px solid #0b57d0; outline-offset: 2px; }
details.pore-quote[open] > summary { margin-bottom: 10px; }
@media (pointer: coarse) { details.pore-quote > summary { padding: 12px 18px; } }
`;
/** For one that did not choose any colour, in a dark app. */
const NIGHT = `
html.plain:root:root:root { color-scheme: dark; }
body { color: #ebe7ee; }
a { color: #a8c7fa; }
details.pore-quote > summary { background: #ffffff1f; color: #ddd8e2; }
`;

/** Gmail's, Yahoo's, Apple's and Thunderbird's, and Outlook's, where it is all that follows. */
const QUOTE = '.gmail_quote, .yahoo_quoted, blockquote[type="cite"], #appendonsend, #divRplyFwdMsg';
const FOLLOWED = ['appendonsend', 'divRplyFwdMsg'];

/** A picture that is at a site out there: what comes after "https://" in its address, and how the name of the site ends. */
function outsideOf(written: string): { at: string; ending: string } | null {
  const at = /^(?:https?:)?\/\/(.+)$/is.exec(written.trim())?.[1];
  if (!at) return null;
  try {
    const { hostname, port } = new URL(`https://${at}`);
    const ending = port ? null : endingOf(hostname);
    return ending ? { at, ending } : null;
  } catch {
    return null;
  }
}
const isOwn = (url: string) => /^\s*data:image\//i.test(url);
/** The frame by its whole name. A "#" alone would be of the app around it, and bring the app into the frame. */
const HERE = 'about:srcdoc';
const CID = /^\s*cid:/i;

function pictureOf(cid: string, pictures: ReadonlyMap<string, string>): string | undefined {
  const id = cid.replace(CID, '').trim();
  try {
    return pictures.get(id) ?? pictures.get(decodeURIComponent(id));
  } catch {
    return undefined;
  }
}

/** Holds the place of a picture that is yet to be asked for, so that it can be told whether it is seen. */
const PLACE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="25"/>')}`;
/** Which of the `outside` it is. The page does not say where that is: nothing in it chooses what is fetched. */
const LATER = 'data-pore-src';

function isSeen(img: HTMLImageElement): boolean {
  if (!img.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const { width, height, right, bottom } = img.getBoundingClientRect();
  if (!width || !height || (width <= 3 && height <= 3) || right <= 0 || bottom <= 0) return false;
  for (let box = img.parentElement; box && box !== img.ownerDocument.body; box = box.parentElement) {
    const { overflowX, overflowY } = img.ownerDocument.defaultView!.getComputedStyle(box);
    const size = box.getBoundingClientRect();
    if ((overflowX !== 'visible' && size.width <= 1) || (overflowY !== 'visible' && size.height <= 1)) return false;
  }
  return true;
}

/**
 * Asks for the pictures that can be seen in the page of `safeMail`, which is the only way to know which ones
 * can. One that nobody sees is there to tell who opened it. Again when the page changes: some were folded away.
 */
export function bringPictures(doc: Document, outside: readonly string[]): void {
  // All are looked at before the first one changes the page.
  for (const img of [...doc.querySelectorAll<HTMLImageElement>(`img[${LATER}]`)].filter(isSeen)) {
    img.src = `https://${outside[Number(img.getAttribute(LATER))]}`;
    img.removeAttribute(LATER);
  }
}

/** Folds what it only repeats from the e-mail it answers, when there is something before it. */
function foldQuote(body: HTMLElement): void {
  const start = body.querySelector(QUOTE);
  if (!start) return;
  const before = body.ownerDocument.createRange();
  before.setStart(body, 0);
  before.setEndBefore(start);
  if (!before.toString().trim()) return;
  const quote = body.ownerDocument.createElement('details');
  quote.className = 'pore-quote';
  const summary = body.ownerDocument.createElement('summary');
  summary.textContent = '•••';
  summary.setAttribute('aria-label', 'Mensagem anterior');
  start.before(quote);
  quote.append(summary, start);
  while (FOLLOWED.includes(start.id) && quote.nextSibling) quote.append(quote.nextSibling);
}

/** It says nothing about colours, so it is as readable on the paper of the app. */
const isPlain = (doc: Document): boolean =>
  !doc.querySelector('[bgcolor], [background], [color], body[text]') &&
  ![...doc.querySelectorAll('style')].some((style) => COLOURS.test(style.textContent ?? '')) &&
  ![...doc.querySelectorAll('[style]')].some((el) => COLOURS.test(el.getAttribute('style')!));
const COLOURS = /(?:^|[;{\s])(?:background|background-color|background-image|color)\s*:/i;

export interface SafeMail {
  /** The whole page, for a frame with no scripts. */
  page: string;
  /** Where its pictures are, without the "https://", for `bringPictures`. */
  outside: string[];
  /** It has pictures that are not in it, and they were left there. */
  blocked: boolean;
  /** It has no colours of its own: the ones of the app are in it, and the frame shows through. */
  plain: boolean;
}

export function safeMail(html: string, { pictures, remote, fold, dark }: {
  /** Those that came with it, by the name the text calls them. */
  pictures: ReadonlyMap<string, string>;
  /** The person said yes to what has to be fetched. */
  remote: boolean;
  fold: boolean;
  /** The app around it is dark. */
  dark: boolean;
}): SafeMail {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const el of doc.querySelectorAll(GONE)) el.remove();
  for (const el of doc.querySelectorAll('form')) el.replaceWith(...el.childNodes);
  const { body } = doc;
  const plain = isPlain(doc);
  let blocked = false;
  const endings = new Set(remote ? COMMON : []);
  const outside: string[] = [];

  const css = (text: string) => {
    for (const [, host] of text.matchAll(/url\(\s*["']?\s*(?:https?:)?\/\/([a-z\d.-]+)/gi)) {
      const ending = endingOf(host);
      if (ending && remote) endings.add(ending);
      else if (ending) blocked = true;
    }
    return text
      .replace(/cid:([^"')\s>]+)/gi, (all) => pictureOf(all, pictures) ?? '')
      .replace(/\d*\.?\d+[dsl]?vh\b/gi, 'auto');
  };
  for (const style of doc.querySelectorAll('style')) style.textContent = css(style.textContent ?? '');

  for (const el of body ? [body, ...body.querySelectorAll<HTMLElement>('*')] : []) {
    for (const { name } of [...el.attributes]) if (/^(on|data-pore-|srcset$|ping$|target$|autofocus$|contenteditable$)/i.test(name)) el.removeAttribute(name);
    const style = el.getAttribute('style');
    if (style) el.setAttribute('style', css(style));

    // A dot, by its own account. Those that say so elsewhere are found out when the page is there.
    const isDot = el.localName === 'img' && ['width', 'height'].every((side) => /^[01](px)?$/.test(el.getAttribute(side) ?? ''));
    for (const name of ['src', 'background']) {
      const url = el.getAttribute(name);
      if (url === null) continue;
      const own = CID.test(url) ? pictureOf(url, pictures) : isOwn(url) ? url : undefined;
      const site = own || isDot ? null : outsideOf(url);
      if (own) el.setAttribute(name, own);
      else if (remote && site) {
        endings.add(site.ending);
        const waits = name === 'src' && el.localName === 'img';
        if (waits) el.setAttribute(LATER, String(outside.push(site.at) - 1));
        el.setAttribute(name, waits ? PLACE : `https://${site.at}`);
      } else {
        if (site) blocked = true;
        el.removeAttribute(name);
      }
    }

    if (el.hasAttribute('href')) {
      const href = el.getAttribute('href')!.trim();
      if (/^(https?|mailto):/i.test(href)) {
        el.setAttribute('data-pore-external', href);
        // So that it can be seen where it goes before going.
        el.title = href;
        el.setAttribute('href', `${HERE}#`);
      } else if (href.startsWith('#')) el.setAttribute('href', HERE + href);
      else el.removeAttribute('href');
    }
  }
  if (body) {
    for (const side of ['height', 'min-height']) body.style.setProperty(side, side === 'height' ? 'auto' : '0', 'important');
    if (fold) foldQuote(body);
  }

  const styles = [...(doc.head?.querySelectorAll('style') ?? [])].map((style) => style.outerHTML).join('');
  return {
    page: `<!doctype html><html${plain ? ' class="plain"' : ''}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${rulesOf(endings)}"><meta name="referrer" content="no-referrer"><style>${BEFORE}</style>${styles}<style>${AFTER}${plain && dark ? NIGHT : ''}</style></head>${body?.outerHTML ?? ''}</html>`,
    outside,
    blocked,
    plain,
  };
}
