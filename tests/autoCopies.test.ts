import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { copiesToDrop, copyIsDue, copyName, readCopyName, type CopyFile } from '../src/lib/autoCopies.ts';

const day = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m - 1, d, h, min);
const auto = (when: Date, size = 10): CopyFile => ({ name: copyName('copia', when), size });
const before = (when: Date, size = 10): CopyFile => ({ name: copyName('antes', when), size });
const RULE = { days: 3, weeks: 3, before: 2, room: 1000 };

describe('the automatic copies', () => {
  it('carry the local day and time in the name, and are read back from it', () => {
    assert.equal(copyName('copia', new Date(2027, 0, 5, 7, 4, 9)), 'pore-copia-2027-01-05-070409.zip');
    assert.deepEqual(readCopyName('pore-antes-2027-01-05-070409.zip'), { kind: 'antes', at: new Date(2027, 0, 5, 7, 4, 9) });
  });

  it('take no other file for one of theirs', () => {
    for (const name of ['pore-backup-2027-01-05.zip', 'pore-copia-2027-01-05-070409.zip.part', 'pore-copia-2027-13-05-070409.zip',
      '../pore-copia-2027-01-05-070409.zip', 'pore-copia-2027-02-31-070409.zip']) assert.equal(readCopyName(name), null, name);
  });

  it('are made once a day', () => {
    assert.equal(copyIsDue([], day(2027, 1, 5)), true);
    assert.equal(copyIsDue([auto(day(2027, 1, 5, 0, 1))], day(2027, 1, 5, 23, 59)), false);
    assert.equal(copyIsDue([auto(day(2027, 1, 4, 23, 59))], day(2027, 1, 5, 0, 1)), true);
    assert.equal(copyIsDue([before(day(2027, 1, 5))], day(2027, 1, 5)), true, 'one made before a restore is not the copy of the day');
  });

  it('keep the last days and, before those, one of each week', () => {
    const all = Array.from({ length: 40 }, (_, i) => auto(day(2027, 3, 31 - i)));
    const dropped = new Set(copiesToDrop(all, RULE));
    const kept = all.filter(({ name }) => !dropped.has(name)).map(({ name }) => name.slice(11, 21));
    // 31/03/2027 is a Wednesday. The weeks begin on Monday: the newest of each of the three before it.
    assert.deepEqual(kept, ['2027-03-31', '2027-03-30', '2027-03-29', '2027-03-28', '2027-03-21', '2027-03-14']);
  });

  it('keep only the newest of a day', () => {
    const [early, late] = [auto(day(2027, 1, 5, 8)), auto(day(2027, 1, 5, 20))];
    assert.deepEqual(copiesToDrop([early, late], RULE), [early.name]);
  });

  it('count days that have a copy, so a month without opening the app costs none', () => {
    const all = [auto(day(2027, 1, 1)), auto(day(2027, 1, 2)), auto(day(2027, 3, 20))];
    assert.deepEqual(copiesToDrop(all, RULE), []);
  });

  it('make room by letting go of the oldest, and always keep two', () => {
    const all = [auto(day(2027, 1, 3), 600), auto(day(2027, 1, 4), 600), auto(day(2027, 1, 5), 600)];
    assert.deepEqual(copiesToDrop(all, RULE), [all[0].name]);
  });

  it('keep the last two made before a restore, apart from the others', () => {
    const all = [before(day(2027, 1, 1)), before(day(2027, 1, 2)), before(day(2027, 1, 3)), auto(day(2027, 1, 4))];
    assert.deepEqual(copiesToDrop(all, RULE), [all[0].name]);
  });

  it('never let go of a file that is not one of theirs', () => {
    assert.deepEqual(copiesToDrop([{ name: 'tcc.zip', size: 5000 }, auto(day(2027, 1, 5))], RULE), []);
  });
});
