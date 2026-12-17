import data from '../config/characters.json';
import type { Perks } from './GameSession';
import type { Rng } from './rng';

/**
 * Characters, chests and coins: pure logic over plain state, persisted by
 * ProfileService. Every number lives in src/config/characters.json.
 */
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic' | 'ultimate';
/** From the most common to the rarest (`ultimate` is the max rarity). */
export const RARITIES: readonly Rarity[] = [
  'common',
  'rare',
  'epic',
  'legendary',
  'mythic',
  'ultimate',
];

/** 0 for common ... 5 for ultimate (unknown rarities count as common). */
export function rarityRank(r: string): number {
  return Math.max(0, RARITIES.indexOf(r as Rarity));
}

export type Species =
  | 'rock'
  | 'bunny'
  | 'chick'
  | 'sushi'
  | 'cat'
  | 'frog'
  | 'fox'
  | 'robot'
  | 'ghost'
  | 'dragon'
  | 'elf'
  | 'calico'
  | 'puppy'
  | 'penguin'
  | 'hamster'
  | 'squirrel'
  | 'panda'
  | 'koala'
  | 'unicorn'
  | 'axolotl'
  | 'bottle'
  | 'duck'
  | 'poop'
  | 'excavator'
  | 'pickle'
  | 'coyote'
  | 'turtle'
  | 'jellyfish'
  | 'kinglion'
  | 'hedgehog'
  | 'owl'
  | 'redpanda'
  | 'phoenix'
  | 'tulip'
  | 'ballerina';

export type PaletteName =
  | 'cyan'
  | 'magenta'
  | 'yellow'
  | 'green'
  | 'orange'
  | 'red'
  | 'purple'
  | 'blue'
  | 'white'
  | 'gray'
  | 'pink'
  | 'brown'
  | 'lime';

export interface CharacterDef {
  id: string;
  rarity: Rarity;
  species: Species;
  color: PaletteName;
  name: { fr: string; en: string };
  perks: Partial<Perks>;
}

export interface ChestDef {
  id: string;
  price: number;
  color: PaletteName;
  odds: Record<Rarity, number>;
}

export interface CoinPack {
  id: string;
  coins: number;
}

export interface CharactersConfig {
  economy: {
    startCoins: number;
    coinsPerSuccess: number;
    coinsPerMinute: number;
    dailyCap: number;
    /** Coins granted by one rewarded ad watched from the shop. */
    adReward: number;
    /** Rewarded ads for coins allowed per local day. */
    adsPerDay: number;
  };
  /** Test builds only: every hero is owned on load (keep false for a release). */
  testUnlockAll?: boolean;
  duplicateRefund: Record<Rarity, number>;
  /** Clash-style upgrades: duplicates give cards, cards + coins give levels. */
  upgrade: {
    maxLevel: number;
    /** Cards needed to go from level i+1 to i+2. */
    cards: number[];
    /** Base coin cost of each step, multiplied by the rarity factor. */
    coins: number[];
    rarityCoinFactor: Record<Rarity, number>;
    /** Each level above 1 strengthens multiplier perks by this fraction. */
    perkScalePerLevel: number;
    /** Extra start seconds per level above 1. */
    startBonusPerLevel: number;
  };
  chests: ChestDef[];
  coinPacks: CoinPack[];
  characters: CharacterDef[];
}

export const CHARACTERS_CONFIG = data as CharactersConfig;
export const CHARACTERS = CHARACTERS_CONFIG.characters;
export const CHESTS = CHARACTERS_CONFIG.chests;
export const STARTER_ID = CHARACTERS[0].id;

export function characterById(id: string): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

