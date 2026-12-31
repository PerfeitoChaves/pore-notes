// Where things end up in Finanças and Eventos, in each view and each width: a sum is not broken in
// two lines, a bar is a bar, and nothing leaves the screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardPage, openApp, skip } from './app.mjs';
import { EVENT_VIEWS, FINANCE_VIEWS, HUBS_NOW, openHubs, openView } from './hubs.mjs';

/** What is out of place in the page that is open. */
const faultsOf = () => {
  const faults = new Set();
  const root = document.querySelector('.fin-page:not(.stage-ghost *), .ev-page:not(.stage-ghost *)');
  const name = (el) => `.${[...el.classList].join('.') || el.tagName.toLowerCase()} in .${[...(el.parentElement?.classList ?? [])].join('.')}`;
  for (const bar of root.querySelectorAll('.pore-meter--bar')) {
    const { width, height } = bar.getBoundingClientRect();
    if (Math.round(height) !== 8 || width < 40) faults.add(`a bar of ${Math.round(width)} by ${Math.round(height)}: ${name(bar)}`);
  }
  const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (text.nextNode()) {
    const node = text.currentNode;
    for (const sum of node.data.matchAll(/[+−-]?\s?R\$\s?[\d.,]*\d/g)) {
      const range = document.createRange();
      range.setStart(node, sum.index);
      range.setEnd(node, sum.index + sum[0].length);
      const lines = new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top)));
      if (lines.size > 1) faults.add(`${sum[0]} in ${lines.size} lines: ${name(node.parentElement)}`);
    }
  }
  // Text wider than the box it is in, with nothing that says that it goes on.
  for (const el of root.querySelectorAll('*')) {
    const style = getComputedStyle(el);
    if (el.scrollWidth <= el.clientWidth + 1 || !el.clientWidth || /inline$/.test(style.display) || /auto|scroll/.test(style.overflowX) || style.textOverflow === 'ellipsis') continue;
    const box = el.getBoundingClientRect();
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !node.data.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if (range.getBoundingClientRect().right > box.right + 1) faults.add(`"${node.data.trim().slice(0, 30)}" leaves its box: ${name(el)}`);
    }
  }
  const lines = new Set([...document.querySelectorAll('.ev-top-bar-right:not(.stage-ghost *) > *')]
    .filter((el) => el.getClientRects().length).map((el) => { const r = el.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2 / 6); }));
  if (lines.size > 1) faults.add(`the actions of the event in ${lines.size} lines`);
  const scrolls = (el) => el && el !== root && (/auto|scroll|hidden|clip/.test(getComputedStyle(el).overflowX) || scrolls(el.parentElement));
  for (const el of root.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > innerWidth + 1 || r.left < -1) && !scrolls(el.parentElement)) faults.add(`out of the screen: ${name(el)}`);
  }
  return [...faults];
};

test('Finanças and Eventos keep their shape in every view and width', { skip, timeout: 120000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const look = async (widths, options) => {
    const page = await browser.newPage({ viewport: { width: widths[0], height: 900 }, ...options });
    const guard = guardPage(t, page);
    await page.clock.setFixedTime(new Date(HUBS_NOW));
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    await openHubs(page);
    const faults = [];
    for (const [screen, views, root] of [['finances', FINANCE_VIEWS, '.fin-page'], ['events', EVENT_VIEWS, '.ev-page']]) {
      await page.evaluate((id) => document.querySelector(`[data-opens="${id}"]:not(.stage-ghost *)`).click(), `screen:${screen}`);
      await page.locator(`${root}:not(.stage-ghost *)`).waitFor();
      for (const names of views) {
        await openView(page, names);
        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(() => Promise.all(document.getAnimations()
            .filter((it) => it.effect.getComputedTiming().endTime !== Infinity).map((it) => it.finished.catch(() => {}))));
          faults.push(...(await page.evaluate(faultsOf)).map((fault) => `${width}, ${names.at(-1)}: ${fault}`));
        }
      }
    }
    await guard.check();
    return faults;
  };
  const faults = await Promise.all([look([1440, 1024]), look([412, 390, 360], { isMobile: true, hasTouch: true })]);
  assert.deepEqual(faults.flat(), []);
});
