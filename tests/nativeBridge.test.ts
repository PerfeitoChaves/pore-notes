import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// The Capacitor bridge is untyped across the language boundary: a field renamed on one side
// compiles fine on both and only fails on a phone. These checks read both sources instead.
// On Windows, git writes them with CRLF.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const java = read('../android/app/src/main/java/app/pore/notes/PoreNativePlugin.java');
const ts = read('../src/lib/poreNative.ts');
const activity = read('../android/app/src/main/java/app/pore/notes/MainActivity.java');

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

describe('Android window-colour bridge', () => {
  const body = javaMethod('setFrame');

  it('sends exactly what the plugin reads', () => {
    const reads = [...body.matchAll(/call\.get(?:String|Boolean)\("([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(reads, ['color', 'dark']);
    const call = ts.slice(ts.indexOf('PoreNative.setFrame({'));
    const sent = call.slice(0, call.indexOf('})'));
    for (const field of reads) assert.match(sent, new RegExp(`\\b${field}\\b`), `TS does not send ${field}`);
  });

  it('paints on the main thread, and again after Android changes the look of the window', () => {
    assert.match(body, /runOnUiThread\(this::paintFrame\)/);
    assert.match(java, /handleOnConfigurationChanged[\s\S]*?post\(this::paintFrame\)/);
  });
});

describe('Android reading-aloud bridge', () => {
  const plugin = read('../android/app/src/main/java/app/pore/notes/PoreSpeechPlugin.java');
  const service = read('../android/app/src/main/java/app/pore/notes/PoreSpeechService.java');
  const speaker = read('../src/lib/listen/nativeSpeaker.ts');
  const shapes = read('../src/lib/listen/speaker.ts');
  const manifest = read('../android/app/src/main/AndroidManifest.xml');
  const contract = speaker.slice(speaker.indexOf('interface PoreSpeechContract'), speaker.indexOf('const PoreSpeech ='));
  const shape = (name: string) => {
    const from = shapes.indexOf(`export interface ${name} {`);
    assert.ok(from >= 0, `${name} not found`);
    return shapes.slice(from, shapes.indexOf('\n}', from));
  };

  it('has every method on both sides, reading the fields that are sent', () => {
    assert.match(plugin, /@CapacitorPlugin\(name = "PoreSpeech"\)/);
    assert.match(activity, /registerPlugin\(PoreSpeechPlugin\.class\)/);
    const methods = [...contract.matchAll(/^  (\w+)\((?:options: \{([^}]*)\})?\): Promise/gm)];
    assert.equal(methods.length, 15);
    for (const [, name, options = ''] of methods) {
      const at = plugin.indexOf(`public void ${name}(PluginCall call)`);
      assert.ok(at >= 0, `PoreSpeechPlugin.${name} not found`);
      const end = plugin.indexOf('@PluginMethod', at);
      const reads = [...plugin.slice(at, end < 0 ? undefined : end).matchAll(/call\.get\w+\("(\w+)"/g)].map((m) => m[1]);
      const sends = [...options.matchAll(/(\w+):/g)].map((m) => m[1]);
      assert.deepEqual(reads.sort(), sends.sort(), name);
    }
  });

  it('agrees on what a line, a cast and an event are made of', () => {
    const queue = service.slice(service.indexOf('static final class Cue') >= 0 ? service.indexOf('static final class Cue') : service.indexOf('class Cue'));
    const cueReads = [...queue.slice(0, queue.indexOf('\n    }\n')).matchAll(/\.(?:get|opt)\w+\("(\w+)"/g)].map((m) => m[1]);
    const cueSends = [...shape('Cue').matchAll(/^  (\w+): /gm)].map((m) => m[1]);
    assert.deepEqual(cueReads.sort(), cueSends.sort());
    for (const field of [...shape('CueVoice').matchAll(/^  (\w+): /gm), ...shape('About').matchAll(/^  (\w+): /gm)]) {
      assert.match(service, new RegExp(`opt\\w+\\("${field[1]}"`), field[1]);
    }
    for (const type of ['line', 'playing', 'waiting', 'released', 'fallback', 'quiet']) {
      assert.match(service, new RegExp(`"${type}"`), type);
      assert.match(speaker, new RegExp(`case '${type}'`), type);
    }
    for (const field of ['id', 'duration', 'words', 'why', 'message', 'reading']) assert.match(service, new RegExp(`put\\("${field}"`), field);
    for (const [, why] of service.matchAll(/(?:quiet|shutDown)\("(\w+)"/g)) {
      if (why !== 'released') assert.match(shapes, new RegExp(`\\| '${why}'`), why);
    }
  });

  it('may go on with the screen off, and may see the phone’s voices', () => {
    assert.match(manifest, /<service[\s\S]*?android:name="\.PoreSpeechService"[\s\S]*?android:foregroundServiceType="mediaPlayback"/);
    for (const permission of ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'WAKE_LOCK']) {
      assert.match(manifest, new RegExp(`android\\.permission\\.${permission}"`), permission);
    }
    assert.match(manifest, /<queries>[\s\S]*android\.intent\.action\.TTS_SERVICE/);
  });
});

describe('What leaves the app', () => {
  it('goes through the ways that work on a phone', () => {
    // An Android WebView has no downloads for a link to a blob, and window.print() does nothing in it.
    const alone: string[] = [];
    for (const name of readdirSync(new URL('../src', import.meta.url), { recursive: true, encoding: 'utf8' })) {
      const file = name.replaceAll('\\', '/');
      if (!/\.tsx?$/.test(file) || file === 'lib/mediaStore.ts' || file === 'lib/poreNative.ts') continue;
      if (/\.download = |window\.print\(/.test(read(`../src/${file}`))) alone.push(file);
    }
    assert.deepEqual(alone, []);
  });

  it('prints with the title that the app gives', () => {
    assert.match(ts, /PoreNative\.printPage\(\{ title/);
    assert.ok(javaReads('printPage').has('title'));
    assert.match(javaMethod('printPage'), /createPrintDocumentAdapter/);
  });
});

describe('Android home-screen widgets bridge', () => {
  const sent = (method: string) => new RegExp(`PoreNative\\.${method}\\(\\{([^}]*(?:\\[[^\\]]*\\])?[^}]*)\\}`).exec(ts)?.[1] ?? '';
  const reads = (method: string) => [...javaMethod(method).matchAll(/call\.get(?:String|Array|Object)\("([^"]+)"/g)].map((m) => m[1]).sort();

  it('the web side sends exactly what the plugin reads', () => {
    assert.deepEqual(reads('updateHomeWidgets'), ['packet', 'settled']);
    assert.match(sent('updateHomeWidgets'), /\bpacket:.*\bsettled:/);
    assert.deepEqual(reads('saveWidgetIcons'), ['icons']);
    assert.match(sent('saveWidgetIcons'), /\bicons\b/);
  });

  it('what was done on the home screen comes under the name the web side reads', () => {
    assert.ok(javaReplies('readWidgetInbox').has('entries'));
    assert.match(ts, /res\?\.entries/);
  });

  it('what is done there with the app in sight is told under the name the web side hears', () => {
    const told = [...java.matchAll(/notifyListeners\("([^"]+)"/g)].map((m) => m[1]).sort();
    const heard = [...ts.matchAll(/PoreNative\.addListener\('([^']+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(told, heard);
    assert.ok(told.includes('homeScreenEntry'));
  });

  it('every page that a widget opens is one the web side knows', () => {
    const folder = new URL('../android/app/src/main/java/app/pore/notes/', import.meta.url);
    const asked = readdirSync(folder).flatMap((file) =>
      [...read(`../android/app/src/main/java/app/pore/notes/${file}`).matchAll(/PoreWidgets\.open\([^,]+, "([^"]+)"\)/g)].map((m) => m[1]));
    const known = new Set([.../kind: 'shortcut';\s+target: ([^;]+);/.exec(ts)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
    assert.ok(asked.length >= 7, asked.join());
    assert.deepEqual(asked.filter((target) => !known.has(target)), []);
  });
});

describe('Android automatic copies bridge', () => {
  const sends: Record<string, string[]> = {
    keepCopy: ['filename', 'token'],
    readCopy: ['filename', 'length', 'offset'],
    removeCopies: ['filenames'],
    listCopies: [],
  };
  const shelf = read('../src/lib/copyShelf.ts');

  for (const [method, fields] of Object.entries(sends)) {
    it(`${method}: the web side sends exactly what the plugin reads`, () => {
      const reads = [...javaMethod(method).matchAll(/call\.get(?:String|Int|Array)\("([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(reads.sort(), fields);
      const start = shelf.indexOf(`PoreNative.${method}(`);
      assert.ok(start >= 0, `copyShelf does not call ${method}`);
      const call = shelf.slice(start, shelf.indexOf(')', start) + 1);
      for (const field of fields) assert.match(call, new RegExp(`\\b${field}\\b`), `TS does not send ${field}`);
    });
  }

  it('the answers the web side reads are the ones the plugin gives', () => {
    for (const field of ['available', 'copies']) assert.ok(javaReplies('listCopies').has(field), field);
    assert.ok(javaReplies('readCopy').has('dataBase64'));
  });
});
