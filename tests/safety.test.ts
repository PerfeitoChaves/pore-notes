import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  hasPdfMagic,
  isSafeLinkUrl,
  isSvgMedia,
  normalizeMimeType,
} from '../src/lib/mediaSafety.ts';

describe('media and link safety guards', () => {
  it('normalizes MIME parameters and detects SVG files', () => {
    assert.equal(normalizeMimeType('image/svg+xml; charset=utf-8'), 'image/svg+xml');
    assert.equal(isSvgMedia('IMAGE/SVG+XML;charset=UTF-8', 'icon.png'), true);
    assert.equal(isSvgMedia('image/png', 'Diagram.SVG'), true);
    assert.equal(isSvgMedia('image/png', 'photo.png'), false);
  });

  it('verifies %PDF- magic header bytes before opening PDFs', async () => {
    const valid = new Blob(['%PDF-1.7\n1 0 obj'], { type: 'application/pdf' });
    const fakeHtml = new Blob(['<html><script>alert(1)</script></html>'], { type: 'application/pdf' });
    assert.equal(await hasPdfMagic(valid), true);
    assert.equal(await hasPdfMagic(fakeHtml), false);
    assert.equal(await hasPdfMagic(new Blob(['%PD'])), false);
  });

  it('allows only safe http(s) and mailto URLs', () => {
    assert.equal(isSafeLinkUrl('https://example.com/path?a=1'), true);
    assert.equal(isSafeLinkUrl('http://example.com'), true);
    assert.equal(isSafeLinkUrl('mailto:user@example.com'), true);

    assert.equal(isSafeLinkUrl('javascript:alert(1)'), false);
    assert.equal(isSafeLinkUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeLinkUrl('vbscript:msgbox(1)'), false);
    assert.equal(isSafeLinkUrl('file:///etc/passwd'), false);
    assert.equal(isSafeLinkUrl('https://evil.com/\nfoo'), false);
    assert.equal(isSafeLinkUrl('   '), false);
  });
});
