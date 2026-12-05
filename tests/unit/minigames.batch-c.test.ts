import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import type { FightGame } from '../../src/minigames/arcade/fight.game';
import {
  decode,
  encode,
  generatePuzzle,
  GOAL,
  neighbors,
  type CarEscapeGame,
} from '../../src/minigames/puzzle/car-escape.game';
import type { MolesGame } from '../../src/minigames/reflex/moles.game';
import { solvePull, type ArcheryGame } from '../../src/minigames/precision/archery.game';

const IDS = ['fight', 'car-escape', 'moles', 'archery'];
const CATS: Record<string, string> = {
  fight: 'arcade',
  'car-escape': 'puzzle',
  moles: 'reflex',
  archery: 'precision',
};
const get = (id: string) => MiniGameRegistry.get(id);

describe('batch C: registration and drivers', () => {
  it.each(IDS)('%s is registered in its category', (id) => {
    expect(get(id).category).toBe(CATS[id]);
  });

  it.each(IDS)('%s: the driver wins over many seeds at every difficulty', (id) => {
    const seeds = id === 'car-escape' ? 12 : 20;
    for (const d of [0, 0.25, 0.5, 0.75, 1]) {
      for (let seed = 0; seed < seeds; seed++) {
        const run = new HeadlessRun(get(id), d, seed);
        run.solve();
        expect(run.successes, `${id} d=${d} seed=${seed}`).toHaveLength(1);
        expect(run.fails).toBe(0);
        expect(run.game.elapsed).toBeLessThan(run.game.timeLimit);
        run.destroy();
      }
    }
  });

  it.each(IDS)('%s: stays under ~150 live nodes', (id) => {
    for (const d of [0, 1]) {
      const run = new HeadlessRun(get(id), d, 3);
      let max = 0;
      for (let i = 0; i < 240 && !run.game.finished; i++) {
        run.step(1 / 60);
        max = Math.max(max, run.stage.nodes.filter((n) => n.depth < 1000).length);
      }
      expect(max, `${id} d=${d}`).toBeLessThanOrEqual(155);
      run.destroy();
    }
  });
});

describe('car-escape: puzzles', () => {
  /** Independent plain BFS: minimal moves from start to the goal. */
  function bfs(vs: Parameters<typeof neighbors>[0], start: number[]): number {
    const seen = new Map<number, number>([[encode(start), 0]]);
    const q = [start];
    for (let i = 0; i < q.length; i++) {
      const d = seen.get(encode(q[i]))!;
      if (q[i][0] === GOAL) return d;
      for (const nb of neighbors(vs, q[i])) {
        const k = encode(nb);
        if (!seen.has(k)) {
          seen.set(k, d + 1);
          q.push(nb);
        }
      }
    }
    return -1;
  }

  it('generates puzzles with a proven optimal within the level range', () => {
    const ranges = [
      [7, 2, 4],
      [9, 4, 6],
      [11, 6, 9],
    ] as const;
    for (const [v, lo, hi] of ranges) {
      for (let seed = 0; seed < 15; seed++) {
        const p = generatePuzzle(new Rng(seed * 31 + v), v, lo, hi);
        expect(p.optimal, `v=${v} seed=${seed}`).toBeGreaterThanOrEqual(lo);
        expect(p.optimal).toBeLessThanOrEqual(hi);
        expect(p.start[0]).not.toBe(GOAL);
        expect(bfs(p.vehicles, p.start)).toBe(p.optimal);
        expect(decode(encode(p.start), p.start.length)).toEqual(p.start);
      }
    }
  });

  it('level 0 asks 2-4 moves and the top 6-9 moves; the driver is perfect', () => {
    for (const [d, lo, hi] of [
      [0, 2, 4],
      [1, 6, 9],
    ] as const) {
      for (let seed = 0; seed < 8; seed++) {
        const run = new HeadlessRun(get('car-escape'), d, seed);
        const g = run.game as CarEscapeGame;
        expect(g.puzzle.optimal).toBeGreaterThanOrEqual(lo);
        expect(g.puzzle.optimal).toBeLessThanOrEqual(hi);
        expect(g.timeLimit).toBeGreaterThanOrEqual(15);
        expect(g.timeLimit).toBeLessThanOrEqual(18);
        run.solve();
        expect(run.successes).toEqual([true]);
        expect(g.moves).toBe(g.puzzle.optimal);
        run.destroy();
      }
    }
  });

  it('cars cannot be dragged through each other', () => {
    const run = new HeadlessRun(get('car-escape'), 0.5, 2);
    const g = run.game as CarEscapeGame;
    for (const car of g.cars) {
      const c = g.centerOf(car, g.pos[car.index]);
      run.stage.pointerDown(c.x, c.y);
      run.stage.pointerMove(c.x + 700, c.y + 700);
      run.stage.pointerUp(c.x + 700, c.y + 700);
      run.step(1 / 60);
    }
    // Still a legal, solvable position.
    expect(g.puzzle.dist.has(encode(g.pos))).toBe(true);
    run.destroy();
  });
});

