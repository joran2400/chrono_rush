import { describe, expect, it } from 'vitest';
import {
  HERO_EPOCH,
  STARTER_ID,
  adsLeft,
  CHARACTERS,
  claimAdReward,
  CHARACTERS_CONFIG,
  CHESTS,
  coinsForRun,
  creditRun,
  newProfile,
  openChest,
  RARITIES,
  rollRarity,
  rarityRank,
  sanitizeProfile,
  sortCharacters,
  canUpgrade,
  levelOf,
  perksFor,
  rememberGames,
  RECENT_GAMES_KEPT,
  upgradeCharacter,
  upgradeCost,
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
    for (const c of CHARACTERS.filter((x) => rarityRank(x.rarity) >= rarityRank('legendary')))
      expect(c.perks.revives).toBeGreaterThan(0);
  });

  it('every revive lasts at least 16 s at level 1 and grows with the level', () => {
    const revivers = CHARACTERS.filter((c) => c.perks.revives);
    expect(revivers.length).toBeGreaterThan(0);
    for (const c of revivers) {
      expect(c.perks.reviveSeconds!).toBeGreaterThanOrEqual(16);
      expect(perksFor(c, 1).reviveSeconds).toBe(c.perks.reviveSeconds);
      expect(perksFor(c, CHARACTERS_CONFIG.upgrade.maxLevel).reviveSeconds!).toBeGreaterThan(
        c.perks.reviveSeconds!,
      );
    }
  });

  it('every hero has its own species, and the new heroes drop from chests by rarity', () => {
    const species = CHARACTERS.map((c) => c.species);
    expect(new Set(species).size).toBe(species.length);
    const want: Record<string, [string, string]> = {
      pikou: ['epic', 'hedgehog'],
      axo: ['common', 'axolotl'],
      miso: ['epic', 'calico'],
      boo: ['common', 'ghost'],
      kiminou: ['mythic', 'ballerina'],
      plume: ['rare', 'owl'],
      momo: ['epic', 'redpanda'],
      pyro: ['legendary', 'phoenix'],
      charline: ['mythic', 'jellyfish'],
      nicolas: ['mythic', 'coyote'],
    };
    for (const [id, [rarity, sp]] of Object.entries(want)) {
      const c = CHARACTERS.find((x) => x.id === id)!;
      expect(c.rarity).toBe(rarity);
      expect(c.species).toBe(sp);
      expect(c.name.fr).toBe(c.name.en);
    }
    // a chest that only drops commons eventually gives the new common hero
    const only = {
      ...CHARACTERS_CONFIG,
      chests: [{ ...CHESTS[0], odds: { ...CHESTS[0].odds, common: 1, rare: 0, epic: 0 } }],
    };
    let p = { ...newProfile(), coins: 1e6 };
    const rng = new Rng(21);
    for (let i = 0; i < 200 && !p.owned.includes('axo'); i++)
      p = openChest(p, CHESTS[0].id, rng, only)!.profile;
    expect(p.owned).toContain('axo');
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
    const big = { successes: 900, survived: 3600 };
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
    const p = sanitizeProfile({
      coins: -5,
      owned: ['nope', 'neko'],
      selected: 'nope',
      heroEpoch: HERO_EPOCH,
    });
    expect(p.coins).toBe(0);
    expect(p.owned).toEqual([CHARACTERS[0].id, 'neko']);
    expect(p.selected).toBe(CHARACTERS[0].id);
  });

  it('persists selection only for owned characters', async () => {
    const storage = new MemoryStorage();
    const svc = new ProfileService(storage, false);
    await svc.load();
    await svc.select('drako');
    expect(svc.current.selected).toBe(CHARACTERS[0].id);
    const reloaded = new ProfileService(storage, false);
    expect((await reloaded.load()).coins).toBe(CHARACTERS_CONFIG.economy.startCoins);
  });
});

