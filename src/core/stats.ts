/**
 * Persistent player statistics across runs: pure logic over plain state,
 * persisted by StatsService. No Phaser, no DOM.
 */

/** Won / lost counters (a mini-game, a category). */
export interface WinLoss {
  won: number;
  lost: number;
}

/** One mini-game attempt of a run. */
export interface GameResult {
  id: string;
  category: string;
  won: boolean;
  perfect: boolean;
  boss: boolean;
}

/** What a finished run brings to the statistics. */
export interface RunSummary {
  tier: number;
  /** Seconds survived. */
  survived: number;
  hero: string;
  games: readonly GameResult[];
  skips: number;
  continues: number;
  revives: number;
}

/** A past run, kept for the "last runs" chart. */
export interface RunRecord {
  tier: number;
  survived: number;
  hero: string;
  /** Local day YYYY-MM-DD. */
  day: string;
}

export interface PlayerStats {
  runs: number;
  /** Seconds played (sum of the survived times). */
  playTime: number;
  bestTier: number;
  bestTime: number;
  tierSum: number;
  won: number;
  lost: number;
  bosses: number;
  perfects: number;
  skips: number;
  continues: number;
  revives: number;
  coins: number;
  /** Last local day played (YYYY-MM-DD, '' if never). */
  lastDay: string;
  /** Distinct days played. */
  days: number;
  /** Consecutive days played up to `lastDay`. */
  streak: number;
  bestStreak: number;
  categories: Record<string, WinLoss>;
  games: Record<string, WinLoss>;
  /** Runs per hero id. */
  heroes: Record<string, number>;
  /** Last runs, oldest first (at most RECENT_RUNS). */
  recent: RunRecord[];
}

export const RECENT_RUNS = 10;

export function emptyStats(): PlayerStats {
  return {
    runs: 0,
    playTime: 0,
    bestTier: 0,
    bestTime: 0,
    tierSum: 0,
    won: 0,
    lost: 0,
    bosses: 0,
    perfects: 0,
    skips: 0,
    continues: 0,
    revives: 0,
    coins: 0,
    lastDay: '',
    days: 0,
    streak: 0,
    bestStreak: 0,
    categories: {},
    games: {},
    heroes: {},
    recent: [],
  };
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

function winLossMap(v: unknown): Record<string, WinLoss> {
  const out: Record<string, WinLoss> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (!x || typeof x !== 'object') continue;
    const w = x as Partial<WinLoss>;
    out[k] = { won: Math.floor(num(w.won)), lost: Math.floor(num(w.lost)) };
  }
  return out;
}

/** Repairs stored stats: unknown or broken fields fall back to zero. */
export function sanitizeStats(raw: unknown): PlayerStats {
  const s = emptyStats();
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(s) as Array<keyof PlayerStats>) {
    if (typeof s[k] === 'number') (s as unknown as Record<string, number>)[k] = num(r[k]);
  }
  s.lastDay = typeof r.lastDay === 'string' ? r.lastDay : '';
  s.categories = winLossMap(r.categories);
  s.games = winLossMap(r.games);
  if (r.heroes && typeof r.heroes === 'object') {
    for (const [k, v] of Object.entries(r.heroes as Record<string, unknown>)) {
      if (num(v) > 0) s.heroes[k] = Math.floor(num(v));
    }
  }
  if (Array.isArray(r.recent)) {
    s.recent = r.recent
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => ({
        tier: Math.floor(num(x.tier)),
        survived: num(x.survived),
        hero: typeof x.hero === 'string' ? x.hero : '',
        day: typeof x.day === 'string' ? x.day : '',
      }))
      .slice(-RECENT_RUNS);
  }
  return s;
}

/** Whole days between two YYYY-MM-DD local days (b - a); NaN if unparsable. */
export function dayDiff(a: string, b: string): number {
  const p = (d: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  };
  return Math.round((p(b) - p(a)) / 86_400_000);
}

const bump = (map: Record<string, WinLoss>, key: string, won: boolean): void => {
  const e = (map[key] ??= { won: 0, lost: 0 });
  if (won) e.won++;
  else e.lost++;
};

