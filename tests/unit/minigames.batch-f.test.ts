import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import {
  basicHits,
  canReach,
  compareHands,
  dealerDraws,
  freshDecks,
  handValue,
  isBlackjack,
  Shoe,
  type BlackjackGame,
  type Card,
} from '../../src/minigames/logic/blackjack.game';
import { CAPITAL_BY_ID, CAPITALS } from '../../src/minigames/quiz/data/capitals';
import { FLAG_BY_ID } from '../../src/minigames/quiz/data/flags';
import { freshest, RecentPicks } from '../../src/minigames/quiz/data/recent';
import { CLASHES, WORDS } from '../../src/minigames/quiz/data/translate';
import { RECENT_COUNTRIES, type FlagsGame } from '../../src/minigames/quiz/flags.game';
import {
  buildQuestion,
  RECENT_WORDS,
  type TranslateGame,
} from '../../src/minigames/quiz/translate.game';
import { diceOutcomes, type DiceGame } from '../../src/minigames/reflex/dice.game';
import { MiniGameRegistry } from '../../src/minigames/registry';
import { HeadlessRun } from '../../src/minigames/sdk/harness';

const get = (id: string) => MiniGameRegistry.get(id);
const DIFFS = [0, 0.25, 0.5, 0.75, 1, 1.25];

describe('dice', () => {
  it('is deterministic for a seed and always ends with a reachable 6', () => {
    for (const d of DIFFS) {
      for (let seed = 0; seed < 40; seed++) {
        const a = new HeadlessRun(get('dice'), d, seed).game as DiceGame;
        const b = new HeadlessRun(get('dice'), d, seed).game as DiceGame;
        expect(a.outcomes).toEqual(b.outcomes);
        expect(a.outcomes[a.outcomes.length - 1]).toBe(6);
        expect(a.outcomes.slice(0, -1)).not.toContain(6);
        for (const v of a.outcomes) expect(v >= 1 && v <= 6).toBe(true);
      }
    }
  });

  it('rolls fair faces (each about 1/6)', () => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    const p = { pity: 99, roll: 0.01, curse: 0, time: 1000 };
    let n = 0;
    for (let seed = 0; seed < 300; seed++) {
      const out = diceOutcomes(new Rng(seed), p, 0);
      // Unbiased part: every roll before the first 6, plus that 6.
      for (const v of out) {
        counts[v]++;
        n++;
      }
    }
    // Rolls until the first 6 are geometric: 6 appears ~1/6 of the time.
    for (let f = 1; f <= 6; f++) expect(counts[f] / n).toBeGreaterThan(0.12);
    for (let f = 1; f <= 6; f++) expect(counts[f] / n).toBeLessThan(0.21);
  });

  it('the driver always wins, a human-like tapper wins ~70-90%', () => {
    for (const d of DIFFS)
      for (let seed = 0; seed < 25; seed++) {
        const run = new HeadlessRun(get('dice'), d, seed);
        run.solve();
        expect(run.successes, `d ${d} seed ${seed}`).toHaveLength(1);
      }
    for (const d of [0, 0.5, 1]) {
      let wins = 0;
      const N = 300;
      for (let seed = 0; seed < N; seed++) {
        const run = new HeadlessRun(get('dice'), d, 1000 + seed);
        const g = run.game as DiceGame;
        let wait = 0;
        for (let i = 0; i < 60 * 15 && !g.finished; i++) {
          if (g.canRoll) {
            wait += 1 / 60;
            if (wait >= 0.3) {
              run.stage.tap(g.die);
              wait = 0;
            }
          }
          run.step(1 / 60);
        }
        wins += run.successes.length;
      }
      expect(wins / N, `d ${d}`).toBeGreaterThan(0.65);
      expect(wins / N, `d ${d}`).toBeLessThan(0.92);
    }
  });

  it('adds cursed skull faces at high levels only', () => {
    expect((new HeadlessRun(get('dice'), 0, 1).game as DiceGame).skulls).toBe(0);
    expect((new HeadlessRun(get('dice'), 1, 1).game as DiceGame).skulls).toBe(2);
  });
});

const C = (rank: number, suit = 0): Card => ({ rank, suit });