/** Persistent player profile (coins, collection, daily earnings). */
export interface Profile {
  coins: number;
  owned: string[];
  selected: string;
  /** Local date (YYYY-MM-DD) of `dailyEarned`. */
  dailyDate: string;
  /** Coins earned by playing on `dailyDate` (purchases are not counted). */
  dailyEarned: number;
  /** Local date (YYYY-MM-DD) of `adsWatched`. */
  adDate: string;
  /** Rewarded ads for coins watched on `adDate`. */
  adsWatched: number;
  /** Upgrade cards per character (from duplicates). */
  cards: Record<string, number>;
  /** Level per owned character (1 when missing). */
  levels: Record<string, number>;
  /** Last mini-games played, oldest first (variety across runs). */
  recentGames: string[];
  /** Mini-games already met at least once (longer intro the first time). */
  knownGames: string[];
  /** Sort order of the hero selection grid. */
  heroSort: HeroSort;
  /** Collection generation: a profile from an older one restarts with the starter hero only. */
  heroEpoch: number;
  /** Mini-games unlocked in the sandbox (won at level 2 or more during a run). */
  sandbox: string[];
}

/**
 * Profile generation, bumped when a new version resets something for every
 * player. Below HEROES_RESET_EPOCH the collection restarts (starter only);
 * below COINS_RESET_EPOCH the coins restart at `startCoins`.
 */
export const HERO_EPOCH = 9;
export const HEROES_RESET_EPOCH = 8;
export const COINS_RESET_EPOCH = 9;
/** Lowest run level at which a win unlocks the mini-game in the sandbox. */
export const SANDBOX_UNLOCK_LEVEL = 2;

/** Hero grid order: config order, rarest first, or most common first. */
export type HeroSort = 'default' | 'rarityDesc' | 'rarityAsc';
export const HERO_SORTS: readonly HeroSort[] = ['default', 'rarityDesc', 'rarityAsc'];

/**
 * Sorted copy of `list`. Rarity sorts keep owned heroes first inside a rarity
 * (then the higher level), and the config order as the last tie-break.
 */
export function sortCharacters(
  list: readonly CharacterDef[],
  mode: HeroSort,
  p?: Pick<Profile, 'owned' | 'levels'>,
): CharacterDef[] {
  const index = new Map(list.map((c, i) => [c.id, i]));
  if (mode === 'default') return [...list];
  const dir = mode === 'rarityDesc' ? -1 : 1;
  const owned = (id: string) => (p?.owned.includes(id) ? 1 : 0);
  const level = (id: string) => (owned(id) ? (p?.levels[id] ?? 1) : 0);
  return [...list].sort(
    (a, b) =>
      dir * (rarityRank(a.rarity) - rarityRank(b.rarity)) ||
      owned(b.id) - owned(a.id) ||
      level(b.id) - level(a.id) ||
      index.get(a.id)! - index.get(b.id)!,
  );
}

export const RECENT_GAMES_KEPT = 40;

export function newProfile(cfg: CharactersConfig = CHARACTERS_CONFIG): Profile {
  return {
    coins: cfg.economy.startCoins,
    owned: [cfg.characters[0].id],
    selected: cfg.characters[0].id,
    dailyDate: '',
    dailyEarned: 0,
    adDate: '',
    adsWatched: 0,
    cards: {},
    levels: {},
    recentGames: [],
    knownGames: [],
    heroSort: 'default',
    heroEpoch: HERO_EPOCH,
    sandbox: [],
  };
}

function cleanCounts(
  rec: Record<string, number> | undefined,
  keep: (id: string) => boolean,
  min: number,
  max: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, v] of Object.entries(rec ?? {})) {
    if (!keep(id) || typeof v !== 'number' || !Number.isFinite(v)) continue;
    out[id] = Math.max(min, Math.min(max, Math.floor(v)));
  }
  return out;
}

function stringList(v: unknown, max: number): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-max) : [];
}