/** Adds a finished run (played on local day `today`). Returns new stats. */
export function applyRun(prev: PlayerStats, run: RunSummary, today: string): PlayerStats {
  const s: PlayerStats = {
    ...prev,
    categories: cloneMap(prev.categories),
    games: cloneMap(prev.games),
    heroes: { ...prev.heroes },
    recent: [...prev.recent],
  };
  const tier = Math.max(0, Math.floor(run.tier));
  const survived = Math.max(0, run.survived);
  s.runs++;
  s.playTime += survived;
  s.tierSum += tier;
  s.bestTier = Math.max(s.bestTier, tier);
  s.bestTime = Math.max(s.bestTime, survived);
  s.skips += Math.max(0, run.skips);
  s.continues += Math.max(0, run.continues);
  s.revives += Math.max(0, run.revives);
  for (const g of run.games) {
    if (g.won) s.won++;
    else s.lost++;
    if (g.won && g.perfect) s.perfects++;
    if (g.won && g.boss) s.bosses++;
    bump(s.games, g.id, g.won);
    bump(s.categories, g.category, g.won);
  }
  if (run.hero) s.heroes[run.hero] = (s.heroes[run.hero] ?? 0) + 1;
  s.recent.push({ tier, survived: Math.round(survived * 10) / 10, hero: run.hero, day: today });
  s.recent = s.recent.slice(-RECENT_RUNS);

  // Day streak.
  if (s.lastDay !== today) {
    const gap = s.lastDay ? dayDiff(s.lastDay, today) : NaN;
    s.streak = gap === 1 ? s.streak + 1 : 1;
    s.days++;
    s.lastDay = today;
  } else if (s.streak === 0) s.streak = 1;
  s.bestStreak = Math.max(s.bestStreak, s.streak);
  return s;
}

function cloneMap(m: Record<string, WinLoss>): Record<string, WinLoss> {
  const out: Record<string, WinLoss> = {};
  for (const [k, v] of Object.entries(m)) out[k] = { ...v };
  return out;
}

/** Coins earned by playing (purchases excluded). */
export function applyCoins(prev: PlayerStats, n: number): PlayerStats {
  return { ...prev, coins: prev.coins + Math.max(0, Math.floor(n)) };
}

/** Streak still alive today? (played today or yesterday). */
export function currentStreak(s: PlayerStats, today: string): number {
  if (!s.lastDay) return 0;
  const gap = dayDiff(s.lastDay, today);
  return gap === 0 || gap === 1 ? s.streak : 0;
}

/** Won / (won + lost), 0 when nothing was played. */
export function winRate(w: WinLoss): number {
  const n = w.won + w.lost;
  return n > 0 ? w.won / n : 0;
}

export function averageTier(s: PlayerStats): number {
  return s.runs > 0 ? s.tierSum / s.runs : 0;
}

export interface GameRow extends WinLoss {
  id: string;
  played: number;
  rate: number;
}

function rows(map: Record<string, WinLoss>): GameRow[] {
  return Object.entries(map).map(([id, w]) => ({
    id,
    ...w,
    played: w.won + w.lost,
    rate: winRate(w),
  }));
}

/** Most played mini-games first (ties: best win rate, then id). */
export function topPlayed(s: PlayerStats, n = 5): GameRow[] {
  return rows(s.games)
    .filter((r) => r.played > 0)
    .sort((a, b) => b.played - a.played || b.rate - a.rate || a.id.localeCompare(b.id))
    .slice(0, n);
}

/**
 * Best and worst win rates among games played at least `minPlayed` times.
 * Null when fewer than two games qualify.
 */
export function bestWorst(s: PlayerStats, minPlayed = 3): { best: GameRow; worst: GameRow } | null {
  const list = rows(s.games)
    .filter((r) => r.played >= minPlayed)
    .sort((a, b) => b.rate - a.rate || b.played - a.played || a.id.localeCompare(b.id));
  if (list.length < 2) return null;
  return { best: list[0], worst: list[list.length - 1] };
}

/** Category rows, most played first. */
export function categoryRows(s: PlayerStats): GameRow[] {
  return rows(s.categories)
    .filter((r) => r.played > 0)
    .sort((a, b) => b.played - a.played || a.id.localeCompare(b.id));
}

/** Hero with the most runs (ties: the most recent one played), or null. */
export function favoriteHero(s: PlayerStats): { id: string; runs: number } | null {
  let best: { id: string; runs: number } | null = null;
  const lastIndex = (id: string) => s.recent.map((r) => r.hero).lastIndexOf(id);
  for (const [id, runs] of Object.entries(s.heroes)) {
    if (!best || runs > best.runs || (runs === best.runs && lastIndex(id) > lastIndex(best.id)))
      best = { id, runs };
  }
  return best;
}
