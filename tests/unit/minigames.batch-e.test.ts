import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import connectDef, {
  adjacent,
  edgeKey,
  generateZip,
  isSolution,
  type ConnectDotsGame,
} from '../../src/minigames/logic/connect-dots.game';
import dinoDef, {
  AIRTIME,
  fallTime,
  HW,
  riseTime,
  SAFE,
  SLACK,
  speedAt,
  type DinoRunGame,
} from '../../src/minigames/arcade/dino-run.game';
import snakeDef, { JOY_R, type SnakeGame } from '../../src/minigames/arcade/snake.game';
import type { MiniGameDefinition } from '../../src/minigames/sdk/types';

const DIFFS = [0, 0.25, 0.5, 0.75, 1, 1.25];
const HEIGHTS = [900, 1100, 1300];

function driverWins(def: MiniGameDefinition, seeds: number): void {
  for (const d of DIFFS) {
    for (let seed = 0; seed < seeds; seed++) {
      const h = HEIGHTS[seed % HEIGHTS.length];
      const run = new HeadlessRun(def, d, seed, 'fr', 720, h);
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
      expect(maxNodes, tag).toBeLessThan(150);
      expect(offscreen, tag).toBe(0);
      run.destroy();
      expect(run.stage.isEmpty).toBe(true);
    }
  }
}

describe('connect-dots', () => {
  it('generates a valid Hamiltonian path with the numbers in order', () => {
    for (let seed = 0; seed < 300; seed++) {
      const size = 5 + (seed % 3);
      const count = 8 + (seed % 6);
      const walls = seed % 5;
      const p = generateZip(new Rng(seed), size, count, walls);
      const total = size * size;
      expect(p.solution).toHaveLength(total);
      expect(new Set(p.solution).size).toBe(total);
      for (let i = 1; i < total; i++)
        expect(adjacent(size, p.solution[i - 1], p.solution[i])).toBe(true);
      const seen = p.solution.map((k) => p.numbers[k]).filter((v) => v > 0);
      expect(seen).toEqual(Array.from({ length: count }, (_, i) => i + 1));
      expect(p.numbers[p.solution[0]]).toBe(1);
      expect(p.numbers[p.solution[total - 1]]).toBe(count);
      expect(p.walls.size).toBe(walls);
      for (let i = 1; i < total; i++)
        expect(p.walls.has(edgeKey(p.solution[i - 1], p.solution[i]))).toBe(false);
      expect(isSolution(p, p.solution)).toBe(true);
    }
  });

  it('paths are varied (not always the serpentine)', () => {
    const starts = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      starts.add(generateZip(new Rng(seed), 6, 10, 0).solution.slice(0, 6).join(','));
    }
    expect(starts.size).toBeGreaterThan(30);
  });

  it('grows with difficulty: 5x5 with >= 8 numbers up to 7x7', () => {
    const at = (d: number) => new HeadlessRun(connectDef, d, 1).game as ConnectDotsGame;
    expect(at(0).puzzle.size).toBe(5);
    expect(at(0).puzzle.count).toBeGreaterThanOrEqual(8);
    expect(at(1).puzzle.size).toBe(7);
    expect(at(1.25).puzzle.size).toBe(7);
    expect(at(1).puzzle.count).toBeGreaterThan(at(0).puzzle.count);
  });

  it('the driver wins over many seeds, difficulties and heights', () => {
    driverWins(connectDef, 12);
  }, 60_000);

  it('dragging back undoes, grabbing an earlier cell truncates, order is enforced', () => {
    const run = new HeadlessRun(connectDef, 0, 3);
    const g = run.game as ConnectDotsGame;
    const s = run.stage;
    const sol = g.puzzle.solution;
    const at = (i: number) => g.center(sol[i]);
    s.pointerDown(...at(0));
    for (let i = 1; i <= 4; i++) s.pointerMove(...at(i));
    expect(g.path).toEqual(sol.slice(0, 5));
    s.pointerMove(...at(3));
    expect(g.path).toEqual(sol.slice(0, 4));
    s.pointerUp(...at(3));
    s.pointerDown(...at(1));
    expect(g.path).toEqual(sol.slice(0, 2));
    s.pointerUp(...at(1));
    // A neighbour of the start showing a later number cannot be entered.
    const n = g.puzzle.size;
    const start = sol[0];
    const nb = [start - 1, start + 1, start - n, start + n].find(
      (k) => k >= 0 && k < n * n && adjacent(n, start, k),
    )!;
    g.puzzle.numbers[nb] = 5;
    s.pointerDown(...at(0));
    s.pointerMove(...g.center(nb));
    expect(g.path).toEqual([start]);
    run.destroy();
  });

  it('an incomplete path does not win and time out fails', () => {
    const run = new HeadlessRun(connectDef, 0.5, 2);
    run.failIt();
    expect(run.fails).toBe(1);
  });
});

