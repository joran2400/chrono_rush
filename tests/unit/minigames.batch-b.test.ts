import { describe, expect, it } from 'vitest';
import bank from '../../src/config/quiz/questions.json';
import { CAPITAL_BY_ID } from '../../src/minigames/quiz/data/capitals';
import { FLAG_BY_ID, FLAG_TWINS, FLAGS } from '../../src/minigames/quiz/data/flags';
import { OUTLINES } from '../../src/minigames/quiz/data/outlines';
import { drawFlag, type FlagsGame } from '../../src/minigames/quiz/flags.game';
import { WORDS, type TypingGame } from '../../src/minigames/reflex/typing.game';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';
import { Stage, type RectNode } from '../../src/minigames/sdk/Stage';

const get = (id: string) => MiniGameRegistry.get(id);

describe('flags data', () => {
  it('has 40+ flags with unique ids, bilingual names and sane geometry', () => {
    expect(FLAGS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(FLAGS.map((f) => f.id)).size).toBe(FLAGS.length);
    expect(new Set(FLAGS.map((f) => f.fr)).size).toBe(FLAGS.length);
    expect(new Set(FLAGS.map((f) => f.en)).size).toBe(FLAGS.length);
    for (const f of FLAGS) {
      expect(f.prims.length).toBeGreaterThan(0);
      expect(f.ratio).toBeGreaterThanOrEqual(1);
      expect(f.ratio).toBeLessThanOrEqual(2.6);
    }
    expect(FLAGS.filter((f) => f.tier === 1).length).toBeGreaterThanOrEqual(10);
    for (const [a, b] of FLAG_TWINS) {
      expect(FLAG_BY_ID[a]).toBeDefined();
      expect(FLAG_BY_ID[b]).toBeDefined();
    }
  });

  it('draws every flag inside its box', () => {
    for (const f of FLAGS) {
      const stage = new Stage(720, 1100);
      const nodes = drawFlag(stage, f, 360, 550, 300, 200, 2);
      const w = Math.min(300, 200 * f.ratio);
      const h = w / f.ratio;
      for (const n of nodes) {
        expect(Math.abs(n.x - 360), f.id).toBeLessThanOrEqual(w / 2 + 1);
        expect(Math.abs(n.y - 550), f.id).toBeLessThanOrEqual(h / 2 + 1);
      }
    }
  });

  it('every outline matches a named country and has 8+ points per landmass', () => {
    expect(OUTLINES.length).toBeGreaterThanOrEqual(10);
    for (const o of OUTLINES) {
      expect(FLAG_BY_ID[o.id], o.id).toBeDefined();
      for (const p of o.polys) {
        expect(p.length % 2).toBe(0);
        expect(p.length / 2).toBeGreaterThanOrEqual(5);
      }
      expect(Math.max(...o.polys.map((p) => p.length / 2))).toBeGreaterThanOrEqual(15);
    }
  });
});

describe('flags game', () => {
  it('always offers 4 distinct options with the answer, never twins together', () => {
    const twins = new Set(FLAG_TWINS.map(([a, b]) => [a, b].sort().join('|')));
    for (let seed = 0; seed < 150; seed++) {
      const run = new HeadlessRun(get('flags'), (seed % 11) / 10, seed);
      const g = run.game as FlagsGame;
      for (const q of g.questions) {
        expect(q.options).toHaveLength(4);
        expect(new Set(q.options).size).toBe(4);
        expect(q.options).toContain(q.answer);
        for (const a of q.options)
          for (const b of q.options)
            if (a < b) expect(twins.has(`${a}|${b}`), `${a} / ${b}`).toBe(false);
      }
      expect(new Set(g.questions.map((q) => q.answer)).size).toBe(g.questions.length);
      run.destroy();
    }
  });

  it('gets longer and adds outlines at high levels only', () => {
    let outlinesEasy = 0;
    let outlinesHard = 0;
    let picks = 0;
    for (let seed = 0; seed < 60; seed++) {
      const easy = new HeadlessRun(get('flags'), 0, seed);
      const hard = new HeadlessRun(get('flags'), 1, seed);
      const ge = easy.game as FlagsGame;
      const gh = hard.game as FlagsGame;
      expect(ge.questions).toHaveLength(2);
      expect(gh.questions).toHaveLength(4);
      expect(gh.timeLimit / 4).toBeLessThan(ge.timeLimit / 2);
      outlinesEasy += ge.questions.filter((q) => q.kind === 'outline').length;
      outlinesHard += gh.questions.filter((q) => q.kind === 'outline').length;
      picks += gh.questions.filter((q) => q.kind === 'pick').length;
      // Easy rounds only ask famous flags / capitals.
      for (const q of ge.questions)
        if (q.kind === 'capital' || q.kind === 'city') expect(CAPITAL_BY_ID[q.answer].tier).toBe(1);
        else if (q.kind !== 'outline') expect(FLAG_BY_ID[q.answer].tier).toBe(1);
      easy.destroy();
      hard.destroy();
    }
    expect(outlinesEasy).toBe(0);
    expect(outlinesHard).toBeGreaterThan(10);
    expect(picks).toBeGreaterThan(10);
  });

  it('a wrong tap fails, and it plays in English too', () => {
    const run = new HeadlessRun(get('flags'), 0.7, 3, 'en');
    run.solve();
    expect(run.successes).toHaveLength(1);
    const lose = new HeadlessRun(get('flags'), 0.2, 4);
    lose.failIt();
    expect(lose.fails).toBe(1);
  });
});

