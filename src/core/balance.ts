import type { BalanceConfig } from './config';

/**
 * Pure balance formulas. A "tier" (palier) is the number of mini-games won so
 * far in the run: it only increases on success.
 */

export function isBossTier(cfg: BalanceConfig, tier: number): boolean {
  return tier > 0 && cfg.boss.every > 0 && tier % cfg.boss.every === 0;
}

/** Base time gained for a success at this tier (before boss / perfect bonuses). */
export function baseGain(cfg: BalanceConfig, tier: number): number {
  return Math.max(cfg.gain.min, cfg.gain.base * Math.pow(cfg.gain.decay, tier));
}

/** Time gained for a success. */
export function gainFor(cfg: BalanceConfig, tier: number, perfect: boolean): number {
  let g = baseGain(cfg, tier);
  if (isBossTier(cfg, tier)) g *= cfg.boss.gainMultiplier;
  if (perfect) g += cfg.gain.perfectBonus;
  return round2(g);
}

/** Time removed on a failure. */
export function penaltyFor(cfg: BalanceConfig, tier: number): number {
  let p = Math.min(cfg.penalty.max, cfg.penalty.base + tier * cfg.penalty.perTier);
  if (isBossTier(cfg, tier)) p *= cfg.boss.penaltyMultiplier;
  return round2(p);
}

/** Hard cap of the difficulty (mini-game rows span 0..1, extrapolated above). */
export const DIFFICULTY_CAP = 1.25;

/**
 * Global difficulty of the run, shared by every mini-game: one smooth
 * (logistic) curve in [start, max] driven by the tier, without the boss bonus.
 */
export function baseDifficulty(cfg: BalanceConfig, tier: number): number {
  const { start, max, midTier, steepness } = cfg.difficulty;
  const s = (t: number) => 1 / (1 + Math.exp(-steepness * (t - midTier)));
  const s0 = s(0);
  const n = (s(tier) - s0) / (1 - s0);
  return clamp(start + (max - start) * n, 0, DIFFICULTY_CAP);
}

/** Difficulty of the mini-game played at this tier (bosses are harder). */
export function difficultyFor(cfg: BalanceConfig, tier: number): number {
  let d = baseDifficulty(cfg, tier);
  if (isBossTier(cfg, tier)) d += cfg.boss.difficultyBonus;
  return clamp(d, 0, DIFFICULTY_CAP);
}

/**
 * Visible difficulty level (1..levels) for the HUD. It only goes up during a
 * run; the UI announces each step.
 */
export function difficultyLevel(cfg: BalanceConfig, tier: number): number {
  const { start, max, levels } = cfg.difficulty;
  const k = (baseDifficulty(cfg, tier) - start) / Math.max(1e-6, max - start);
  return Math.min(levels, 1 + Math.floor(k * levels + 1e-9));
}

/**
 * Cost of skipping. Always strictly above the gain of a (non-perfect) success
 * at the same tier, so skipping is never more profitable than playing.
 */
export function skipCost(cfg: BalanceConfig, tier: number, skipsUsed: number): number {
  const raw = cfg.skip.base + tier * cfg.skip.perTier;
  const floor = gainFor(cfg, tier, true) + cfg.skip.minMarginOverGain;
  // Each skip already used makes the next one more expensive.
  return Math.ceil(Math.max(raw, floor) + skipsUsed * cfg.skip.perUse);
}

/**
 * Late-game drain multiplier applied to the chrono speed. 1 before
 * `drain.startAt` seconds survived, then grows linearly. Together with the
 * gain floor this guarantees that no run can last forever.
 */
export function drainMultiplier(cfg: BalanceConfig, survived: number): number {
  const over = survived - cfg.drain.startAt;
  if (over <= 0) return 1;
  return Math.min(cfg.drain.max, 1 + (over / 60) * cfg.drain.perMinute);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
