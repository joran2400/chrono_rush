import { describe, expect, it } from 'vitest';
import type { SliceGame } from '../../src/minigames/arcade/slice.game';
import {
  CAPACITY,
  colorDistance,
  paintColor,
  type ColorMixGame,
} from '../../src/minigames/observation/color-mix.game';
import type { ShadowMatchGame } from '../../src/minigames/observation/shadow-match.game';
import type { TrafficGame } from '../../src/minigames/reflex/traffic.game';
import type { RhythmTapGame } from '../../src/minigames/rhythm/rhythm-tap.game';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';

/**
 * Fairness / solvability / "not too easy" checks for the fun pack
 * (slice, traffic, color-mix, rhythm-tap, shadow-match), over many seeds.
 */
const get = (id: string) => MiniGameRegistry.get(id);
const LEVELS = [0, 0.25, 0.5, 0.75, 1];
const IDS = ['slice', 'traffic', 'color-mix', 'rhythm-tap', 'shadow-match'];
const seedOf = (i: number) => i * 7919 + 13;

/** Runs the test driver on many seeds; returns the losing seeds and the peak node count. */
function driverRuns(id: string, d: number, seeds: number) {
  const lost: number[] = [];
  let peak = 0;
  for (let i = 1; i <= seeds; i++) {
    const run = new HeadlessRun(get(id), d, seedOf(i));
    const step = (dt: number) => {
      run.step(dt);
      peak = Math.max(peak, run.stage.nodes.length);
    };
    run.def.testDriver.solve(run.game, run.stage, step);
    if (run.successes.length !== 1 || run.fails !== 0) lost.push(seedOf(i));
    run.destroy();
  }
  return { lost, peak };
}

describe.each(IDS)('fun pack — %s', (id) => {
  it('is registered with the expected category', () => {
    const cat = { slice: 'arcade', traffic: 'reflex', 'rhythm-tap': 'rhythm' }[id] ?? 'observation';
    expect(get(id).category).toBe(cat);
  });

  it.each(LEVELS)('the driver wins every seed at difficulty %s (real inputs)', (d) => {
    const { lost, peak } = driverRuns(id, d, d <= 0.25 ? 50 : 25);
    expect(lost).toEqual([]);
    // Light enough for low-end phones.
    expect(peak).toBeLessThan(160);
  });

  it('is tight: time limits stay short', () => {
    for (const d of LEVELS) {
      const run = new HeadlessRun(get(id), d, 3);
      expect(run.game.timeLimit).toBeGreaterThanOrEqual(4);
      expect(run.game.timeLimit).toBeLessThanOrEqual(10);
      run.destroy();
    }
  });

  it('is harder for the simulator at higher difficulty and at least average-hard', () => {
    const def = get(id);
    expect(def.simulateSuccessRate(0.5, 0)).toBeGreaterThan(def.simulateSuccessRate(0.5, 1));
    // Harder than the reference "hardness 1" curve.
    const ref = (skill: number, d: number) => 0.995 / (1 + Math.exp(-7 * (0.25 + skill * 1.1 - d)));
    expect(def.simulateSuccessRate(0.5, 0.8)).toBeLessThan(ref(0.5, 0.8));
  });
});

describe('slice', () => {
  it('always launches enough fruits in time, bombs never first', () => {
    for (const d of LEVELS) {
      for (let i = 1; i <= 150; i++) {
        const run = new HeadlessRun(get('slice'), d, seedOf(i));
        const g = run.game as SliceGame;
        const inTime = g.launches.filter((l) => !l.bomb && l.t < g.timeLimit - 0.9).length;
        expect(inTime).toBeGreaterThanOrEqual(Math.ceil(g.quota * 1.4));
        expect(g.launches.filter((l) => l.t < 0.6).every((l) => !l.bomb)).toBe(true);
        run.destroy();
      }
    }
  });

  it('every item is big enough to swipe (>= 90 units wide) and peaks on screen', () => {
    for (const d of LEVELS) {
      const run = new HeadlessRun(get('slice'), d, 5);
      const g = run.game as SliceGame;
      for (const l of g.launches) {
        expect(l.peakY).toBeGreaterThan(100);
        expect(l.peakY).toBeLessThan(run.stage.height * 0.5);
      }
      run.run(1);
      for (const it of g.items) expect(it.r * 2).toBeGreaterThanOrEqual(90);
      run.destroy();
    }
  });

  it('slicing a bomb loses, a plain tap slices nothing, idling loses', () => {
    const run = new HeadlessRun(get('slice'), 1, 4);
    run.failIt();
    expect(run.fails).toBe(1);
    const idle = new HeadlessRun(get('slice'), 0, 4);
    const g = idle.game as SliceGame;
    idle.run(1.2);
    const it0 = g.items.find((x) => !x.bomb)!;
    idle.stage.pointerDown(it0.x, it0.y);
    idle.stage.pointerUp(it0.x, it0.y);
    expect(g.sliced).toBe(0);
    idle.run(20);
    expect(idle.fails).toBe(1);
  });

  it('sliced fruits leave two falling halves that get cleaned up', () => {
    const run = new HeadlessRun(get('slice'), 0, 9);
    const g = run.game as SliceGame;
    run.run(1.1);
    const it0 = g.items.find((x) => !x.bomb)!;
    const before = run.stage.nodes.length;
    run.stage.pointerDown(it0.x - 90, it0.y);
    run.stage.pointerMove(it0.x + 90, it0.y);
    run.stage.pointerUp(it0.x + 90, it0.y);
    expect(g.sliced).toBe(1);
    expect(run.stage.nodes.length).toBeGreaterThan(before - 3); // halves + trail + juice
    run.run(2.5);
    expect(run.stage.find('fruit').length).toBeLessThan(8);
    run.destroy();
  });
});

