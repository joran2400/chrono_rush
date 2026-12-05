import data from '../config/ranks.json';

/**
 * Player ranks ("Bronze", "Argent", ...) earned by the number of paliers
 * (tiers) cleared in a run. Every threshold / color lives in
 * `src/config/ranks.json`; names are the i18n keys `rank.<id>`.
 */
export type RankEmblem = 'ring' | 'chrono' | 'gem';

export interface RankColors {
  light: number;
  base: number;
  dark: number;
  accent: number;
  /** Center stone (gem emblem). */
  gem: number;
}

export interface RankDef {
  id: string;
  /** 0-based position, 0 = lowest rank. */
  index: number;
  /** First palier of this rank (inclusive). */
  min: number;
  /** Last palier of this rank (inclusive), null for the top rank. */
  max: number | null;
  colors: RankColors;
  emblem: RankEmblem;
  laurel: boolean;
  crown: boolean;
  flames: boolean;
  sparkles: number;
}

export interface RankProgress {
  rank: RankDef;
  next: RankDef | null;
  /** 0..1 inside the current rank (1 at the top rank). */
  progress: number;
  /** Paliers still needed to reach `next` (0 at the top rank). */
  toNext: number;
}

/** '#rrggbb' -> 0xrrggbb. */
export function parseColor(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  if (!Number.isFinite(n)) throw new Error(`Bad color ${hex}`);
  return n;
}

interface RawRank {
  id: string;
  min: number;
  colors: { light: string; base: string; dark: string; accent: string; gem?: string };
  emblem: string;
  laurel?: boolean;
  crown?: boolean;
  flames?: boolean;
  sparkles?: number;
}

function build(raw: RawRank[]): RankDef[] {
  const sorted = [...raw].sort((a, b) => a.min - b.min);
  return sorted.map((r, i) => ({
    id: r.id,
    index: i,
    min: r.min,
    max: i + 1 < sorted.length ? sorted[i + 1].min - 1 : null,
    colors: {
      light: parseColor(r.colors.light),
      base: parseColor(r.colors.base),
      dark: parseColor(r.colors.dark),
      accent: parseColor(r.colors.accent),
      gem: parseColor(r.colors.gem ?? r.colors.accent),
    },
    emblem: (['ring', 'chrono', 'gem'].includes(r.emblem) ? r.emblem : 'chrono') as RankEmblem,
    laurel: !!r.laurel,
    crown: !!r.crown,
    flames: !!r.flames,
    sparkles: r.sparkles ?? 0,
  }));
}

/** All ranks, from the lowest to the highest. */
export const RANKS: readonly RankDef[] = build((data as { ranks: RawRank[] }).ranks);

export function rankById(id: string): RankDef | undefined {
  return RANKS.find((r) => r.id === id);
}

/** The rank earned with `tier` paliers cleared (negative / NaN -> lowest rank). */
export function rankFor(tier: number): RankDef {
  const t = Number.isFinite(tier) ? Math.floor(tier) : 0;
  let rank = RANKS[0];
  for (const r of RANKS) if (t >= r.min) rank = r;
  return rank;
}

/** Current rank, next one and progress towards it. */
export function rankProgress(tier: number): RankProgress {
  const t = Number.isFinite(tier) ? Math.max(0, Math.floor(tier)) : 0;
  const rank = rankFor(t);
  const next = RANKS[rank.index + 1] ?? null;
  if (!next) return { rank, next: null, progress: 1, toNext: 0 };
  const span = next.min - rank.min;
  return {
    rank,
    next,
    progress: span > 0 ? Math.min(1, Math.max(0, (t - rank.min) / span)) : 1,
    toNext: next.min - t,
  };
}
