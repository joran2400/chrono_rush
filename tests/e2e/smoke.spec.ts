import { expect, test, type Page } from '@playwright/test';

/** Converts virtual (720-wide design) coordinates to CSS pixels and taps there. */
async function tapVirtual(page: Page, vx: number | 'center', vy: number) {
  const pos = await page.evaluate(
    ([x, y]) => {
      const g = (window as any).__game;
      const W = g.scale.width;
      const H = g.scale.height;
      const s = Math.min(W / 720, H / 1280);
      const dpr = W / window.innerWidth;
      const vx = x === 'center' ? W / s / 2 : (x as number);
      return { x: (vx * s) / dpr, y: ((y as number) * s) / dpr };
    },
    [vx, vy] as const,
  );
  await page.touchscreen.tap(pos.x, pos.y);
}

/** Virtual height of the screen. */
const vh = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__game;
    return g.scale.height / Math.min(g.scale.width / 720, g.scale.height / 1280);
  });

const activeScene = (page: Page, key: string) =>
  page.waitForFunction((k) => (window as any).__game?.scene?.isActive(k), key);

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` });

test('the game boots, a run is played and ends', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await activeScene(page, 'Menu');
  await page.waitForTimeout(400);
  await shot(page, '01-menu');
  const H = await vh(page);

  // Tap PLAY.
  await tapVirtual(page, 'center', H * 0.47);
  await page.waitForFunction(() => (window as any).__chrono?.phase?.() === 'intro');
  await shot(page, '02-intro');
  await page.waitForFunction(() => (window as any).__chrono.phase() === 'play');
  await page.waitForTimeout(300);
  await shot(page, '03-play');

  // Win three mini-games through their real inputs.
  for (let i = 0; i < 3; i++) {
    await page.waitForFunction(() => (window as any).__chrono.phase() === 'play');
    await page.waitForTimeout(150);
    await shot(page, `04-game-${i}`);
    await page.evaluate(() => (window as any).__chrono.solve());
  }
  const stats = await page.evaluate(() => (window as any).__chrono.stats());
  expect(stats.successes).toBe(3);
  expect(stats.tier).toBe(3);

  // Going to background pauses the run and freezes the chrono.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const frozen = await page.evaluate(() => (window as any).__chrono.remaining());
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (window as any).__chrono.remaining())).toBe(frozen);
  await shot(page, '05-pause');
  await page.evaluate(() => (window as any).__chrono.scene.resumeFromPause());

  // Time's up -> watch a (mock) ad -> the run continues.
  await page.evaluate(() => ((window as any).__chrono.scene.session.chrono.remaining = 0.3));
  await page.waitForFunction(() => (window as any).__chrono.phase() === 'timeUp');
  await page.waitForTimeout(200);
  await shot(page, '06-timeup');
  await tapVirtual(page, 'center', H * 0.47);
  await page.waitForFunction(() => (window as any).__chrono.phase() === 'intro', null, {
    timeout: 5000,
  });
  expect((await page.evaluate(() => (window as any).__chrono.stats())).pure).toBe(false);

  // End the run -> game over screen with rank.
  await page.evaluate(() => (window as any).__chrono.scene.session.end());
  await activeScene(page, 'GameOver');
  await page.waitForTimeout(700);
  await shot(page, '07-gameover');

  // Menu -> leaderboard shows the run.
  await page.evaluate(() => (window as any).__game.scene.getScene('GameOver').scene.start('Menu'));
  await activeScene(page, 'Menu');
  await page.waitForTimeout(300);
  await shot(page, '08-menu-best');
  await tapVirtual(page, 'center', H * 0.47 + 170);
  await activeScene(page, 'Leaderboard');
  await page.waitForTimeout(400);
  await shot(page, '09-leaderboard');

  // Settings: switch language to English.
  await page.evaluate(() =>
    (window as any).__game.scene.getScene('Leaderboard').scene.start('Settings'),
  );
  await activeScene(page, 'Settings');
  await page.waitForTimeout(300);
  await shot(page, '10-settings');

  await page.evaluate(() => (window as any).__game.scene.getScene('Settings').scene.start('Shop'));
  await activeScene(page, 'Shop');
  await page.waitForTimeout(300);
  await shot(page, '11-shop');

  expect(errors).toEqual([]);
});
