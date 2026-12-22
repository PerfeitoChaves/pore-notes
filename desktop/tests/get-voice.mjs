/**
 * Downloads a voice the way the app does, for the tests that need one to speak:
 *
 *   node desktop/tests/get-voice.mjs <folder> <pack>
 *
 * It arrives through the app's own code, so it was checked and has spoken on this system by
 * the time this ends. Ends with 3 when only the site failed: that says nothing about the app.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNeuralVoice } from '../neural-voice.mjs';

const [folder, id = 'faber'] = process.argv.slice(2);
if (!folder) throw new Error('usage: node desktop/tests/get-voice.mjs <folder> <pack>');

const assets = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/voice');
const voice = createNeuralVoice({ assets, home: path.resolve(folder) });
const look = () => voice.status().find((p) => p.id === id);

if (!look()) throw new Error(`no voice ${id}, or no library for this system`);
voice.install(id);
while (['downloading', 'checking'].includes(look().state)) await new Promise((resolve) => setTimeout(resolve, 200));

const { state, error, speed } = look();
if (state === 'ready') {
  const wav = await voice.say(`pore|${id}/${id}`, 'Clara fechou o livro devagar.');
  const seconds = (wav.length - 44) / 2 / wav.readUInt32LE(24);
  if (!(seconds > 1 && seconds < 6)) throw new Error(`it said a short sentence in ${seconds} s`);
  console.log(`${id}: ready, a sentence took ${seconds.toFixed(1)} s to hear${speed ? `, made ${speed.toFixed(1)}x faster than that` : ''}`);
} else {
  console.error(`${id}: ${state} ${error}`);
  process.exitCode = error === 'network' ? 3 : 1;
}
voice.close();