/** Repairs a loaded profile (unknown ids, missing fields). */
export function sanitizeProfile(p: Partial<Profile> | null, cfg = CHARACTERS_CONFIG): Profile {
  const base = newProfile(cfg);
  if (!p) return base;
  const known = new Set(cfg.characters.map((c) => c.id));
  // Older collection generation: heroes start over (starter only, no cards, no levels).
  const epoch = p.heroEpoch ?? 0;
  const reset = epoch < HEROES_RESET_EPOCH;
  const owned = reset
    ? [...base.owned]
    : Array.from(new Set([base.owned[0], ...(p.owned ?? []).filter((id) => known.has(id))]));
  return {
    coins: epoch < COINS_RESET_EPOCH ? base.coins : Math.max(0, Math.floor(p.coins ?? base.coins)),
    owned,
    selected: p.selected && owned.includes(p.selected) ? p.selected : owned[0],
    dailyDate: p.dailyDate ?? '',
    dailyEarned: Math.max(0, p.dailyEarned ?? 0),
    adDate: p.adDate ?? '',
    adsWatched: Math.max(0, Math.floor(p.adsWatched ?? 0)),
    cards: reset ? {} : cleanCounts(p.cards, (id) => known.has(id), 0, 999),
    levels: cleanCounts(p.levels, (id) => owned.includes(id), 1, cfg.upgrade.maxLevel),
    recentGames: stringList(p.recentGames, RECENT_GAMES_KEPT),
    knownGames: stringList(p.knownGames, 500),
    heroSort: HERO_SORTS.includes(p.heroSort as HeroSort) ? (p.heroSort as HeroSort) : 'default',
    heroEpoch: HERO_EPOCH,
    sandbox: stringList(p.sandbox, 500),
  };
}

// --- upgrades ------------------------------------------------------------------

export function levelOf(p: Profile, id: string): number {
  return p.owned.includes(id) ? (p.levels[id] ?? 1) : 1;
}

export interface UpgradeCost {
  cards: number;
  coins: number;
}

/** Cost of the next level, or null at max level. */
export function upgradeCost(
  def: CharacterDef,
  level: number,
  cfg = CHARACTERS_CONFIG,
): UpgradeCost | null {
  const u = cfg.upgrade;
  if (level >= u.maxLevel) return null;
  const i = Math.min(level - 1, u.cards.length - 1);
  return {
    cards: u.cards[i],
    coins: Math.round(
      u.coins[Math.min(level - 1, u.coins.length - 1)] * (u.rarityCoinFactor[def.rarity] ?? 1),
    ),
  };
}

export function canUpgrade(p: Profile, def: CharacterDef, cfg = CHARACTERS_CONFIG): boolean {
  if (!p.owned.includes(def.id)) return false;
  const cost = upgradeCost(def, levelOf(p, def.id), cfg);
  return !!cost && (p.cards[def.id] ?? 0) >= cost.cards && p.coins >= cost.coins;
}

/** Spends cards + coins for one level; null when not possible. */
export function upgradeCharacter(p: Profile, id: string, cfg = CHARACTERS_CONFIG): Profile | null {
  const def = cfg.characters.find((c) => c.id === id);
  if (!def || !canUpgrade(p, def, cfg)) return null;
  const level = levelOf(p, id);
  const cost = upgradeCost(def, level, cfg)!;
  return {
    ...p,
    coins: p.coins - cost.coins,
    cards: { ...p.cards, [id]: (p.cards[id] ?? 0) - cost.cards },
    levels: { ...p.levels, [id]: level + 1 },
  };
}