describe('moles: fairness', () => {
  it('always plans enough moles in time and never two creatures in one hole', () => {
    for (const d of [0, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9, 1]) {
      for (let seed = 0; seed < 30; seed++) {
        const run = new HeadlessRun(get('moles'), d, seed);
        const g = run.game as MolesGame;
        const moles = g.events.filter(
          (e) => e.kind === 'mole' && e.t + 0.14 + e.up * 0.6 < g.timeLimit,
        );
        expect(moles.length).toBeGreaterThanOrEqual(Math.ceil(g.quota * 1.35));
        for (let h = 0; h < 9; h++) {
          const ev = g.events.filter((e) => e.hole === h);
          for (let i = 1; i < ev.length; i++) {
            expect(ev[i].t).toBeGreaterThan(ev[i - 1].t + 0.14 + ev[i - 1].up + 0.16 + 0.39);
          }
        }
        run.destroy();
      }
    }
  });

  it('a human-like player (reaction delay, max 6 taps/s) usually wins at level 0', () => {
    let wins = 0;
    for (let seed = 0; seed < 40; seed++) {
      const run = new HeadlessRun(get('moles'), 0, seed);
      const g = run.game as MolesGame;
      const seenAt = new Map<object, number>();
      let lastTap = -1;
      while (!g.finished) {
        for (const h of g.holes) {
          const c = h.creature;
          if (!g.tappable(c) || c.kind !== 'mole') continue;
          if (!seenAt.has(c)) seenAt.set(c, g.elapsed);
          if (g.elapsed - seenAt.get(c)! >= 0.4 && g.elapsed - lastTap >= 0.17) {
            run.stage.tap(h.zone);
            lastTap = g.elapsed;
          }
        }
        run.step(1 / 60);
      }
      wins += run.successes.length;
      run.destroy();
    }
    expect(wins).toBeGreaterThanOrEqual(32);
  });

  it('tapping a trap loses', () => {
    const run = new HeadlessRun(get('moles'), 1, 5);
    run.failIt();
    expect(run.fails).toBe(1);
    run.destroy();
  });
});

describe('archery: fairness', () => {
  it('a hitting shot always exists, the guide is shown at low levels only', () => {
    for (const d of [0, 0.5, 1]) {
      for (let seed = 0; seed < 30; seed++) {
        const run = new HeadlessRun(get('archery'), d, seed);
        const g = run.game as ArcheryGame;
        expect(solvePull(g), `d=${d} seed=${seed}`).not.toBeNull();
        expect(g.tx).toBeLessThan(run.stage.width - g.radius);
        const dots = run.stage.nodes.filter((n) => n.kind === 'circle' && n.depth === 30);
        if (d === 0) {
          expect(dots.length).toBeGreaterThan(0);
          expect(g.wind).toBe(0);
        }
        if (d === 1) expect(dots.length).toBe(0);
        run.destroy();
      }
    }
  });

  it('a slightly imprecise archer (pull error up to 4 units) still wins at level 0', () => {
    let wins = 0;
    for (let seed = 0; seed < 30; seed++) {
      const run = new HeadlessRun(get('archery'), 0, seed);
      const g = run.game as ArcheryGame;
      const noise = new Rng(seed + 99);
      while (!g.finished) {
        if (g.ready && !g.flight && g.elapsed > 0.8) {
          const p = solvePull(g)!;
          const sx = 400;
          const sy = 400;
          run.stage.pointerDown(sx, sy);
          const ex = sx - p.x + noise.range(-4, 4);
          const ey = sy - p.y + noise.range(-4, 4);
          run.stage.pointerMove(ex, ey);
          run.stage.pointerUp(ex, ey);
          run.run(0.8);
        }
        run.step(1 / 60);
      }
      wins += run.successes.length;
      run.destroy();
    }
    expect(wins).toBeGreaterThanOrEqual(27);
  });
});

describe('fight: fairness', () => {
  /**
   * Human-like boxer: blocks after a noisy reaction delay (mean +- 0.06 s),
   * punches at most `rate` times per second.
   */
  function humanFight(d: number, seed: number, reaction: number, rate: number): boolean {
    const run = new HeadlessRun(get('fight'), d, seed);
    const g = run.game as FightGame;
    const S = run.stage;
    const noise = new Rng(seed + 1000);
    let windupSeen = -1;
    let react = reaction;
    let lastTap = -1;
    while (!g.finished) {
      const danger = g.state === 'windup' || g.state === 'strike';
      if (danger && windupSeen < 0) {
        windupSeen = g.elapsed;
        react = reaction + (noise.next() + noise.next() + noise.next() - 1.5) * 0.12;
      }
      if (!danger) windupSeen = -1;
      if (danger && !g.guarding && g.elapsed - windupSeen >= react) {
        S.pointerDown(g.guardZone.x, g.guardZone.y);
      } else if (!danger && g.guarding) {
        S.pointerUp(g.guardZone.x, g.guardZone.y);
      } else if (!g.guarding && g.vulnerable && g.elapsed - lastTap >= 1 / rate) {
        S.tap(g.botZone);
        lastTap = g.elapsed;
      }
      run.step(1 / 60);
    }
    const won = run.successes.length === 1;
    run.destroy();
    return won;
  }

  it('an attentive player (0.45 s reaction, 4.5 punches/s) usually wins at level 0', () => {
    let wins = 0;
    for (let seed = 0; seed < 40; seed++) wins += humanFight(0, seed, 0.45, 4.5) ? 1 : 0;
    expect(wins).toBeGreaterThanOrEqual(34);
  });

  it('the top level is hard: even fast players often lose', () => {
    let fast = 0;
    let good = 0;
    for (let seed = 0; seed < 40; seed++) {
      fast += humanFight(1, seed, 0.35, 6) ? 1 : 0;
      good += humanFight(1, seed, 0.4, 6) ? 1 : 0;
    }
    expect(fast).toBeLessThan(34);
    expect(good).toBeLessThan(20);
  });

  it('never blocking loses, guard-up phases block punches', () => {
    const run = new HeadlessRun(get('fight'), 0.5, 1);
    const g = run.game as FightGame;
    let guardTapped = false;
    while (!g.finished) {
      if (g.state === 'guard' && !guardTapped) {
        const hp = g.hp;
        run.stage.tap(g.botZone);
        expect(g.hp).toBe(hp);
        guardTapped = true;
      }
      run.step(1 / 60);
    }
    expect(run.fails).toBe(1);
    run.destroy();
  });
});
