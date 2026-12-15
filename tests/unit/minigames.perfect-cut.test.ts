import { describe, expect, it } from 'vitest';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import def, { type PerfectCutGame } from '../../src/minigames/precision/perfect-cut.game';

const DIFFS = [0, 0.25, 0.5, 0.75, 1, 1.25];
const HEIGHTS = [900, 1100, 1300];

describe('perfect-cut', () => {
  it('the driver wins from many seeds, heights and difficulties, all on screen', () => {
    for (const d of DIFFS) {
      for (let seed = 0; seed < 15; seed++) {
        const h = HEIGHTS[seed % HEIGHTS.length];
        const run = new HeadlessRun(def, d, seed, seed % 2 ? 'en' : 'fr', 720, h);
        let offscreen = 0;
        def.testDriver.solve(run.game, run.stage, (dt) => {
          run.step(dt);
          for (const n of run.stage.nodes) {
            if (n.depth < 1000 && !(n.y > 0 && n.y < h && n.x > 0 && n.x < 720)) offscreen++;
          }
        });
        const tag = `d=${d} seed=${seed} h=${h}`;
        expect(run.successes, tag).toHaveLength(1);
        expect(run.fails, tag).toBe(0);
        expect(offscreen, tag).toBe(0);
        expect(run.stage.nodes.length, tag).toBeLessThan(220);
        run.destroy();
      }
    }
  });

  it('level 0 is always 1/2; hard levels never are', () => {
    for (let seed = 0; seed < 30; seed++) {
      const easy = new HeadlessRun(def, 0, seed).game as PerfectCutGame;
      expect(easy.target).toBe(0.5);
      const hard = new HeadlessRun(def, 1, seed).game as PerfectCutGame;
      expect(hard.target).not.toBe(0.5);
      expect(hard.tol).toBeLessThan(easy.tol);
    }
  });

  it('a cut far from the target loses, a dead-on cut is perfect', () => {
    for (const d of DIFFS) {
      const bad = new HeadlessRun(def, d, 3);
      def.testDriver.fail!(bad.game, bad.stage, bad.step);
      expect(bad.fails).toBe(1);
      expect((bad.game as PerfectCutGame).cut).toBe(true);

      const good = new HeadlessRun(def, d, 3);
      const g = good.game as PerfectCutGame;
      for (let i = 0; i < 40000 && Math.abs(g.pos - g.target) > g.perfectTol * 0.4; i++) {
        good.step(1 / 2000);
      }
      good.stage.pointerDown(360, 500);
      expect(good.successes).toEqual([true]);
    }
  });

  it('only one cut counts', () => {
    const run = new HeadlessRun(def, 0.5, 2);
    run.stage.pointerDown(10, 10);
    run.stage.pointerDown(10, 10);
    run.run(10);
    expect(run.emitted).toBe(1);
  });

  it('not cutting at all times out as a loss', () => {
    const run = new HeadlessRun(def, 0.5, 4);
    run.run(run.game.timeLimit + 1);
    expect(run.fails).toBe(1);
  });
});
