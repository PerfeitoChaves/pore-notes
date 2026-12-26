// What you write must not be lost: drives the real app, as built for release, in two
// separate browser profiles ("phone" and "PC") that share one in-memory Google Drive.
// Checks that a note typed in one survives a reload, reaches the other, comes back
// edited, and that an edit made offline is sent once the connection returns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skip } from './app.mjs';
import { openDrive, openNote, syncNow, until, waitForText } from './drive-devices.mjs';
import { newPage } from './new-page.mjs';

const TITLE = 'Prompt de teste da sync';
const BODY = 'Texto que nao pode sumir 4821';
const FROM_PC = 'Editado no PC 7310';
const OFFLINE = 'Escrito sem internet 5594';

test('Save and sync: a note survives reload and travels between two devices', { skip, timeout: 300000 }, async (t) => {
  const drive = await openDrive(t);
  const { openDevice, uploads } = drive;
  const driveHas = (text, label) =>
    until(`${label}: "${text}" never reached Drive`, () => uploads.some((u) => u.includes(text)));
  /** Clicks the line holding `anchor` (only the focused line is a text box) and adds a line after it. */
  const typeAfter = async (page, anchor, text) => {
    await page.getByText(anchor).last().click();
    const field = page.locator('[data-rich-line], textarea.body-textarea').first();
    await field.waitFor({ timeout: 10000 });
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type(text);
  };

  // 1. Phone: write a note. It is on screen, on disk (survives a reload) and on Drive.
  const phone = await openDevice('phone');
  await newPage(phone.page);
  await phone.page.keyboard.type(TITLE);
  await phone.page.keyboard.press('Enter');
  await phone.page.keyboard.type(BODY);
  await driveHas(BODY, 'phone → Drive');
  await phone.page.reload({ waitUntil: 'networkidle' });
  await waitForText(phone.page, BODY, 'phone after reload');

  // 2. PC: a fresh profile receives it.
  const pc = await openDevice('pc');
  await openNote(pc.page, TITLE);
  await waitForText(pc.page, BODY, 'PC receives the note');

  // 3. PC edits it, and the phone gets the edit.
  await typeAfter(pc.page, BODY, FROM_PC);
  await driveHas(FROM_PC, 'PC edit → Drive');
  await syncNow(phone.page);
  await waitForText(phone.page, FROM_PC, 'phone receives the PC edit');

  // 4. Phone loses signal, keeps writing, and the text goes out when signal returns.
  await phone.context.setOffline(true);
  await typeAfter(phone.page, FROM_PC, OFFLINE);
  await phone.page.waitForTimeout(3000);
  assert.ok(!uploads.some((u) => u.includes(OFFLINE)), 'nothing can be sent while offline');
  await phone.page.reload({ waitUntil: 'load' });
  await waitForText(phone.page, OFFLINE, 'offline text kept on the phone across a reload');
  await phone.context.setOffline(false);
  await syncNow(phone.page);
  await driveHas(OFFLINE, 'offline edit → Drive after reconnecting');
  await syncNow(pc.page);
  await waitForText(pc.page, OFFLINE, 'PC receives the offline edit');

  assert.deepEqual(drive.errors, [], 'the app threw during the run');
});