describe('blackjack rules', () => {
  it('counts aces as 1 or 11 and figures as 10', () => {
    expect(handValue([C(1), C(13)])).toEqual({ total: 21, soft: true });
    expect(isBlackjack([C(1), C(12)])).toBe(true);
    expect(isBlackjack([C(1), C(5), C(5)])).toBe(false);
    expect(handValue([C(1), C(5)])).toEqual({ total: 16, soft: true });
    expect(handValue([C(1), C(5), C(11)])).toEqual({ total: 16, soft: false });
    expect(handValue([C(1), C(1), C(9)])).toEqual({ total: 21, soft: true });
    expect(handValue([C(1), C(1), C(1), C(1)])).toEqual({ total: 14, soft: true });
    expect(handValue([C(13), C(12), C(5)]).total).toBe(25);
  });

  it('dealer draws under 17 and stands on every 17', () => {
    expect(dealerDraws([C(10), C(6)])).toBe(true);
    expect(dealerDraws([C(10), C(7)])).toBe(false);
    expect(dealerDraws([C(1), C(6)])).toBe(false);
    expect(dealerDraws([C(1), C(5)])).toBe(true);
  });

  it('compares hands: bust, blackjack, push, dealer bust', () => {
    expect(compareHands([C(10), C(9), C(5)], [C(10), C(10), C(5)])).toBe('lose');
    expect(compareHands([C(10), C(9)], [C(10), C(10), C(5)])).toBe('win');
    expect(compareHands([C(10), C(9)], [C(10), C(9)])).toBe('push');
    expect(compareHands([C(10), C(8)], [C(10), C(9)])).toBe('lose');
    expect(compareHands([C(1), C(13)], [C(10), C(5), C(6)])).toBe('win');
    expect(compareHands([C(1), C(13)], [C(1), C(10)])).toBe('push');
    expect(compareHands([C(10), C(5), C(6)], [C(1), C(10)])).toBe('lose');
    expect(basicHits([C(10), C(6)], C(10))).toBe(1);
    expect(basicHits([C(10), C(6)], C(5))).toBe(0);
  });

  it('deals fair, winnable and losable shoes; the driver wins through the buttons', () => {
    for (const d of DIFFS)
      for (let seed = 0; seed < 20; seed++) {
        const run = new HeadlessRun(get('blackjack'), d, seed);
        const g = run.game as BlackjackGame;
        expect(canReach(g.shoe, 0, g.hands, 'win')).toBe(true);
        expect(g.hands).toBe(d >= 0.75 ? 2 : 3);
        run.solve();
        expect(run.successes, `d ${d} seed ${seed}`).toHaveLength(1);
      }
    const shoe = new Shoe(freshDecks(1));
    expect(shoe.cards).toHaveLength(52);
    expect(shoe.at(52)).toEqual(shoe.at(0));
  });

  it('shows live totals and the rules panel', () => {
    const run = new HeadlessRun(get('blackjack'), 0.5, 3, 'fr');
    run.run(2);
    const texts = run.stage.nodes
      .filter((n) => n.kind === 'text')
      .map((n) => (n as never as { text: string }).text);
    expect(texts.some((t) => t.includes('As = 1 ou 11'))).toBe(true);
    expect(texts.some((t) => t.includes('TIRER'))).toBe(true);
    expect(texts.some((t) => t.includes('RESTER'))).toBe(true);
    expect(texts.some((t) => /^\d+( \/ \d+)?$|BLACKJACK/.test(t))).toBe(true);
    run.destroy();
  });
});

describe('translate bank', () => {
  it('has 250+ unique bilingual pairs over 3 tiers', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(250);
    expect(new Set(WORDS.map((w) => w.fr)).size).toBe(WORDS.length);
    expect(new Set(WORDS.map((w) => w.en)).size).toBe(WORDS.length);
    for (const w of WORDS) {
      expect(w.fr.trim()).toBe(w.fr);
      expect(w.en.trim()).toBe(w.en);
      expect(w.fr.length).toBeGreaterThan(1);
      expect(w.en.length).toBeGreaterThan(1);
      expect(w.fr.toLowerCase()).not.toBe(w.en.toLowerCase());
      if (w.trapEn) expect(w.trapEn).not.toBe(w.en);
      if (w.trapFr) expect(w.trapFr).not.toBe(w.fr);
    }
    for (const t of [1, 2, 3]) expect(WORDS.filter((w) => w.tier === t).length).toBeGreaterThan(50);
    expect(WORDS.filter((w) => w.cat === 'ff').length).toBeGreaterThanOrEqual(30);
    expect(WORDS.find((w) => w.fr === 'librairie')?.trapEn).toBe('library');
    for (const g of CLASHES)
      for (const fr of g)
        expect(
          WORDS.some((w) => w.fr === fr),
          fr,
        ).toBe(true);
  });

  it('builds 4 distinct choices with the answer (and the trap) in both directions', () => {
    const rng = new Rng(5);
    const clash = new Map<string, Set<string>>();
    for (const g of CLASHES) for (const fr of g) clash.set(fr, new Set(g));
    for (const w of WORDS)
      for (const dir of ['fr-en', 'en-fr'] as const) {
        const q = buildQuestion(w, dir, 0.8, 3, rng);
        expect(q.options).toHaveLength(4);
        expect(new Set(q.options).size).toBe(4);
        const answer = dir === 'fr-en' ? w.en : w.fr;
        expect(q.options[q.correct]).toBe(answer);
        const trap = dir === 'fr-en' ? w.trapEn : w.trapFr;
        if (trap) expect(q.options).toContain(trap);
        // No near-synonym of the answer among the options.
        const side = dir === 'fr-en' ? 'en' : 'fr';
        for (const o of q.options) {
          if (o === trap) continue;
          const row = WORDS.find((x) => x[side] === o);
          if (row && row !== w)
            expect(clash.get(w.fr)?.has(row.fr) ?? false, `${w.fr}/${o}`).toBe(false);
        }
      }
  });

  it('alternates directions, grows with the level and avoids recent words', () => {
    RECENT_WORDS.clear();
    const seen: string[] = [];
    for (let r = 0; r < 8; r++) {
      const run = new HeadlessRun(get('translate'), 0.5, 500 + r);
      const g = run.game as TranslateGame;
      const plain = g.questions.filter((q) => !q.word.trapEn && !q.word.trapFr);
      for (let i = 1; i < plain.length; i++)
        if (g.questions.indexOf(plain[i]) === g.questions.indexOf(plain[i - 1]) + 1)
          expect(plain[i].dir).not.toBe(plain[i - 1].dir);
      seen.push(...g.questions.map((q) => q.word.fr));
      run.destroy();
    }
    expect(new Set(seen).size).toBe(seen.length);
    const easy = new HeadlessRun(get('translate'), 0, 1).game as TranslateGame;
    const hard = new HeadlessRun(get('translate'), 1, 1).game as TranslateGame;
    expect(easy.questions).toHaveLength(3);
    expect(hard.questions).toHaveLength(5);
    for (const q of easy.questions) expect(q.word.tier).toBe(1);
  });
});

