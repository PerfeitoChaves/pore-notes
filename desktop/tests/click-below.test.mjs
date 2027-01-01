// A click in the empty space under the text writes there, as on paper: four lines below is the same page,
// at the same height, as four times Enter. Where nothing is written, nothing stays in the note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

const PC = { viewport: { width: 1280, height: 900 } };
const PHONE = { viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
const LIVE = ':not(.stage-ghost *)';

async function start(t, options) {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ locale: 'pt-BR', ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(url, { waitUntil: 'load' });
  const rows = page.locator(`.block-row${LIVE}`);
  /** A page and a line that are new move into place: what is measured or pressed on the way is somewhere else. */
  const atRest = () => page.evaluate(async () => {
    const moving = () => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity);
    do {
      await Promise.allSettled(moving().map((a) => a.finished));
      await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
    } while (moving().length);
  });
  const press = async (x, y) => {
    await atRest();
    await (options.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };
  return {
    page, rows, press,
    /** A new page with this text, a line for each, as one types it. */
    write: async (...lines) => {
      await newPage(page);
      await page.keyboard.type('Folha');
      await page.keyboard.press('Enter');
      for (const [i, line] of lines.entries()) {
        if (i) await page.keyboard.press('Enter');
        if (line) await page.keyboard.type(line);
      }
      await rows.nth(lines.length - 1).waitFor();
    },
    /** What is kept of the page that is open. */
    kept: async () => {
      await page.waitForTimeout(900);
      return page.evaluate(() => new Promise((done, fail) => {
        const open = indexedDB.open('pore.data.v1');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const all = [...db.objectStoreNames].map((name) => new Promise((got) => {
            const asked = db.transaction(name).objectStore(name).getAll();
            asked.onsuccess = () => got(asked.result);
          }));
          Promise.all(all).then((found) => {
            db.close();
            const id = localStorage.getItem('pore.active.v1');
            const note = found.flat(3).find((n) => n && n.id === id && typeof n.content === 'string');
            done(note ? { content: note.content, updatedAt: note.updatedAt } : null);
          });
        };
      }));
    },
    middle: async (row) => {
      await atRest();
      const box = await row.boundingBox();
      return [box.x + Math.min(160, box.width / 2), box.y + box.height / 2];
    },
  };
}

for (const [device, options] of [['PC', PC], ['phone', PHONE]]) {
  test(`A click four lines below writes there, as four times Enter (${device})`, { skip, timeout: 60000 }, async (t) => {
    const { page, rows, press, write, kept, middle } = await start(t, options);
    await write('Primeira', '', '', '', 'Quinta');
    const [x, y] = await middle(rows.nth(4));
    const typed = await kept();
    assert.ok(typed, 'the page is kept');

    await write('Primeira');
    await press(x, y);
    await page.keyboard.type('Quinta');
    assert.equal(await rows.count(), 5);
    const [, at] = await middle(rows.nth(4));
    assert.ok(Math.abs(at - y) <= 1, `it is written at ${at}, and the click was at ${y}`);
    assert.equal((await kept()).content, typed.content);
  });
}

test('The lines down to the click are still there when the page is opened again', { skip, timeout: 60000 }, async (t) => {
  const { page, rows, press, write, kept, middle } = await start(t, PC);
  await write('Primeira');
  const [x, y] = await middle(rows.first());
  await press(x, y + 120);
  await page.keyboard.type('Embaixo');
  const lines = await rows.count();
  assert.ok(lines > 3, `${lines} lines`);
  /** How far under the first line the last one is. */
  const down = async () => (await middle(rows.last()))[1] - (await middle(rows.first()))[1];
  const was = await down();
  await kept();
  await page.reload({ waitUntil: 'load' });
  await rows.nth(lines - 1).waitFor();
  assert.equal(await rows.count(), lines);
  const is = await down();
  assert.ok(Math.abs(is - was) <= 1, `it was ${was} under the first line, and is ${is}`);
});

