/**
 * Downloads a voice the way the app does, for the tests that need one to speak:
 *
 *   node desktop/tests/get-voice.mjs <folder> <pack>
 *   PORE_TEST_VOICES=<folder> npm test
 *
 * It arrives through the app's own code, so by the time this ends it was checked and has
 * spoken on this system. In a GitHub build, the steps that follow find it by themselves. If
 * only the site it comes from failed, that says nothing about the app: the build is warned
 * and goes on, and what needs the voice is passed over.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createNeuralVoice } from '../neural-voice.mjs';

const [folder, id = 'faber'] = process.argv.slice(2);
if (!folder) throw new Error('usage: node desktop/tests/get-voice.mjs <folder> <pack>');

const home = path.resolve(folder);
const voice = createNeuralVoice({ assets: path.resolve(import.meta.dirname, '../../public/voice'), home });
const look = () => voice.status().find((p) => p.id === id);

if (!look()) throw new Error(`no voice ${id}, or no library for this system`);
voice.install(id);
while (['downloading', 'checking'].includes(look().state)) await new Promise((resolve) => setTimeout(resolve, 200));

const { state, error, speed } = look();
if (state === 'ready') {
  console.log(`${id}: ready, ${speed.toFixed(1)}x as fast as it is heard`);
  if (process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV, `PORE_TEST_VOICES=${home}\n`);
} else {
  const site = error === 'network';
  console.log(`${site ? '::warning::' : ''}${id}: ${state} ${error}`);
  process.exitCode = site && process.env.CI ? 0 : 1;
}
voice.close();