describe('dino-run', () => {
  it('the driver wins over many seeds, difficulties and heights', () => {
    driverWins(dinoDef, 30);
  }, 120_000);

  it('obstacle courses are always passable for a perfect player', () => {
    for (let seed = 0; seed < 200; seed++) {
      const d = DIFFS[seed % DIFFS.length];
      const g = new HeadlessRun(dinoDef, d, seed).game as DinoRunGame;
      const obs = g.obstacles;
      expect(obs.length).toBeGreaterThanOrEqual(5);
      expect(obs[0].kind).toBe('cactus');
      // Re-check the timeline independently: earliest landing before each obstacle.
      let free = 0;
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i];
        if (i) expect(o.x).toBeGreaterThan(obs[i - 1].x + obs[i - 1].w);
        const dur = (o.w + 2 * HW) / speedAt(g.plan, o.t);
        expect(o.t + dur).toBeLessThan(g.timeLimit);
        if (o.kind === 'cactus') {
          expect(o.t - free).toBeGreaterThanOrEqual(riseTime(o.hi) + SLACK - 1e-9);
          // One jump spans the whole cactus.
          expect(dur + riseTime(o.hi) + SAFE).toBeLessThan(fallTime(o.hi));
          free = Math.max(free, o.t + dur - fallTime(o.hi) + SAFE) + AIRTIME;
        } else {
          expect(o.t - free).toBeGreaterThanOrEqual(SLACK - 1e-9);
          free = Math.max(free, o.t + dur);
        }
      }
    }
  });

  it('mixes cacti, low and high birds at high difficulty and gets faster', () => {
    const kinds = new Set<string>();
    let easy = 0;
    let hard = 0;
    for (let seed = 0; seed < 20; seed++) {
      const h = new HeadlessRun(dinoDef, 1, seed).game as DinoRunGame;
      const e = new HeadlessRun(dinoDef, 0, seed).game as DinoRunGame;
      for (const o of h.obstacles) kinds.add(o.kind);
      easy += e.obstacles.length / e.timeLimit;
      hard += h.obstacles.length / h.timeLimit;
      expect(h.plan.v0).toBeGreaterThan(e.plan.v0);
    }
    expect([...kinds].sort()).toEqual(['cactus', 'high', 'low']);
    expect(hard).toBeGreaterThan(easy);
  });

  it('a tap anywhere jumps, swipe down ducks while held, a long press jumps', () => {
    const run = new HeadlessRun(dinoDef, 0, 1);
    const g = run.game as DinoRunGame;
    const s = run.stage;
    // Tap on the ground area: jumps (no more accidental duck).
    s.pointerDown(360, g.groundY + 150);
    s.pointerUp(360, g.groundY + 150);
    run.step(1 / 60);
    expect(g.onGround).toBe(false);
    expect(g.alt).toBeGreaterThan(0);
    run.run(AIRTIME + 0.05);
    expect(g.onGround).toBe(true);
    // Swipe down: ducks while held, stands up on release.
    s.pointerDown(360, g.groundY - 300);
    s.pointerMove(360, g.groundY - 200);
    run.step(1 / 60);
    expect(g.ducking).toBe(true);
    run.run(0.3);
    expect(g.ducking).toBe(true);
    s.pointerUp(360, g.groundY - 200);
    expect(g.ducking).toBe(false);
    // A press held without moving jumps after a short delay.
    s.pointerDown(360, g.groundY - 300);
    run.run(0.1);
    expect(g.onGround).toBe(false);
    s.pointerUp(360, g.groundY - 300);
    run.destroy();
  });

  it('doing nothing or always ducking loses', () => {
    for (let seed = 0; seed < 10; seed++) {
      const run = new HeadlessRun(dinoDef, 0.5, seed);
      const gy = (run.game as DinoRunGame).groundY;
      run.stage.pointerDown(360, gy);
      run.stage.pointerMove(360, gy + 100);
      run.run(20);
      expect(run.fails).toBe(1);
      run.destroy();
    }
  });
});

describe('snake joystick', () => {
  it('the board never overlaps the joystick', () => {
    for (const h of [900, 1100, 1300]) {
      for (const d of [0, 1]) {
        const run = new HeadlessRun(snakeDef, d, 1, 'fr', 720, h);
        const g = run.game as SnakeGame;
        const cell = g.py(1) - g.py(0);
        expect(g.py(g.rows - 1) + cell / 2 + 17).toBeLessThan(g.joyY - JOY_R);
        expect(g.joyY + JOY_R).toBeLessThan(h);
        run.destroy();
      }
    }
  });

  it('pushing the knob turns, the dead zone ignores jitter, the knob springs back', () => {
    const run = new HeadlessRun(snakeDef, 0, 1);
    const g = run.game as SnakeGame;
    const s = run.stage;
    const knob = s.find('joy-knob')[0];
    s.pointerDown(g.joyX, g.joyY);
    s.pointerMove(g.joyX + 6, g.joyY - 8);
    expect(g.queue).toHaveLength(0);
    s.pointerMove(g.joyX + 10, g.joyY - 70);
    expect(g.queue).toEqual([{ dx: 0, dy: -1 }]);
    expect(knob.y).toBeLessThan(g.joyY - 20);
    s.pointerUp(g.joyX + 10, g.joyY - 70);
    run.run(0.4);
    expect(knob.x).toBeCloseTo(g.joyX, 0);
    expect(knob.y).toBeCloseTo(g.joyY, 0);
    run.destroy();
  });
});