test('A click under the text that comes to nothing leaves the note as it was', { skip, timeout: 60000 }, async (t) => {
  const { page, rows, press, write, kept, middle } = await start(t, PC);
  await write('Primeira');
  const before = await kept();
  const [x, y] = await middle(rows.first());
  await press(x, y + 300);
  const opened = await rows.count();
  assert.ok(opened > 5, `${opened} lines`);
  await press(x, y);
  await page.waitForFunction((live) => document.querySelectorAll(`.block-row${live}`).length === 1, LIVE);
  assert.deepEqual(await kept(), before);

  // One step back from the first word is the note before the click.
  await press(x, y + 300);
  await page.keyboard.type('ops');
  assert.notEqual((await kept()).content, before.content);
  for (let i = 0; i < 4 && (await kept()).content !== before.content; i++) await page.keyboard.press('Control+z');
  assert.equal((await kept()).content, before.content);
});

test('What lets a selection go, or draws one, opens no lines', { skip, timeout: 60000 }, async (t) => {
  const { page, rows, press, write, middle } = await start(t, PC);
  await write('Primeira', 'Segunda');
  const [x, y] = await middle(rows.nth(1));
  await page.keyboard.press('Control+a');
  await page.locator('.block-row--selected').nth(1).waitFor();
  await press(x, y + 250);
  await page.locator('.block-row--selected').first().waitFor({ state: 'detached' });
  assert.equal(await rows.count(), 2, 'a click away from the selected lines');
  await page.mouse.move(x, y + 250);
  await page.mouse.down();
  await page.mouse.move(x + 90, y + 200, { steps: 5 });
  await page.mouse.up();
  assert.equal(await rows.count(), 2, 'a box drawn in the empty space');
  await page.mouse.move(x, y + 250);
  await page.mouse.down();
  await page.mouse.move(x - 60, y - 5, { steps: 8 });
  await page.mouse.up();
  assert.equal(await rows.count(), 2, 'a box drawn over the lines');
});

test('Under a table a click writes too, and the button still adds one line', { skip, timeout: 60000 }, async (t) => {
  const { page, rows, press, write, kept } = await start(t, PC);
  await write('Primeira', '/tabela');
  await page.keyboard.press('Enter');
  const table = page.locator(`.pore-table-editor${LIVE}`);
  await table.waitFor();
  const last = await rows.last().boundingBox();
  await press(last.x + 200, last.y + last.height + 100);
  await page.keyboard.type('Depois da tabela');
  assert.match((await kept()).content, /\|\n\n(\n\n)+Depois da tabela$/);
  const count = await rows.count();
  await page.locator(`.block-append-area${LIVE}`).click();
  await page.keyboard.type('Mais uma');
  assert.equal(await rows.count(), count + 1);
});

test('In Markdown a click under the text writes there too', { skip, timeout: 60000 }, async (t) => {
  const { page, press, write, kept } = await start(t, PC);
  await write('Primeira');
  const before = await kept();
  await page.getByRole('tab', { name: 'Markdown' }).click();
  const field = page.locator(`textarea.body-textarea${LIVE}`);
  await field.waitFor();
  const box = await field.boundingBox();
  const step = await field.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  // Inside the field, and under it.
  for (const line of [4, Math.ceil(box.height / step) + 3]) {
    const y = box.y + step * (line + 0.5);
    await press(box.x + 200, y);
    assert.equal(await field.inputValue(), `Primeira${'\n'.repeat(line)}`);
    assert.deepEqual(await kept(), before, 'nothing written, nothing kept');
    await page.keyboard.type('Ali');
    assert.equal((await kept()).content, `Primeira${'\n'.repeat(line)}Ali`);
    await field.fill('Primeira');
    before.updatedAt = (await kept()).updatedAt;
  }
});

test('The empty space never covers the lines, not even while quick Enters push it down', { skip, timeout: 60000 }, async (t) => {
  const { page, rows, press, write, middle } = await start(t, PC);
  await write('Primeira');
  await middle(rows.first());
  // Each Enter slides what is under the line. Held at their start, the slides add up as on a busy computer.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      for (const a of document.getAnimations()) {
        if (a.playState !== 'running') continue;
        a.pause();
        a.currentTime = 0;
      }
    });
  }
  await page.keyboard.type('Ultima');
  const line = page.locator(`.block-row${LIVE} .rich-line`);
  const box = await line.boundingBox();
  await press(box.x + box.width - 60, box.y + box.height / 2);
  await page.keyboard.type(' linha');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Ultima linha');
});
