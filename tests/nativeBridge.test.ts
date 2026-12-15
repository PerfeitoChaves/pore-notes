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

function javaMethod(name: string): string {
  const start = java.indexOf(`public void ${name}(PluginCall call)`);
  assert.ok(start >= 0, `PoreNativePlugin.${name} not found`);
  const next = java.indexOf('@PluginMethod', start);
  return java.slice(start, next < 0 ? undefined : next);
}

const javaReads = (name: string) =>
  new Set([...javaMethod(name).matchAll(/call\.getString\("([^"]+)"/g)].map((m) => m[1]));
const javaReplies = (name: string) =>
  new Set([...javaMethod(name).matchAll(/ret\.put\("([^"]+)"/g)].map((m) => m[1]));

/** The text of the `PoreNative.<name>(…)` call inside saveNativeFile. */
function tsCall(name: string): string {
  const fn = ts.slice(ts.indexOf('export async function saveNativeFile'));
  const start = fn.indexOf(`PoreNative.${name}(`);
  assert.ok(start >= 0, `saveNativeFile does not call ${name}`);
  return fn.slice(start, fn.indexOf(')', start) + 1);
}

describe('Android save-file bridge', () => {
  const sends: Record<string, string[]> = {
    appendSaveFile: ['token', 'dataBase64'],
    finishSaveFile: ['token', 'filename', 'mimeType'],
    cancelSaveFile: ['token'],
  };

  for (const [method, fields] of Object.entries(sends)) {
    it(`${method}: the web side sends exactly what the plugin reads`, () => {
      assert.deepEqual(javaReads(method), new Set(fields));
      const call = tsCall(method);
      for (const field of fields) assert.match(call, new RegExp(`\\b${field}\\b`), `TS does not send ${field}`);
    });
  }

  it('beginSaveFile returns the token the web side reads', () => {
    assert.ok(javaReplies('beginSaveFile').has('token'));
    assert.match(ts, /\(\{ token \} = await PoreNative\.beginSaveFile\(\)\)/);
  });

  it('finishSaveFile returns the success flag the web side checks', () => {
    assert.ok(javaReplies('finishSaveFile').has('saved'));
    assert.match(ts, /res\?\.saved === true/);
  });

  it('the old single-shot saveFile is gone from both sides', () => {
    assert.ok(!java.includes('public void saveFile(PluginCall call)'));
    assert.ok(!/PoreNative\.saveFile\(/.test(ts));
  });
});
