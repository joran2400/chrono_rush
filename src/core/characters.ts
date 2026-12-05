import data from '../config/characters.json';
import type { Perks } from './GameSession';
import type { Rng } from './rng';

/**
 * Characters, chests and coins: pure logic over plain state, persisted by
 * ProfileService. Every number lives in src/config/characters.json.
 */
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export const RARITIES: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary'];

export type Species =
  | 'blob'
  | 'bunny'
  | 'chick'
  | 'octo'
  | 'cat'
  | 'frog'
  | 'bear'
  | 'fox'
  | 'robot'
  | 'ghost'
  | 'dragon'
  | 'alien';

export type PaletteName =
  'cyan' | 'magenta' | 'yellow' | 'green' | 'orange' | 'red' | 'purple' | 'blue' | 'white';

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
  };
  duplicateRefund: Record<Rarity, number>;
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
}

export function newProfile(cfg: CharactersConfig = CHARACTERS_CONFIG): Profile {
  return {
    coins: cfg.economy.startCoins,
    owned: [cfg.characters[0].id],
    selected: cfg.characters[0].id,
    dailyDate: '',
    dailyEarned: 0,
  };
}

/** Repairs a loaded profile (unknown ids, missing fields). */
export function sanitizeProfile(p: Partial<Profile> | null, cfg = CHARACTERS_CONFIG): Profile {
  const base = newProfile(cfg);
  if (!p) return base;
  const known = new Set(cfg.characters.map((c) => c.id));
  const owned = Array.from(
    new Set([base.owned[0], ...(p.owned ?? []).filter((id) => known.has(id))]),
  );
  return {
    coins: Math.max(0, Math.floor(p.coins ?? base.coins)),
    owned,
    selected: p.selected && owned.includes(p.selected) ? p.selected : owned[0],
    dailyDate: p.dailyDate ?? '',
    dailyEarned: Math.max(0, p.dailyEarned ?? 0),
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
  const total = RARITIES.reduce((s, r) => s + odds[r], 0);
  let x = rng.next() * total;
  for (const r of RARITIES) {
    x -= odds[r];
    if (x < 0 && odds[r] > 0) return r;
  }
  return [...RARITIES].reverse().find((r) => odds[r] > 0) ?? 'common';
}

export interface ChestResult {
  character: CharacterDef;
  duplicate: boolean;
  /** Coins given back for a duplicate. */
  refund: number;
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
  const character = rng.pick(pool);
  const duplicate = p.owned.includes(character.id);
  const refund = duplicate ? cfg.duplicateRefund[rarity] : 0;
  return {
    profile: {
      ...p,
      coins: p.coins - chest.price + refund,
      owned: duplicate ? p.owned : [...p.owned, character.id],
    },
    result: { character, duplicate, refund },
  };
}

/** Local calendar day as YYYY-MM-DD. */
export function localDay(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
