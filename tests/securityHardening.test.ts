import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzipSync, zipSync } from 'fflate';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (err) {
      if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        context.parentURL?.startsWith('file:') &&
        !/\.[a-z0-9]+$/i.test(specifier)
      ) {
        const candidate = new URL(`${specifier}.ts`, context.parentURL);
        if (existsSync(fileURLToPath(candidate))) {
          return nextResolve(`${specifier}.ts`, context);
        }
      }
      throw err;
    }
  },
});

const { openSqliteDatabase, buildSqliteDatabase } = await import('../src/lib/sqliteMini.ts');
const { zipTree } = await import('../src/lib/zipFile.ts');
const { buildAnkiApkgBytes, parseAnkiApkgBytes, ankiHtmlToMarkdown } = await import('../src/lib/ankiCodec.ts');
const { sanitizeDisplayMediaUrl, sanitizeHttpMediaUrl } = await import('../src/lib/mediaSafety.ts');
const { sanitizeSvgText } = await import('../src/lib/svgSanitizer.ts');
const { randomToken } = await import('../src/lib/randomId.ts');
const { AI_CONFIG_STORAGE_KEY, createDefaultAiConfig, loadAiConfig, saveAiConfig } = await import('../src/lib/aiSettings.ts');
const { serializeBlocksToContent } = await import('../src/lib/blocks.ts');
const { verifyArchive, sha256 } = await import('../src/lib/archiveIntegrity.ts');
const { parseWorkspaceBackup, createNote, notesAreWhole } = await import('../src/lib/storage.ts');
const { mergeStudySyncData } = await import('../src/lib/studySystem.ts');
const {
  normalizeLockPayload,
  recordFailedPinAttempt,
  getPinLockoutRemainingMs,
  clearPinAttempts,
} = await import('../src/lib/noteLock.ts');
const { renderNoteAsShareableHtml } = await import('../src/lib/pageShare.ts');
import type { ZipEntry } from '../src/lib/zipFile.ts';

describe('SQLite parser bounds (C2)', () => {
  it('rejects crafted huge payload varint without OOM', () => {
    const valid = buildSqliteDatabase([
      {
        name: 't',
        sql: 'CREATE TABLE t (a TEXT)',
        rows: [{ rowid: 1, values: ['hello'] }],
      },
    ]);
    const crafted = new Uint8Array(valid);
    const dv = new DataView(crafted.buffer);
    const cellOffset = 4096 + dv.getUint16(4096 + 8, false);
    // Overwrite payloadSize varint with 0x82 0x80 0x80 0x80 0x00 (~536,870,912 bytes).
    crafted[cellOffset] = 0x82;
    crafted[cellOffset + 1] = 0x80;
    crafted[cellOffset + 2] = 0x80;
    crafted[cellOffset + 3] = 0x80;
    crafted[cellOffset + 4] = 0x00;

    const db = openSqliteDatabase(crafted);
    assert.throws(() => db.readTable('t'), /SQLite|payload|corrompido|limite/i);
  });

  it('rejects self-referencing interior table B-Tree cycles safely', () => {
    const valid = buildSqliteDatabase([
      {
        name: 'loop',
        sql: 'CREATE TABLE loop (a TEXT)',
        rows: [{ rowid: 1, values: ['x'] }],
      },
    ]);
    const crafted = new Uint8Array(valid);
    const dv = new DataView(crafted.buffer);
    crafted[4096] = 0x05;
    dv.setUint16(4096 + 3, 0, false);
    dv.setUint32(4096 + 8, 2, false);

    const db = openSqliteDatabase(crafted);
    const rows = db.readTable('loop');
    assert.deepEqual(rows, []);
  });
});

