import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// The Capacitor bridge is untyped across the language boundary: a field renamed on one side
// compiles fine on both and only fails on a phone. These checks read both sources instead.
const java = readFileSync(
  new URL('../android/app/src/main/java/app/pore/notes/PoreNativePlugin.java', import.meta.url),
  'utf8',
);
const ts = readFileSync(new URL('../src/lib/poreNative.ts', import.meta.url), 'utf8');
const activity = readFileSync(
  new URL('../android/app/src/main/java/app/pore/notes/MainActivity.java', import.meta.url),
  'utf8',
);

function javaMethod(name: string): string {
  const start = java.indexOf(`public void ${name}(PluginCall call)`);
  assert.ok(start >= 0, `PoreNativePlugin.${name} not found`);
  const next = java.indexOf('@PluginMethod', start);
  return java.slice(start, next < 0 ? undefined : next);
}

describe('Android saveFile bridge', () => {
  const body = javaMethod('saveFile');
  const reads = [...body.matchAll(/call\.getString\("([^"]+)"/g)].map((m) => m[1]);
  const replies = [...body.matchAll(/ret\.put\("([^"]+)"/g)].map((m) => m[1]);
  const call = ts.slice(ts.indexOf('export async function saveNativeFile'));

  it('sends every field the plugin reads', () => {
    assert.deepEqual(new Set(reads), new Set(['dataBase64', 'filename', 'mimeType']));
    const sent = call.slice(call.indexOf('PoreNative.saveFile({'), call.indexOf('});'));
    for (const field of reads) assert.match(sent, new RegExp(`\\b${field}\\b`), `TS does not send ${field}`);
  });

  it('reads the success flag the plugin returns', () => {
    assert.ok(replies.includes('saved'));
    assert.match(call, /res\?\.saved === true/);
  });
});

describe('Android back handler bridge', () => {
  const body = javaMethod('setBackHandler');
  const reads = [...body.matchAll(/call\.getBoolean\("([^"]+)"/g)].map((m) => m[1]);
  const call = ts.slice(ts.indexOf('export function reportNativeBackHandling'));

  it('sends the one flag the plugin reads', () => {
    assert.deepEqual(reads, ['enabled']);
    const sent = call.slice(call.indexOf('PoreNative.setBackHandler({'), call.indexOf('})'));
    assert.match(sent, /\benabled\b/, 'TS does not send enabled');
  });

  it('hands the flag to MainActivity on the main thread', () => {
    assert.match(body, /runOnUiThread\(\(\) -> main\.setPageHandlesBack\(enabled\)\)/);
    assert.match(activity, /\bvoid setPageHandlesBack\(boolean \w+\)/);
  });

  it('keeps the callback on until the page has reported', () => {
    // Before the first report (and after a reload), back behaves as before the bridge.
    assert.match(activity, /private boolean pageHandlesBack = true;/);
    assert.match(activity, /onPageStarted[\s\S]*?setPageHandlesBack\(true\)/);
  });
});
