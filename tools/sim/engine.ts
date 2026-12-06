import type { BalanceConfig } from '../../src/core/config';
import { GameSession } from '../../src/core/GameSession';
import { Rng } from '../../src/core/rng';
import type { MiniGameDefinition } from '../../src/minigames/sdk/types';

/**
 * Balance simulator engine. Bots play the REAL GameSession (same economy,
 * selector, skips) and resolve each mini-game with its simulation profile
 * (simulateSuccessRate / simulateDuration) instead of the UI.
 */

export interface BotProfile {
  id: string;
  label: string;
  /** 0 = beginner, 1 = flawless. */
  skill: number;
  /** Per-game skill spread (some games suit the player better than others). */
  affinitySpread: number;
  /** Skips games whose personal skill is below `skill - skipThreshold`. */
  skipThreshold: number;
}

export const BOTS: BotProfile[] = [
  { id: 'beginner', label: 'Débutant', skill: 0.12, affinitySpread: 0.1, skipThreshold: 0.05 },
  { id: 'average', label: 'Moyen', skill: 0.42, affinitySpread: 0.1, skipThreshold: 0.05 },
  { id: 'good', label: 'Bon', skill: 0.6, affinitySpread: 0.08, skipThreshold: 0.04 },
  { id: 'expert', label: 'Expert', skill: 0.76, affinitySpread: 0.06, skipThreshold: 0.03 },
  {
    id: 'perfect',
    label: 'Quasi parfait',
    skill: 0.95,
    affinitySpread: 0.03,
    skipThreshold: 0.015,
  },
];

export interface RunResult {
  survived: number;
  successes: number;
  fails: number;
  skips: number;
  tier: number;
  /** attempts / successes per tier and per game */
  tierAttempts: number[];
  tierSuccesses: number[];
  gameAttempts: Record<string, number>;
  gameSuccesses: Record<string, number>;
}

const MAX_RUN = 3600;
const TICK = 0.25;

export function simulateRun(
  cfg: BalanceConfig,
  games: readonly MiniGameDefinition[],
  bot: BotProfile,
  seed: number,
  useSkips = true,
): RunResult {
  const rng = new Rng(seed ^ 0x9e3779b9);
  const byId = new Map(games.map((g) => [g.id, g]));
  // Personal skill per game for this run.
  const affinity = new Map(
    games.map((g) => [g.id, clamp01(bot.skill + (rng.next() * 2 - 1) * bot.affinitySpread)]),
  );
  const session = new GameSession(
    cfg,
    games.map((g) => ({
      id: g.id,
      category: g.category,
      weight: g.weight,
      duration: g.simulateDuration(0.5, 0.6),
    })),
    seed,
  );
  const res: RunResult = {
    survived: 0,
    successes: 0,
    fails: 0,
    skips: 0,
    tier: 0,
    tierAttempts: [],
    tierSuccesses: [],
    gameAttempts: {},
    gameSuccesses: {},
  };

  /** Advances the chrono; returns false if the run ended (time up). */
  const advance = (seconds: number): boolean => {
    let left = seconds;
    while (left > 0) {
      const dt = Math.min(TICK, left);
      session.tick(dt);
      left -= dt;
      if (session.phase !== 'playing') return false;
      if (session.chrono.survived > MAX_RUN) return false;
    }
    return true;
  };

  let round = session.start();
  for (;;) {
    const def = byId.get(round.gameId)!;
    const skill = affinity.get(def.id)!;

    // Skip strategy: a game I am bad at, while I can afford it comfortably.
    if (useSkips && round.attempt === 1 && skill < bot.skill - bot.skipThreshold) {
      const st = session.skipStatus();
      if (st.allowed && session.chrono.remaining > st.cost + 12) {
        const next = session.skip();
        if (next) {
          res.skips++;
          round = next;
          continue;
        }
      }
    }

    const intro = round.attempt > 1 ? cfg.retryIntroDuration : cfg.introDuration;
    if (!advance(cfg.transitionDuration + intro)) break;

    const p = def.simulateSuccessRate(skill, round.difficulty);
    const success = rng.next() < p;
    const full = def.simulateDuration(skill, round.difficulty) * rng.range(0.8, 1.2);
    const playTime = success ? full : full * rng.range(0.3, 1.0);
    const tier = round.tier;
    res.tierAttempts[tier] = (res.tierAttempts[tier] ?? 0) + 1;
    res.gameAttempts[def.id] = (res.gameAttempts[def.id] ?? 0) + 1;
    if (!advance(playTime)) break;

    if (success) {
      res.tierSuccesses[tier] = (res.tierSuccesses[tier] ?? 0) + 1;
      res.gameSuccesses[def.id] = (res.gameSuccesses[def.id] ?? 0) + 1;
      const perfectP = def.simulatePerfectRate
        ? def.simulatePerfectRate(skill, round.difficulty)
        : p ** 4 * skill;
      round = session.reportSuccess(rng.next() < perfectP)!;
    } else {
      const next = session.reportFail();
      if (!next) break;
      round = next;
    }
  }
  const stats = session.end();
  res.survived = Math.min(stats.survived, MAX_RUN);
  res.successes = stats.successes;
  res.fails = stats.fails;
  res.tier = stats.tier;
  return res;
}

