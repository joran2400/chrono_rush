/**
 * Difficulty helpers. Each mini-game declares (at least) 5 levels as plain
 * parameter rows; `levelParams` maps a continuous difficulty (0..1) onto them
 * by interpolating numeric fields between the two nearest levels.
 */
export function levelParams<T extends Record<string, number>>(
  levels: readonly T[],
  difficulty: number,
): T {
  if (levels.length < 5) throw new Error('A mini-game must define at least 5 difficulty levels');
  const d = Math.min(1, Math.max(0, difficulty)) * (levels.length - 1);
  const i = Math.min(levels.length - 2, Math.floor(d));
  const f = d - i;
  const a = levels[i];
  const b = levels[i + 1];
  const out = {} as Record<string, number>;
  for (const k of Object.keys(a)) out[k] = a[k] + (b[k] - a[k]) * f;
  return out as T;
}

/** Discrete level index 0..n-1 for a difficulty. */
export function levelIndex(difficulty: number, count = 5): number {
  return Math.min(count - 1, Math.floor(Math.min(1, Math.max(0, difficulty)) * count));
}

/**
 * Default simulation profile: logistic success probability.
 * `hardness` shifts the curve (1 = average game, >1 = harder).
 */
export function logisticSuccess(
  skill: number,
  difficulty: number,
  hardness = 1,
  sharpness = 7,
  ceiling = 0.995,
): number {
  const margin = 0.25 + skill * 1.1 - difficulty * hardness;
  return ceiling / (1 + Math.exp(-sharpness * margin));
}

/** Duration helper: better players finish a fraction of the time limit faster. */
export function durationFromLimit(
  skill: number,
  limit: number,
  minFraction = 0.35,
  maxFraction = 0.8,
): number {
  return limit * (maxFraction - (maxFraction - minFraction) * skill);
}
