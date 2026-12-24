import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import {
  ankiHtmlToMarkdown,
  buildAnkiApkgBytes,
  markdownToAnkiHtml,
  materializeImportedAnkiCards,
  parseAnkiApkgBytes,
  parseAnkiTsv,
  serializeAnkiTsv,
} from '../src/lib/ankiCodec.ts';
import { scheduleCard } from '../src/lib/fsrs.ts';

const NOW = new Date(2026, 11, 24, 12, 0, 0).getTime();

describe('Anki HTML/Markdown and TSV codec', () => {
  it('converts Anki HTML, LaTeX, and Markdown cleanly', () => {
    const md = ankiHtmlToMarkdown(
      '<div><b>CIA</b> &amp; <i>Segurança</i><br>Complexidade: \\(O(\\log n)\\) e \\[E = mc^2\\]</div>',
    );
    assert.ok(md.includes('**CIA**'));
    assert.ok(md.includes('*Segurança*'));
    assert.ok(md.includes('$O(\\log n)$'));
    assert.ok(md.includes('$$E = mc^2$$'));

    const html = markdownToAnkiHtml('**DNS** usa porta `53` e $2^8$\nLinha 2');
    assert.equal(html, '<b>DNS</b> usa porta <code>53</code> e \\(2^8\\)<br>Linha 2');
  });

  it('parses Anki TSV directives, quoted multiline fields, cloze syntax, and round-trips TSV export', () => {
    const raw = [
      '#separator:tab',
      '#html:true',
      '#tags column:3',
      '#deck:Cibersegurança',
      '"<b>O que é TLS?</b><br>Camada de transporte"\t"Protocolo criptográfico com ""handshake"""\tredes seguranca',
      'O protocolo {{c1::HTTPS::seguro}} usa a porta {{c2::443}}.\tNota extra\tweb',
      'Pergunta direta >> Resposta direta',
    ].join('\n');

    const imported = parseAnkiTsv(raw, 'export.tsv');
    assert.equal(imported.deckName, 'Cibersegurança');
    // 1 standard + 2 expanded cloze cards (c1 & c2) + 1 Pore >> fallback = 4 cards
    assert.equal(imported.cards.length, 4);
    assert.equal(imported.cards[0].front, '**O que é TLS?**\nCamada de transporte');
    assert.equal(imported.cards[0].back, 'Protocolo criptográfico com "handshake"');
    assert.equal(imported.cards[0].tag, 'redes');
    assert.ok(imported.cards[1].front.includes('**[ seguro ]**'));
    assert.ok(imported.cards[1].back.includes('HTTPS'));
    assert.ok(imported.cards[2].front.includes('**[ … ]**'));
    assert.ok(imported.cards[2].back.includes('443'));
    assert.equal(imported.cards[3].front, 'Pergunta direta');
    assert.equal(imported.cards[3].back, 'Resposta direta');

    const tsv = serializeAnkiTsv(imported.cards);
    const reparsed = parseAnkiTsv(tsv, 'roundtrip.tsv');
    assert.equal(reparsed.cards.length, 4);
    assert.equal(reparsed.cards[0].front, imported.cards[0].front);
    assert.equal(reparsed.cards[0].back, imported.cards[0].back);
  });
});

describe('Pictures in Anki cards', () => {
  const image = (name: string, ...bytes: number[]) => ({ name, mime: 'image/png', bytes: new Uint8Array(bytes) });

  it('exports each picture once, under a name Anki takes, and reads them back in their place', () => {
    const images = new Map([
      ['media:media_a1_x', image('fígado & bile (1).PNG', 1, 2, 3)],
      ['media:media_b2_y', image('../rim.png', 4, 5)],
    ]);
    const cards = [
      { front: 'Que órgão é **este**?\n![img:fígado *sadio*|size=sm|w=300](media:media_a1_x)', back: 'Fígado' },
      { front: 'Compare', back: '![](media:media_a1_x)\n![rim](media:media_b2_y)\nOs dois filtram' },
    ];
    const apkg = buildAnkiApkgBytes('Anatomia', cards, { nowMs: NOW, images });

    const files = unzipSync(apkg);
    const names = Object.values(JSON.parse(strFromU8(files.media)) as Record<string, string>);
    assert.deepEqual([files['0'], files['1'], files['2']], [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5]), undefined]);
    assert.equal(new Set(names).size, 2);
    for (const name of names) assert.match(name, /^[a-z0-9_-]+\.png$/);

    const back = parseAnkiApkgBytes(apkg, { nowMs: NOW, resolveImage: (name, bytes) => `media:${name[0]}${bytes.length}` });
    assert.deepEqual(back.cards.map(({ front, back: answer }) => [front, answer]), [
      ['Que órgão é **este**?\n![fígado *sadio*](media:f3)', 'Fígado'],
      ['Compare', '![](media:f3)\n![rim](media:r2)\nOs dois filtram'],
    ]);
  });

  it('keeps the words of a picture that is not here, and the address of one on the web', () => {
    const web = 'https://exemplo.com/a.png?x=1&y=2';
    const card = { front: `![mapa](media:media_c3_z) e ![](${web})`, back: '.' };
    const html = 'mapa e <img src="https://exemplo.com/a.png?x=1&amp;y=2">';
    assert.equal(markdownToAnkiHtml(card.front), html);
    assert.equal(ankiHtmlToMarkdown(html), `mapa e\n![](${web})`);
    assert.deepEqual(Object.keys(unzipSync(buildAnkiApkgBytes('Mapas', [card], { nowMs: NOW }))), ['collection.anki2', 'media']);
  });

  it('reads the pictures of a deck however their names are written, each in a line of its own', () => {
    const asked: string[] = [];
    const resolveImage = (name: string) => {
      asked.push(name);
      return name === 'sumiu.png' ? null : `media:m${asked.length}`;
    };
    const read = (html: string) => ankiHtmlToMarkdown(html, { resolveImage });
    assert.equal(
      read(`Bile <img src="fígado &amp; bile.png" alt="a [b] > c"> age<img class=x src='copo "d&#39;água".jpg'>`),
      'Bile\n![a b > c](media:m1)\nage\n![](media:m2)',
    );
    assert.equal(read('<b>O que é? <img src=rim.png></b><br><br><img src="sumiu.png">Fim'), '**O que é? **\n![](media:m3)\nFim');
    assert.deepEqual(asked, ['fígado & bile.png', 'copo "d\'água".jpg', 'rim.png', 'sumiu.png']);
  });
});

