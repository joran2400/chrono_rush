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
import spotDef, {
  changeKinds,
  generateSpot,
  MIN_GAP,
  type SpotChangeGame,
  type Toy,
} from '../../src/minigames/memory/spot-change.game';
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

describe('spot-change', () => {
  it('the driver wins from many seeds at every difficulty', () => {
    driverWins(spotDef, 25);
  }, 30_000);

  it('toys never overlap and every change is a single, real change', () => {
    const box = { x0: 112, y0: 312, x1: 608, y1: 988 };
    for (let seed = 0; seed < 300; seed++) {
      const count = 6 + (seed % 7);
      const changes = 1 + (seed % 3);
      const subtle = (seed % 5) / 4;
      const sc = generateSpot(new Rng(seed), box, count, changes, subtle);
      expect(sc.before).toHaveLength(count);
      expect(sc.changed).toHaveLength(changes);
      expect(new Set(sc.changed).size).toBe(changes);
      const allowed = changeKinds(subtle);
      for (const k of sc.kinds) expect(allowed).toContain(k);
      const far = (list: Toy[]) => {
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++)
            expect(Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y)).toBeGreaterThan(
              MIN_GAP - 1e-6,
            );
      };
      far(sc.before);
      far(sc.after.filter((t): t is Toy => t !== null));
      // Tap targets (vanished toys keep their old place) never overlap either.
      far(sc.after.map((t, i) => t ?? sc.before[i]));
      sc.after.forEach((t, i) => {
        const changed = sc.changed.includes(i);
        if (i >= sc.before.length) return expect(changed).toBe(true);
        const b = sc.before[i];
        const same = t !== null && t.x === b.x && t.y === b.y && t.shape === b.shape;
        expect(same && t.color === b.color).toBe(!changed);
      });
    }
  });

  it('tapping an unchanged toy loses, tapping during the look phase does nothing', () => {
    const run = new HeadlessRun(spotDef, 0.5, 9);
    const g = run.game as SpotChangeGame;
    run.stage.pointerDown(360, 600);
    expect(run.emitted).toBe(0);
    run.run(g.look + 0.6);
    expect(g.phase).toBe('find');
    run.stage.tap(run.stage.find('toy')[0]);
    expect(run.fails).toBe(1);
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
