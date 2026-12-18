import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractFootnoteFromDoc,
  isFootnoteLink,
  looksLikeFootnoteLabel,
} from '../src/lib/bookFootnotes.ts';

interface MockNode {
  nodeType: number;
  nodeValue?: string;
  localName?: string;
  tagName?: string;
  attrs?: Record<string, string>;
  children?: MockNode[];
  childNodes?: MockNode[];
  parent?: MockNode | null;
  nextSibling?: MockNode | null;
  removed?: boolean;
}

function makeEl(
  tag: string,
  attrs: Record<string, string> = {},
  children: Array<MockNode | string> = [],
): MockNode & Element {
  const el: MockNode = {
    nodeType: 1,
    localName: tag,
    tagName: tag.toUpperCase(),
    attrs,
    children: [],
    childNodes: [],
    parent: null,
    nextSibling: null,
  };
  for (const ch of children) {
    const node: MockNode =
      typeof ch === 'string' ? { nodeType: 3, nodeValue: ch, parent: el } : ch;
    node.parent = el;
    el.childNodes!.push(node);
    if (node.nodeType === 1) el.children!.push(node);
  }
  for (let i = 0; i < el.childNodes!.length; i++) {
    el.childNodes![i].nextSibling = el.childNodes![i + 1] ?? null;
  }

  const wrap = (n: MockNode): MockNode & Element => {
    const proxy = n as MockNode & Record<string, unknown>;
    proxy.getAttribute = (k: string) => n.attrs?.[k] ?? null;
    proxy.getAttributeNS = (_ns: string, k: string) => n.attrs?.[`epub:${k}`] ?? null;
    proxy.closest = (sel: string) => {
      const tags = sel.split(',').map((s) => s.trim().toLowerCase());
      let cur: MockNode | null | undefined = n.parent;
      while (cur) {
        if (tags.includes((cur.localName ?? '').toLowerCase())) return wrap(cur);
        cur = cur.parent;
      }
      return null;
    };
    proxy.querySelector = (sel: string) => {
      const want = sel.toLowerCase();
      for (const c of n.children ?? []) {
        if ((c.localName ?? '').toLowerCase() === want) return wrap(c);
        const deep = wrap(c).querySelector(sel);
        if (deep) return deep;
      }
      return null;
    };
    proxy.querySelectorAll = (sel: string) => {
      const out: Array<MockNode & Element> = [];
      const want = sel.toLowerCase();
      const walk = (node: MockNode) => {
        for (const c of node.children ?? []) {
          if (c.removed) continue;
          if ((c.localName ?? '').toLowerCase() === want) out.push(wrap(c));
          walk(c);
        }
      };
      walk(n);
      return out;
    };
    proxy.remove = () => {
      n.removed = true;
      if (n.parent) {
        n.parent.children = n.parent.children?.filter((c) => c !== n);
        n.parent.childNodes = n.parent.childNodes?.filter((c) => c !== n);
        for (let i = 0; i < (n.parent.childNodes?.length ?? 0); i++) {
          n.parent.childNodes![i].nextSibling = n.parent.childNodes![i + 1] ?? null;
        }
      }
    };
    proxy.cloneNode = () => {
      const cloneNodeTree = (src: MockNode): MockNode & Element =>
        makeEl(
          src.localName ?? 'div',
          { ...(src.attrs ?? {}) },
          (src.childNodes ?? []).map((c) => (c.nodeType === 3 ? c.nodeValue ?? '' : cloneNodeTree(c))),
        );
      return cloneNodeTree(n);
    };
    Object.defineProperty(proxy, 'textContent', {
      configurable: true,
      get() {
        const read = (node: MockNode): string => {
          if (node.removed) return '';
          if (node.nodeType === 3) return node.nodeValue ?? '';
          return (node.childNodes ?? []).map(read).join('');
        };
        return read(n);
      },
    });
    return proxy as MockNode & Element;
  };

  return wrap(el);
}

