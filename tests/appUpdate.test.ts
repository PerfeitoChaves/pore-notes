import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkIsDue, isNewer, noticeOf, readRelease, updatePlace } from '../src/lib/appUpdate.ts';

const HOUR = 60 * 60 * 1000;
const at = (tag: string, file: string) =>
  `https://github.com/PerfeitoChaves/pore-notes/releases/download/${tag}/${file}`;
const release = (tag: string, files: string[], more: Record<string, unknown> = {}) => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  assets: files.map((name) => ({ name, state: 'uploaded', browser_download_url: at(tag, name) })),
  ...more,
});

describe('a new version of the app', () => {
  it('compares versions as numbers, not as text', () => {
    assert.equal(isNewer('1.0.1000', '1.0.999'), true);
    assert.equal(isNewer('1.0.99', '1.0.241'), false);
    assert.equal(isNewer('1.1.0', '1.0.999'), true);
    assert.equal(isNewer('1.0.241', '1.0.241'), false);
  });

  it('never calls anything newer than a version it cannot read', () => {
    assert.equal(isNewer('1.0.300', 'local'), false);
    assert.equal(isNewer('latest', '1.0.1'), false);
  });

  it('gives each device its own file', () => {
    const both = release('v1.0.300', ['Pore.apk', 'Pore-Setup.exe']);
    assert.deepEqual(readRelease(both, 'android'), { version: '1.0.300', url: at('v1.0.300', 'Pore.apk') });
    assert.deepEqual(readRelease(both, 'windows'), { version: '1.0.300', url: at('v1.0.300', 'Pore-Setup.exe') });
  });

  it('says nothing on the PC while only the APK is out: the EXE comes some minutes later', () => {
    assert.equal(readRelease(release('v1.0.300', ['Pore.apk']), 'windows'), null);
    const half = release('v1.0.300', ['Pore.apk', 'Pore-Setup.exe']);
    half.assets[1].state = 'starter';
    assert.equal(readRelease(half, 'windows'), null);
  });

  it('only offers a file of this very project and version', () => {
    for (const url of [
      'https://github.com/alguem/pore-notes/releases/download/v1.0.300/Pore.apk',
      'http://github.com/PerfeitoChaves/pore-notes/releases/download/v1.0.300/Pore.apk',
      'https://github.com.example.com/PerfeitoChaves/pore-notes/releases/download/v1.0.300/Pore.apk',
      at('v1.0.299', 'Pore.apk'),
      'javascript:alert(1)',
    ]) {
      const odd = release('v1.0.300', ['Pore.apk']);
      odd.assets[0].browser_download_url = url;
      assert.equal(readRelease(odd, 'android'), null, url);
    }
  });

  it('takes no draft, no trial and no answer of another shape', () => {
    assert.equal(readRelease(release('v1.0.300', ['Pore.apk'], { draft: true }), 'android'), null);
    assert.equal(readRelease(release('v1.0.300', ['Pore.apk'], { prerelease: true }), 'android'), null);
    assert.equal(readRelease(release('nightly', ['Pore.apk']), 'android'), null);
    for (const odd of [null, 'x', [], {}, { tag_name: 'v1.0.1', assets: 'x' }]) assert.equal(readRelease(odd, 'android'), null);
  });

  it('asks once a day, and again when the clock went back', () => {
    const now = 1_800_000_000_000;
    assert.equal(checkIsDue({ on: true }, now), true);
    assert.equal(checkIsDue({ on: true, checkedAt: now - 23 * HOUR }, now), false);
    assert.equal(checkIsDue({ on: true, checkedAt: now - 24 * HOUR }, now), true);
    assert.equal(checkIsDue({ on: true, checkedAt: now + HOUR }, now), true);
    assert.equal(checkIsDue({ on: false }, now), false);
  });

  it('tells of a version until it is installed or put away, and then of the next one', () => {
    const latest = { version: '1.0.300', url: at('v1.0.300', 'Pore.apk') };
    assert.deepEqual(noticeOf({ on: true, latest }, '1.0.299'), latest);
    assert.equal(noticeOf({ on: true, latest }, '1.0.300'), null);
    assert.equal(noticeOf({ on: true, latest, putAway: '1.0.300' }, '1.0.299'), null);
    assert.deepEqual(noticeOf({ on: true, latest, putAway: '1.0.299' }, '1.0.298'), latest);
    assert.equal(noticeOf({ on: false, latest }, '1.0.299'), null);
  });

  it('exists only where there is a file to install: the phone app and the app on Windows', () => {
    const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140';
    const linux = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140';
    assert.equal(updatePlace({ version: '1.0.3', android: true, localServer: false, userAgent: linux }), 'android');
    assert.equal(updatePlace({ version: '1.0.3', android: false, localServer: true, userAgent: windows }), 'windows');
    assert.equal(updatePlace({ version: '1.0.3', android: false, localServer: true, userAgent: linux }), null);
    assert.equal(updatePlace({ version: '1.0.3', android: false, localServer: false, userAgent: windows }), null, 'on the web');
    assert.equal(updatePlace({ version: 'local', android: true, localServer: false, userAgent: linux }), null, 'a build of mine');
  });
});
