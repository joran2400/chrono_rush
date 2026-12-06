/**
 * Cross-round memory of what a quiz showed recently, so consecutive rounds use
 * different items (countries, words...). Module-level by design: it lives as
 * long as the app.
 *
 * Determinism: every entry remembers the seed of the round that added it. A
 * round started again with the same seed (replay, tests) ignores and drops its
 * own previous entries, so it sees exactly the history it saw the first time.
 */
export class RecentPicks {
  private entries: Array<{ seed: number; id: string }> = [];

  constructor(readonly size: number) {}

  /** Starts a round: returns the recent ids, newest first. */
  begin(seed: number): string[] {
    this.entries = this.entries.filter((e) => e.seed !== seed);
    return this.entries.map((e) => e.id).reverse();
  }

  add(seed: number, id: string): void {
    this.entries.push({ seed, id });
    if (this.entries.length > this.size) this.entries.splice(0, this.entries.length - this.size);
  }

  clear(): void {
    this.entries = [];
  }

  get ids(): string[] {
    return this.entries.map((e) => e.id);
  }
}

/**
 * The items of `pool` not shown recently. When too few are left, the least
 * recently shown ones are added back (never-shown first, then oldest first),
 * so the result always has at least min(min, pool.length) items. Stable order.
 */
export function freshest<T>(
  pool: readonly T[],
  idOf: (item: T) => string,
  recent: readonly string[],
  min = 3,
): T[] {
  const rank = new Map<string, number>();
  recent.forEach((id, i) => {
    if (!rank.has(id)) rank.set(id, i);
  });
  const fresh = pool.filter((it) => !rank.has(idOf(it)));
  if (fresh.length >= min || fresh.length === pool.length) return fresh;
  const stale = pool
    .filter((it) => rank.has(idOf(it)))
    .sort((a, b) => (rank.get(idOf(b)) ?? 0) - (rank.get(idOf(a)) ?? 0));
  const keep = new Set([...fresh, ...stale.slice(0, min - fresh.length)]);
  return pool.filter((it) => keep.has(it));
}
