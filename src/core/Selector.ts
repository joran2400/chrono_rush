import type { Rng } from './rng';

/** What the selector needs to know about a mini-game (no rendering code). */
export interface SelectorEntry {
  id: string;
  category: string;
  /** Relative frequency (default 1). */
  weight?: number;
  /** Typical duration of an attempt (s), for the long-game gain bonus. */
  duration?: number;
}

export interface SelectorOptions {
  /** Each previous appearance in the run multiplies the weight by this factor. */
  seenDecay: number;
  /** Number of most recent picks whose categories are avoided when possible. */
  categoryCooldown: number;
  /**
   * Fraction (0..1) of the catalogue that must be played before a game can be
   * picked again ("shuffle bag"). Default 0: only the previous game is banned.
   */
  noRepeatWindow?: number;
}

export interface SelectorSnapshot {
  history: string[];
  seen: Array<[string, number]>;
}

/**
 * Weighted mini-game picker:
 *  - never the same game twice in a row (nor the excluded one, e.g. on skip);
 *  - forced category variety: categories of the last N picks are avoided
 *    whenever another category is available;
 *  - no repeat until a large part of the catalogue was played (noRepeatWindow),
 *    including the end of the previous runs (`recent`);
 *  - games already seen in the run become progressively less likely.
 */
export class Selector {
  private readonly history: string[] = [];
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly entries: readonly SelectorEntry[],
    private readonly rng: Rng,
    private readonly opts: SelectorOptions,
    /** Games played at the end of previous runs (oldest first). */
    private readonly recent: readonly string[] = [],
  ) {
    if (entries.length === 0) throw new Error('Selector needs at least one mini-game');
  }

  /** Saveable state (history + appearance counts). */
  snapshot(): SelectorSnapshot {
    return { history: [...this.history], seen: [...this.seen.entries()] };
  }

  restore(s: SelectorSnapshot): void {
    this.history.length = 0;
    this.history.push(...s.history);
    this.seen.clear();
    for (const [id, n] of s.seen) this.seen.set(id, n);
  }

  /** Ids played in this run, in order. */
  get played(): readonly string[] {
    return this.history;
  }

  get last(): string | undefined {
    return this.history[this.history.length - 1];
  }

  timesSeen(id: string): number {
    return this.seen.get(id) ?? 0;
  }

  /** Picks the next game. `exclude` ids are never returned (if any alternative exists). */
  next(exclude: readonly string[] = []): SelectorEntry {
    const banned = new Set(exclude);
    if (this.last) banned.add(this.last);
    const strict = new Set(banned);

    // Shuffle bag: the last `window` games (this run, then previous runs) wait.
    const window = Math.floor(this.entries.length * (this.opts.noRepeatWindow ?? 0));
    if (window > 0) {
      const memory = [...this.recent, ...this.history].slice(-window);
      for (const id of memory) banned.add(id);
    }

    let pool = this.entries.filter((e) => !banned.has(e.id));
    if (pool.length === 0) pool = this.entries.filter((e) => !strict.has(e.id));
    if (pool.length === 0) pool = this.entries.slice(); // single-game edge case

    const recentCats = new Set(
      this.history
        .slice(-this.opts.categoryCooldown)
        .map((id) => this.entries.find((e) => e.id === id)?.category),
    );
    const varied = pool.filter((e) => !recentCats.has(e.category));
    if (varied.length > 0) pool = varied;

    const weights = pool.map(
      (e) => (e.weight ?? 1) * Math.pow(this.opts.seenDecay, this.timesSeen(e.id)),
    );
    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.rng.next() * total;
    let picked = pool[pool.length - 1];
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r < 0) {
        picked = pool[i];
        break;
      }
    }
    this.history.push(picked.id);
    this.seen.set(picked.id, this.timesSeen(picked.id) + 1);
    return picked;
  }
}