it('test unlock gives every hero', async () => {
  const svc = new ProfileService(new MemoryStorage(), true);
  expect((await svc.load()).owned).toHaveLength(CHARACTERS.length);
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

describe('character upgrades', () => {
  const def = CHARACTERS.find((c) => c.perks.gainMultiplier && c.rarity === 'epic')!;
  const u = CHARACTERS_CONFIG.upgrade;

  it('duplicates from chests give upgrade cards', () => {
    let p = { ...newProfile(), coins: 1_000_000 };
    const rng = new Rng(3);
    let dups = 0;
    for (let i = 0; i < 200; i++) {
      const r = openChest(p, 'basic', rng)!;
      if (r.result.duplicate) {
        dups++;
        expect(r.profile.cards[r.result.character.id]).toBe(r.result.cards);
        expect(r.result.cards).toBe((p.cards[r.result.character.id] ?? 0) + 1);
      }
      p = r.profile;
    }
    expect(dups).toBeGreaterThan(0);
  });

  it('upgrading spends cards and coins, up to the max level', () => {
    let p = { ...newProfile(), coins: 1_000_000, owned: [CHARACTERS[0].id, def.id] };
    expect(canUpgrade(p, def)).toBe(false);
    p = { ...p, cards: { [def.id]: 100 } };
    for (let level = 1; level < u.maxLevel; level++) {
      const cost = upgradeCost(def, level)!;
      const next = upgradeCharacter(p, def.id)!;
      expect(next.coins).toBe(p.coins - cost.coins);
      expect(next.cards[def.id]).toBe(p.cards[def.id] - cost.cards);
      expect(levelOf(next, def.id)).toBe(level + 1);
      p = next;
    }
    expect(upgradeCost(def, u.maxLevel)).toBeNull();
    expect(upgradeCharacter(p, def.id)).toBeNull();
  });

  it('cannot upgrade without enough coins or a locked character', () => {
    const p = {
      ...newProfile(),
      coins: 0,
      owned: [CHARACTERS[0].id, def.id],
      cards: { [def.id]: 9 },
    };
    expect(upgradeCharacter(p, def.id)).toBeNull();
    const locked = { ...p, coins: 1e6, owned: [CHARACTERS[0].id] };
    expect(upgradeCharacter(locked, def.id)).toBeNull();
  });

  it('higher levels strengthen perks', () => {
    const l1 = perksFor(def, 1);
    const l5 = perksFor(def, u.maxLevel);
    expect(l1.gainMultiplier).toBe(def.perks.gainMultiplier);
    expect(l5.gainMultiplier!).toBeGreaterThan(l1.gainMultiplier!);
    expect(l5.startBonus).toBe(
      (def.perks.startBonus ?? 0) + u.startBonusPerLevel * (u.maxLevel - 1),
    );
    const tank = CHARACTERS.find((c) => c.perks.penaltyMultiplier)!;
    expect(perksFor(tank, 5).penaltyMultiplier!).toBeLessThan(tank.perks.penaltyMultiplier!);
    expect(perksFor(tank, 5).penaltyMultiplier!).toBeGreaterThan(0);
  });

  it('sanitize clamps levels and drops unknown cards', () => {
    const p = sanitizeProfile({
      heroEpoch: HERO_EPOCH,
      owned: [def.id],
      levels: { [def.id]: 99, nope: 3 },
      cards: { [def.id]: 2, nope: 4 },
    });
    expect(p.levels[def.id]).toBe(u.maxLevel);
    expect(p.levels.nope).toBeUndefined();
    expect(p.cards.nope).toBeUndefined();
    expect(p.cards[def.id]).toBe(2);
  });

  it('remembers played mini-games across runs', () => {
    let p = newProfile();
    p = rememberGames(p, ['a', 'b']);
    p = rememberGames(
      p,
      Array.from({ length: 50 }, (_, i) => `g${i}`),
    );
    expect(p.recentGames.length).toBe(RECENT_GAMES_KEPT);
    expect(p.knownGames).toContain('a');
    expect(p.recentGames.at(-1)).toBe('g49');
  });

  it('the profile service upgrades and persists', async () => {
    const storage = new MemoryStorage();
    const svc = new ProfileService(storage);
    await svc.load();
    expect(await svc.upgrade(CHARACTERS[0].id)).toBe(false);
  });
});

describe('mythic and ultimate rarities', () => {
  const u = CHARACTERS_CONFIG.upgrade;
  const legend = CHESTS.find((c) => c.id === 'legend')!;

  it('are the two rarest tiers, above legendary', () => {
    expect(RARITIES.slice(-3)).toEqual(['legendary', 'mythic', 'ultimate']);
    expect(rarityRank('ultimate')).toBe(RARITIES.length - 1);
    expect(rarityRank('mythic')).toBeGreaterThan(rarityRank('legendary'));
    expect(rarityRank('nope')).toBe(0);
  });

  it('every rarity table covers them', () => {
    for (const r of RARITIES) {
      expect(CHARACTERS_CONFIG.duplicateRefund[r]).toBeGreaterThan(0);
      expect(u.rarityCoinFactor[r]).toBeGreaterThan(0);
      for (const c of CHESTS) expect(c.odds[r]).toBeGreaterThanOrEqual(0);
    }
    // rarer = bigger refund and pricier upgrades
    for (let i = 1; i < RARITIES.length; i++) {
      const [a, b] = [RARITIES[i - 1], RARITIES[i]];
      expect(CHARACTERS_CONFIG.duplicateRefund[b]).toBeGreaterThan(
        CHARACTERS_CONFIG.duplicateRefund[a],
      );
      expect(u.rarityCoinFactor[b]).toBeGreaterThan(u.rarityCoinFactor[a]);
    }
  });

  it('are rare drops: ultimate only from the two best chests, with a small chance', () => {
    for (const c of CHESTS) {
      expect(c.odds.mythic).toBeLessThan(c.odds.legendary || 1);
      expect(c.odds.ultimate).toBeLessThan(c.odds.mythic || 1e-9);
      if (c.id !== 'legend' && c.id !== 'cosmic') expect(c.odds.ultimate).toBe(0);
    }
    expect(legend.odds.ultimate).toBeGreaterThan(0);
    expect(legend.odds.ultimate).toBeLessThanOrEqual(0.01);
    expect(legend.odds.mythic).toBeLessThanOrEqual(0.05);
    // the cosmic chest: the priciest, the best odds, still under 10 % ultimate
    const cosmic = CHESTS.find((c) => c.id === 'cosmic')!;
    expect(cosmic.price).toBe(Math.max(...CHESTS.map((c) => c.price)));
    expect(cosmic.odds.ultimate).toBeGreaterThan(legend.odds.ultimate);
    expect(cosmic.odds.ultimate).toBeLessThanOrEqual(0.1);
  });

  it('can be rolled from the legendary chest', () => {
    const rng = new Rng(99);
    const n = 40000;
    const count: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const r = rollRarity(legend.odds, rng);
      count[r] = (count[r] ?? 0) + 1;
    }
    expect((count.ultimate ?? 0) / n).toBeCloseTo(legend.odds.ultimate, 2);
    expect((count.mythic ?? 0) / n).toBeCloseTo(legend.odds.mythic, 2);
  });

  it('the new heroes exist with their rarities, mythic+ stronger than legendary', () => {
    const want: Record<string, string> = {
      kimy: 'mythic',
      nicolas: 'mythic',
      sonia: 'mythic',
      charline: 'mythic',
      joran: 'ultimate',
      paul: 'common',
      ruben: 'rare',
    };
    for (const [id, rarity] of Object.entries(want)) {
      const c = CHARACTERS.find((x) => x.id === id)!;
      expect(c.rarity).toBe(rarity);
      expect(c.name.fr).toBe(c.name.en);
    }
    const perkCount = (id: string) =>
      Object.keys(CHARACTERS.find((x) => x.id === id)!.perks).length;
    for (const id of ['kimy', 'nicolas', 'sonia', 'charline', 'joran'])
      expect(perkCount(id)).toBeGreaterThanOrEqual(perkCount('drako'));
    // never game-breaking: even maxed, the ultimate keeps sane numbers
    const max = perksFor(
      CHARACTERS.find((x) => x.id === 'joran')!,
      u.maxLevel,
    );
    expect(max.revives).toBeLessThanOrEqual(2);
    expect(max.gainMultiplier!).toBeLessThan(1.3);
    expect(max.penaltyMultiplier!).toBeGreaterThan(0.7);
  });

  it('upgrades need more cards each level, and cost more coins for rarer heroes', () => {
    expect(u.cards).toEqual([2, 4, 8, 14]);
    for (let i = 1; i < u.cards.length; i++) expect(u.cards[i]).toBeGreaterThan(u.cards[i - 1]);
    const common = CHARACTERS.find((c) => c.rarity === 'common')!;
    const mythic = CHARACTERS.find((c) => c.rarity === 'mythic')!;
    const ultimate = CHARACTERS.find((c) => c.rarity === 'ultimate')!;
    for (let level = 1; level < u.maxLevel; level++) {
      const a = upgradeCost(common, level)!;
      const b = upgradeCost(mythic, level)!;
      const c = upgradeCost(ultimate, level)!;
      expect(a.cards).toBe(b.cards);
      expect(b.coins).toBeGreaterThan(a.coins);
      expect(c.coins).toBeGreaterThan(b.coins);
      expect(c.coins).toBe(Math.round(u.coins[level - 1] * u.rarityCoinFactor.ultimate));
    }
    const p = { ...newProfile(), coins: 1e6, owned: [CHARACTERS[0].id, ultimate.id] };
    expect(upgradeCharacter({ ...p, cards: { [ultimate.id]: 1 } }, ultimate.id)).toBeNull();
    const up = upgradeCharacter({ ...p, cards: { [ultimate.id]: 2 } }, ultimate.id)!;
    expect(levelOf(up, ultimate.id)).toBe(2);
    expect(up.cards[ultimate.id]).toBe(0);
  });

  it('sanitize keeps owned mythic / ultimate heroes and their levels', () => {
    const p = sanitizeProfile({
      heroEpoch: HERO_EPOCH,
      owned: ['joran', 'kimy', 'ghost-id'],
      selected: 'joran',
      levels: { joran: 3, kimy: 9 },
      cards: { joran: 5, charline: 2 },
    });
    expect(p.owned).toEqual([CHARACTERS[0].id, 'joran', 'kimy']);
    expect(p.selected).toBe('joran');
    expect(p.levels).toEqual({ joran: 3, kimy: u.maxLevel });
    expect(p.cards).toEqual({ joran: 5, charline: 2 });
  });

  it('duplicates of a mythic refund the mythic amount', () => {
    const only = {
      ...CHARACTERS_CONFIG,
      chests: [
        {
          ...legend,
          odds: { ...legend.odds, rare: 0, epic: 0, legendary: 0, mythic: 1, ultimate: 0 },
        },
      ],
    };
    const mythics = CHARACTERS.filter((c) => c.rarity === 'mythic').map((c) => c.id);
    const p = { ...newProfile(), coins: 10_000, owned: [CHARACTERS[0].id, ...mythics] };
    const r = openChest(p, 'legend', new Rng(5), only)!;
    expect(r.result.character.rarity).toBe('mythic');
    expect(r.result.duplicate).toBe(true);
    expect(r.result.refund).toBe(CHARACTERS_CONFIG.duplicateRefund.mythic);
  });
});

describe('hero sorting', () => {
  it('default keeps the config order', () => {
    expect(sortCharacters(CHARACTERS, 'default').map((c) => c.id)).toEqual(
      CHARACTERS.map((c) => c.id),
    );
  });

  it('sorts by rarity both ways, stable inside a rarity', () => {
    const desc = sortCharacters(CHARACTERS, 'rarityDesc');
    const asc = sortCharacters(CHARACTERS, 'rarityAsc');
    expect(desc[0].rarity).toBe('ultimate');
    expect(asc[0].rarity).toBe('common');
    for (let i = 1; i < desc.length; i++) {
      expect(rarityRank(desc[i].rarity)).toBeLessThanOrEqual(rarityRank(desc[i - 1].rarity));
      expect(rarityRank(asc[i].rarity)).toBeGreaterThanOrEqual(rarityRank(asc[i - 1].rarity));
    }
    const commons = CHARACTERS.filter((c) => c.rarity === 'common').map((c) => c.id);
    expect(asc.filter((c) => c.rarity === 'common').map((c) => c.id)).toEqual(commons);
    expect(desc).toHaveLength(CHARACTERS.length);
  });

  it('puts owned heroes (then higher levels) first inside a rarity', () => {
    const rares = CHARACTERS.filter((c) => c.rarity === 'rare');
    const last = rares[rares.length - 1].id;
    const sorted = sortCharacters(CHARACTERS, 'rarityAsc', { owned: [last], levels: {} });
    expect(sorted.find((c) => c.rarity === 'rare')!.id).toBe(last);
  });

  it('the sort choice is persisted and sanitized', async () => {
    expect(newProfile().heroSort).toBe('default');
    expect(sanitizeProfile({ heroSort: 'rarityDesc' }).heroSort).toBe('rarityDesc');
    expect(sanitizeProfile({ heroSort: 'bogus' as never }).heroSort).toBe('default');
    const storage = new MemoryStorage();
    const svc = new ProfileService(storage);
    await svc.load();
    await svc.setHeroSort('rarityAsc');
    expect((await new ProfileService(storage).load()).heroSort).toBe('rarityAsc');
  });
});

describe('rewarded ads for coins', () => {
  const eco = CHARACTERS_CONFIG.economy;

  it('pay a few coins, a limited number of times per day', () => {
    let p = newProfile();
    const start = p.coins;
    for (let i = 0; i < eco.adsPerDay; i++) {
      expect(adsLeft(p, '2026-12-15')).toBe(eco.adsPerDay - i);
      const r = claimAdReward(p, '2026-12-15')!;
      expect(r.earned).toBe(eco.adReward);
      p = r.profile;
    }
    expect(p.coins).toBe(start + eco.adsPerDay * eco.adReward);
    expect(claimAdReward(p, '2026-12-15')).toBeNull();
    // a new day resets the quota; the play cap is untouched
    expect(adsLeft(p, '2026-12-16')).toBe(eco.adsPerDay);
    expect(p.dailyEarned).toBe(0);
  });

  it('stay small next to a chest', () => {
    expect(eco.adReward * eco.adsPerDay).toBeLessThan(CHESTS[0].price);
  });

  it('survive a save / load round trip', () => {
    const p = claimAdReward(newProfile(), '2026-12-15')!.profile;
    const back = sanitizeProfile(JSON.parse(JSON.stringify(p)));
    expect(back.adsWatched).toBe(1);
    expect(back.adDate).toBe('2026-12-15');
  });
});

describe('new collection generation', () => {
  it('a profile from before the resets restarts with the starter only and start coins', () => {
    const p = sanitizeProfile({
      coins: 340,
      owned: ['neko', 'joran', 'kimy'],
      selected: 'kimy',
      levels: { joran: 4 },
      cards: { kimy: 3 },
    });
    expect(p.coins).toBe(CHARACTERS_CONFIG.economy.startCoins);
    expect(p.owned).toEqual([STARTER_ID]);
    expect(p.selected).toBe(STARTER_ID);
    expect(p.levels).toEqual({});
    expect(p.cards).toEqual({});
    expect(p.heroEpoch).toBe(HERO_EPOCH);
    // Saved again with the new epoch: nothing is reset a second time.
    const again = sanitizeProfile({ ...p, coins: 340, owned: [STARTER_ID, 'kimy'] });
    expect(again.owned).toContain('kimy');
    expect(again.coins).toBe(340);
    // Generation 8 (collection already reset): only the coins restart.
    const v8 = sanitizeProfile({ ...p, coins: 9000, heroEpoch: 8, owned: [STARTER_ID, 'kimy'] });
    expect(v8.owned).toContain('kimy');
    expect(v8.coins).toBe(CHARACTERS_CONFIG.economy.startCoins);
  });

  it('sandbox unlocks are kept', () => {
    expect(sanitizeProfile({ sandbox: ['basket', 'maze'] }).sandbox).toEqual(['basket', 'maze']);
  });
});
