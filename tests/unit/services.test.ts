import { describe, expect, it } from 'vitest';
import type { RunStats } from '../../src/core/GameSession';
import { LocalLeaderboard } from '../../src/services/LeaderboardService';
import { MockMonetization, PRODUCTS } from '../../src/services/MonetizationService';
import { SettingsService } from '../../src/services/SettingsService';
import { MemoryStorage } from '../../src/services/StorageService';

const run = (survived: number, pure = true, tier = 10): RunStats => ({
  survived,
  successes: tier,
  fails: 0,
  skipsUsed: 0,
  continuesUsed: pure ? 0 : 1,
  revivesUsed: 0,
  pure,
  tier,
  seed: 1,
});

describe('LocalLeaderboard', () => {
  it('stores the hero played; old entries have none', async () => {
    const storage = new MemoryStorage();
    await storage.set('leaderboard.v1', [
      { id: 'old', name: 'A', tier: 3, score: 10, date: '2026-01-01' },
    ]);
    const lb = new LocalLeaderboard(storage);
    const res = await lb.submit(run(100), 'Bob', 'fox');
    expect(res.entry.hero).toBe('fox');
    const list = await lb.top('global', false);
    expect(list.find((e) => e.id === res.entry.id)?.hero).toBe('fox');
    expect(list.find((e) => e.id === 'old')?.hero).toBeUndefined();
  });

  it('ranks runs, detects records and persists', async () => {
    const storage = new MemoryStorage();
    const lb = new LocalLeaderboard(storage);
    expect((await lb.submit(run(100))).isBest).toBe(true);
    const second = await lb.submit(run(50));
    expect(second.rank).toBe(2);
    expect(second.isBest).toBe(false);
    expect(second.best.score).toBe(100);
    const third = await lb.submit(run(200));
    expect(third.rank).toBe(1);
    expect(third.isBest).toBe(true);
    const reloaded = new LocalLeaderboard(storage);
    expect((await reloaded.top('global', false)).map((e) => e.score)).toEqual([200, 100, 50]);
  });

  it('ranks by paliers first, time only breaks ties', async () => {
    const lb = new LocalLeaderboard(new MemoryStorage());
    await lb.submit(run(600, true, 20));
    const more = await lb.submit(run(120, true, 30));
    expect(more.rank).toBe(1);
    expect(more.isBest).toBe(true);
    await lb.submit(run(300, true, 30));
    const top = await lb.top('global', false);
    expect(top.map((e) => [e.tier, e.score])).toEqual([
      [30, 300],
      [30, 120],
      [20, 600],
    ]);
    expect((await lb.best())?.tier).toBe(30);
    expect((await lb.best())?.score).toBe(300);
  });

  it('separates pure runs from assisted ones', async () => {
    const lb = new LocalLeaderboard(new MemoryStorage());
    await lb.submit(run(300, false, 40));
    const pure = await lb.submit(run(120, true, 12));
    expect(pure.rank).toBe(1); // ranked among pure runs only
    expect(pure.isBest).toBe(true);
    expect((await lb.top('global', true)).map((e) => e.tier)).toEqual([12]);
    expect((await lb.top('global', false)).map((e) => e.tier)).toEqual([40, 12]);
    expect((await lb.best(true))?.tier).toBe(12);
    expect((await lb.best())?.tier).toBe(40);
  });

  it('flags top 10 runs and lets the player name them', async () => {
    const storage = new MemoryStorage();
    const lb = new LocalLeaderboard(storage);
    for (let i = 0; i < 10; i++) await lb.submit(run(60, true, 20 + i));
    const low = await lb.submit(run(60, true, 5));
    expect(low.rank).toBe(11);
    expect(low.top10).toBe(false);
    const high = await lb.submit(run(60, true, 25));
    expect(high.top10).toBe(true);
    expect(await lb.lastName()).toBe('');
    await lb.rename(high.entry.id, '   Jojo   le  super héros  ');
    expect(await lb.lastName()).toBe('Jojo le supe');
    const names = (await new LocalLeaderboard(storage).top('global', false)).map((e) => e.name);
    expect(names).toContain('Jojo le supe');
    await lb.rename(high.entry.id, '   '); // empty names are ignored
    expect(await lb.lastName()).toBe('Jojo le supe');
  });

  it('migrates entries saved before the palier ranking', async () => {
    const storage = new MemoryStorage();
    await storage.set('leaderboard.v1', [
      { name: 'Toi', score: 500, successes: 8, pure: true, date: '2026-01-01T00:00:00Z' },
      { name: 'Toi', score: 90, pure: false, date: '2026-01-02T00:00:00Z' },
      null,
      'garbage',
    ]);
    const lb = new LocalLeaderboard(storage);
    const top = await lb.top('global', false);
    expect(top.map((e) => [e.tier, e.score])).toEqual([
      [8, 500],
      [0, 90],
    ]);
    expect(new Set(top.map((e) => e.id)).size).toBe(2);
    const r = await lb.submit(run(30, true, 9));
    expect(r.rank).toBe(1);
    await storage.set('leaderboard.v1', { not: 'an array' });
    expect(await lb.best()).toBeNull();
  });

  it('daily board only keeps today, friends is not supported locally', async () => {
    let now = new Date('2026-12-01T10:00:00Z');
    const lb = new LocalLeaderboard(new MemoryStorage(), () => now);
    await lb.submit(run(500));
    now = new Date('2026-12-02T10:00:00Z');
    await lb.submit(run(90));
    expect((await lb.top('daily', false)).map((e) => e.score)).toEqual([90]);
    expect(await lb.top('friends', false)).toEqual([]);
    expect(lb.supportsFriends).toBe(false);
  });

  it('can be reset', async () => {
    const lb = new LocalLeaderboard(new MemoryStorage());
    await lb.submit(run(10));
    await lb.reset();
    expect(await lb.best()).toBeNull();
  });
});

describe('SettingsService', () => {
  it('loads defaults, persists updates and notifies', async () => {
    const storage = new MemoryStorage();
    const s = new SettingsService(storage, { sound: true, music: true, haptics: true, lang: 'fr' });
    await s.load();
    let notified = false;
    s.onChange(() => (notified = true));
    await s.update({ music: false, lang: 'en' });
    expect(notified).toBe(true);
    const again = new SettingsService(storage, {
      sound: true,
      music: true,
      haptics: true,
      lang: 'fr',
    });
    expect(await again.load()).toEqual({ sound: true, music: false, haptics: true, lang: 'en' });
  });
});

describe('MockMonetization', () => {
  it('rewards ads and completes purchases', async () => {
    const m = new MockMonetization(1);
    expect(await m.showRewardedAd('continue')).toBe('rewarded');
    expect(await m.purchase(PRODUCTS.continue)).toBe('purchased');
    expect((await m.getProduct(PRODUCTS.continue))?.price).toBeTruthy();
    expect(await m.hasEntitlement(PRODUCTS.removeAds)).toBe(false);
    await m.purchase(PRODUCTS.removeAds);
    expect(await m.hasEntitlement(PRODUCTS.removeAds)).toBe(true);
  });

  it('can simulate failures', async () => {
    const m = new MockMonetization(1, { ad: 'failed', purchase: 'cancelled' });
    expect(await m.isRewardedAdReady('continue')).toBe(false);
    expect(await m.showRewardedAd('continue')).toBe('failed');
    expect(await m.purchase(PRODUCTS.continue)).toBe('cancelled');
  });
});