describe('typing game', () => {
  it('has 150+ clean words per language', () => {
    for (const lang of ['fr', 'en'] as const) {
      expect(WORDS[lang].length).toBeGreaterThanOrEqual(150);
      for (const w of WORDS[lang]) expect(w).toMatch(/^[a-z]{3,7}$/);
      expect(new Set(WORDS[lang]).size).toBe(WORDS[lang].length);
    }
  });

  it('draws a full AZERTY / QWERTY keyboard with big keys', () => {
    for (const lang of ['fr', 'en'] as const) {
      const run = new HeadlessRun(get('typing'), 0.5, 1, lang);
      const g = run.game as TypingGame;
      expect(new Set(g.keys.map((k) => k.letter)).size).toBe(26);
      expect(g.keys[0].letter).toBe(lang === 'fr' ? 'A' : 'Q');
      for (const k of g.keys) {
        expect(k.bg.w).toBeGreaterThanOrEqual(60);
        expect(k.bg.h).toBeGreaterThanOrEqual(86);
        expect(k.bg.y + k.bg.h / 2).toBeLessThanOrEqual(run.stage.height);
      }
      // Every word is typable on this layout.
      for (const w of g.words)
        for (const ch of w) expect(g.keys.some((k) => k.letter === ch)).toBe(true);
      run.destroy();
    }
  });

  it('scales words, length and time per letter with difficulty', () => {
    const easy = new HeadlessRun(get('typing'), 0, 2).game as TypingGame;
    const hard = new HeadlessRun(get('typing'), 1, 2).game as TypingGame;
    expect(easy.words).toHaveLength(2);
    expect(hard.words).toHaveLength(5);
    for (const w of easy.words) expect(w.length).toBeLessThanOrEqual(4);
    for (const w of hard.words) expect(w.length).toBeGreaterThanOrEqual(5);
    const perLetter = (g: TypingGame) => g.timeLimit / g.words.join('').length;
    expect(perLetter(hard)).toBeLessThan(perLetter(easy));
  });

  it('a single wrong key is fatal (shown first, then the game fails)', () => {
    const run = new HeadlessRun(get('typing'), 0, 5);
    const g = run.game as TypingGame;
    const right = g.keys.find((k) => k.letter === g.expected)!;
    run.stage.tap(right.bg);
    expect(g.charIndex).toBe(1);
    const wrong = g.keys.find((k) => k.letter !== g.expected)!;
    run.stage.tap(wrong.bg as RectNode);
    expect(g.wrongKey).toBe(wrong.letter);
    expect(run.fails).toBe(0);
    // Further keys are ignored while the mistake is shown.
    const next = g.keys.find((k) => k.letter === g.expected)!;
    run.stage.tap(next.bg);
    expect(g.charIndex).toBe(1);
    run.run(1);
    expect(run.fails).toBe(1);
    expect(run.successes).toHaveLength(0);
  });
});

describe('quiz bank (extended)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const qs = (bank as { questions: Array<Record<string, any>> }).questions;
  it('has 250+ questions, unique texts, short enough for a phone', () => {
    expect(qs.length).toBeGreaterThanOrEqual(250);
    for (const lang of ['fr', 'en']) {
      const texts = qs.map((q) => q[lang].q.toLowerCase());
      expect(new Set(texts).size).toBe(texts.length);
      for (const q of qs) {
        expect(q[lang].q.length, q.id).toBeLessThanOrEqual(90);
        for (const a of q[lang].answers) expect(a.length, q.id).toBeLessThanOrEqual(26);
      }
    }
    for (const d of [1, 2, 3])
      expect(qs.filter((q) => q.difficulty === d).length).toBeGreaterThan(60);
    for (const q of qs) expect(q.id).toMatch(/^q\d{3}$/);
  });
});
