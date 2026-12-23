import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, it } from 'node:test';
import { LocalLines, retuned } from '../src/lib/listen/localVoice.ts';
import { keepsUp, packLine, type VoicePack } from '../src/lib/listen/packs.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the catalogue of voices', () => {
  const { packs } = JSON.parse(read('../public/voice/packs.json'));

  it('pins every download, and brings what the voices share', () => {
    assert.ok(packs.length >= 2);
    for (const pack of packs) {
      assert.match(pack.id, /^[a-z]+$/);
      assert.ok(['kokoro', 'vits'].includes(pack.kind), pack.kind);
      assert.ok(existsSync(new URL(`../public/voice/${pack.tokens}`, import.meta.url)), pack.tokens);
      for (const file of pack.files) {
        assert.match(file.url, /^https:\/\/huggingface\.co\/[\w-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w.-]+$/);
        assert.match(file.sha256, /^[0-9a-f]{64}$/);
        assert.ok(file.bytes > 1e6);
      }
      assert.ok(pack.voices.length > 0);
      assert.equal(pack.voices[0].lang, 'pt-BR');
      for (const voice of pack.voices) {
        assert.match(voice.id, /^\w+$/);
        // One model for every language: each voice says which accent is its own.
        if (pack.kind === 'kokoro') assert.ok(voice.lang.toLowerCase().startsWith(voice.espeak.slice(0, 2)), voice.id);
      }
    }
    for (const file of ['phontab', 'phonindex', 'phondata', 'intonations', 'pt_dict', 'en_dict', 'es_dict', 'lang/roa/pt-BR']) {
      assert.ok(existsSync(new URL(`../public/voice/espeak-ng-data/${file}`, import.meta.url)), file);
    }
  });

  it('is told in the same words by the phone and by the computer', () => {
    const shape = read('../src/lib/listen/packs.ts');
    const body = shape.slice(shape.indexOf('export interface VoicePack {'), shape.indexOf('\n}', shape.indexOf('export interface VoicePack {')));
    const fields = [...body.matchAll(/^  (\w+): /gm)].map((m) => m[1]);
    const phone = read('../android/app/src/main/java/app/pore/notes/PoreNeural.java');
    const computer = read('../desktop/neural-voice.mjs');
    const status = computer.slice(computer.indexOf('function status()'), computer.indexOf('function voices()'));
    for (const field of fields) {
      assert.match(phone, new RegExp(`row\\.put\\("${field}"`), field);
      assert.match(status, new RegExp(`^        ${field}[:,]`, 'm'), field);
    }
    for (const state of ['absent', 'downloading', 'wifi', 'checking', 'ready', 'failed']) assert.match(phone, new RegExp(`"${state}"`), state);
  });

  it('comes from the version of the library that spells Portuguese by itself, on both', () => {
    assert.match(read('../android/app/build.gradle'), /sherpaVersion = '1\.13\.8'/);
    assert.equal(JSON.parse(read('../package.json')).dependencies['sherpa-onnx-node'], '1.13.8');
  });
});

const pack = (patch: Partial<VoicePack>): VoicePack => ({
  id: 'k', name: 'K', about: '', license: '', voice: '', bytes: 353_761_516, done: 0, fits: true, speed: 0, state: 'absent', error: '', ...patch,
});

describe('how a voice stands', () => {
  it('says what matters at each moment', () => {
    assert.equal(packLine(pack({}), 1), '354 MB');
    assert.match(packLine(pack({ fits: false }), 1), /pouca memória/);
    assert.equal(packLine(pack({ state: 'downloading', done: 121e6 }), 1), '121 de 354 MB');
    assert.match(packLine(pack({ state: 'wifi' }), 1), /Wi-Fi/);
    assert.match(packLine(pack({ state: 'failed', error: 'space' }), 1), /espaço/);
    assert.equal(packLine(pack({ state: 'ready', speed: 13 }), 1), 'Pronta');
    assert.match(packLine(pack({ state: 'ready', speed: 2 }), 1), /até 1,6×/);
    assert.match(packLine(pack({ state: 'ready', speed: 2 }), 2), /Lenta/);
  });

  it('knows whether it keeps up with the reading', () => {
    assert.equal(keepsUp(pack({ speed: 0 }), 2), true);
    assert.equal(keepsUp(pack({ speed: 1.1 }), 1), false);
    assert.equal(keepsUp(pack({ speed: 1.3 }), 1), true);
  });
});

describe('lines made before they are needed', () => {
  const real = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = real;
  });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const line = (text: string) => ({ voice: 'pore|a/b', text });

  /** Answers when told to. */
  function server() {
    const asked: Array<{ text: string; answer: (ok: boolean) => void }> = [];
    globalThis.fetch = ((_: string, init: RequestInit) =>
      new Promise((resolve, reject) => {
        const { text } = JSON.parse(String(init.body));
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        asked.push({ text, answer: (ok) => resolve(new Response(ok ? text : null, { status: ok ? 200 : 503 })) });
      })) as typeof fetch;
    return asked;
  }

  it('asks for one at a time, in order', async () => {
    const asked = server();
    const lines = new LocalLines();
    lines.want([line('um'), line('dois')]);
    const first = lines.get(line('um'));
    assert.deepEqual(asked.map((a) => a.text), ['um']);
    asked[0].answer(true);
    assert.equal(new TextDecoder().decode((await first)!), 'um');
    await tick();
    assert.deepEqual(asked.map((a) => a.text), ['um', 'dois']);
  });

  it('answers a line that was let go and wanted again before the server knew', async () => {
    const asked = server();
    const lines = new LocalLines();
    lines.want([line('um')]);
    lines.want([line('dois')]);
    lines.want([line('um')]);
    const again = lines.get(line('um'));
    await tick();
    await tick();
    asked.at(-1)!.answer(true);
    assert.equal(asked.at(-1)!.text, 'um');
    assert.equal((await again)!.byteLength, 2);
  });

  it('tries a failed line again only when asked to', async () => {
    const asked = server();
    const lines = new LocalLines();
    lines.want([line('um')]);
    const first = lines.get(line('um'));
    asked[0].answer(false);
    assert.equal(await first, null);
    lines.want([line('um')]);
    await tick();
    assert.equal(asked.length, 1);
    lines.forgive();
    lines.want([line('um')]);
    assert.equal(asked.length, 2);
  });

  it('changes the tone by saying the sound has more samples a second', () => {
    const wav = new ArrayBuffer(48);
    new DataView(wav).setUint32(24, 24000, true);
    const higher = new DataView(retuned(wav, 1.09));
    assert.equal(higher.getUint32(24, true), 26160);
    assert.equal(higher.getUint32(28, true), 52320);
    assert.equal(new DataView(wav).getUint32(24, true), 24000);
    assert.equal(retuned(wav, 1), wav);
  });
});