function makeDoc(root: MockNode & Element): Document {
  const findById = (node: MockNode, id: string): (MockNode & Element) | null => {
    if (node.attrs?.id === id) return makeEl(node.localName ?? 'div', node.attrs, []);
    return null;
  };
  void findById;

  const search = (node: MockNode & Element, pred: (n: MockNode) => boolean): (MockNode & Element) | null => {
    if (pred(node)) return node;
    for (const c of node.children ?? []) {
      const hit = search(c as MockNode & Element, pred);
      if (hit) return hit;
    }
    return null;
  };

  return {
    getElementById: (id: string) => search(root, (n) => n.attrs?.id === id),
    getElementsByName: (name: string) => {
      const hit = search(root, (n) => n.attrs?.name === name);
      return hit ? [hit] : [];
    },
  } as unknown as Document;
}

describe('footnote detection', () => {
  it('recognizes concise footnote markers and ignores regular words', () => {
    for (const label of ['1', '12', '[4]', '(3)', '*', '†', '‡', '§', 'a', 'n. 2', 'nota 1']) {
      assert.equal(looksLikeFootnoteLabel(label), true, `expected ${label} to look like footnote`);
    }
    for (const prose of ['', 'Capítulo 1', 'Veja também', 'próxima página', '1234']) {
      assert.equal(looksLikeFootnoteLabel(prose), false, `expected "${prose}" not to match`);
    }
  });

  it('detects EPUB noteref, sup-wrapped, and class-marked links with fragments', () => {
    const sup = makeEl('sup', {}, [makeEl('a', { 'data-pore-href': 'ch1.xhtml#fn1' }, ['1'])]);
    const supLink = sup.children![0] as unknown as Element;
    assert.equal(isFootnoteLink(supLink), true);

    const epub3Link = makeEl('a', { 'data-pore-href': 'notes.xhtml#n2', 'epub:type': 'noteref' }, ['nota']);
    assert.equal(isFootnoteLink(epub3Link), true);

    const classLink = makeEl('a', { 'data-pore-href': 'notes.xhtml#n3', class: 'fnref' }, ['ver nota']);
    assert.equal(isFootnoteLink(classLink), true);

    const normalLink = makeEl('a', { 'data-pore-href': 'ch2.xhtml#sec1' }, ['Capítulo dois']);
    assert.equal(isFootnoteLink(normalLink), false);

    const noFragLink = makeEl('a', { 'data-pore-href': 'ch2.xhtml', class: 'noteref' }, ['1']);
    assert.equal(isFootnoteLink(noFragLink), false);
  });
});

describe('footnote extraction', () => {
  it('extracts note text, promotes anchor targets, and strips backlinks', () => {
    const doc = makeDoc(
      makeEl('body', {}, [
        makeEl('aside', { id: 'fn1' }, [
          makeEl('p', {}, [
            '1. Machado refere-se ao Passeio Público do Rio. ',
            makeEl('a', { role: 'doc-backlink', href: '#ref1' }, ['↩']),
          ]),
        ]),
        makeEl('p', {}, [
          makeEl('a', { id: 'fn2' }, ['2']),
          ' Segunda nota com parágrafo limpo.',
          makeEl('a', { href: '#ref2' }, ['↑']),
        ]),
        makeEl('section', { id: 'big-sec' }, [makeEl('p', {}, ['Texto longo '.repeat(140)])]),
      ]),
    );

    const hit1 = extractFootnoteFromDoc(doc, 'fn1');
    assert.ok(hit1);
    assert.equal(hit1.label, '1');
    assert.equal(hit1.text, '1. Machado refere-se ao Passeio Público do Rio.');

    const hit2 = extractFootnoteFromDoc(doc, 'fn2');
    assert.ok(hit2);
    assert.equal(hit2.label, '2');
    assert.equal(hit2.text, '2 Segunda nota com parágrafo limpo.');

    const giant = extractFootnoteFromDoc(doc, 'big-sec');
    assert.equal(giant, null, 'rejects full sections so normal links navigate');
  });
});
