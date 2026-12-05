import { describe, expect, it } from 'vitest';
import {
  CHARACTERS,
  CHARACTERS_CONFIG,
  CHESTS,
  coinsForRun,
  creditRun,
  newProfile,
  openChest,
  RARITIES,
  rollRarity,
  sanitizeProfile,
} from '../../src/core/characters';
import { defaultBalance } from '../../src/core/config';
import { GameSession } from '../../src/core/GameSession';
import { Rng } from '../../src/core/rng';
import { MemoryStorage } from '../../src/services/StorageService';
import { ProfileService } from '../../src/services/ProfileService';

const games = [
  { id: 'a', category: 'x' },
  { id: 'b', category: 'y' },
  { id: 'c', category: 'z' },
];

describe('characters config', () => {
  it('has unique ids, every rarity, and a power-less starter', () => {
    const ids = CHARACTERS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RARITIES) expect(CHARACTERS.some((c) => c.rarity === r)).toBe(true);
    expect(Object.keys(CHARACTERS[0].perks)).toHaveLength(0);
  });

  it('chest odds sum to 1 and every legendary has a revive', () => {
    for (const c of CHESTS) {
      const sum = RARITIES.reduce((s, r) => s + c.odds[r], 0);
      expect(sum).toBeCloseTo(1, 6);
    }
    for (const c of CHARACTERS.filter((x) => x.rarity === 'legendary'))
      expect(c.perks.revives).toBeGreaterThan(0);
  });

  it('rolls rarities with the configured odds', () => {
    const rng = new Rng(7);
    const chest = CHESTS.find((c) => c.id === 'super')!;
    const n = 20000;
    const count: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const r = rollRarity(chest.odds, rng);
      count[r] = (count[r] ?? 0) + 1;
    }
    for (const r of RARITIES) expect((count[r] ?? 0) / n).toBeCloseTo(chest.odds[r], 1);
  });

  it('never rolls a rarity with zero odds', () => {
    const rng = new Rng(3);
    const legend = CHESTS.find((c) => c.id === 'legend')!;
    for (let i = 0; i < 5000; i++) expect(rollRarity(legend.odds, rng)).not.toBe('common');
  });
});

describe('profile economy', () => {
  it('opens a chest: pays, unlocks or refunds duplicates', () => {
    let p = { ...newProfile(), coins: 100000 };
    const rng = new Rng(11);
    let refunds = 0;
    for (let i = 0; i < 200; i++) {
      const before = p.coins;
      const r = openChest(p, 'basic', rng)!;
      expect(r).not.toBeNull();
      const price = CHESTS[0].price;
      expect(r.profile.coins).toBe(before - price + r.result.refund);
      if (r.result.duplicate) refunds++;
      p = r.profile;
    }
    expect(refunds).toBeGreaterThan(0);
    expect(new Set(p.owned).size).toBe(p.owned.length);
  });

  it('refuses a chest the player cannot afford', () => {
    expect(openChest({ ...newProfile(), coins: 10 }, 'basic', new Rng(1))).toBeNull();
  });

  it('caps the coins earned by playing per day, not purchases', async () => {
    const cap = CHARACTERS_CONFIG.economy.dailyCap;
    const big = { successes: 500, survived: 3600 };
    expect(coinsForRun(big)).toBeGreaterThan(cap);
    const day1 = creditRun(newProfile(), big, '2026-01-01');
    expect(day1.earned).toBe(cap);
    expect(day1.capped).toBe(true);
    const again = creditRun(day1.profile, big, '2026-01-01');
    expect(again.earned).toBe(0);
    const day2 = creditRun(again.profile, { successes: 10, survived: 120 }, '2026-01-02');
    expect(day2.earned).toBe(coinsForRun({ successes: 10, survived: 120 }));

    const svc = new ProfileService(new MemoryStorage());
    await svc.load();
    const before = svc.current.coins;
    await svc.addCoins(5000);
    expect(svc.current.coins).toBe(before + 5000);
  });

  it('repairs corrupted saves', () => {
    const p = sanitizeProfile({ coins: -5, owned: ['nope', 'neko'], selected: 'nope' });
    expect(p.coins).toBe(0);
    expect(p.owned).toEqual([CHARACTERS[0].id, 'neko']);
    expect(p.selected).toBe(CHARACTERS[0].id);
  });

  it('persists selection only for owned characters', async () => {
    const storage = new MemoryStorage();
    const svc = new ProfileService(storage);
    await svc.load();
    await svc.select('drako');
    expect(svc.current.selected).toBe(CHARACTERS[0].id);
    const reloaded = new ProfileService(storage);
    expect((await reloaded.load()).coins).toBe(CHARACTERS_CONFIG.economy.startCoins);
  });
});

describe('character perks in the session', () => {
  it('start bonus, gain and penalty multipliers', () => {
    const base = new GameSession(defaultBalance, games, 1);
    const s = new GameSession(defaultBalance, games, 1, {
      startBonus: 8,
      gainMultiplier: 1.5,
      penaltyMultiplier: 0.5,
    });
    expect(s.chrono.remaining).toBe(defaultBalance.startTime + 8);
    base.start();
    s.start();
    base.tick(30);
    s.tick(30);
    const b0 = base.chrono.remaining;
    const s0 = s.chrono.remaining;
    base.reportSuccess();
    s.reportSuccess();
    expect(s.chrono.remaining - s0).toBeCloseTo((base.chrono.remaining - b0) * 1.5, 5);
    const b1 = base.chrono.remaining;
    const s1 = s.chrono.remaining;
    base.reportFail();
    s.reportFail();
    expect(s1 - s.chrono.remaining).toBeCloseTo((b1 - base.chrono.remaining) * 0.5, 5);
  });

  it('shields forgive failures', () => {
    const s = new GameSession(defaultBalance, games, 2, { shields: 1 });
    s.start();
    const r0 = s.chrono.remaining;
    s.reportFail();
    expect(s.chrono.remaining).toBe(r0);
    expect(s.shields).toBe(0);
    s.reportFail();
    expect(s.chrono.remaining).toBeLessThan(r0);
  });

  it('free skips from perks', () => {
    const s = new GameSession(defaultBalance, games, 3, { freeSkips: 2 });
    s.start();
    expect(s.skipStatus().free).toBe(true);
    const r0 = s.chrono.remaining;
    s.skip();
    expect(s.chrono.remaining).toBe(r0);
  });

  it('a legendary revive brings the player back once, for free', () => {
    const s = new GameSession(defaultBalance, games, 4, { revives: 1, reviveSeconds: 15 });
    const events: string[] = [];
    s.on((e) => events.push(e.type === 'perk' ? `perk:${e.perk}` : e.type));
    const first = s.start();
    s.tick(1000);
    expect(s.phase).toBe('playing');
    expect(s.chrono.remaining).toBe(15);
    expect(events).toContain('perk:revive');
    expect(s.round.gameId).toBe(first.gameId);
    expect(s.stats.revivesUsed).toBe(1);
    expect(s.stats.pure).toBe(true);
    s.tick(1000);
    expect(s.phase).toBe('timeUp');
  });

  it('a revive also triggers when a penalty kills', () => {
    const s = new GameSession(defaultBalance, games, 5, { revives: 1, reviveSeconds: 15 });
    s.start();
    s.tick(defaultBalance.startTime - 1);
    expect(s.reportFail()).not.toBeNull();
    expect(s.phase).toBe('playing');
    expect(s.chrono.remaining).toBe(15);
  });
});
