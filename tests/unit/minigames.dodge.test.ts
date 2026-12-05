import { describe, expect, it } from 'vitest';
import type { GravityFlipGame } from '../../src/minigames/dodge/gravity-flip.game';
import type { LaserGridGame } from '../../src/minigames/dodge/laser-grid.game';
import type { MeteorRainGame } from '../../src/minigames/dodge/meteor-rain.game';
import type { OrbitSwitchGame } from '../../src/minigames/dodge/orbit-switch.game';
import type { DodgeGame } from '../../src/minigames/reflex/dodge.game';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';

const IDS = ['meteor-rain', 'laser-grid', 'orbit-switch', 'spiral-hell', 'gravity-flip'];
const get = (id: string) => MiniGameRegistry.get(id);

describe('dodge category', () => {
  it('registers the 5 dodge games', () => {
    const ids = MiniGameRegistry.all.filter((d) => d.category === 'dodge').map((d) => d.id);
    for (const id of IDS) expect(ids).toContain(id);
  });

  /**
   * Fairness: the driver only uses real inputs, so if it survives every seed,
   * a way out always existed. Short heights too (small phones).
   */
  it.each(IDS)(
    '%s: the driver survives many seeds at difficulty 0 and 1',
    (id) => {
      for (const d of [0, 1]) {
        for (let seed = 100; seed < 130; seed++) {
          const height = seed % 3 === 0 ? 900 : 1100;
          const run = new HeadlessRun(get(id), d, seed, 'fr', 720, height);
          run.solve();
          expect(run.successes.length, `d=${d} seed=${seed} h=${height}`).toBe(1);
          expect(run.fails).toBe(0);
          run.destroy();
        }
      }
    },
    60_000,
  );

  it.each(IDS)(
    '%s: can be lost and stays light on nodes',
    (id) => {
      for (const d of [0, 0.5, 1]) {
        const run = new HeadlessRun(get(id), d, 3);
        let maxNodes = 0;
        const spy = (dt: number) => {
          run.step(dt);
          maxNodes = Math.max(maxNodes, run.stage.nodes.length);
        };
        run.def.testDriver.solve(run.game, run.stage, spy);
        expect(maxNodes, `d=${d}`).toBeLessThan(160);
        run.destroy();
        const lose = new HeadlessRun(get(id), d, 3);
        lose.failIt();
        expect(lose.fails).toBe(1);
        lose.destroy();
      }
    },
    30_000,
  );

  it.each(IDS)('%s: survival lasts the whole timer and gets harder', (id) => {
    const def = get(id);
    const easy = new HeadlessRun(def, 0, 1).game.timeLimit;
    const hard = new HeadlessRun(def, 1, 1).game.timeLimit;
    expect(easy).toBeGreaterThanOrEqual(5);
    expect(hard).toBeLessThanOrEqual(8);
    expect(def.simulateSuccessRate(0.5, 1)).toBeLessThan(def.simulateSuccessRate(0.5, 0));
  });

  it('meteor-rain: no meteor ever crosses the safe corridor', () => {
    for (let seed = 0; seed < 20; seed++) {
      const run = new HeadlessRun(get('meteor-rain'), 1, seed);
      const g = run.game as MeteorRainGame;
      run.def.testDriver.solve(g, run.stage, (dt) => {
        run.step(dt);
        for (const m of g.meteors) {
          if (m.body && Math.abs(m.y - g.shipY) < m.r + 22) {
            expect(Math.abs(m.x - g.corridorAt(g.elapsed))).toBeGreaterThan(m.r + 22);
          }
        }
      });
      expect(run.successes).toHaveLength(1);
    }
  });

  it('laser-grid: every volley leaves a safe cell and volleys never overlap', () => {
    for (let seed = 0; seed < 40; seed++) {
      for (const d of [0, 1]) {
        const g = new HeadlessRun(get('laser-grid'), d, seed).game as LaserGridGame;
        expect(g.n).toBe(d === 0 ? 3 : 4);
        expect(g.volleys.length).toBeGreaterThan(5);
        for (let i = 0; i < g.volleys.length; i++) {
          const v = g.volleys[i];
          expect(g.safeCells(v).length).toBeGreaterThanOrEqual(1);
          expect(v.fireAt - v.warnAt).toBeGreaterThanOrEqual(0.7 - 1e-9);
          expect(v.rows.length + v.cols.length).toBeLessThanOrEqual(d === 0 ? 3 : 5);
          if (i > 0) expect(v.fireAt).toBeGreaterThan(g.volleys[i - 1].endAt + 0.1);
        }
      }
    }
  });

  it('orbit-switch: mines never meet the safe route, which changes one hop at a time', () => {
    for (let seed = 0; seed < 40; seed++) {
      const g = new HeadlessRun(get('orbit-switch'), 1, seed).game as OrbitSwitchGame;
      expect(g.mines.length).toBeGreaterThan(15);
      for (let i = 1; i < g.route.length; i++) {
        expect(g.route[i].ring).toBe((g.route[i - 1].ring + 1) % g.ringCount);
        expect(g.route[i].to - g.route[i].from).toBeGreaterThan(0.3);
      }
      for (const m of g.mines) expect(g.routeRingAt(m.meetAt)).not.toBe(m.ring);
    }
  });

  it('gravity-flip: the course forces flips (spikes on both sides)', () => {
    for (let seed = 0; seed < 30; seed++) {
      const g = new HeadlessRun(get('gravity-flip'), 0, seed).game as GravityFlipGame;
      expect(g.plan.length).toBeGreaterThan(4);
      expect(g.strips.some((s) => s.side === 0)).toBe(true);
      expect(g.strips.some((s) => s.side === 1)).toBe(true);
    }
  });
});

describe('dodge (reflex): consecutive walls force movement', () => {
  it('the gap changes lane almost every wave (<= ~10% free repeats) and stays reachable', () => {
    let pairs = 0;
    let same = 0;
    for (const d of [0, 0.5, 1]) {
      for (let seed = 0; seed < 40; seed++) {
        const run = new HeadlessRun(get('dodge'), d, seed);
        const g = run.game as DodgeGame;
        const gaps: number[] = [];
        let seen: unknown = null;
        run.def.testDriver.solve(g, run.stage, (dt) => {
          run.step(dt);
          const last = g.waves[g.waves.length - 1];
          if (last && last !== seen) {
            seen = last;
            gaps.push(last.gapLanes[0]);
          }
        });
        expect(run.successes.length, `d=${d} seed=${seed}`).toBe(1);
        for (let i = 1; i < gaps.length; i++) {
          pairs++;
          if (gaps[i] === gaps[i - 1]) same++;
          expect(Math.abs(gaps[i] - gaps[i - 1])).toBeLessThanOrEqual(2);
        }
        run.destroy();
      }
    }
    expect(pairs).toBeGreaterThan(300);
    expect(same / pairs).toBeLessThan(0.12);
  });
});
