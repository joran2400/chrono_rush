import { describe, expect, it } from 'vitest';
import def, { FlashCountGame } from '../../src/minigames/observation/flash-count.game';
import { HeadlessRun } from '../../src/minigames/sdk/harness';

const DIFFS = [0, 0.25, 0.5, 0.75, 1, 1.25];

describe('flash-count', () => {
  it('scatters non-overlapping shapes and counts only the targets', () => {
    for (const d of DIFFS) {
      for (let seed = 1; seed <= 15; seed++) {
        const run = new HeadlessRun(def, d, seed);
        const g = run.game as FlashCountGame;
        const nodes = g.items.map((it) => it.node);
        for (let i = 0; i < nodes.length; i++) {
          for (let j = i + 1; j < nodes.length; j++) {
            const dist = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
            expect(dist).toBeGreaterThan(60);
          }
        }
        expect(g.answer).toBe(g.items.filter((it) => it.target).length);
        expect(g.answer).toBeGreaterThanOrEqual(2);
        if (g.filter.kind !== 'all') expect(g.items.length).toBeGreaterThan(g.answer);
        run.destroy();
      }
    }
  });

  it('hides the shapes, then offers distinct close answers including the right one', () => {
    for (const d of [0, 1]) {
      const run = new HeadlessRun(def, d, 3);
      const g = run.game as FlashCountGame;
      run.run(0.3);
      expect(g.items.every((it) => !it.node.visible)).toBe(true); // cue
      expect(g.buttons.length).toBe(0);
      run.run(0.6);
      expect(g.items.some((it) => it.node.visible)).toBe(true); // flash
      run.run(1.2);
      expect(g.items.every((it) => !it.node.visible)).toBe(true);
      expect(g.buttons.length).toBe(d === 0 ? 3 : 4);
      expect(new Set(g.choices).size).toBe(g.choices.length);
      expect(g.choices).toContain(g.answer);
      for (const c of g.choices) expect(Math.abs(c - g.answer)).toBeLessThanOrEqual(3);
      run.destroy();
    }
  });

  it('uses "count only" rounds at high level and more shapes than at low level', () => {
    let filtered = 0;
    let lowMax = 0;
    let highMin = Infinity;
    for (let seed = 1; seed <= 30; seed++) {
      const lo = new HeadlessRun(def, 0, seed);
      lowMax = Math.max(lowMax, (lo.game as FlashCountGame).items.length);
      expect((lo.game as FlashCountGame).filter.kind).toBe('all');
      lo.destroy();
      const hi = new HeadlessRun(def, 1, seed);
      const g = hi.game as FlashCountGame;
      highMin = Math.min(highMin, g.items.length);
      if (g.filter.kind !== 'all') filtered++;
      hi.destroy();
    }
    expect(lowMax).toBeLessThanOrEqual(5);
    expect(highMin).toBeGreaterThanOrEqual(9);
    expect(filtered).toBeGreaterThan(15);
  });

  it('a fast right answer is perfect', () => {
    const run = new HeadlessRun(def, 0.5, 2);
    run.solve();
    expect(run.successes).toEqual([true]);
  });
});
