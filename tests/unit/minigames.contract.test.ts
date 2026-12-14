import { describe, expect, it } from 'vitest';
import { MiniGameRegistry } from '../../src/minigames/registry';
import template from '../../src/minigames/_template/template.game';
import { HeadlessRun } from '../../src/minigames/sdk/harness';

const DIFFICULTIES = [0, 0.25, 0.5, 0.75, 1, 1.25];
const CATEGORIES = [
  'reflex',
  'dodge',
  'logic',
  'arcade',
  'puzzle',
  'memory',
  'observation',
  'quiz',
  'precision',
  'rhythm',
];

describe('MiniGameRegistry', () => {
  it('auto-loads the mini-games with unique ids', () => {
    const ids = MiniGameRegistry.all.map((d) => d.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('simon');
    expect(ids).not.toContain('memory');
    expect(ids).toContain('odd-one-out');
    expect(ids).not.toContain(template.id);
  });
});

/**
 * Contract test, run automatically for EVERY registered mini-game:
 * starts, can be won, can be lost, cleans up, and provides a sane
 * simulation profile. Adding a mini-game file adds it to this suite.
 */
// The template is not registered but must stay a valid example.
const ALL = [...MiniGameRegistry.all, template];

describe.each(ALL.map((d) => [d.id, d] as const))('mini-game contract: %s', (_id, def) => {
  it('has valid metadata', () => {
    expect(CATEGORIES).toContain(def.category);
    expect(def.name.fr && def.name.en).toBeTruthy();
    for (const lang of ['fr', 'en'] as const) {
      expect(def.instruction[lang].split(/\s+/).length).toBeLessThanOrEqual(6);
      expect(def.help[lang].length).toBeGreaterThan(10);
      expect(def.help[lang].split(/\s+/).length).toBeLessThanOrEqual(18);
    }
  });

  it.each(DIFFICULTIES)('starts and draws something at difficulty %s', (d) => {
    const run = new HeadlessRun(def, d, 7);
    expect(run.stage.nodes.length).toBeGreaterThan(0);
    expect(run.game.timeLimit).toBeGreaterThan(0);
    run.run(0.5);
    run.destroy();
  });

  it.each(DIFFICULTIES)('can be won at difficulty %s', (d) => {
    for (const seed of [1, 2, 3]) {
      const run = new HeadlessRun(def, d, seed);
      run.solve();
      expect(run.successes.length, `seed ${seed}`).toBe(1);
      expect(run.fails).toBe(0);
      run.destroy();
    }
  });

  it.each(DIFFICULTIES)('can be lost at difficulty %s', (d) => {
    for (const seed of [1, 2]) {
      const run = new HeadlessRun(def, d, seed);
      run.failIt();
      expect(run.fails, `seed ${seed}`).toBe(1);
      expect(run.successes.length).toBe(0);
      run.destroy();
    }
  });

  it('emits its result only once', () => {
    const run = new HeadlessRun(def, 0.5, 4);
    run.solve();
    run.run(60);
    run.failIt();
    expect(run.emitted).toBe(1);
  });

  it('cleans everything up on destroy', () => {
    const run = new HeadlessRun(def, 0.6, 5);
    run.run(1);
    run.destroy();
    expect(run.stage.isEmpty).toBe(true);
    run.step(1);
    run.stage.pointerDown(100, 100);
    expect(run.emitted).toBe(0);
  });

  it('is deterministic for a given seed', () => {
    const snap = (seed: number) => {
      const run = new HeadlessRun(def, 0.5, seed);
      const s = run.stage.nodes
        .map((n) => `${n.kind}:${Math.round(n.x)},${Math.round(n.y)}:${n.tag}`)
        .join('|');
      run.destroy();
      return s;
    };
    expect(snap(11)).toBe(snap(11));
  });

  it('provides a monotonic simulation profile', () => {
    for (const skill of [0.1, 0.5, 0.9]) {
      let prev = 1;
      for (let d = 0; d <= 1.0001; d += 0.1) {
        const p = def.simulateSuccessRate(skill, d);
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
        expect(p).toBeLessThanOrEqual(prev + 1e-9);
        prev = p;
        expect(def.simulateDuration(skill, d)).toBeGreaterThan(0);
      }
    }
    expect(def.simulateSuccessRate(0.9, 0.5)).toBeGreaterThan(def.simulateSuccessRate(0.1, 0.5));
  });
});
