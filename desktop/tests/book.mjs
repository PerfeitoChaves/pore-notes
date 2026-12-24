// The book the tests read, and how to see what is being read of it.
import { strToU8, zipSync } from 'fflate';

/** A made-up book: two chapters in the first file, one in the second, a short last one.
    A paragraph is one sentence of `length` words, and the first chapter has `first` of them. */
export function epub(length = 60, first = 16) {
  const words = 'o vento passa devagar pela janela aberta e leva o papel da mesa para o jardim onde ninguém o procura'.split(' ');
  const paragraph = (chapter, n) => `<p>Trecho ${chapter}.${n} ${Array.from({ length }, (_, i) => words[(i * 7 + n) % words.length]).join(' ')}.</p>`;
  const chapter = (n, title, count, extra = '') => `<h2 id="c${n}">${title}</h2>${Array.from({ length: count }, (_, i) => paragraph(n, i + 1)).join('')}${extra}`;
  const page = (body) => strToU8(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="pt"><head><title>x</title></head><body>${body}</body></html>`);
  const files = {
    'a.xhtml': page(chapter(1, 'A partida', first) + chapter(2, 'O rio', 9)),
    'b.xhtml': page(chapter(3, 'A volta', 9, '<p>Então Capitú apareceu na ponte.</p>')),
    'c.xhtml': page('<h2 id="c4">Fim</h2><p>Acabou.</p>'),
  };
  const ids = Object.keys(files);
  return Buffer.from(zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'book.opf': strToU8(`<?xml version="1.0"?><package version="3.0" unique-identifier="i" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>O papel no jardim</dc:title><dc:creator>Alguém</dc:creator><dc:language>pt</dc:language><dc:identifier id="i">teste</dc:identifier></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${ids.map((f, i) => `<item id="f${i}" href="${f}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${ids.map((_, i) => `<itemref idref="f${i}"/>`).join('')}</spine></package>`),
    'nav.xhtml': strToU8('<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml#c1">A partida</a></li><li><a href="a.xhtml#c2">O rio</a></li><li><a href="b.xhtml#c3">A volta</a></li><li><a href="c.xhtml">Fim</a></li></ol></nav></body></html>'),
    ...files,
  }));
}

/** Opens the app and puts the book in, through the shelf. Its first page is then laid out. */
export async function openBook(page, url) {
  await page.goto(url);
  await page.locator('.title-input').first().waitFor({ timeout: 30000 });
  await page.keyboard.press('Control+k');
  await page.locator('.palette-dialog input').fill('abrir livros');
  await page.locator('.palette-dialog').getByText('Abrir Livros').first().waitFor();
  await page.keyboard.press('Enter');
  await page.locator('.books-screen-wrap input[type=file]').setInputFiles({ name: 'papel.epub', mimeType: 'application/epub+zip', buffer: epub() });
  await page.locator('.book-frame-wrap.is-ready').waitFor();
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
