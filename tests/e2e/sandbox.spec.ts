import { expect, test } from '@playwright/test';

/**
 * Plays every registered mini-game in the sandbox: screenshot mid-game, then
 * the test driver wins it through real inputs. Visual check of the catalogue.
 */
test('every mini-game runs in the sandbox and can be won', async ({ page }) => {
  test.setTimeout(180_000);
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
          .scene.restart({ id: gid, difficulty: 0.6 }),
      id,
    );
    await page.waitForFunction(() => (window as any).__sandbox?.running?.());
    // Let the game breathe a moment (previews, first spawns...).
    await page.waitForTimeout(
      ['runner', 'dodge'].includes(id) ? 450 : ['cups', 'simon'].includes(id) ? 650 : 1100,
    );
    await page.evaluate(() => (window as any).__sandbox.freeze());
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
