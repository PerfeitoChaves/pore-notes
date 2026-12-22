import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  KEY_SOUND_PACKS,
  SAMPLE_RATE,
  kindsOf,
  loudness,
  pitchOf,
  renderKeySound,
  sideOf,
} from '../src/lib/keySound/voices.ts';

const every = KEY_SOUND_PACKS.flatMap(({ id }) => kindsOf(id).map((kind) => ({ id, kind })));

describe('key sounds', () => {
  it('are clean: no clipping, no silence before the hit, no click at the end', () => {
    for (const { id, kind } of every) {
      for (const take of [0, 1, 2]) {
        const name = `${id} ${kind} ${take}`;
        const samples = renderKeySound(id, kind, take);
        const peak = samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
        assert.ok(samples.every(Number.isFinite), `${name} has bad samples`);
        assert.ok(peak > 0.05 && peak < 0.92, `${name} peaks at ${peak}`);
        const first = samples.findIndex((x) => Math.abs(x) > peak * 0.1);
        assert.ok(first / SAMPLE_RATE < 0.006, `${name} starts late`);
        assert.ok(Math.abs(samples[samples.length - 1]) < 0.001, `${name} ends on a step`);
        assert.ok(samples.length / SAMPLE_RATE < 1.1, `${name} is too long`);
      }
    }
  });

  it('are as loud in one pack as in another', () => {
    const keys = KEY_SOUND_PACKS.map(({ id }) => loudness(renderKeySound(id, 'key')));
    assert.ok(Math.max(...keys) / Math.min(...keys) < 1.15, keys.join(' '));
    for (const { id } of KEY_SOUND_PACKS.filter((pack) => kindsOf(pack.id).includes('up'))) {
      assert.ok(loudness(renderKeySound(id, 'up')) < loudness(renderKeySound(id, 'key')) * 0.6);
    }
  });

  it('are the same every time they are drawn, and differ between takes', () => {
    assert.deepEqual(renderKeySound('thock', 'key', 1), renderKeySound('thock', 'key', 1));
    assert.notDeepEqual(renderKeySound('thock', 'key', 1), renderKeySound('thock', 'key', 2));
  });

  it('give each key its voice, and the kalimba only notes that go together', () => {
    assert.equal(pitchOf('thock', 'key', 'KeyA'), pitchOf('thock', 'key', 'KeyA'));
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((letter) => `Key${letter}`);
    const inTune = new Set([0, 2, 4, 7, 9]);
    const notes = letters.map((key) => Math.round(12 * Math.log2(pitchOf('kalimba', 'key', key))) + 5);
    assert.ok(notes.every((note) => inTune.has(note % 12)), notes.join(' '));
    assert.ok(new Set(notes).size >= 6, 'too few different notes');
    assert.equal(pitchOf('kalimba', 'key', ''), 1, 'a password field gives no key, and gets one flat note');
  });

  it('come from the side the key is on', () => {
    assert.ok(sideOf('KeyQ') < -0.8 && sideOf('KeyP') > 0.8);
    assert.ok(Math.abs(sideOf('KeyG')) < 0.3);
    assert.equal(sideOf('Space'), 0);
  });
});
