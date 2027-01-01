// Regression check for PageQuickMenu (•••) and bottom-sheet popover motion.
// Verifies mobile bottom sheets rise straight up from the bottom edge (matching fall())
// and desktop menus rise smoothly from their trigger corner without clip-path snaps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp, skip } from './app.mjs';

test('PageQuickMenu animates smoothly on mobile and desktop', { skip, timeout: 60000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const errors = [];

  // 1. Mobile (390×844): bottom sheet rises monotonically from bottom edge, closes downward
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`mobile: ${e.message}`));
    await page.goto(url);
    const trigger = page.locator('.topbar [data-page-dots-trigger]');
    await trigger.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(300);

    await page.evaluate(() => {
      window.__mobileFrames = [];
      window.__backdropAnim = null;
      const sample = (tag) => {
        const el = document.querySelector('.page-quick-menu:not([data-ghost])');
        if (!el) return;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        window.__mobileFrames.push({
          tag,
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          scale: cs.scale,
          clipPath: cs.clipPath,
          anim: cs.animationName,
        });
      };
      const mo = new MutationObserver(() => {
        const bd = document.querySelector('.mobile-sheet-backdrop:not([data-ghost])');
        if (bd && window.__backdropAnim === null) {
          window.__backdropAnim = getComputedStyle(bd).animationName;
        }
        if (document.querySelector('.page-quick-menu:not([data-ghost])') && window.__mobileFrames.length === 0) {
          sample('mo');
          let i = 0;
          const tick = () => {
            sample(`r${i}`);
            if (++i < 30) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    });

    await trigger.click();
    await page.waitForTimeout(700);

    const { frames, finalRect, backdropAnim } = await page.evaluate(() => {
      const el = document.querySelector('.page-quick-menu:not([data-ghost])');
      const r = el?.getBoundingClientRect();
      return {
        frames: window.__mobileFrames,
        finalRect: r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null,
        backdropAnim: window.__backdropAnim,
      };
    });

    assert.ok(frames.length >= 3, `expected multiple mobile animation frames, got ${frames.length}`);
    assert.ok(finalRect, 'mobile quick menu should remain visible');
    assert.ok(backdropAnim?.includes('motion-fade-in'), `backdrop should fade in, got ${backdropAnim}`);

    for (const f of frames) {
      assert.equal(f.anim, 'motion-sheet-up', `mobile sheet animation must be motion-sheet-up, got ${f.anim}`);
      assert.equal(f.clipPath, 'none', `mobile sheet must not clip, got ${f.clipPath}`);
      assert.equal(f.scale, 'none', `mobile sheet must not scale, got ${f.scale}`);
      assert.equal(Math.round(f.left), 0, `mobile sheet must stay left-aligned, got ${f.left}`);
      assert.ok(Math.abs(f.width - 390) <= 2, `mobile sheet must stay full width, got ${f.width}`);
    }

    assert.ok(
      frames[0].top > finalRect.top + 40,
      `mobile sheet should start well below resting top (${frames[0].top} vs ${finalRect.top})`,
    );
    for (let i = 1; i < frames.length; i += 1) {
      assert.ok(
        frames[i].top <= frames[i - 1].top + 1,
        `mobile sheet should rise monotonically (frame ${i - 1}: ${frames[i - 1].top}, frame ${i}: ${frames[i].top})`,
      );
    }

    // Close via Escape and verify exiting ghost translates downward via fall()
    await page.evaluate(() => {
      window.__exitSamples = [];
      const mo = new MutationObserver(() => {
        const ghost = document.querySelector('.page-quick-menu[data-ghost]');
        if (ghost && window.__exitSamples.length === 0) {
          const read = () => {
            const g = document.querySelector('.page-quick-menu[data-ghost]');
            if (!g) return;
            const tr = getComputedStyle(g).translate;
            window.__exitSamples.push(tr);
            if (window.__exitSamples.length < 15) requestAnimationFrame(read);
          };
          requestAnimationFrame(read);
        }
      });
      mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ghost'] });
    });

    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const exitSamples = await page.evaluate(() => window.__exitSamples);
    assert.ok(exitSamples.length >= 1, 'expected exiting mobile sheet ghost samples');
    const maxY = Math.max(
      ...exitSamples.map((tr) => {
        if (!tr || tr === 'none') return 0;
        const parts = tr.trim().split(/\s+/);
        return parseFloat(parts[1] ?? '0') || 0;
      }),
    );
    assert.ok(maxY > 0, `exiting mobile sheet should slide downward, got ${JSON.stringify(exitSamples)}`);
    await page.locator('.page-quick-menu').waitFor({ state: 'detached', timeout: 3000 });
    await ctx.close();
  }

  // 2. Desktop (1280×800): top-right anchored spring scale+translate, zero clip-path, keyboard fallback
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`desktop: ${e.message}`));
    await page.goto(url);
    const trigger = page.locator('.topbar [data-page-dots-trigger]');
    await trigger.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(300);

    await page.evaluate(() => {
      window.__desktopFrames = [];
      const sample = (tag) => {
        const el = document.querySelector('.page-quick-menu:not([data-ghost])');
        if (!el) return;
        const cs = getComputedStyle(el);
        const anim = el.getAnimations().find((a) => a.animationName === 'motion-unroll');
        window.__desktopFrames.push({
          tag,
          anim: cs.animationName,
          clipPath: cs.clipPath,
          origin: cs.transformOrigin,
          scale: cs.scale,
          width: el.offsetWidth,
          height: el.offsetHeight,
          unrollTime: anim ? Number(anim.currentTime ?? 0) : null,
        });
      };
      const mo = new MutationObserver(() => {
        if (document.querySelector('.page-quick-menu:not([data-ghost])') && window.__desktopFrames.length === 0) {
          sample('mo');
          let i = 0;
          const tick = () => {
            sample(`r${i}`);
            if (++i < 25) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    });

    await trigger.click();
    await page.waitForTimeout(650);

    const desktopFrames = await page.evaluate(() => window.__desktopFrames);
    assert.ok(desktopFrames.length >= 3, `expected multiple desktop animation frames, got ${desktopFrames.length}`);

    let prevTime = -1;
    for (const f of desktopFrames) {
      assert.ok(f.anim.includes('motion-unroll'), `desktop animation must include motion-unroll, got ${f.anim}`);
      assert.ok(f.anim.includes('motion-fade-in'), `desktop animation must include motion-fade-in, got ${f.anim}`);
      assert.equal(f.clipPath, 'none', `desktop menu must not use clip-path, got ${f.clipPath}`);
      const [ox, oy] = f.origin.split(/\s+/).map((v) => parseFloat(v));
      assert.ok(ox > f.width * 0.5, `desktop originX must stay on right half (${ox} vs width ${f.width})`);
      assert.ok(Math.abs(oy) <= 1, `desktop originY must stay at top edge (${oy})`);
      if (f.unrollTime !== null) {
        // As it starts, its clock settles on that of the frame and can go back some µs. A restart goes back to 0.
        assert.ok(f.unrollTime >= prevTime - 0.1, `motion-unroll must not restart (${prevTime} -> ${f.unrollTime})`);
        prevTime = f.unrollTime;
      }
    }

    const firstScale = desktopFrames[0].scale === 'none' ? 1 : parseFloat(desktopFrames[0].scale);
    assert.ok(firstScale >= 0.9 && firstScale < 1, `desktop menu should start smoothly near 0.92, got ${firstScale}`);
    const lastScale = desktopFrames.at(-1).scale === 'none' ? 1 : parseFloat(desktopFrames.at(-1).scale);
    assert.ok(Math.abs(lastScale - 1) < 0.02, `desktop menu should settle at scale 1, got ${lastScale}`);

    // Keyboard-opened fallback: close with Escape so recentTap() returns null, then press Enter on trigger
    await page.keyboard.press('Escape');
    await page.locator('.page-quick-menu').waitFor({ state: 'detached', timeout: 3000 });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const menu = page.locator('.page-quick-menu:not([data-ghost])');
    await menu.waitFor({ state: 'visible', timeout: 3000 });

    const kb = await menu.evaluate((el) => {
      const cs = getComputedStyle(el);
      const [ox] = cs.transformOrigin.split(/\s+/).map((v) => parseFloat(v));
      return {
        ox,
        width: el.offsetWidth,
        menuDy: el.style.getPropertyValue('--menu-dy'),
      };
    });
    assert.ok(kb.ox > kb.width * 0.8, `keyboard-opened originX must be right-aligned (${kb.ox} vs ${kb.width})`);
    assert.equal(kb.menuDy, '-6px', `keyboard-opened menu opening down should use --menu-dy -6px, got ${kb.menuDy}`);
    await ctx.close();
  }

  assert.deepEqual(errors, [], `unexpected page errors: ${errors.join('; ')}`);
});
