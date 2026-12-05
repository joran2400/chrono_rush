import { describe, expect, it } from 'vitest';
import en from '../../src/config/i18n/en.json';
import fr from '../../src/config/i18n/fr.json';
import { parseColor, RANKS, rankFor, rankProgress } from '../../src/core/ranks';

describe('ranks', () => {
  it('are sorted, start at palier 0 and have unique ids', () => {
    expect(RANKS.length).toBeGreaterThanOrEqual(5);
    expect(RANKS[0].min).toBe(0);
    for (let i = 1; i < RANKS.length; i++) {
      expect(RANKS[i].min).toBeGreaterThan(RANKS[i - 1].min);
      expect(RANKS[i - 1].max).toBe(RANKS[i].min - 1);
    }
    expect(RANKS[RANKS.length - 1].max).toBeNull();
    expect(new Set(RANKS.map((r) => r.id)).size).toBe(RANKS.length);
  });

  it('have a name in FR and EN', () => {
    for (const r of RANKS) {
      expect(fr).toHaveProperty([`rank.${r.id}`]);
      expect(en).toHaveProperty([`rank.${r.id}`]);
    }
  });

  it('maps paliers to the right rank', () => {
    expect(rankFor(0).id).toBe(RANKS[0].id);
    expect(rankFor(-5).id).toBe(RANKS[0].id);
    expect(rankFor(Number.NaN).id).toBe(RANKS[0].id);
    for (const r of RANKS) {
      expect(rankFor(r.min).id).toBe(r.id);
      if (r.max !== null) expect(rankFor(r.max).id).toBe(r.id);
    }
    expect(rankFor(100000).id).toBe(RANKS[RANKS.length - 1].id);
  });

  it('the top rank is hard to reach', () => {
    // The simulator's near-perfect bot clears ~80 paliers: the max rank must be far beyond.
    expect(RANKS[RANKS.length - 1].min).toBeGreaterThanOrEqual(100);
  });

  it('computes the progress towards the next rank', () => {
    const second = RANKS[2];
    const first = RANKS[1];
    const mid = Math.floor((first.min + second.min) / 2);
    const p = rankProgress(mid);
    expect(p.rank.id).toBe(first.id);
    expect(p.next?.id).toBe(second.id);
    expect(p.toNext).toBe(second.min - mid);
    expect(p.progress).toBeCloseTo((mid - first.min) / (second.min - first.min));
    expect(rankProgress(first.min).progress).toBe(0);
    const top = rankProgress(RANKS[RANKS.length - 1].min + 50);
    expect(top.next).toBeNull();
    expect(top.progress).toBe(1);
    expect(top.toNext).toBe(0);
  });

  it('parses colors', () => {
    expect(parseColor('#ff8000')).toBe(0xff8000);
    expect(() => parseColor('nope')).toThrow();
  });
});