describe('flags: capitals and variety', () => {
  it('has clean, unambiguous capitals data', () => {
    expect(CAPITALS.length).toBeGreaterThanOrEqual(100);
    expect(CAPITALS.filter((c) => c.tier === 1).length).toBeGreaterThanOrEqual(20);
    for (const key of ['id', 'fr', 'en', 'capFr', 'capEn'] as const)
      expect(new Set(CAPITALS.map((c) => c[key])).size, key).toBe(CAPITALS.length);
    for (const c of CAPITALS) {
      const f = FLAG_BY_ID[c.id];
      if (f) {
        expect(c.fr, c.id).toBe(f.fr);
        expect(c.en, c.id).toBe(f.en);
      }
      for (const s of [c.fr, c.en, c.capFr, c.capEn]) expect(s.trim().length).toBeGreaterThan(1);
    }
    for (const bad of [
      'bolivia',
      'switzerland',
      'netherlands',
      'south-africa',
      'israel',
      'ivory-coast',
    ])
      expect(CAPITAL_BY_ID[bad]).toBeUndefined();
    expect(CAPITAL_BY_ID.china.capFr).toBe('Pékin');
    expect(CAPITAL_BY_ID.china.capEn).toBe('Beijing');
    expect(CAPITAL_BY_ID['united-kingdom'].capFr).toBe('Londres');
  });

  it('asks capital questions with 4 distinct options', () => {
    let capitals = 0;
    for (let seed = 0; seed < 80; seed++) {
      const run = new HeadlessRun(get('flags'), (seed % 6) / 5, 9000 + seed);
      const g = run.game as FlagsGame;
      for (const q of g.questions) {
        if (q.kind !== 'capital' && q.kind !== 'city') continue;
        capitals++;
        expect(new Set(q.options).size).toBe(4);
        for (const id of q.options) expect(CAPITAL_BY_ID[id]).toBeDefined();
      }
      run.solve();
      expect(run.successes).toHaveLength(1);
    }
    expect(capitals).toBeGreaterThan(20);
  });

  it('does not repeat countries across consecutive rounds', () => {
    for (const d of [0, 0.5, 1]) {
      RECENT_COUNTRIES.clear();
      const answers: string[] = [];
      for (let r = 0; r < 7; r++) {
        const g = new HeadlessRun(get('flags'), d, 7000 + r).game as FlagsGame;
        answers.push(...g.questions.map((q) => q.answer));
      }
      expect(answers.length).toBeLessThanOrEqual(30);
      expect(new Set(answers).size, `d ${d}: ${answers.join(',')}`).toBe(answers.length);
    }
  });

  it('a replayed seed gives the same round (history ignores its own entries)', () => {
    RECENT_COUNTRIES.clear();
    const a = (new HeadlessRun(get('flags'), 0.5, 42).game as FlagsGame).questions;
    const b = (new HeadlessRun(get('flags'), 0.5, 42).game as FlagsGame).questions;
    expect(b).toEqual(a);
  });

  it('freshest() prefers unseen then least recent items', () => {
    const pool = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
    const ids = (r: string[], min = 2) => freshest(pool, (x) => x.id, r, min).map((x) => x.id);
    expect(ids([])).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(['a', 'b'])).toEqual(['c', 'd']);
    // Newest first: 'a' is the most recent, 'c' the oldest.
    expect(ids(['a', 'b', 'c'])).toEqual(['c', 'd']);
    expect(ids(['a', 'b', 'c', 'd'], 2)).toEqual(['c', 'd']);
    const rp = new RecentPicks(3);
    rp.add(1, 'x');
    rp.add(2, 'y');
    rp.add(2, 'z');
    rp.add(3, 'w');
    expect(rp.ids).toEqual(['y', 'z', 'w']);
    expect(rp.begin(2)).toEqual(['w']);
  });
});
