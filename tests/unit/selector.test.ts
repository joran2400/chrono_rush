import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { Selector, type SelectorEntry } from '../../src/core/Selector';

const games: SelectorEntry[] = [
  { id: 'a1', category: 'A' },
  { id: 'a2', category: 'A' },
  { id: 'b1', category: 'B' },
  { id: 'b2', category: 'B' },
  { id: 'c1', category: 'C' },
  { id: 'd1', category: 'D', weight: 3 },
];
const opts = { seenDecay: 0.7, categoryCooldown: 2 };

describe('Selector', () => {
  it('never picks the same game twice in a row', () => {
    const s = new Selector(games, new Rng(1), opts);
    let last = '';
    for (let i = 0; i < 2000; i++) {
      const id = s.next().id;
      expect(id).not.toBe(last);
      last = id;
    }
  });

  it('forces category variety (no category in the 2 previous picks when avoidable)', () => {
    const s = new Selector(games, new Rng(2), opts);
    const cats: string[] = [];
    for (let i = 0; i < 2000; i++) {
      const pick = s.next();
      const recent = cats.slice(-2);
      expect(recent).not.toContain(pick.category);
      cats.push(pick.category);
    }
  });

  it('honors exclusions (skip) and still works with a single game', () => {
    const s = new Selector(games, new Rng(3), opts);
    for (let i = 0; i < 500; i++) expect(s.next(['d1', 'c1']).id).not.toMatch(/d1|c1/);
    const solo = new Selector([{ id: 'x', category: 'X' }], new Rng(1), opts);
    expect(solo.next().id).toBe('x');
    expect(solo.next(['x']).id).toBe('x');
  });

  it('respects weights and penalizes already-seen games', () => {
    const count = new Map<string, number>();
    for (let seed = 0; seed < 3000; seed++) {
      const s = new Selector(games, new Rng(seed), opts);
      const id = s.next().id;
      count.set(id, (count.get(id) ?? 0) + 1);
    }
    // d1 has weight 3: picked clearly more often as the first game.
    expect(count.get('d1')!).toBeGreaterThan(2 * count.get('c1')!);

    // Seen games become rarer: over a long run every game shows up.
    const s = new Selector(games, new Rng(9), opts);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(s.next().id);
    expect(seen.size).toBe(games.length);
  });

  it('is deterministic for a given seed', () => {
    const run = (seed: number) => {
      const s = new Selector(games, new Rng(seed), opts);
      return Array.from({ length: 50 }, () => s.next().id).join(',');
    };
    expect(run(42)).toBe(run(42));
    expect(run(42)).not.toBe(run(43));
  });
});

describe('Selector shuffle bag', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ id: `g${i}`, category: `c${i % 6}` }));
  const opts = { seenDecay: 0.7, categoryCooldown: 2, noRepeatWindow: 0.6 };

  it('never repeats a game within 60% of the catalogue', () => {
    const sel = new Selector(many, new Rng(5), opts);
    const picks = Array.from({ length: 400 }, () => sel.next().id);
    for (let i = 0; i < picks.length; i++) {
      const window = picks.slice(Math.max(0, i - 12), i);
      expect(window).not.toContain(picks[i]);
    }
  });

  it('remembers the end of the previous runs', () => {
    const recent = many.slice(0, 12).map((g) => g.id);
    for (let seed = 1; seed <= 50; seed++) {
      const sel = new Selector(many, new Rng(seed), opts, recent);
      expect(recent).not.toContain(sel.next().id);
    }
  });

  it('still works with a tiny catalogue', () => {
    const two = many.slice(0, 2);
    const sel = new Selector(two, new Rng(1), opts, ['g0', 'g1']);
    const a = sel.next().id;
    expect(sel.next().id).not.toBe(a);
  });
});
