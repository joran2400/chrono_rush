import type { RunStats } from '../core/GameSession';
import type { StorageService } from './StorageService';

export type LeaderboardScope = 'global' | 'friends' | 'daily';

export interface LeaderboardEntry {
  name: string;
  /** Seconds survived. */
  score: number;
  successes: number;
  pure: boolean;
  /** ISO date-time. */
  date: string;
  /** True for the local player's entries. */
  me?: boolean;
}

export interface SubmitResult {
  /** 1-based rank in the global board (same purity filter as the run). */
  rank: number;
  isBest: boolean;
  best: number;
}

/**
 * Leaderboard abstraction. v1 is local; a Game Center / Google Play Games or
 * backend implementation only has to implement this interface. Pure runs (no
 * continue) are flagged so boards can be filtered.
 */
export interface LeaderboardService {
  readonly supportsFriends: boolean;
  submit(stats: RunStats, playerName?: string): Promise<SubmitResult>;
  top(scope: LeaderboardScope, pureOnly: boolean, limit?: number): Promise<LeaderboardEntry[]>;
  best(pureOnly?: boolean): Promise<number>;
  reset(): Promise<void>;
}

const KEY = 'leaderboard.v1';
const MAX_ENTRIES = 200;

export class LocalLeaderboard implements LeaderboardService {
  readonly supportsFriends = false;

  constructor(
    private readonly storage: StorageService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async entries(): Promise<LeaderboardEntry[]> {
    return (await this.storage.get<LeaderboardEntry[]>(KEY)) ?? [];
  }

  async submit(stats: RunStats, playerName = 'Toi'): Promise<SubmitResult> {
    const all = await this.entries();
    const previousBest = Math.max(
      0,
      ...all.filter((e) => !stats.pure || e.pure).map((e) => e.score),
    );
    const entry: LeaderboardEntry = {
      name: playerName,
      score: Math.round(stats.survived * 10) / 10,
      successes: stats.successes,
      pure: stats.pure,
      date: this.now().toISOString(),
      me: true,
    };
    all.push(entry);
    all.sort((a, b) => b.score - a.score);
    await this.storage.set(KEY, all.slice(0, MAX_ENTRIES));
    const board = all.filter((e) => !stats.pure || e.pure);
    return {
      rank: board.indexOf(entry) + 1,
      isBest: entry.score > previousBest,
      best: Math.max(previousBest, entry.score),
    };
  }

  async top(scope: LeaderboardScope, pureOnly: boolean, limit = 50): Promise<LeaderboardEntry[]> {
    if (scope === 'friends') return [];
    let list = await this.entries();
    if (pureOnly) list = list.filter((e) => e.pure);
    if (scope === 'daily') {
      const today = this.now().toISOString().slice(0, 10);
      list = list.filter((e) => e.date.slice(0, 10) === today);
    }
    return list.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  async best(pureOnly = false): Promise<number> {
    const list = (await this.entries()).filter((e) => !pureOnly || e.pure);
    return list.reduce((m, e) => Math.max(m, e.score), 0);
  }

  async reset(): Promise<void> {
    await this.storage.remove(KEY);
  }
}