describe('traffic', () => {
  it('always has crossing flows (a horizontal and a vertical one)', () => {
    for (const d of LEVELS) {
      for (let i = 1; i <= 40; i++) {
        const run = new HeadlessRun(get('traffic'), d, seedOf(i));
        const g = run.game as TrafficGame;
        expect(g.dirs.some((x) => x % 2 === 0)).toBe(true);
        expect(g.dirs.some((x) => x % 2 === 1)).toBe(true);
        run.destroy();
      }
    }
  });

  it('is not winnable by doing nothing (dense traffic from difficulty 0)', () => {
    for (const d of LEVELS) {
      let crashes = 0;
      const n = 60;
      for (let i = 1; i <= n; i++) {
        const run = new HeadlessRun(get('traffic'), d, seedOf(i));
        run.run(12);
        crashes += run.fails;
        run.destroy();
      }
      expect(crashes / n, `difficulty ${d}`).toBeGreaterThanOrEqual(d === 0 ? 0.8 : 0.9);
    }
  });

  it('a perfect controller never has to let a driver run out of patience', () => {
    for (const d of [0, 1]) {
      for (let i = 1; i <= 20; i++) {
        const run = new HeadlessRun(get('traffic'), d, seedOf(i));
        run.solve();
        expect(run.successes).toEqual([true]);
        run.destroy();
      }
    }
  });

  it('cars are readable tap targets and stop/restart on tap', () => {
    const run = new HeadlessRun(get('traffic'), 0, 2);
    const g = run.game as TrafficGame;
    run.run(0.3);
    const car = g.cars[0];
    expect(car.parts.length).toBeGreaterThanOrEqual(6); // body, windows, lights
    expect(Math.min(car.body.w, car.body.h) + car.body.hitPadding * 2).toBeGreaterThanOrEqual(90);
    run.stage.tap(car.body);
    expect(car.stopped).toBe(true);
    run.run(0.4);
    expect(car.v).toBe(0);
    run.stage.tap(car.body);
    expect(car.stopped).toBe(false);
    run.destroy();
  });

  it('an ignored stopped car eventually starts again by itself', () => {
    let checked = 0;
    for (let i = 1; i <= 30; i++) {
      const run = new HeadlessRun(get('traffic'), 0, seedOf(i));
      const g = run.game as TrafficGame;
      run.run(0.3);
      const car = g.cars[0];
      run.stage.tap(car.body);
      for (let f = 0; f < 60 * (g.patienceMax + 0.2) && !g.finished; f++) run.step(1 / 60);
      if (g.finished) continue; // crashed meanwhile: not this scenario
      expect(car.stopped).toBe(false);
      checked++;
      run.destroy();
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('color-mix', () => {
  it('targets are reduced, reachable integer recipes mixing 2+ paints', () => {
    for (const d of LEVELS) {
      for (let i = 1; i <= 200; i++) {
        const run = new HeadlessRun(get('color-mix'), d, seedOf(i));
        const g = run.game as ColorMixGame;
        const r = g.target;
        const total = r.reduce((a, b) => a + b);
        expect(total).toBeLessThanOrEqual(CAPACITY);
        expect(r.filter((v) => v > 0).length).toBeGreaterThanOrEqual(2);
        expect(r[0] + r[1] + r[2]).toBeGreaterThan(0);
        const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
        expect(r.reduce(gcd)).toBe(1);
        run.destroy();
      }
    }
  });

  it('paint mixing is intuitive (yellow + blue = green, red + yellow = orange)', () => {
    const green = paintColor([0, 1, 1, 0])!;
    expect(green[1]).toBeGreaterThan(green[0]);
    expect(green[1]).toBeGreaterThan(green[2]);
    const orange = paintColor([1, 1, 0, 0])!;
    expect(orange[0]).toBeGreaterThan(orange[1]);
    expect(orange[1]).toBeGreaterThan(orange[2]);
    expect(paintColor([0, 0, 0, 0])).toBeNull();
    // Same ratio = same color.
    expect(colorDistance(paintColor([2, 1, 0, 1])!, paintColor([4, 2, 0, 2])!)).toBeLessThan(1e-9);
  });

  it('tolerance tightens with difficulty and wrong colors fail on validate', () => {
    let prev = 1;
    for (const d of LEVELS) {
      const run = new HeadlessRun(get('color-mix'), d, 8);
      const g = run.game as ColorMixGame;
      expect(g.tolerance).toBeLessThanOrEqual(prev);
      prev = g.tolerance;
      run.failIt();
      expect(run.fails).toBe(1);
      run.destroy();
    }
  });

  it('the exact recipe wins instantly; validating an empty bowl does nothing', () => {
    const run = new HeadlessRun(get('color-mix'), 1, 21);
    run.stage.tap(run.stage.find('validate')[0]);
    expect(run.emitted).toBe(0);
    run.solve();
    expect(run.successes).toEqual([true]);
  });
});

describe('rhythm-tap', () => {
  it('notes of one lane are always far enough apart to be hit separately', () => {
    for (const d of LEVELS) {
      for (let i = 1; i <= 100; i++) {
        const run = new HeadlessRun(get('rhythm-tap'), d, seedOf(i));
        const g = run.game as RhythmTapGame;
        for (let l = 0; l < g.lanes; l++) {
          const ts = g.notes.filter((n) => n.lane === l).map((n) => n.t);
          for (let k = 1; k < ts.length; k++)
            expect(ts[k] - ts[k - 1]).toBeGreaterThan(2 * g.window);
        }
        // Lanes are wide tap zones.
        expect(run.stage.width / g.lanes).toBeGreaterThanOrEqual(150);
        run.destroy();
      }
    }
  });

  it('uses 3 lanes at first, 4 lanes and chords at the top', () => {
    const low = new HeadlessRun(get('rhythm-tap'), 0, 1).game as RhythmTapGame;
    expect(low.lanes).toBe(3);
    let chords = 0;
    for (let i = 1; i <= 20; i++) {
      const g = new HeadlessRun(get('rhythm-tap'), 1, seedOf(i)).game as RhythmTapGame;
      expect(g.lanes).toBe(4);
      const times = g.notes.map((n) => n.t);
      chords += times.length - new Set(times).size;
    }
    expect(chords).toBeGreaterThan(0);
  });

  it('spamming every lane loses, missing notes loses', () => {
    for (const d of [0, 1]) {
      const run = new HeadlessRun(get('rhythm-tap'), d, 6);
      const g = run.game as RhythmTapGame;
      for (let i = 0; i < 600 && !g.finished; i++) {
        const lane = i % g.lanes;
        run.stage.pointerDown(g.laneX(lane), g.hitY);
        run.stage.pointerUp(g.laneX(lane), g.hitY);
        run.step(1 / 30);
      }
      expect(run.fails).toBe(1);
      const idle = new HeadlessRun(get('rhythm-tap'), d, 6);
      idle.failIt();
      expect(idle.fails).toBe(1);
    }
  });
});

describe('shadow-match', () => {
  it('exactly one correct shadow, every distractor visibly different (rotation-aware)', () => {
    for (const d of LEVELS) {
      for (let i = 1; i <= 60; i++) {
        const run = new HeadlessRun(get('shadow-match'), d, seedOf(i));
        const g = run.game as ShadowMatchGame;
        expect(g.options).toHaveLength(4);
        expect(g.options.filter((o) => o.correct)).toHaveLength(1);
        expect(new Set(g.options.map((o) => o.op)).size).toBe(4);
        // Level 0: >= 20 % of the silhouette differs, top level: >= 7 %.
        expect(g.minDiff).toBeGreaterThanOrEqual(0.07);
        if (d === 0) expect(g.minDiff).toBeGreaterThanOrEqual(0.2);
        expect(run.stage.find('card')).toHaveLength(4);
        run.destroy();
      }
    }
  });

  it('the hero figure and the shadows fit in the play area', () => {
    for (const d of LEVELS) {
      const run = new HeadlessRun(get('shadow-match'), d, 12);
      run.run(0.5);
      for (const n of run.stage.nodes) {
        if (n.kind === 'text') continue;
        expect(n.x).toBeGreaterThan(0);
        expect(n.x).toBeLessThan(run.stage.width);
        expect(n.y).toBeLessThan(run.stage.height);
      }
      for (const c of run.stage.find('card')) {
        expect((c as unknown as { w: number }).w).toBeGreaterThanOrEqual(90);
      }
      run.destroy();
    }
  });

  it('a wrong pick loses at once; top levels need two correct picks', () => {
    const run = new HeadlessRun(get('shadow-match'), 1, 3);
    const g = run.game as ShadowMatchGame;
    expect(g.rounds).toBe(2);
    run.run(0.3);
    run.stage.tap(run.stage.find('card').find((c) => c.data.correct)!);
    expect(run.emitted).toBe(0);
    expect(g.round).toBe(1);
    run.run(0.3);
    run.stage.tap(run.stage.find('card').find((c) => !c.data.correct)!);
    expect(run.fails).toBe(1);
  });

  it('builds a board fast enough for low-end phones', () => {
    const t0 = performance.now();
    for (let i = 1; i <= 20; i++) new HeadlessRun(get('shadow-match'), 1, seedOf(i)).destroy();
    expect((performance.now() - t0) / 20).toBeLessThan(60);
  });
});
