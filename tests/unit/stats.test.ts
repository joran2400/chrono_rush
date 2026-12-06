import { describe, expect, it } from 'vitest';
import {
  applyCoins,
  applyRun,
  averageTier,
  bestWorst,
  categoryRows,
  currentStreak,
  dayDiff,
  emptyStats,
  favoriteHero,
  RECENT_RUNS,
  sanitizeStats,
  topPlayed,
  winRate,
  type GameResult,
  type RunSummary,
} from '../../src/core/stats';
import { StatsService } from '../../src/services/StatsService';
import { MemoryStorage } from '../../src/services/StorageService';

const g = (id: string, won: boolean, extra: Partial<GameResult> = {}): GameResult => ({
  id,
  category: id.startsWith('q') ? 'quiz' : 'reflex',
  won,
  perfect: false,
  boss: false,
  ...extra,
});

const run = (tier: number, games: GameResult[], hero = 'blob', extra: Partial<RunSummary> = {}) =>
  ({
    tier,
    survived: tier * 5,
    hero,
    games,
    skips: 0,
    continues: 0,
    revives: 0,
    ...extra,
  }) as RunSummary;

describe('stats core', () => {
  it('accumulates runs, games, categories and records', () => {
    let s = emptyStats();
    s = applyRun(
      s,
      run(
        3,
        [g('tap', true, { perfect: true }), g('tap', false), g('quiz1', true, { boss: true })],
        'blob',
        { skips: 2, continues: 1, revives: 1 },
      ),
      '2026-12-01',
    );
    s = applyRun(s, run(7, [g('tap', true)], 'fox'), '2026-12-01');
    expect(s.runs).toBe(2);
    expect(s.bestTier).toBe(7);
    expect(s.bestTime).toBe(35);
    expect(s.playTime).toBe(50);
    expect(averageTier(s)).toBe(5);
    expect(s.won).toBe(3);
    expect(s.lost).toBe(1);
    expect(winRate(s)).toBe(0.75);
    expect(s.perfects).toBe(1);
    expect(s.bosses).toBe(1);
    expect(s.skips).toBe(2);
    expect(s.continues).toBe(1);
    expect(s.revives).toBe(1);
    expect(s.games.tap).toEqual({ won: 2, lost: 1 });
    expect(s.categories.quiz).toEqual({ won: 1, lost: 0 });
    expect(categoryRows(s)[0].id).toBe('reflex');
    expect(topPlayed(s)[0]).toMatchObject({ id: 'tap', played: 3 });
    expect(s.recent.map((r) => r.tier)).toEqual([3, 7]);
    expect(applyCoins(s, 40).coins).toBe(40);
  });

  it('never mutates the previous stats', () => {
    const a = emptyStats();
    const b = applyRun(a, run(2, [g('tap', true)]), '2026-12-01');
    expect(a.runs).toBe(0);
    expect(a.games).toEqual({});
    const c = applyRun(b, run(2, [g('tap', true)]), '2026-12-01');
    expect(b.games.tap.won).toBe(1);
    expect(c.games.tap.won).toBe(2);
  });

  it('keeps only the last runs', () => {
    let s = emptyStats();
    for (let i = 0; i < RECENT_RUNS + 5; i++) s = applyRun(s, run(i, []), '2026-12-01');
    expect(s.recent).toHaveLength(RECENT_RUNS);
    expect(s.recent[RECENT_RUNS - 1].tier).toBe(RECENT_RUNS + 4);
  });

  it('tracks the streak of consecutive days', () => {
    expect(dayDiff('2026-12-31', '2027-01-01')).toBe(1);
    let s = emptyStats();
    s = applyRun(s, run(1, []), '2026-12-01');
    s = applyRun(s, run(1, []), '2026-12-01');
    s = applyRun(s, run(1, []), '2026-12-02');
    s = applyRun(s, run(1, []), '2026-12-03');
    expect(s.streak).toBe(3);
    expect(s.days).toBe(3);
    expect(currentStreak(s, '2026-12-04')).toBe(3);
    expect(currentStreak(s, '2026-12-05')).toBe(0);
    s = applyRun(s, run(1, []), '2026-12-06');
    expect(s.streak).toBe(1);
    expect(s.bestStreak).toBe(3);
  });

  it('finds the favorite hero and best / worst games', () => {
    let s = emptyStats();
    s = applyRun(s, run(1, [g('a', true), g('a', true), g('a', true)], 'fox'), '2026-12-01');
    s = applyRun(s, run(1, [g('b', false), g('b', false), g('b', true)], 'blob'), '2026-12-01');
    s = applyRun(s, run(1, [g('c', true)], 'blob'), '2026-12-01');
    expect(favoriteHero(s)).toEqual({ id: 'blob', runs: 2 });
    const bw = bestWorst(s, 3);
    expect(bw?.best.id).toBe('a');
    expect(bw?.worst.id).toBe('b');
    expect(bestWorst(emptyStats())).toBeNull();
    expect(favoriteHero(emptyStats())).toBeNull();
  });

  it('repairs garbage from storage', () => {
    expect(sanitizeStats(null)).toEqual(emptyStats());
    const s = sanitizeStats({
      runs: 'x',
      bestTier: 12,
      games: { a: { won: 2, lost: -1 }, b: 'bad' },
      heroes: { fox: 3, bad: 'no' },
      recent: [{ tier: 4, survived: 20, hero: 'fox', day: '2026-12-01' }, null],
    });
    expect(s.runs).toBe(0);
    expect(s.bestTier).toBe(12);
    expect(s.games).toEqual({ a: { won: 2, lost: 0 } });
    expect(s.heroes).toEqual({ fox: 3 });
    expect(s.recent).toHaveLength(1);
  });
});

describe('StatsService', () => {
  it('persists runs and coins, serializing concurrent writes', async () => {
    const storage = new MemoryStorage();
    const svc = new StatsService(storage, () => '2026-12-01');
    await Promise.all([svc.recordRun(run(5, [g('tap', true)])), svc.addCoins(30)]);
    const reloaded = new StatsService(storage, () => '2026-12-01');
    const s = await reloaded.load();
    expect(s.runs).toBe(1);
    expect(s.coins).toBe(30);
    expect(s.games.tap.won).toBe(1);
  });
});
