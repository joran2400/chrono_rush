import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import type { MiniGameDefinition } from '../../src/minigames/sdk/types';
import floodDef, {
  applyPaint,
  floodParams,
  floodZone,
  generateFlood,
  isUniform,
  type PaintFloodGame,
} from '../../src/minigames/logic/paint-flood.game';
import roadDef, { type RoadCrossGame } from '../../src/minigames/dodge/road-cross.game';
import runnerDef, { type RunnerGame } from '../../src/minigames/arcade/runner.game';
import stackDef, { type StackGame } from '../../src/minigames/precision/stack.game';

const DIFFS = [0, 0.25, 0.5, 0.75, 1, 1.25];
const HEIGHTS = [900, 1100, 1300];

function driverWins(def: MiniGameDefinition, seeds: number): void {
  for (const d of DIFFS) {
    for (let seed = 0; seed < seeds; seed++) {
      const h = HEIGHTS[seed % HEIGHTS.length];
      const run = new HeadlessRun(def, d, seed, seed % 2 ? 'en' : 'fr', 720, h);
      let maxNodes = run.stage.nodes.length;
      let offscreen = 0;
      run.def.testDriver.solve(run.game, run.stage, (dt) => {
        run.step(dt);
        maxNodes = Math.max(maxNodes, run.stage.nodes.length);
        for (const n of run.stage.nodes) {
          if (n.depth < 1000 && !(n.y > 0 && n.y < h)) offscreen++;
        }
      });
      const tag = `${def.id} d=${d} seed=${seed} h=${h}`;
      expect(run.successes, tag).toHaveLength(1);
      expect(run.fails, tag).toBe(0);
      expect(maxNodes, tag).toBeLessThan(220);
      expect(offscreen, tag).toBe(0);
      run.destroy();
      expect(run.stage.isEmpty).toBe(true);
    }
  }
}

describe('paint-flood', () => {
  it('the driver wins from many seeds at every difficulty', () => {
    driverWins(floodDef, 25);
  }, 30_000);

  it('plans make the board uniform within the budget, with at least one spare move', () => {
    for (let seed = 0; seed < 200; seed++) {
      const d = (seed % 6) * 0.25;
      const p = floodParams(d);
      expect(p.size).toBeLessThanOrEqual(7);
      expect(p.colors).toBeLessThanOrEqual(5);
      expect(p.slack).toBeGreaterThanOrEqual(1);
      const b = generateFlood(new Rng(seed), p.size, p.colors);
      expect(isUniform(b.grid)).toBe(false);
      expect(b.plan.length).toBeGreaterThanOrEqual(p.colors - 1);
      let g: Uint8Array = b.grid;
      for (const c of b.plan) {
        expect(c).not.toBe(g[0]);
        const before = floodZone(g, p.size).size;
        g = applyPaint(g, p.size, c);
        expect(floodZone(g, p.size).size).toBeGreaterThanOrEqual(before);
      }
      expect(isUniform(g)).toBe(true);
    }
  });

  it('tapping the current color is free, running out of moves loses', () => {
    const run = new HeadlessRun(floodDef, 0.5, 3);
    const g = run.game as PaintFloodGame;
    const pots = run.stage.find('pot');
    run.stage.tap(pots.find((p) => p.data.color === g.grid[0])!);
    expect(g.used).toBe(0);
    run.failIt();
    expect(run.fails).toBe(1);
    expect(g.used).toBe(g.budget);
    run.destroy();
  });
});

describe('road-cross', () => {
  it('the driver wins from many seeds at every difficulty', () => {
    driverWins(roadDef, 25);
  }, 30_000);

  it('the plan survives taps anywhere in the timing window', () => {
    for (let seed = 0; seed < 40; seed++) {
      for (const d of [0.5, 1, 1.25]) {
        const rng = new Rng(seed * 7 + 1);
        const run = new HeadlessRun(roadDef, d, seed, 'fr', 720, HEIGHTS[seed % 3]);
        const g = run.game as RoadCrossGame;
        expect(g.course.lanes.some((l) => l.cars.length > 0)).toBe(true);
        const taps = g.course.plan.map((t) => t + rng.range(-0.95, 0.95) * g.tol);
        let k = 0;
        for (let i = 0; i < 20000 && !g.finished; i++) {
          while (k < taps.length && g.elapsed >= taps[k]) {
            run.stage.pointerDown(360, 500);
            run.stage.pointerUp(360, 500);
            k++;
          }
          run.step(1 / 240);
        }
        expect(run.successes, `seed ${seed} d ${d}`).toHaveLength(1);
        run.destroy();
      }
    }
  });

  it('crossing gets harder: more lanes, faster traffic', () => {
    const lanes = (d: number) => {
      const run = new HeadlessRun(roadDef, d, 1);
      const g = run.game as RoadCrossGame;
      const roads = g.course.lanes.filter((l) => l.kind === 'road');
      run.destroy();
      return roads.length;
    };
    expect(lanes(1.25)).toBeGreaterThan(lanes(0));
  });
});

describe('runner: no more tall walls', () => {
  it('never builds a wall obstacle', () => {
    for (let seed = 0; seed < 30; seed++) {
      for (const d of [0.5, 1, 1.25]) {
        const run = new HeadlessRun(runnerDef, d, seed);
        const g = run.game as RunnerGame;
        expect(g.segments.includes('wall' as never)).toBe(false);
        expect(g.hazards.some((h) => (h.kind as string) === 'wall')).toBe(false);
        run.destroy();
      }
    }
  });
});

describe('stack: two fewer floors', () => {
  it('asks for 4 floors at the start and 12 at difficulty 1', () => {
    const floors = (d: number) => {
      const run = new HeadlessRun(stackDef, d, 1);
      const n = (run.game as StackGame).floors;
      run.destroy();
      return n;
    };
    expect(floors(0)).toBe(4);
    expect(floors(1)).toBe(12);
    expect(floors(1.25)).toBe(14);
  });
});