export interface BotReport {
  bot: BotProfile;
  runs: number;
  mean: number;
  median: number;
  p10: number;
  p90: number;
  max: number;
  /** Share of runs above 15 min and above the ceiling (16 min). */
  over15: number;
  over18: number;
  meanSuccesses: number;
  meanSkips: number;
  /** Fraction of runs still alive at the start of each minute (0..20). */
  survival: number[];
  /** Histogram of durations by minute. */
  histogram: number[];
  tierSuccessRate: Array<{ tiers: string; rate: number; attempts: number }>;
  gameSuccessRate: Record<string, number>;
}

export function simulateBot(
  cfg: BalanceConfig,
  games: readonly MiniGameDefinition[],
  bot: BotProfile,
  runs: number,
  seed0 = 1,
  useSkips = true,
): BotReport {
  const results: RunResult[] = [];
  for (let i = 0; i < runs; i++)
    results.push(simulateRun(cfg, games, bot, seed0 * 100003 + i, useSkips));
  const d = results.map((r) => r.survived).sort((a, b) => a - b);
  const q = (f: number) => d[Math.min(d.length - 1, Math.floor(f * d.length))];
  const survival = Array.from(
    { length: 21 },
    (_, m) => d.filter((x) => x >= m * 60).length / d.length,
  );
  const histogram = Array.from(
    { length: 21 },
    (_, m) => d.filter((x) => Math.min(20, Math.floor(x / 60)) === m).length,
  );

  const tierAtt: number[] = [];
  const tierSuc: number[] = [];
  const gAtt: Record<string, number> = {};
  const gSuc: Record<string, number> = {};
  for (const r of results) {
    r.tierAttempts.forEach((v, t) => (tierAtt[t] = (tierAtt[t] ?? 0) + (v ?? 0)));
    r.tierSuccesses.forEach((v, t) => (tierSuc[t] = (tierSuc[t] ?? 0) + (v ?? 0)));
    for (const [k, v] of Object.entries(r.gameAttempts)) gAtt[k] = (gAtt[k] ?? 0) + v;
    for (const [k, v] of Object.entries(r.gameSuccesses)) gSuc[k] = (gSuc[k] ?? 0) + v;
  }
  const tierSuccessRate: BotReport['tierSuccessRate'] = [];
  for (let t = 0; t < tierAtt.length; t += 10) {
    let a = 0;
    let s = 0;
    for (let k = t; k < Math.min(t + 10, tierAtt.length); k++) {
      a += tierAtt[k] ?? 0;
      s += tierSuc[k] ?? 0;
    }
    if (a > 0) tierSuccessRate.push({ tiers: `${t + 1}-${t + 10}`, rate: s / a, attempts: a });
  }
  const gameSuccessRate: Record<string, number> = {};
  for (const k of Object.keys(gAtt).sort()) gameSuccessRate[k] = (gSuc[k] ?? 0) / gAtt[k];

  const avg = (f: (r: RunResult) => number) =>
    results.reduce((s, r) => s + f(r), 0) / results.length;
  return {
    bot,
    runs,
    mean: avg((r) => r.survived),
    median: q(0.5),
    p10: q(0.1),
    p90: q(0.9),
    max: d[d.length - 1],
    over15: d.filter((x) => x > 900).length / d.length,
    over18: d.filter((x) => x > CEILING.seconds).length / d.length,
    meanSuccesses: avg((r) => r.successes),
    meanSkips: avg((r) => r.skips),
    survival,
    histogram,
    tierSuccessRate,
    gameSuccessRate,
  };
}

/** Design targets (seconds). */
export const TARGETS: Record<string, { min: number; max: number }> = {
  beginner: { min: 90, max: 210 },
  average: { min: 180, max: 330 },
  good: { min: 360, max: 540 },
  expert: { min: 600, max: 780 },
  perfect: { min: 720, max: 900 },
};

/**
 * Reference ceiling: going beyond 16 min must stay exceptional
 * (< 5 % of the runs), even for the near-perfect bot.
 */
export const CEILING = { seconds: 960, maxShare: 0.05 };

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export function checkTargets(reports: BotReport[]): Check[] {
  const checks: Check[] = [];
  for (const r of reports) {
    const t = TARGETS[r.bot.id];
    if (t) {
      checks.push({
        name: `${r.bot.label}: durée moyenne`,
        ok: r.mean >= t.min && r.mean <= t.max,
        detail: `${fmt(r.mean)} (cible ${fmt(t.min)}–${fmt(t.max)})`,
      });
    }
    checks.push({
      name: `${r.bot.label}: parties > ${fmt(CEILING.seconds)}`,
      ok: r.over18 < CEILING.maxShare,
      detail: `${(r.over18 * 100).toFixed(1)} % (max ${CEILING.maxShare * 100} %)`,
    });
    checks.push({
      name: `${r.bot.label}: meurt toujours`,
      ok: r.max < 3600,
      detail: `max ${fmt(r.max)}`,
    });
  }
  return checks;
}

export function fmt(s: number): string {
  const t = Math.round(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
