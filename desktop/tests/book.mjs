// The books the tests read, and how to see what is being read of them.
import { strToU8, zipSync } from 'fflate';

/** A made-up book: two chapters in the first file, one in the second, a short last one.
    A paragraph is one sentence of `length` words, and the first chapter has `first` of them. It may
    be one that reads to the left, as Arabic does, and have a cover, which is a file of a single page. */
export function epub(length = 60, first = 16, toLeft = false, cover = false) {
  const words = 'o vento passa devagar pela janela aberta e leva o papel da mesa para o jardim onde ninguém o procura'.split(' ');
  const paragraph = (chapter, n) => `<p>Trecho ${chapter}.${n} ${Array.from({ length }, (_, i) => words[(i * 7 + n) % words.length]).join(' ')}.</p>`;
  const chapter = (n, title, count, extra = '') => `<h2 id="c${n}">${title}</h2>${Array.from({ length: count }, (_, i) => paragraph(n, i + 1)).join('')}${extra}`;
  const page = (body) => strToU8(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="pt"><head><title>x</title></head><body${toLeft ? ' dir="rtl"' : ''}>${body}</body></html>`);
  const files = {
    ...(cover && { 'cover.xhtml': page('<h2>O papel</h2>') }),
    'a.xhtml': page(chapter(1, 'A partida', first) + chapter(2, 'O rio', 9)),
    'b.xhtml': page(chapter(3, 'A volta', 9, '<p>Então Capitú apareceu na ponte.</p>')),
    'c.xhtml': page('<h2 id="c4">Fim</h2><p>Acabou.</p>'),
  };
  const ids = Object.keys(files);
  return Buffer.from(zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'book.opf': strToU8(`<?xml version="1.0"?><package version="3.0" unique-identifier="i" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>O papel no jardim</dc:title><dc:creator>Alguém</dc:creator><dc:language>pt</dc:language><dc:identifier id="i">teste</dc:identifier></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${ids.map((f, i) => `<item id="f${i}" href="${f}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine${toLeft ? ' page-progression-direction="rtl"' : ''}>${ids.map((_, i) => `<itemref idref="f${i}"/>`).join('')}</spine></package>`),
    'nav.xhtml': strToU8('<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml#c1">A partida</a></li><li><a href="a.xhtml#c2">O rio</a></li><li><a href="b.xhtml#c3">A volta</a></li><li><a href="c.xhtml">Fim</a></li></ol></nav></body></html>'),
    ...files,
  }));
}

/** A PDF with one line of text on each page. */
export function pdf(name, lines) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${lines.length} /Kids [${lines.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  lines.forEach((line, i) => {
    const text = `BT /F1 24 Tf 72 700 Td (${line}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const at = objects.map((body, i) => {
    const start = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return start;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(out) };
}

/** Opens the app and puts the book in, through the shelf. Its first page is then laid out. */
export async function openBook(page, url, book = epub()) {
  await addBook(page, url, { name: 'papel.epub', mimeType: 'application/epub+zip', buffer: book });
  await page.locator('.book-frame-wrap.is-ready').waitFor();
}

/** Opens the app and puts a file of a book in, through the shelf. */
export async function addBook(page, url, file) {
  await page.goto(url);
  await page.locator('.title-input').first().waitFor({ timeout: 30000 });
  await page.keyboard.press('Control+k');
  await page.locator('.palette-dialog input').fill('abrir livros');
  await page.locator('.palette-dialog').getByText('Abrir Livros').first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.books-screen-wrap input[type=file]').setInputFiles(file);
}

/** What is on the page as of a new frame: its chapter and number, the first words, and whether it sits
    square. Nothing yet while the next file of the book is still being loaded. */
export const look = (page) => page.evaluate(async () => {
  // While a busy machine draws nothing, a page half way through its turn is as still as one at rest.
  await new Promise(requestAnimationFrame);
  const frame = document.querySelector('.book-sheet.is-current iframe');
  const doc = frame?.contentDocument;
  if (!doc?.scrollingElement) return null;
  const at = doc.scrollingElement.scrollLeft / frame.clientWidth;
  let first = '';
  for (const p of doc.querySelectorAll('h2, p')) {
    const box = [...p.getClientRects()].find((r) => r.left >= 0 && r.right <= frame.clientWidth + 1 && r.width > 0);
    if (box) { first = p.textContent.slice(0, 14); break; }
  }
  return {
    chapter: document.querySelector('.book-running-head')?.innerText.trim(),
    foot: document.querySelector('.book-running-foot')?.innerText.trim(),
    at, page: Math.round(at), square: Math.abs(at - Math.round(at)) < 0.01, first,
    // From one file to the next the sheets themselves slide; and under a leaf that folds over, the page stays put.
    sliding: Boolean(document.querySelector('.book-sheet.is-current').style.transform || document.querySelector('.book-frame-wrap[data-fold]')),
  };
});

/** Waits for the page to stop, then tells what is on it. */
export async function rested(page) {
  let same = 0;
  let last = '';
  for (;;) {
    await page.waitForTimeout(60);
    const seen = await look(page);
    const now = JSON.stringify(seen);
    same = seen && now === last && !seen.sliding ? same + 1 : 0;
    if (same === 3) return seen;
    last = now;
  }
}

/** The sentence lit on the page, its paragraph, the word of it being said, whether it is in view
    and whether it runs over to the next page. Runs in the page. */
export function litSentence() {
  window.lit = () => {
    const frame = document.querySelector('.book-sheet.is-current iframe');
    const [line, word] = ['pore-voice', 'pore-voice-word'].map((name) => [...(frame?.contentWindow.CSS.highlights.get(name) ?? [])][0]);
    const boxes = [...(line?.getClientRects() ?? [])];
    const seen = boxes.some((box) => box.left >= 0 && box.left < frame.clientWidth && box.bottom > 0 && box.top < frame.clientHeight);
    const over = seen && boxes.some((box) => box.left >= frame.clientWidth);
    return { text: line?.toString() ?? '', paragraph: line?.startContainer.parentElement.textContent ?? '', word: word?.toString() ?? '', seen, over };
  };
}

/** This Chrome has no voices: one that only writes down what it is given, at `cps` letters a second,
    unless it is not `installed`, and as many better ones as there are of `google`. Runs in the page. */
export function pretendVoice() {
  const said = [];
  const voice = { cps: 30, installed: true, google: 0 };
  let timers = [];
  class Utterance {
    constructor(text) { this.text = text; this.rate = 1; this.pitch = 1; }
  }
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => [
      ...(voice.installed ? [{ name: 'Teste', lang: 'pt-BR', voiceURI: 'teste', localService: true, default: true }] : []),
      ...Array.from({ length: voice.google }, (_, i) => ({ name: `Google ${i}`, lang: 'pt-BR', voiceURI: `google${i}`, localService: false, default: false })),
    ],
    speak(u) {
      said.push(u.text);
      const at = (letters) => (letters / voice.cps) * 1000;
      for (const m of u.text.matchAll(/\S+/g)) {
        timers.push(setTimeout(() => u.onboundary?.({ name: 'word', charIndex: m.index, charLength: m[0].length }), at(m.index)));
      }
      timers.push(setTimeout(() => u.onend?.({}), at(u.text.length)));
    },
    cancel() { timers.forEach(clearTimeout); timers = []; },
    pause() {},
    resume() {},
  });
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = Utterance;
  window.pretend = { said, voice };
}
