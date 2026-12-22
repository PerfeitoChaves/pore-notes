/**
 * The process that speaks. Apart from the server, because a model takes hundreds of
 * megabytes, which go back to the computer when it ends, and because a crash in the
 * voices' library must not take down who saves the notes.
 *
 * Runs inside the voices' folder and names files from there: the library's phonetic half
 * opens files by names in the system's old alphabet, and fails for a user called João.
 */
import { createRequire } from 'node:module';

const { OfflineTts } = createRequire(import.meta.url)('sherpa-onnx-node');

let model = null;
let loaded = '';

function load({ id, kind, tokens, threads }) {
  if (loaded === id) return;
  model = null;
  const shared = { tokens: `shared/${tokens}`, dataDir: 'shared/espeak-ng-data' };
  model = new OfflineTts({
    model: {
      ...(kind === 'kokoro'
        ? { kokoro: { model: `${id}/model.onnx`, voices: `${id}/voices.bin`, lang: 'pt-br', ...shared } }
        : { vits: { model: `${id}/model.onnx`, ...shared } }),
      numThreads: threads,
      provider: 'cpu',
      debug: 0,
    },
    maxNumSentences: 1,
  });
  loaded = id;
}

/** 16-bit mono WAV. */
function wav(samples, sampleRate) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  }
  return out;
}

process.on('message', ({ pack, sid, lang, text }) => {
  try {
    load(pack);
    const start = performance.now();
    const { samples, sampleRate } = model.generate({
      text,
      enableExternalBuffer: false,
      // Without the language, a Brazilian voice would read with whatever accent the model starts with.
      generationConfig: { sid, speed: 1, silenceScale: 0.2, ...(lang ? { extra: { lang } } : {}) },
    });
    if (samples.length === 0) throw new Error('silence');
    const seconds = samples.length / sampleRate;
    process.send({ audio: wav(samples, sampleRate), seconds, speed: (seconds * 1000) / Math.max(1, performance.now() - start) });
  } catch (e) {
    process.send({ error: String(e?.message ?? e) });
  }
});
// The server is gone.
process.on('disconnect', () => process.exit(0));
