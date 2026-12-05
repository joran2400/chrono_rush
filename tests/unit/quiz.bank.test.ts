import { describe, expect, it } from 'vitest';
import bank from '../../src/config/quiz/questions.json';

interface Q {
  id: string;
  difficulty: number;
  category: string;
  fr: { q: string; answers: string[] };
  en: { q: string; answers: string[] };
}

const qs = (bank as { questions: Q[] }).questions;

describe('quiz bank integrity', () => {
  it('has 600+ questions with unique ids', () => {
    expect(qs.length).toBeGreaterThanOrEqual(600);
    const ids = qs.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every entry has the full structure', () => {
    for (const q of qs) {
      expect(typeof q.category, q.id).toBe('string');
      expect(q.category.length, q.id).toBeGreaterThan(0);
      expect([1, 2, 3], q.id).toContain(q.difficulty);
      for (const lang of ['fr', 'en'] as const) {
        expect(q[lang].q.trim(), q.id).toBe(q[lang].q);
        // Fits the question card (about 3 lines).
        expect(q[lang].q.length, q.id).toBeLessThanOrEqual(70);
        for (const a of q[lang].answers) {
          expect(a.trim().length, q.id).toBeGreaterThan(0);
          expect(a.length, q.id).toBeLessThanOrEqual(26);
        }
      }
      expect(q.fr.answers.length, q.id).toBe(q.en.answers.length);
    }
  });

  it('true / false questions agree between languages', () => {
    const TF: Record<string, string> = { Vrai: 'True', Faux: 'False' };
    for (const q of qs) {
      if (q.fr.answers.length !== 2 || !(q.fr.answers[0] in TF)) continue;
      expect(q.en.answers, q.id).toEqual(q.fr.answers.map((a) => TF[a]));
    }
  });

  it('each difficulty band stays well stocked', () => {
    for (const d of [1, 2, 3])
      expect(qs.filter((q) => q.difficulty === d).length).toBeGreaterThan(150);
  });

  it('has at least 5 Olympique Lyonnais questions', () => {
    const ol = qs.filter((q) => /olympique lyonnais|\bOL\b|Groupama Stadium/i.test(q.fr.q));
    expect(ol.length).toBeGreaterThanOrEqual(5);
  });
});
