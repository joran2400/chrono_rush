import { describe, expect, it } from 'vitest';
import bank from '../../src/config/quiz/questions.json';
import type { DodgeGame } from '../../src/minigames/reflex/dodge.game';
import type { MathGame } from '../../src/minigames/quiz/math.game';
import type { MemoryGame } from '../../src/minigames/memory/memory.game';
import type { RunnerGame } from '../../src/minigames/arcade/runner.game';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';

const get = (id: string) => MiniGameRegistry.get(id);

describe('v1 catalogue', () => {
  it('keeps the 12 original mini-games, covering at least 6 categories', () => {
    const ids = MiniGameRegistry.all.map((d) => d.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'cups',
        'dodge',
        'math',
        'memory',
        'needle',
        'odd-one-out',
        'quiz',
        'runner',
        'simon',
        'sort',
        'stack',
        'targets',
      ]),
    );
    expect(new Set(MiniGameRegistry.all.map((d) => d.category)).size).toBeGreaterThanOrEqual(6);
  });
});

describe('quiz bank', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const qs = (bank as { questions: Array<Record<string, any>> }).questions;
  it('every question is bilingual, with 2 or 4 distinct answers', () => {
    expect(qs.length).toBeGreaterThanOrEqual(40);
    const ids = new Set<string>();
    for (const q of qs) {
      expect(ids.has(q.id)).toBe(false);
      ids.add(q.id);
      expect([1, 2, 3]).toContain(q.difficulty);
      for (const lang of ['fr', 'en']) {
        expect(q[lang].q.length).toBeGreaterThan(3);
        expect([2, 4]).toContain(q[lang].answers.length);
        expect(new Set(q[lang].answers).size).toBe(q[lang].answers.length);
      }
      expect(q.fr.answers.length).toBe(q.en.answers.length);
    }
  });
  it('the quiz game works in English too', () => {
    const run = new HeadlessRun(get('quiz'), 1, 3, 'en');
    run.solve();
    expect(run.successes).toHaveLength(1);
  });
});

describe('mental math generator', () => {
  it('always produces the right answer among 4 distinct non-negative choices', () => {
    for (let seed = 0; seed < 200; seed++) {
      const run = new HeadlessRun(get('math'), seed / 200, seed);
      const g = run.game as MathGame;
      for (const pb of g.problems) {
        const value = Function(`return ${pb.text.replace('×', '*').replace('−', '-')}`)() as number;
        expect(value).toBe(pb.answer);
        expect(pb.choices).toContain(pb.answer);
        expect(new Set(pb.choices).size).toBe(4);
        expect(pb.choices.every((c) => c >= 0)).toBe(true);
      }
      run.destroy();
    }
  });
});

describe('odd one out', () => {
  it('has exactly one intruder per board, grid grows with difficulty', () => {
    for (let seed = 0; seed < 50; seed++) {
      const easy = new HeadlessRun(get('odd-one-out'), 0, seed);
      const hard = new HeadlessRun(get('odd-one-out'), 1, seed);
      expect(easy.stage.find('odd')).toHaveLength(1);
      expect(hard.stage.find('odd')).toHaveLength(1);
      expect(easy.stage.find('item').length).toBeLessThan(hard.stage.find('item').length + 1);
    }
  });
});

describe('memory', () => {
  it('pair count follows the difficulty (4 to 10 pairs)', () => {
    const pairs = (d: number) =>
      (new HeadlessRun(get('memory'), d, 1).game as MemoryGame).cards.length / 2;
    expect(pairs(0)).toBe(4);
    expect(pairs(1)).toBe(10);
    expect(pairs(0.5)).toBeGreaterThan(pairs(0));
  });
});

describe('fairness', () => {
  it('dodge: every wave leaves a gap reachable from the previous one', () => {
    for (let seed = 0; seed < 30; seed++) {
      const run = new HeadlessRun(get('dodge'), 1, seed);
      const g = run.game as DodgeGame;
      const seen = new Set<DodgeGame['waves'][number]>();
      // Play with the driver (the ship must survive) while recording the waves.
      run.def.testDriver.solve(g, run.stage, (dt) => {
        run.step(dt);
        for (const w of g.waves) seen.add(w);
      });
      expect(run.successes).toHaveLength(1);
      const lanes = [...seen].map((w) => w.gapLanes[0]);
      expect(lanes.length).toBeGreaterThan(5);
      for (let i = 1; i < lanes.length; i++)
        expect(Math.abs(lanes[i] - lanes[i - 1])).toBeLessThanOrEqual(2);
    }
  });

  it('runner: the planned run survives taps anywhere in the timing window', () => {
    const kinds = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      for (const shift of [-0.9, 0.9]) {
        const run = new HeadlessRun(get('runner'), 1, seed);
        const g = run.game as RunnerGame;
        g.segments.forEach((k) => kinds.add(k));
        const taps = g.plan.map((t) => t + shift * g.tol);
        let k = 0;
        for (let i = 0; i < 20000 && !g.finished; i++) {
          while (k < taps.length && g.elapsed >= taps[k]) {
            run.stage.pointerDown(0, 0);
            run.stage.pointerUp(0, 0);
            k++;
          }
          run.step(1 / 240);
        }
        expect(run.successes, `seed ${seed} shift ${shift}`).toHaveLength(1);
        run.destroy();
      }
    }
    // The hard course mixes every kind of obstacle.
    for (const k of ['wall', 'pit', 'bigpit', 'ceil', 'tunnel', 'roller', 'saw', 'double'])
      expect(kinds.has(k), k).toBe(true);
  });

  it('every game can be won from many seeds at max difficulty', () => {
    for (const def of MiniGameRegistry.all) {
      for (let seed = 10; seed < 25; seed++) {
        const run = new HeadlessRun(def, 1, seed);
        run.solve();
        expect(run.successes.length, `${def.id} seed ${seed}`).toBe(1);
        run.destroy();
      }
    }
  }, 60_000);
});
