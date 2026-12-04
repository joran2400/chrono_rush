import type { Rng } from './rng';

/** What the selector needs to know about a mini-game (no rendering code). */
export interface SelectorEntry {
  id: string;
  category: string;
  /** Relative frequency (default 1). */
  weight?: number;
}

export interface SelectorOptions {
  /** Each previous appearance in the run multiplies the weight by this factor. */
  seenDecay: number;
  /** Number of most recent picks whose categories are avoided when possible. */
  categoryCooldown: number;
}

/**
 * Weighted mini-game picker:
 *  - never the same game twice in a row (nor the excluded one, e.g. on skip);
 *  - forced category variety: categories of the last N picks are avoided
 *    whenever another category is available;
 *  - games already seen in the run become progressively less likely.
 */
export class Selector {
  private readonly history: string[] = [];
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly entries: readonly SelectorEntry[],
    private readonly rng: Rng,
    private readonly opts: SelectorOptions,
  ) {
    if (entries.length === 0) throw new Error('Selector needs at least one mini-game');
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

    let pool = this.entries.filter((e) => !banned.has(e.id));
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
