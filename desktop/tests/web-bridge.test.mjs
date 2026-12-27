import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import zlib from 'node:zlib';
import {
  assertSafePublicUrl,
  extractLinkPreview,
  handleIcsFetch,
  handleLinkPreview,
  isPrivateOrReservedIp,
  requestOnce,
  safeLookup,
} from '../web-bridge.mjs';

describe('isPrivateOrReservedIp', () => {
  const blocked = [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fe80::1%eth0',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '0:0:0:0:0:ffff:7f00:1',
    '::127.0.0.1',
    '::7f00:1',
    '::ffff:c0a8:1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    '[::1]',
    'not-an-ip',
    '',
  ];
  for (const ip of blocked) {
    it(`blocks ${JSON.stringify(ip)}`, () => assert.equal(isPrivateOrReservedIp(ip), true));
  }

  const allowed = ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'];
  for (const ip of allowed) {
    it(`allows ${ip}`, () => assert.equal(isPrivateOrReservedIp(ip), false));
  }
});

describe('assertSafePublicUrl', () => {
  const rejected = [
    'file:///etc/passwd',
    'ftp://example.com/',
    'http://localhost/',
    'http://localhost./',
    'http://app.localhost/',
    'http://printer.local./',
    'http://metadata.internal./',
    'http://printer.local/',
    'http://metadata.internal/',
    'http://127.0.0.1/',
    'http://2130706433/', // 127.0.0.1 written as one number
    'http://0x7f.1/',
    'http://[::1]/',
    'http://[::ffff:7f00:1]/',
    'http://169.254.169.254/latest/meta-data/',
    'https://user:secret@example.com/',
    'not a url',
  ];
  for (const url of rejected) {
    it(`rejects ${url}`, async () => {
      await assert.rejects(assertSafePublicUrl(url));
    });
  }

  it('accepts a public https URL without resolving it first', async () => {
    assert.equal(await assertSafePublicUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  });
});

/** Local HTTP server whose handler each test sets. */
let server;
let port;
let hits = 0;
let handler = (_req, res) => res.end('ok');

before(async () => {
  server = http.createServer((req, res) => {
    hits += 1;
    handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

describe('safeLookup (checked when the socket connects)', () => {
  it('refuses a hostname that resolves to loopback', async () => {
    const err = await new Promise((resolve) => safeLookup('localhost', {}, (e) => resolve(e)));
    assert.equal(err?.code, 'EPORE_BLOCKED');
  });

  it('never connects when a hostname resolves to a private address', async () => {
    const before = hits;
    await assert.rejects(requestOnce(`http://localhost:${port}/`, { maxBytes: 1024 }), { code: 'EPORE_BLOCKED' });
    assert.equal(hits, before, 'the local server must not receive the request');
  });
});

describe('requestOnce', () => {
  const base = () => `http://127.0.0.1:${port}`;

  it('applies the size limit to the decompressed body (gzip bomb)', async () => {
    const bomb = zlib.gzipSync(Buffer.alloc(20 * 1024 * 1024));
    assert.ok(bomb.length < 100 * 1024, 'the compressed payload is small');
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/calendar', 'Content-Encoding': 'gzip' });
      res.end(bomb);
    };
    await assert.rejects(
      requestOnce(`${base()}/bomb.ics`, { maxBytes: 1024 * 1024, mode: 'full', tooLargeMessage: 'grande demais' }),
      /grande demais/,
    );
  });

  it('decompresses brotli bodies', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/calendar', 'Content-Encoding': 'br' });
      res.end(zlib.brotliCompressSync(Buffer.from('BEGIN:VCALENDAR\nEND:VCALENDAR\n')));
    };
    const result = await requestOnce(`${base()}/cal.ics`, { maxBytes: 1024, mode: 'full' });
    assert.equal(result.buffer.toString('utf8'), 'BEGIN:VCALENDAR\nEND:VCALENDAR\n');
  });

  it('in head mode stops at </head>, even when it is split across chunks', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.write('<html><head><title>Oi</title></he');
      setTimeout(() => {
        res.write('ad><body>');
        // The body keeps streaming; head mode must not wait for it.
        const timer = setInterval(() => res.write('x'.repeat(4096)), 5);
        res.on('close', () => clearInterval(timer));
      }, 20);
    };
    const result = await requestOnce(`${base()}/page`, { maxBytes: 1024 * 1024, mode: 'head' });
    const text = result.buffer.toString('utf8');
    assert.match(text, /<title>Oi<\/title><\/head>/);
    assert.ok(text.length < 4096, `read only the head (${text.length} bytes)`);
  });

  it('in head mode truncates at maxBytes instead of failing', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<html><head>${'y'.repeat(10_000)}`);
    };
    const result = await requestOnce(`${base()}/huge-head`, { maxBytes: 2048, mode: 'head' });
    assert.equal(result.buffer.length, 2048);
  });

  it('in head mode skips bodies that are not HTML', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(Buffer.alloc(50_000));
    };
    const result = await requestOnce(`${base()}/img.png`, { maxBytes: 1024, mode: 'head' });
    assert.equal(result.contentType, 'image/png');
    assert.equal(result.buffer.length, 0);
  });

  it('returns redirects without following them', async () => {
    handler = (_req, res) => {
      res.writeHead(302, { Location: 'http://127.0.0.1/elsewhere' });
      res.end();
    };
    const result = await requestOnce(`${base()}/go`, { maxBytes: 1024 });
    assert.equal(result.status, 302);
    assert.equal(result.location, 'http://127.0.0.1/elsewhere');
  });

  it('in full mode does not read error bodies', async () => {
    handler = (_req, res) => {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('not found'.repeat(1000));
    };
    const result = await requestOnce(`${base()}/missing`, { maxBytes: 16, mode: 'full' });
    assert.equal(result.status, 404);
    assert.equal(result.buffer.length, 0);
  });
});

describe('route handlers', () => {
  const capture = () => {
    const out = {};
    const send = (_res, code, payload) => {
      out.code = code;
      out.payload = payload;
    };
    return { out, send };
  };

  it('link preview answers 400 for private and credentialed URLs', async () => {
    for (const url of ['http://127.0.0.1:1/', 'http://[::1]/', 'https://a:b@example.com/']) {
      const { out, send } = capture();
      await handleLinkPreview({}, url, send);
      assert.equal(out.code, 400, url);
      assert.equal(out.payload.ok, false);
    }
  });

  it('link preview refuses a hostname that resolves to loopback', async () => {
    const { out, send } = capture();
    const before = hits;
    await handleLinkPreview({}, `http://localhost.:${port}/`, send);
    assert.equal(out.code, 400);
    assert.equal(out.payload.ok, false);
    assert.match(out.payload.error, /locais ou internos|privado|reservado|resolver/);
    assert.equal(hits, before, 'the local server must not receive the request');
  });

  it('calendar subscription refuses private addresses', async () => {
    const { out, send } = capture();
    await handleIcsFetch({}, 'webcal://192.168.0.1/cal.ics', send);
    assert.equal(out.payload.ok, false);
    assert.match(out.payload.error, /privado|reservado/);
  });

  it('extractLinkPreview decodes basic HTML entities in a single pass', () => {
    const preview = extractLinkPreview(
      '<html><head><title>&amp;lt;script&amp;gt;ok&amp;lt;/script&amp;gt;</title></head></html>',
      'https://example.com/',
      'text/html',
    );
    assert.equal(preview.title, '&lt;script&gt;ok&lt;/script&gt;');
  });
});
