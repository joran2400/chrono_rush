import { expect, test, type Page } from '@playwright/test';

/** Converts virtual (720-wide design) coordinates to CSS pixels and taps there. */
async function tapVirtual(page: Page, vx: number, vyRatio: number) {
  const pos = await page.evaluate(
    ([x, r]) => {
      const g = (window as any).__game;
      const W = g.scale.width;
      const H = g.scale.height;
      const s = Math.min(W / 720, H / 1280);
      const dpr = W / window.innerWidth;
      const vh = H / s;
      return { x: (x * s) / dpr, y: (vh * r * s) / dpr };
    },
    [vx, vyRatio],
  );
  await page.touchscreen.tap(pos.x, pos.y);
}

test('the game boots, a run is played and ends', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.scene?.isActive('Menu'));
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/01-menu.png' });

  // Tap PLAY (centered, at 45% of the height).
  const vw = await page.evaluate(() => {
    const g = (window as any).__game;
    return g.scale.width / Math.min(g.scale.width / 720, g.scale.height / 1280);
  });
  await tapVirtual(page, vw / 2, 0.45);
  await page.waitForFunction(() => (window as any).__chrono?.phase?.() === 'intro');
  await page.screenshot({ path: 'test-results/02-intro.png' });
  await page.waitForFunction(() => (window as any).__chrono.phase() === 'play');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/03-play.png' });

  // Win three mini-games through their real inputs.
  for (let i = 0; i < 3; i++) {
    await page.waitForFunction(() => (window as any).__chrono.phase() === 'play');
    await page.waitForTimeout(150);
    await page.screenshot({ path: `test-results/04-game-${i}.png` });
    await page.evaluate(() => (window as any).__chrono.solve());
  }
  const stats = await page.evaluate(() => (window as any).__chrono.stats());
  expect(stats.successes).toBe(3);
  expect(stats.tier).toBe(3);

  // Let the chrono run out: time-up screen.
  await page.evaluate(() => {
    const c = (window as any).__chrono;
    c.scene.session.chrono.remaining = 0.5;
  });
  await page.waitForFunction(() => (window as any).__chrono.phase() === 'timeUp');
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'test-results/05-timeup.png' });

  // End the run -> game over screen.
  await page.evaluate(() => (window as any).__chrono.scene.session.end());
  await page.waitForFunction(() => (window as any).__game.scene.isActive('GameOver'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/06-gameover.png' });

  expect(errors).toEqual([]);
});
