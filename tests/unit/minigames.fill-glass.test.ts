import { describe, expect, it } from 'vitest';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import def, { type FillGlassGame } from '../../src/minigames/precision/fill-glass.game';

const DIFFS = [0, 0.25, 0.5, 0.75, 1, 1.25];
const HEIGHTS = [900, 1100, 1300];

describe('fill-glass', () => {
  it('the driver wins from many seeds at every difficulty and screen height', () => {
    for (const d of DIFFS) {
      for (let seed = 0; seed < 15; seed++) {
        const h = HEIGHTS[seed % HEIGHTS.length];
        const run = new HeadlessRun(def, d, seed, 'fr', 720, h);
        let offscreen = 0;
        def.testDriver.solve(run.game, run.stage, (dt) => {
          run.step(dt);
          for (const n of run.stage.nodes) {
            if (n.depth < 1000 && n.kind !== 'rect' && !(n.y > 0 && n.y < h)) offscreen++;
          }
        });
        const tag = `d=${d} seed=${seed} h=${h}`;
        expect(run.successes, tag).toHaveLength(1);
        expect(run.fails, tag).toBe(0);
        expect(offscreen, tag).toBe(0);
        expect(run.game.elapsed, tag).toBeLessThan(run.game.timeLimit);
        run.destroy();
        expect(run.stage.isEmpty).toBe(true);
      }
    }
  });

  it('overflowing loses immediately', () => {
    const run = new HeadlessRun(def, 0.5, 3);
    run.stage.pointerDown(100, 100);
    run.run(run.game.timeLimit - 0.2);
    expect(run.fails).toBe(1);
    expect(run.game.elapsed).toBeLessThan(run.game.timeLimit);
  });

  it('stopping above the band loses once settled, before the time limit', () => {
    const run = new HeadlessRun(def, 0, 4);
    const g = run.game as FillGlassGame;
    run.stage.pointerDown(100, 100);
    while (g.level < g.target + g.tol * 2 && !g.finished) run.step(1 / 60);
    run.stage.pointerUp(100, 100);
    run.run(2);
    expect(run.fails).toBe(1);
    expect(g.elapsed).toBeLessThan(g.timeLimit);
  });

  it('stopping below the band loses once settled (one blind pour)', () => {
    const run = new HeadlessRun(def, 0, 5);
    const g = run.game as FillGlassGame;
    expect(g.blind).toBe(true);
    run.stage.pointerDown(100, 100);
    run.run(0.4);
    run.stage.pointerUp(100, 100);
    run.run(2);
    expect(run.fails).toBe(1);
    expect(g.blind).toBe(false);
    expect(g.elapsed).toBeLessThan(g.timeLimit);
  });

  it('never pouring loses on timeout', () => {
    const run = new HeadlessRun(def, 0, 8);
    run.run(run.game.timeLimit + 0.1);
    expect(run.fails).toBe(1);
  });

  it('the target zone narrows with the level', () => {
    const easy = new HeadlessRun(def, 0, 1).game as FillGlassGame;
    const hard = new HeadlessRun(def, 1, 1).game as FillGlassGame;
    expect(hard.tol).toBeLessThan(easy.tol);
  });

  it('the inertia keeps pouring a little after release', () => {
    const run = new HeadlessRun(def, 1, 6);
    const g = run.game as FillGlassGame;
    run.stage.pointerDown(100, 100);
    run.run(0.6);
    run.stage.pointerUp(100, 100);
    const v = g.vol;
    run.run(0.3);
    expect(g.vol).toBeGreaterThan(v);
  });

  it('a wider top makes the level rise slower near the rim', () => {
    const run = new HeadlessRun(def, 1, 7);
    const g = run.game as FillGlassGame;
    expect(g.heightOf(0.1)).toBeGreaterThan(g.heightOf(1) - g.heightOf(0.9));
    expect(g.heightOf(1)).toBeCloseTo(1, 6);
  });
});
