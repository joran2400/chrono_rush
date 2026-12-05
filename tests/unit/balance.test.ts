import { describe, expect, it } from 'vitest';
import {
  baseGain,
  difficultyFor,
  difficultyLevel,
  drainMultiplier,
  gainFor,
  isBossTier,
  penaltyFor,
  skipCost,
} from '../../src/core/balance';
import { defaultBalance as cfg, withBalance } from '../../src/core/config';

describe('balance formulas', () => {
  it('gain decays with the tier and never goes below the floor', () => {
    expect(baseGain(cfg, 0)).toBeCloseTo(cfg.gain.base);
    for (let t = 1; t < 200; t++) {
      expect(baseGain(cfg, t)).toBeLessThanOrEqual(baseGain(cfg, t - 1));
      expect(baseGain(cfg, t)).toBeGreaterThanOrEqual(cfg.gain.min);
    }
    expect(baseGain(cfg, 500)).toBe(cfg.gain.min);
  });

  it('perfect success gives a small bonus, bosses give more', () => {
    expect(gainFor(cfg, 3, true)).toBeCloseTo(gainFor(cfg, 3, false) + cfg.gain.perfectBonus);
    const boss = cfg.boss.every;
    expect(isBossTier(cfg, boss)).toBe(true);
    expect(isBossTier(cfg, 0)).toBe(false);
    expect(gainFor(cfg, boss, false)).toBeGreaterThan(baseGain(cfg, boss));
  });

  it('penalty grows with the tier and is capped', () => {
    expect(penaltyFor(cfg, 1)).toBeGreaterThan(penaltyFor(cfg, 0));
    expect(penaltyFor(cfg, 1001)).toBeLessThanOrEqual(cfg.penalty.max);
  });

  it('difficulty is a smooth increasing curve within [0, 1.25]', () => {
    let prev = -1;
    for (let t = 0; t < 120; t++) {
      if (isBossTier(cfg, t) || isBossTier(cfg, t - 1)) continue;
      const d = difficultyFor(cfg, t);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(1.25);
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
    expect(difficultyFor(cfg, 0)).toBeCloseTo(cfg.difficulty.start, 2);
    expect(difficultyFor(cfg, 200)).toBeGreaterThan(1.2);
    expect(difficultyFor(cfg, cfg.boss.every * 30)).toBeLessThanOrEqual(1.25);
    expect(difficultyFor(cfg, cfg.boss.every)).toBeGreaterThan(
      difficultyFor(cfg, cfg.boss.every - 1),
    );
  });

  it('the visible difficulty level starts at 1, only goes up and reaches the max', () => {
    let prev = 1;
    expect(difficultyLevel(cfg, 0)).toBe(1);
    for (let t = 0; t < 400; t++) {
      const l = difficultyLevel(cfg, t);
      expect(l).toBeGreaterThanOrEqual(prev);
      expect(l).toBeLessThanOrEqual(cfg.difficulty.levels);
      prev = l;
    }
    expect(prev).toBe(cfg.difficulty.levels);
  });

  it('skipping always costs more than a success would give at the same tier', () => {
    for (let t = 0; t < 150; t++) {
      for (let used = 0; used < 5; used++) {
        expect(skipCost(cfg, t, used)).toBeGreaterThan(gainFor(cfg, t, true));
      }
    }
    // Even with an aggressive config the floor protects the rule.
    const cheap = withBalance({ skip: { base: 0, perTier: 0, perUse: 0 } });
    expect(skipCost(cheap, 0, 0)).toBeGreaterThan(gainFor(cheap, 0, true));
  });

  it('skip cost increases with each skip used', () => {
    expect(skipCost(cfg, 5, 1)).toBeGreaterThan(skipCost(cfg, 5, 0));
  });

  it('late-game drain kicks in after startAt and is capped', () => {
    expect(drainMultiplier(cfg, 0)).toBe(1);
    expect(drainMultiplier(cfg, cfg.drain.startAt)).toBe(1);
    expect(drainMultiplier(cfg, cfg.drain.startAt + 60)).toBeCloseTo(1 + cfg.drain.perMinute);
    expect(drainMultiplier(cfg, 1e6)).toBe(cfg.drain.max);
  });

  it('infinite survival is mathematically impossible', () => {
    // Best case: every game won perfectly, in a tiny fixed time (0.5 s + intro +
    // transition). Over a full boss cycle late in the run, the drain must beat
    // everything a flawless player can earn.
    const minRoundSeconds = cfg.introDuration + cfg.transitionDuration + 0.5;
    const lateTier = 300 - (300 % cfg.boss.every);
    let gainPerCycle = 0;
    for (let t = lateTier; t < lateTier + cfg.boss.every; t++)
      gainPerCycle += gainFor(cfg, t, true);
    const drainPerCycle = cfg.boss.every * minRoundSeconds * drainMultiplier(cfg, 3600);
    expect(drainPerCycle).toBeGreaterThan(gainPerCycle);
  });
});
