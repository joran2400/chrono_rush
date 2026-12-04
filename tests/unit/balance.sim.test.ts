import { describe, expect, it } from 'vitest';
import { defaultBalance } from '../../src/core/config';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { BOTS, CEILING, simulateBot, simulateRun, TARGETS } from '../../tools/sim/engine';

/**
 * Balance regression guard: a reduced simulation must stay within the design
 * targets (small tolerance because of the reduced sample). Full report:
 * `npm run simulate`.
 */
describe('balance simulation (regression guard)', () => {
  const games = MiniGameRegistry.all;

  it.each(BOTS.map((b) => [b.id, b] as const))('%s bot stays within its target', (_id, bot) => {
    const r = simulateBot(defaultBalance, games, bot, 250, 42);
    const t = TARGETS[bot.id];
    const tol = 20; // seconds
    expect(r.mean).toBeGreaterThanOrEqual(t.min - tol);
    expect(r.mean).toBeLessThanOrEqual(t.max + tol);
    expect(r.over18).toBeLessThan(CEILING.maxShare + 0.02);
    expect(r.max).toBeLessThan(3600);
  });

  it('skipping does not let a bot escape the ceiling', () => {
    const perfect = BOTS.find((b) => b.id === 'perfect')!;
    const withSkips = simulateBot(defaultBalance, games, perfect, 250, 3, true);
    expect(withSkips.meanSkips).toBeGreaterThan(0.5);
    expect(withSkips.over18).toBeLessThan(CEILING.maxShare + 0.02);
  });

  it('runs are reproducible for a given seed', () => {
    const bot = BOTS[1];
    expect(simulateRun(defaultBalance, games, bot, 99).survived).toBe(
      simulateRun(defaultBalance, games, bot, 99).survived,
    );
  });
});
