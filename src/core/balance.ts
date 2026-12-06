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

/** Time gained for a success (`long`: the mini-game is a long one). */
export function gainFor(cfg: BalanceConfig, tier: number, perfect: boolean, long = false): number {
  let g = baseGain(cfg, tier);
  if (isBossTier(cfg, tier)) g *= cfg.boss.gainMultiplier;
  if (perfect) g += cfg.gain.perfectBonus;
  if (long) g += cfg.gain.longBonus;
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
 * Global difficulty of the run, shared by every mini-game: a linear ramp from
 * `start` to `max`, reached at the last visible level. Bosses excluded.
 */
export function baseDifficulty(cfg: BalanceConfig, tier: number): number {
  const { start, max, tiersPerLevel, levels } = cfg.difficulty;
  const k = Math.min(1, Math.max(0, tier) / (tiersPerLevel * Math.max(1, levels - 1)));
  return clamp(start + (max - start) * k, 0, DIFFICULTY_CAP);
}

/** Difficulty gap between two visible levels. */
export function levelStep(cfg: BalanceConfig): number {
  const { start, max, levels } = cfg.difficulty;
  return (max - start) / Math.max(1, levels - 1);
}

/** Difficulty of the mini-game played at this tier (a boss is several levels above). */
export function difficultyFor(cfg: BalanceConfig, tier: number): number {
  let d = baseDifficulty(cfg, tier);
  if (isBossTier(cfg, tier)) d += cfg.boss.levelBonus * levelStep(cfg);
  return clamp(d, 0, DIFFICULTY_CAP);
}

/** Visible difficulty level (1..levels): +1 every `tiersPerLevel` tiers. */
export function difficultyLevel(cfg: BalanceConfig, tier: number): number {
  const { tiersPerLevel, levels } = cfg.difficulty;
  return Math.min(levels, 1 + Math.floor(Math.max(0, tier) / tiersPerLevel));
}

/** Level a boss at this tier is played at (for the HUD). */
export function bossLevel(cfg: BalanceConfig, tier: number): number {
  return Math.min(cfg.difficulty.levels, difficultyLevel(cfg, tier) + cfg.boss.levelBonus);
}

/**
 * Cost of skipping. Always strictly above the gain of a (non-perfect) success
 * at the same tier, so skipping is never more profitable than playing.
 */
export function skipCost(cfg: BalanceConfig, tier: number, skipsUsed: number): number {
  const raw = cfg.skip.base + tier * cfg.skip.perTier;
  const floor = gainFor(cfg, tier, true, true) + cfg.skip.minMarginOverGain;
  // Each skip already used makes the next one more expensive.
  return Math.ceil(Math.max(raw, floor) + skipsUsed * cfg.skip.perUse);
}

/**
 * Late-game drain multiplier applied to the chrono speed. 1 before
 * `drain.startAt` seconds survived, then grows linearly. Together with the
 * gain floor this guarantees that no run can last forever.
 */
/** Coins asked for a coin revival, `used` = coin revivals already used this run. */
export function coinContinueCost(cfg: BalanceConfig, used: number): number {
  return cfg.continue.coinCost + used * cfg.continue.coinCostPerUse;
}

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
