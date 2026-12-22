import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDayField, describeDay, minutesOf, type DayBlock } from '../src/lib/dayField.ts';

const block = (title: string, start: string, end?: string): DayBlock => ({ key: title, title, start, end });
const busyMinutes = (blocks: DayBlock[], now = 0) =>
  buildDayField(blocks, now).flatMap((h) => h.dots.filter((d) => d.block).map((d) => d.minute));

describe('day field', () => {
  it('reads HH:MM and refuses anything else', () => {
    assert.equal(minutesOf('09:30'), 570);
    assert.equal(minutesOf('24:00'), null);
    assert.equal(minutesOf(''), null);
    assert.equal(minutesOf(undefined), null);
  });

  it('draws four dots an hour from 6h, or from earlier when the day starts earlier', () => {
    const plain = buildDayField([], 12 * 60);
    assert.equal(plain[0].hour, 6);
    assert.equal(plain.length, 18);
    assert.ok(plain.every((h) => h.dots.length === 4));
    assert.equal(buildDayField([block('Voo', '04:20', '05:00')], 12 * 60)[0].hour, 4);
    assert.equal(buildDayField([], 2 * 60)[0].hour, 2);
  });

  it('fills every quarter hour a block touches, and none after it', () => {
    assert.deepEqual(busyMinutes([block('A', '09:10', '10:00')], 720), [540, 555, 570, 585]);
    // No end: half an hour.
    assert.deepEqual(busyMinutes([block('B', '09:00')], 720), [540, 555]);
  });

  it('runs a block that ends tomorrow to midnight', () => {
    const late = block('Plantão', '23:00', '01:00');
    assert.deepEqual(busyMinutes([late], 720), [1380, 1395, 1410, 1425]);
    assert.equal(describeDay([late], 23 * 60 + 10), 'Agora: Plantão, até 01:00.');
  });

  it('marks one dot as now and the ones before it as past', () => {
    const dots = buildDayField([], 11 * 60 + 20).flatMap((h) => h.dots);
    assert.deepEqual(dots.filter((d) => d.now).map((d) => d.minute), [11 * 60 + 15]);
    assert.ok(dots.every((d) => d.past === d.minute < 11 * 60 + 15));
  });

  it('says what is on, what is next, or that nothing is left', () => {
    const day = [block('Dentista', '17:15', '18:00'), block('Backup', '13:00', '15:00')];
    assert.equal(describeDay(day, 11 * 60), 'A seguir: Backup, às 13:00.');
    assert.equal(describeDay(day, 14 * 60), 'Agora: Backup, até 15:00.');
    assert.equal(describeDay(day, 20 * 60), 'Nada mais com hora marcada hoje.');
    assert.equal(describeDay([], 0), 'Nada com hora marcada hoje.');
  });
});
