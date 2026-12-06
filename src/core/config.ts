import balanceJson from '../config/balance.json';

/**
 * Balance configuration. Every tunable number of the economy lives in
 * `src/config/balance.json` and is calibrated with `npm run simulate`.
 */
export interface BalanceConfig {
  /** Chrono at the start of a run (s). */
  startTime: number;
  /** The chrono can never exceed this value (prevents banking huge reserves). */
  maxTime: number;
  /** Instruction screen shown before each mini-game (s). The chrono keeps running. */
  introDuration: number;
  /** Longer instruction screen the very first time a player meets a mini-game (s). */
  introFirstDuration: number;
  /** Shorter instruction screen when retrying the same mini-game (s). */
  retryIntroDuration: number;
  /** Transition between two mini-games (s). The chrono keeps running. */
  transitionDuration: number;
  gain: {
    base: number;
    decay: number;
    min: number;
    perfectBonus: number;
    /** Extra seconds for winning a long mini-game (typical duration >= longThreshold s). */
    longBonus: number;
    longThreshold: number;
  };
  penalty: { base: number; perTier: number; max: number };
  difficulty: {
    start: number;
    max: number;
    /** The visible level goes up every `tiersPerLevel` tiers; difficulty ramps linearly. */
    tiersPerLevel: number;
    /** Number of visible difficulty levels shown to the player (1..levels). */
    levels: number;
  };
  boss: {
    every: number;
    /** A boss is played this many visible levels above the current one. */
    levelBonus: number;
    gainMultiplier: number;
    penaltyMultiplier: number;
  };
  /** Late-game "wall": after `startAt` seconds survived the chrono drains faster. */
  drain: { startAt: number; perMinute: number; max: number };
  skip: {
    base: number;
    perTier: number;
    perUse: number;
    maxPerRun: number;
    minMarginOverGain: number;
  };
  continue: {
    adSeconds: number;
    purchaseSeconds: number;
    /** Revival paid with coins: seconds, cost of the first one, extra cost per use. */
    coinSeconds: number;
    coinCost: number;
    coinCostPerUse: number;
    maxPerRun: number;
  };
  selector: {
    seenDecay: number;
    categoryCooldown: number;
    /** Fraction of the catalogue that must be played before a game can come back. */
    noRepeatWindow: number;
  };
}

export const defaultBalance: BalanceConfig = balanceJson as BalanceConfig;

/** Deep-merge helper used by tests and the simulator to try variants of the config. */
export function withBalance(
  overrides: DeepPartial<BalanceConfig>,
  base = defaultBalance,
): BalanceConfig {
  return deepMerge(base, overrides) as BalanceConfig;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

function deepMerge(a: unknown, b: unknown): unknown {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return b === undefined ? a : b;
  }
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [k, v] of Object.entries(b as Record<string, unknown>)) {
    out[k] = deepMerge((a as Record<string, unknown>)[k], v);
  }
  return out;
}
