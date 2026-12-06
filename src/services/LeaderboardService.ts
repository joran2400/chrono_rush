import type { RunStats } from '../core/GameSession';
import type { StorageService } from './StorageService';

export type LeaderboardScope = 'global' | 'friends' | 'daily';

export interface LeaderboardEntry {
  /** Unique id (used to rename the entry after the run). */
  id: string;
  name: string;
  /** Paliers (tiers) cleared: the ranking key. */
  tier: number;
  /** Seconds survived: secondary info and tie-breaker. */
  score: number;
  successes: number;
  pure: boolean;
  /** ISO date-time. */
  date: string;
  /** True for the local player's entries. */
  me?: boolean;
  /** Hero played (character id); missing on entries saved before heroes were stored. */
  hero?: string;
}

export interface SubmitResult {
  /** The saved entry. */
  entry: LeaderboardEntry;
  /** 1-based rank in the global board (same purity filter as the run). */
  rank: number;
  /** True when the run enters the top 10 of that board (the player may name it). */
  top10: boolean;
  isBest: boolean;
  /** Best run of that board, this one included. */
  best: LeaderboardEntry;
}

/**
 * Leaderboard abstraction. v1 is local; a Game Center / Google Play Games or
 * backend implementation only has to implement this interface. Runs are
 * ranked by paliers cleared, then by time survived. Pure runs (no continue)
 * are flagged so boards can be filtered.
 */
export interface LeaderboardService {
  readonly supportsFriends: boolean;
  /** Saves a run; `hero` is the character id played. */
  submit(stats: RunStats, playerName?: string, hero?: string): Promise<SubmitResult>;
  /** Renames a saved entry (name typed on the game over screen). */
  rename(id: string, name: string): Promise<void>;
  top(scope: LeaderboardScope, pureOnly: boolean, limit?: number): Promise<LeaderboardEntry[]>;
  /** Best run (most paliers, then longest), or null when nothing was played. */
  best(pureOnly?: boolean): Promise<LeaderboardEntry | null>;
  /** Name last typed by the player ('' if never). */
  lastName(): Promise<string>;
  reset(): Promise<void>;
}

const KEY = 'leaderboard.v1';
const NAME_KEY = 'leaderboard.name';
const MAX_ENTRIES = 200;
export const MAX_NAME_LENGTH = 12;

/** Most paliers first, then longest survival, then oldest. */
export function compareEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  return b.tier - a.tier || b.score - a.score || a.date.localeCompare(b.date);
}

/** Trims, collapses spaces and caps the length of a player name. */
export function cleanName(name: string): string {
  return Array.from(name.replace(/\s+/g, ' ').trim()).slice(0, MAX_NAME_LENGTH).join('');
}

const num = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/**
 * Upgrades a stored entry: entries saved before the palier ranking have no
 * `tier` (the number of mini-games won is used, since one palier = one
 * mini-game won) nor `id`. Garbage is dropped instead of crashing.
 */
function normalize(raw: unknown, i: number): LeaderboardEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Partial<LeaderboardEntry>;
  const date = typeof e.date === 'string' ? e.date : new Date(0).toISOString();
  const successes = num(e.successes);
  return {
    id: typeof e.id === 'string' && e.id ? e.id : `legacy-${i}-${date}`,
    name: typeof e.name === 'string' ? e.name : '',
    tier: Math.max(0, Math.floor(num(e.tier, successes))),
    score: num(e.score),
    successes,
    pure: e.pure !== false,
    date,
    me: e.me,
    ...(typeof e.hero === 'string' && e.hero ? { hero: e.hero } : {}),
  };
}

export class LocalLeaderboard implements LeaderboardService {
  readonly supportsFriends = false;

  constructor(
    private readonly storage: StorageService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async entries(): Promise<LeaderboardEntry[]> {
    const raw = await this.storage.get<unknown>(KEY);
    if (!Array.isArray(raw)) return [];
    return raw
      .map((e, i) => normalize(e, i))
      .filter((e): e is LeaderboardEntry => e !== null)
      .sort(compareEntries);
  }

  async submit(stats: RunStats, playerName = 'Toi', hero?: string): Promise<SubmitResult> {
    const all = await this.entries();
    const date = this.now().toISOString();
    const entry: LeaderboardEntry = {
      id: `${date}-${Math.floor(Math.random() * 1e9).toString(36)}`,
      name: cleanName(playerName) || 'Toi',
      tier: Math.max(0, Math.floor(stats.tier)),
      score: Math.round(stats.survived * 10) / 10,
      successes: stats.successes,
      pure: stats.pure,
      date,
      me: true,
      ...(hero ? { hero } : {}),
    };
    const board = all.filter((e) => !stats.pure || e.pure);
    const previousBest = board[0];
    all.push(entry);
    all.sort(compareEntries);
    await this.storage.set(KEY, all.slice(0, MAX_ENTRIES));
    board.push(entry);
    board.sort(compareEntries);
    const rank = board.indexOf(entry) + 1;
    return {
      entry,
      rank,
      top10: rank <= 10,
      isBest: rank === 1 && (!previousBest || compareEntries(entry, previousBest) < 0),
      best: board[0],
    };
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = cleanName(name);
    if (!clean) return;
    const all = await this.entries();
    const e = all.find((x) => x.id === id);
    if (e) {
      e.name = clean;
      await this.storage.set(KEY, all);
    }
    await this.storage.set(NAME_KEY, clean);
  }

  async lastName(): Promise<string> {
    const n = await this.storage.get<unknown>(NAME_KEY);
    return typeof n === 'string' ? cleanName(n) : '';
  }

  async top(scope: LeaderboardScope, pureOnly: boolean, limit = 50): Promise<LeaderboardEntry[]> {
    if (scope === 'friends') return [];
    let list = await this.entries();
    if (pureOnly) list = list.filter((e) => e.pure);
    if (scope === 'daily') {
      const today = this.now().toISOString().slice(0, 10);
      list = list.filter((e) => e.date.slice(0, 10) === today);
    }
    return list.slice(0, limit);
  }

  async best(pureOnly = false): Promise<LeaderboardEntry | null> {
    const list = (await this.entries()).filter((e) => !pureOnly || e.pure);
    return list[0] ?? null;
  }

  async reset(): Promise<void> {
    await this.storage.remove(KEY);
  }
}
