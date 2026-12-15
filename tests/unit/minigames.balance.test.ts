import { describe, expect, it } from 'vitest';
import type { BalanceGame } from '../../src/minigames/arcade/balance.game';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';

const get = () => MiniGameRegistry.get('balance');

describe('balance', () => {
  it('is registered in the arcade category', () => {
    expect(get().category).toBe('arcade');
  });

  it('the driver survives many seeds, on tall and short screens', () => {
    for (const d of [0, 0.5, 1, 1.25]) {
      for (let seed = 100; seed < 125; seed++) {
        const height = seed % 3 === 0 ? 900 : 1100;
        const run = new HeadlessRun(get(), d, seed, 'fr', 720, height);
        run.solve();
        expect(run.successes.length, `d=${d} seed=${seed}`).toBe(1);
        expect(run.fails).toBe(0);
        run.destroy();
      }
    }
  }, 30_000);

  it('drops the ball when nobody touches the plank', () => {
    for (const d of [0, 1]) {
      let lost = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const run = new HeadlessRun(get(), d, seed);
        run.run(run.game.timeLimit + 1);
        lost += run.fails;
        run.destroy();
      }
      // Idle play must lose most of the time, even at the easiest level.
      expect(lost, `d=${d}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('gets harder: shorter plank, stronger wind, two balls at the top', () => {
    const easy = new HeadlessRun(get(), 0, 1).game as BalanceGame;
    const hard = new HeadlessRun(get(), 1, 1).game as BalanceGame;
    expect(hard.half).toBeLessThan(easy.half);
    expect(easy.balls.length).toBe(1);
    expect(hard.balls.length).toBe(2);
  });

  it('dragging right tilts the plank right and rolls the ball right', () => {
    const run = new HeadlessRun(get(), 0, 3);
    const g = run.game as BalanceGame;
    run.stage.pointerDown(360, 900);
    run.stage.pointerMove(460, 900);
    run.run(0.4);
    expect(g.tilt).toBeGreaterThan(0);
    expect(g.balls[0].v).toBeGreaterThan(0);
    run.destroy();
  });
});
