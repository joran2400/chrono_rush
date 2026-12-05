import { describe, expect, it } from 'vitest';
import type { RunStats } from '../../src/core/GameSession';
import { LocalLeaderboard } from '../../src/services/LeaderboardService';
import { MockMonetization, PRODUCTS } from '../../src/services/MonetizationService';
import { SettingsService } from '../../src/services/SettingsService';
import { MemoryStorage } from '../../src/services/StorageService';

const run = (survived: number, pure = true, successes = 10): RunStats => ({
  survived,
  successes,
  fails: 0,
  skipsUsed: 0,
  continuesUsed: pure ? 0 : 1,
  revivesUsed: 0,
  pure,
  tier: successes,
  seed: 1,
});

describe('LocalLeaderboard', () => {
  it('ranks runs, detects records and persists', async () => {
    const storage = new MemoryStorage();
    const lb = new LocalLeaderboard(storage);
    expect((await lb.submit(run(100))).isBest).toBe(true);
    const second = await lb.submit(run(50));
    expect(second.rank).toBe(2);
    expect(second.isBest).toBe(false);
    expect(second.best).toBe(100);
    const third = await lb.submit(run(200));
    expect(third.rank).toBe(1);
    expect(third.isBest).toBe(true);
    const reloaded = new LocalLeaderboard(storage);
    expect((await reloaded.top('global', false)).map((e) => e.score)).toEqual([200, 100, 50]);
  });

  it('separates pure runs from assisted ones', async () => {
    const lb = new LocalLeaderboard(new MemoryStorage());
    await lb.submit(run(300, false));
    const pure = await lb.submit(run(120, true));
    expect(pure.rank).toBe(1); // ranked among pure runs only
    expect(pure.isBest).toBe(true);
    expect((await lb.top('global', true)).map((e) => e.score)).toEqual([120]);
    expect((await lb.top('global', false)).map((e) => e.score)).toEqual([300, 120]);
    expect(await lb.best(true)).toBe(120);
    expect(await lb.best()).toBe(300);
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
    expect(await lb.best()).toBe(0);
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