describe('Anki .apkg SQLite 3 codec', () => {
  it('round-trips a deck with FSRS scheduling, long overflow cards, and multi-leaf B-trees', () => {
    const reviewedSrs = scheduleCard(
      scheduleCard(undefined, 'good', NOW - 86_400_000 * 5),
      'good',
      NOW - 86_400_000,
    );
    const longBody = 'Explicação longa sobre TLS 1.3 e PFS. '.repeat(220); // > 8 KB -> forces SQLite overflow pages!

    const sourceCards = [
      { front: 'O que é **XSS**?', back: 'Cross-Site Scripting com `CSP`', tag: 'web', srs: reviewedSrs },
      { front: 'Explique **TLS 1.3** em detalhes', back: longBody, tag: 'cripto' },
      ...Array.from({ length: 140 }, (_, i) => ({
        front: `Questão ${i + 1} sobre portas TCP`,
        back: `Resposta detalhada número ${i + 1} para preencher múltiplas páginas B-tree`,
        tag: 'redes',
      })),
    ];

    const apkgBytes = buildAnkiApkgBytes('Cibersegurança PT-BR', sourceCards, { nowMs: NOW });
    const parsed = parseAnkiApkgBytes(apkgBytes, { fileName: 'ciber.apkg', nowMs: NOW });

    assert.equal(parsed.format, 'apkg');
    assert.equal(parsed.deckName, 'Cibersegurança PT-BR');
    assert.equal(parsed.cards.length, sourceCards.length);
    assert.equal(parsed.cards[0].front, 'O que é **XSS**?');
    assert.equal(parsed.cards[0].back, 'Cross-Site Scripting com `CSP`');
    assert.equal(parsed.cards[0].tag, 'web');
    assert.ok(parsed.cards[0].srs, 'preserves FSRS/SM-2 scheduling');
    assert.equal(parsed.cards[0].srs!.reps, reviewedSrs.reps);
    assert.ok(parsed.cards[0].srs!.stability && parsed.cards[0].srs!.stability > 0);
    assert.equal(parsed.cards[1].back, longBody.trim(), 'reconstructs overflow payload intact');
    assert.equal(parsed.cards[141].front, 'Questão 140 sobre portas TCP');

    // Deduplication check
    const firstBatch = materializeImportedAnkiCards(parsed.cards.slice(0, 3), [], { nowMs: NOW });
    assert.equal(firstBatch.added.length, 3);
    assert.equal(firstBatch.duplicates, 0);
    const secondBatch = materializeImportedAnkiCards(parsed.cards.slice(0, 5), firstBatch.added, { nowMs: NOW });
    assert.equal(secondBatch.added.length, 2);
    assert.equal(secondBatch.duplicates, 3);

    // Cross-verify generated SQLite3 database with real system SQLite (`PRAGMA integrity_check`) when python3 is available.
    const unzipped = unzipSync(apkgBytes);
    const dbBase64 = Buffer.from(unzipped['collection.anki2']).toString('base64');
    let out: string | null = null;
    try {
      out = execFileSync(
        'python3',
        [
          '-c',
          [
            'import base64, sqlite3, json, os, tempfile',
            'raw = base64.b64decode(input())',
            // Closed before SQLite opens it: Windows lets nobody else open a NamedTemporaryFile.
            'folder = tempfile.TemporaryDirectory()',
            'name = os.path.join(folder.name, "collection.sqlite")',
            'with open(name, "wb") as f: f.write(raw)',
            'conn = sqlite3.connect(name)',
            'ic = conn.execute("PRAGMA integrity_check").fetchall()',
            'n_notes = conn.execute("SELECT COUNT(*) FROM notes").fetchone()[0]',
            'n_cards = conn.execute("SELECT COUNT(*) FROM cards").fetchone()[0]',
            'col_decks = conn.execute("SELECT decks FROM col").fetchone()[0]',
            'conn.close(); folder.cleanup()',
            'print(json.dumps({"ic": ic, "notes": n_notes, "cards": n_cards, "hasDeck": "Cibersegurança PT-BR" in col_decks}))',
          ].join('\n'),
        ],
        { input: dbBase64, encoding: 'utf-8' },
      );
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
    }
    if (out) {
      const verified = JSON.parse(out.trim()) as {
        ic: string[][];
        notes: number;
        cards: number;
        hasDeck: boolean;
      };
      assert.deepEqual(verified.ic, [['ok']]);
      assert.equal(verified.notes, sourceCards.length);
      assert.equal(verified.cards, sourceCards.length);
      assert.equal(verified.hasDeck, true);
    }
  });
});