describe('Archive, ZIP, Anki, backup and study prototype hardening (M11)', () => {
  it('handles deeply nested ZIP paths iteratively without stack overflow', () => {
    const deepPath = Array.from({ length: 12_000 }, (_, i) => `d${i}`).join('/') + '/leaf.txt';
    const entry: ZipEntry = {
      path: deepPath,
      name: 'leaf.txt',
      size: 1,
      packed: 1,
      method: 0,
      offset: 0,
      encrypted: false,
    };
    const root = zipTree([entry]);
    let cur = root;
    let depth = 0;
    while (cur.folders.length === 1) {
      cur = cur.folders[0];
      depth += 1;
    }
    assert.equal(depth, 12_000);
    assert.equal(cur.files.length, 1);
    assert.equal(cur.files[0].name, 'leaf.txt');
  });

  it('ignores inherited Object.prototype keys in Anki media map', () => {
    const validApkg = buildAnkiApkgBytes('Teste', [
      { front: 'Pergunta ![img](a.png)', back: 'Resposta', tags: [] },
    ]);
    const unzipped = unzipSync(validApkg);
    unzipped.media = new TextEncoder().encode(JSON.stringify({ toString: 'a.png', constructor: 'b.png' }));
    const tampered = zipSync(unzipped);
    const parsed = parseAnkiApkgBytes(tampered, 'test.apkg');
    assert.equal(parsed.cards.length, 1);
    assert.equal(parsed.images.size, 0);
  });

  it('requires checksums.json on project archives and v2/media backups, and rejects __proto__ entries', async () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    assert.equal(await verifyArchive({ 'project.json': enc('{"version":1}') }), false);
    assert.equal(
      await verifyArchive({
        'workspace.json': enc('{"notes":[]}'),
        'media/a.png': enc('bytes'),
      }),
      false,
    );
    const ws = enc('{"notes":[]}');
    const checksums = enc(JSON.stringify({ 'workspace.json': await sha256(ws) }));
    const withProto: Record<string, Uint8Array> = Object.create(null);
    withProto['workspace.json'] = ws;
    withProto['checksums.json'] = checksums;
    withProto['__proto__'] = enc('evil');
    assert.equal(await verifyArchive(withProto), false);
  });

  it('rejects prototype-polluting IDs in parseWorkspaceBackup', () => {
    const payload = JSON.stringify({
      notes: [
        {
          id: '__proto__',
          title: 'Bad',
          content: 'x',
          pinned: false,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      structure: { folders: [], categories: [] },
    });
    assert.equal(parseWorkspaceBackup(payload), null);
  });

  it('guards mergeStudySyncData against prototype key collisions', () => {
    const evilInline = JSON.parse(
      '{"__proto__":{"dueAt":1},"constructor":{"dueAt":2},"card1":{"dueAt":5,"stability":1,"difficulty":5,"reps":1,"lapses":0,"state":"review","lastReviewAt":4}}',
    );
    const merged = mergeStudySyncData(
      { inline: {}, sessions: [], reviewDays: [] },
      { inline: evilInline, sessions: [], reviewDays: [] },
    );
    assert.equal(Object.prototype.hasOwnProperty.call(merged.inline, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(merged.inline, 'constructor'), false);
    assert.equal(merged.inline.card1?.dueAt, 5);
  });
});

describe('Lock parameters and PIN attempt hygiene (A12)', () => {
  it('rejects out-of-range or non-integer PBKDF2 iterations', () => {
    const base = {
      v: 'aes-gcm',
      mode: 'pin6',
      salt: 'AAAA',
      iv: 'BBBB',
      ciphertext: 'CCCC',
    };
    assert.equal(normalizeLockPayload({ ...base, iter: 100 }), undefined);
    assert.equal(normalizeLockPayload({ ...base, iter: 99_999_999 }), undefined);
    assert.equal(normalizeLockPayload({ ...base, iter: 100_000.5 }), undefined);
    assert.equal(normalizeLockPayload({ ...base, iter: 600_000 })?.iter, 600_000);
  });

  it('handles prototype property names safely in PIN attempt lockout map', () => {
    clearPinAttempts('constructor');
    assert.equal(getPinLockoutRemainingMs('constructor'), 0);
    const res = recordFailedPinAttempt('constructor');
    assert.equal(res.attempts, 1);
    clearPinAttempts('constructor');
  });
});

describe('Shareable HTML link escaping and :::prompt header rendering (M13)', () => {
  it('does not double-escape ampersands in link href and parses :::prompt[meta] titles', () => {
    const note = createNote({
      title: 'Compartilhado',
      content:
        'Veja [link](https://example.com/search?a=1&b=2)\n\n:::prompt[model=fast] Resumo Executivo\nCorpo\n:::',
    });
    const html = renderNoteAsShareableHtml(note, 'light');
    assert.ok(html.includes('href="https://example.com/search?a=1&amp;b=2"'), 'href should escape & once');
    assert.equal(html.includes('&amp;amp;'), false, 'href must not double-escape &');
    assert.ok(html.includes('Prompt: Resumo Executivo'), ':::prompt[meta] title should be displayed');
  });
});

describe('CodeQL regressions: HTML stripping, media URL sanitization, and table escaping', () => {
  it('strips nested, malformed, and unclosed script/style blocks and tags in ankiHtmlToMarkdown', () => {
    assert.equal(
      ankiHtmlToMarkdown('<scr<script></script>ipt>alert(1)</scr<script></script>ipt>ok'),
      'ok',
    );
    assert.equal(ankiHtmlToMarkdown('<scr<script>ipt>alert(1)</scr</script>ipt>ok'), '');
    assert.equal(ankiHtmlToMarkdown('a<script>x</script >b'), 'ab');
    assert.equal(ankiHtmlToMarkdown('safe<script>evil'), 'safe');
    assert.equal(ankiHtmlToMarkdown('<style>.x{color:red}</style>text'), 'text');
    assert.equal(ankiHtmlToMarkdown('<<script>>hi'), '<');
    assert.equal(ankiHtmlToMarkdown('<<tag>>hi'), '>hi');
    assert.equal(ankiHtmlToMarkdown('<b>bold</b>'), '**bold**');
  });

  it('allows safe media display URLs and blocks SVG/HTML data URIs and script schemes', () => {
    assert.equal(sanitizeDisplayMediaUrl('https://example.com/pic.png'), 'https://example.com/pic.png');
    assert.equal(sanitizeDisplayMediaUrl('http://127.0.0.1:45771/a.png'), 'http://127.0.0.1:45771/a.png');
    assert.equal(sanitizeDisplayMediaUrl('blob:https://example.com/1234'), 'blob:https://example.com/1234');
    assert.equal(sanitizeDisplayMediaUrl('data:image/png;base64,AA=='), 'data:image/png;base64,AA==');
    assert.equal(sanitizeDisplayMediaUrl('data:audio/mpeg;base64,AA=='), 'data:audio/mpeg;base64,AA==');
    assert.equal(sanitizeDisplayMediaUrl('capacitor://localhost/a.png'), 'capacitor://localhost/a.png');
    assert.equal(sanitizeDisplayMediaUrl('/icon-192.png'), '/icon-192.png');

    assert.equal(sanitizeDisplayMediaUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeDisplayMediaUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), null);
    assert.equal(sanitizeDisplayMediaUrl('data:text/html;base64,PHNjcmlwdD4='), null);
    assert.equal(sanitizeDisplayMediaUrl('//evil.example/x.png'), null);

    assert.equal(sanitizeHttpMediaUrl('https://example.com/a.gif'), 'https://example.com/a.gif');
    assert.equal(sanitizeHttpMediaUrl('http://example.com/a.gif'), 'http://example.com/a.gif');
    assert.equal(sanitizeHttpMediaUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeHttpMediaUrl('data:image/png;base64,AA=='), null);
    assert.equal(sanitizeHttpMediaUrl('blob:https://example.com/1234'), null);
    assert.equal(sanitizeHttpMediaUrl('/rel'), null);
  });

  it('escapes backslashes before pipes in Markdown table cells', () => {
    const md = serializeBlocksToContent([
      {
        id: 't1',
        type: 'table',
        headers: ['A', 'B'],
        alignments: ['left', 'left'],
        rows: [['a\\|b', 'ok']],
      },
    ]);
    assert.ok(md.includes('a\\\\\\|b'), `expected escaped backslash and pipe, got: ${md}`);
  });
});

describe('pure-TS SVG sanitizer, URL escaping, AI key encoding, and CSPRNG tokens', () => {
  it('escapes HTML/CSS metacharacters in display media URLs while keeping safe URLs intact', () => {
    assert.equal(
      sanitizeDisplayMediaUrl("https://example.com/a'b.png?x=1&y=2"),
      'https://example.com/a%27b.png?x=1&y=2',
    );
    assert.equal(
      sanitizeDisplayMediaUrl('https://example.com/space name.png'),
      'https://example.com/space%20name.png',
    );
    assert.equal(
      sanitizeDisplayMediaUrl('https://example.com/a<b>c"d.png'),
      'https://example.com/a%3Cb%3Ec%22d.png',
    );
  });

  it('sanitizes SVGs without DOMParser, stripping active payloads and blocking DOCTYPE', () => {
    const dirty =
      '<svg width="24" height="24" onload="alert(1)" style="color:red">' +
      '<defs><linearGradient id="grad1"/></defs>' +
      '<script>alert(1)</script>' +
      '<foreignObject><div>xss</div></foreignObject>' +
      '<circle cx="12" cy="12" r="10" fill="url(#grad1)" stroke="url(https://evil.test/x)"/>' +
      '<a href="&#106;avascript:alert(1)"><path d="M0 0"/></a>' +
      '<a href="#grad1"><text>Ok &amp; Go</text></a>' +
      '<use xlink:href="https://evil.test/sprite.svg#a"/>' +
      '<use xlink:href="#grad1"/>' +
      '</svg>';
    const clean = sanitizeSvgText(dirty);
    assert.ok(clean.includes('xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(clean.includes('xmlns:xlink="http://www.w3.org/1999/xlink"'));
    assert.ok(clean.includes('<path d="M0 0"/>'));
    assert.ok(clean.includes('fill="url(#grad1)"'));
    assert.ok(clean.includes('href="#grad1"'));
    assert.ok(clean.includes('xlink:href="#grad1"'));
    assert.ok(clean.includes('Ok &amp; Go'));
    assert.ok(!/script|foreignObject|onload|style=|javascript:|evil\.test/i.test(clean), clean);

    assert.throws(() => sanitizeSvgText('<!DOCTYPE svg [<!ENTITY x "y">]><svg/>'), /inválido/i);
    assert.throws(() => sanitizeSvgText('<svg><circle></svg>'), /inválido/i);
    assert.throws(() => sanitizeSvgText('<div>not svg</div>'), /inválido/i);
  });

  it('encodes AI API keys in localStorage and transparently reads legacy plaintext configs', () => {
    const store = new Map<string, string>();
    const prevStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
    try {
      const cfg = createDefaultAiConfig();
      cfg.geminiApiKey = 'AIza-test-secret';
      cfg.otherGeminiKey = 'AIza-other-secret';
      cfg.openaiApiKey = 'sk-test-secret';
      cfg.otherClouds = [{ url: 'https://api.groq.com/openai/v1', key: 'gsk-other-secret', model: 'llama' }];
      saveAiConfig(cfg);

      const raw = store.get(AI_CONFIG_STORAGE_KEY) ?? '';
      assert.ok(raw.length > 0);
      for (const secret of ['AIza-test-secret', 'AIza-other-secret', 'sk-test-secret', 'gsk-other-secret']) {
        assert.equal(raw.includes(secret), false, `secret leaked in localStorage: ${secret}`);
      }

      const loaded = loadAiConfig();
      assert.equal(loaded.geminiApiKey, 'AIza-test-secret');
      assert.equal(loaded.otherGeminiKey, 'AIza-other-secret');
      assert.equal(loaded.openaiApiKey, 'sk-test-secret');
      assert.deepEqual(loaded.otherClouds, cfg.otherClouds);

      // Legacy plaintext JSON still loads seamlessly.
      store.set(
        AI_CONFIG_STORAGE_KEY,
        JSON.stringify({ provider: 'openai', openaiApiKey: 'sk-legacy-plain', otherClouds: [{ url: 'https://x.test/v1', key: 'k-legacy', model: 'm' }] }),
      );
      const legacy = loadAiConfig();
      assert.equal(legacy.openaiApiKey, 'sk-legacy-plain');
      assert.equal(legacy.otherClouds[0]?.key, 'k-legacy');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage });
    }
  });

  it('generates CSPRNG base-36 tokens with expected length and charset', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 32; i += 1) {
      const t = randomToken(8);
      assert.match(t, /^[0-9a-z]{8}$/);
      tokens.add(t);
    }
    assert.equal(tokens.size, 32);
  });
});

describe('Notes on this device that do not open', () => {
  it('are told from notes that were deleted', () => {
    assert.ok(notesAreWhole([createNote({ title: 'a' }), createNote({ title: 'b' })]) && notesAreWhole([]));
    for (const broken of [null, {}, [createNote({ title: 'a' }), null], [createNote({ title: 'a' }), { ...createNote({ title: 'b' }), content: undefined }]]) assert.ok(!notesAreWhole(broken));
  });
});