/** A character's perks at a given level (level 1 = the base perks). */
export function perksFor(
  def: CharacterDef,
  level: number,
  cfg = CHARACTERS_CONFIG,
): Partial<Perks> {
  const u = cfg.upgrade;
  const l = Math.max(1, Math.min(u.maxLevel, level)) - 1;
  const k = 1 + u.perkScalePerLevel * l;
  const b = def.perks;
  const out: Partial<Perks> = { ...b };
  if (b.gainMultiplier !== undefined) out.gainMultiplier = round3(1 + (b.gainMultiplier - 1) * k);
  if (b.penaltyMultiplier !== undefined)
    out.penaltyMultiplier = round3(Math.max(0.3, 1 - (1 - b.penaltyMultiplier) * k));
  if (b.reviveSeconds !== undefined) out.reviveSeconds = Math.round(b.reviveSeconds * k);
  if (l > 0) out.startBonus = (b.startBonus ?? 0) + u.startBonusPerLevel * l;
  return out;
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** Records the mini-games of a finished run. */
export function rememberGames(p: Profile, played: readonly string[]): Profile {
  const knownGames = Array.from(new Set([...p.knownGames, ...played]));
  return {
    ...p,
    recentGames: [...p.recentGames, ...played].slice(-RECENT_GAMES_KEPT),
    knownGames,
  };
}

/** Coins a run is worth before the daily cap. */
export function coinsForRun(
  stats: { successes: number; survived: number },
  cfg = CHARACTERS_CONFIG,
): number {
  const e = cfg.economy;
  return Math.floor(stats.successes * e.coinsPerSuccess + (stats.survived / 60) * e.coinsPerMinute);
}

/** Credits a run's coins, capped per local day. */
export function creditRun(
  p: Profile,
  stats: { successes: number; survived: number },
  today: string,
  cfg = CHARACTERS_CONFIG,
): { profile: Profile; earned: number; capped: boolean } {
  const dailyEarned = p.dailyDate === today ? p.dailyEarned : 0;
  const room = Math.max(0, cfg.economy.dailyCap - dailyEarned);
  const want = coinsForRun(stats, cfg);
  const earned = Math.min(want, room);
  return {
    profile: { ...p, coins: p.coins + earned, dailyDate: today, dailyEarned: dailyEarned + earned },
    earned,
    capped: earned < want,
  };
}

/** Coins still earnable today. */
export function dailyRoom(p: Profile, today: string, cfg = CHARACTERS_CONFIG): number {
  return Math.max(0, cfg.economy.dailyCap - (p.dailyDate === today ? p.dailyEarned : 0));
}

export function rollRarity(odds: Record<Rarity, number>, rng: Rng): Rarity {
  const w = (r: Rarity) => Math.max(0, odds[r] ?? 0);
  const total = RARITIES.reduce((s, r) => s + w(r), 0);
  let x = rng.next() * total;
  for (const r of RARITIES) {
    x -= w(r);
    if (x < 0 && w(r) > 0) return r;
  }
  return [...RARITIES].reverse().find((r) => w(r) > 0) ?? 'common';
}

export interface ChestResult {
  character: CharacterDef;
  duplicate: boolean;
  /** Coins given back for a duplicate. */
  refund: number;
  /** Upgrade cards now held for this character (duplicates add one). */
  cards: number;
}

/** Buys and opens a chest; null if the player cannot afford it. */
export function openChest(
  p: Profile,
  chestId: string,
  rng: Rng,
  cfg = CHARACTERS_CONFIG,
): { profile: Profile; result: ChestResult } | null {
  const chest = cfg.chests.find((c) => c.id === chestId);
  if (!chest || p.coins < chest.price) return null;
  const rarity = rollRarity(chest.odds, rng);
  const pool = cfg.characters.filter((c) => c.rarity === rarity);
  if (!pool.length) return null;
  const character = rng.pick(pool);
  const duplicate = p.owned.includes(character.id);
  const refund = duplicate ? (cfg.duplicateRefund[rarity] ?? 0) : 0;
  const cards = (p.cards[character.id] ?? 0) + (duplicate ? 1 : 0);
  return {
    profile: {
      ...p,
      coins: p.coins - chest.price + refund,
      owned: duplicate ? p.owned : [...p.owned, character.id],
      cards: duplicate ? { ...p.cards, [character.id]: cards } : p.cards,
    },
    result: { character, duplicate, refund, cards },
  };
}

/** Local calendar day as YYYY-MM-DD. */
export function localDay(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Rewarded ads for coins still available today. */
export function adsLeft(p: Profile, today: string, cfg = CHARACTERS_CONFIG): number {
  return Math.max(0, cfg.economy.adsPerDay - (p.adDate === today ? p.adsWatched : 0));
}

/** Credits one watched ad (not counted in the play cap); null when none is left today. */
export function claimAdReward(
  p: Profile,
  today: string,
  cfg = CHARACTERS_CONFIG,
): { profile: Profile; earned: number } | null {
  if (adsLeft(p, today, cfg) <= 0) return null;
  const watched = p.adDate === today ? p.adsWatched : 0;
  const earned = cfg.economy.adReward;
  return {
    profile: { ...p, coins: p.coins + earned, adDate: today, adsWatched: watched + 1 },
    earned,
  };
}
