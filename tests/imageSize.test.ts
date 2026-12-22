import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readImageSize } from '../src/lib/imageSize.ts';

const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const be16 = (n: number) => [n >> 8, n & 255];
const be32 = (n: number) => [0, 0, ...be16(n)];
const le16 = (n: number) => [n & 255, n >> 8];
/** Padded the way a real file goes on after its header. */
const file = (...bytes: number[]) => new Uint8Array([...bytes, ...new Array(40).fill(0)]);

const segment = (marker: number, body: number[]) => [0xff, marker, ...be16(body.length + 2), ...body];
const frame = (width: number, height: number) => segment(0xc0, [8, ...be16(height), ...be16(width), 3, 1, 17, 0]);
const exif = (orientation: number) =>
  segment(0xe1, [
    ...text('Exif'), 0, 0, ...text('MM'), 0, 42, ...be32(8),
    ...be16(1), ...be16(0x0112), ...be16(3), ...be32(1), ...be16(orientation), 0, 0,
  ]);

describe('picture size from the file header', () => {
  it('reads PNG and GIF', () => {
    const png = file(0x89, ...text('PNG'), 13, 10, 26, 10, ...be32(13), ...text('IHDR'), ...be32(1920), ...be32(1080));
    assert.deepEqual(readImageSize(png), { width: 1920, height: 1080 });
    assert.deepEqual(readImageSize(file(...text('GIF89a'), ...le16(320), ...le16(180))), { width: 320, height: 180 });
  });

  it('reads JPEG past the tables that share the frame markers', () => {
    const jpeg = file(0xff, 0xd8, ...segment(0xc4, [0, 9, 9, 9, 9, 9, 9, 9]), ...frame(4000, 3000));
    assert.deepEqual(readImageSize(jpeg), { width: 4000, height: 3000 });
  });

  it('turns a photo the way the phone was held', () => {
    assert.deepEqual(readImageSize(file(0xff, 0xd8, ...exif(6), ...frame(4000, 3000))), { width: 3000, height: 4000 });
    assert.deepEqual(readImageSize(file(0xff, 0xd8, ...exif(3), ...frame(4000, 3000))), { width: 4000, height: 3000 });
  });

  it('reads the three kinds of WebP', () => {
    const riff = (kind: string, body: number[]) => file(...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text(kind), 0, 0, 0, 0, ...body);
    assert.deepEqual(readImageSize(riff('VP8X', [0, 0, 0, 0, ...le16(799), 0, ...le16(599), 0])), { width: 800, height: 600 });
    assert.deepEqual(readImageSize(riff('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, ...le16(640), ...le16(480)])), { width: 640, height: 480 });
    const bits = (300 - 1) | ((200 - 1) << 14);
    assert.deepEqual(readImageSize(riff('VP8L', [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24])), { width: 300, height: 200 });
  });

  it('gives up on anything else instead of guessing', () => {
    assert.equal(readImageSize(file(...text('<svg xmlns="http://www.w3.org/2000/svg">'))), null);
    assert.equal(readImageSize(new Uint8Array(4)), null);
    assert.equal(readImageSize(file(0xff, 0xd8, 0xff, 0xe0, 0, 0)), null);
  });
});
