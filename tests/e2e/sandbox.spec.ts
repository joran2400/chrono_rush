import { expect, test } from '@playwright/test';

/**
 * Plays every registered mini-game in the sandbox: screenshot mid-game, then
 * the test driver wins it through real inputs. Visual check of the catalogue.
 */
/** Action games where idling for a second can already lose. */
const FAST = [
  'runner',
  'dodge',
  'gravity-flip',
  'meteor-rain',
  'laser-grid',
  'orbit-switch',
  'spiral-hell',
  'traffic',
  'rhythm-tap',
  'slice',
  'snake',
  'catch',
  'balloons',
  'moles',
  'fight',
  'dino-run',
  'dice',
  'hole-wall',
  'road-cross',
];

test('every mini-game runs in the sandbox and can be won', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game?.scene?.isActive('Menu'));
  await page.evaluate(() => (window as any).__game.scene.getScene('Menu').scene.start('Sandbox'));
  await page.waitForFunction(() => (window as any).__game.scene.isActive('Sandbox'));
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/sandbox-list.png' });

  const ids: string[] = await page.evaluate(() => (window as any).__miniGameIds);
  expect(ids.length).toBeGreaterThanOrEqual(12);

  for (const id of ids) {
    await page.evaluate(
      (gid) =>
        (window as any).__game.scene
          .getScene('Sandbox')
          .scene.restart({ id: gid, difficulty: 0.6, frozen: true }),
      id,
    );
    await page.waitForFunction((gid) => (window as any).__sandbox?.host?.def?.id === gid, id);
    // Advance the game a fixed amount of game time (previews, first spawns...),
    // independent of the (slow, software-rendered) browser frame rate.
    await page.evaluate(
      (sec) => {
        const host = (window as any).__sandbox.host;
        for (let t = 0; t < sec && !host.game.finished; t += 1 / 60) host.tick(1 / 60, true);
      },
      FAST.includes(id) ? 0.4 : ['cups', 'simon'].includes(id) ? 0.65 : 1.1,
    );
    await page.waitForTimeout(150);
    await page.screenshot({ path: `test-results/game-${id}.png` });
    // The driver plays synchronously through real inputs.
    const won = await page.evaluate(() => {
      const sb = (window as any).__sandbox;
      sb.host.autoSolve();
      return sb.host.game?.result?.success;
    });
    expect(won, id).toBe(true);
  }
  expect(errors).toEqual([]);
});
