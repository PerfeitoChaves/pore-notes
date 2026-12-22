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

describe('Android reading-screen bridge', () => {
  const body = javaMethod('setReading');
  const reads = [...body.matchAll(/call\.getBoolean\("([^"]+)"/g)].map((m) => m[1]);

  it('sends exactly the flags the plugin reads', () => {
    assert.deepEqual(reads, ['keepAwake', 'fullScreen']);
    const call = ts.slice(ts.indexOf('PoreNative.setReading({'));
    const sent = call.slice(0, call.indexOf('})'));
    for (const flag of reads) assert.match(sent, new RegExp(`\\b${flag}\\b`), `TS does not send ${flag}`);
  });

  it('touches the window on the main thread and can undo both', () => {
    assert.match(body, /runOnUiThread/);
    assert.match(body, /addFlags\(WindowManager\.LayoutParams\.FLAG_KEEP_SCREEN_ON\)/);
    assert.match(body, /clearFlags\(WindowManager\.LayoutParams\.FLAG_KEEP_SCREEN_ON\)/);
    assert.match(body, /bars\.hide\(/);
    assert.match(body, /bars\.show\(/);
  });
});
