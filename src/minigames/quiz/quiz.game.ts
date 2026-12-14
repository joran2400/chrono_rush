import bank from '../../config/quiz/questions.json';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { choiceButtons, markRight, markWrong, type ChoiceButton } from '../sdk/choices';
import { levelParams, logisticSuccess } from '../sdk/params';
import { NEON } from '../sdk/palette';
import type { StageNode, TextNode } from '../sdk/Stage';
import type { Lang } from '../sdk/types';

/**
 * QUIZ - quick multiple-choice / true-false questions from a JSON bank
 * (src/config/quiz/questions.json, FR + EN). Add questions there freely.
 */
interface Question {
  id: string;
  difficulty: number;
  category: string;
  fr: { q: string; answers: string[] };
  en: { q: string; answers: string[] };
}

const QUESTIONS = (bank as { questions: Question[] }).questions;

const LEVELS = [
  // Easy start: the first levels only draw difficulty-1 questions, with more time.
  { count: 1, perQuestion: 6, maxDifficulty: 1 },
  { count: 2, perQuestion: 5.2, maxDifficulty: 1 },
  { count: 2, perQuestion: 4.6, maxDifficulty: 2 },
  { count: 3, perQuestion: 4.2, maxDifficulty: 3 },
  { count: 3, perQuestion: 3.8, maxDifficulty: 3 },
];

export class QuizGame extends MiniGame {
  questions: Question[] = [];
  index = 0;
  /** Index of the correct button for the current question. */
  correct = 0;
  buttons: ChoiceButton[] = [];
  private nodes: StageNode[] = [];
  private counter!: TextNode;
  private lang: Lang = 'fr';

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.lang = this.ctx.lang;
    const count = Math.round(p.count);
    const maxD = Math.round(p.maxDifficulty);
    // Random pick among the whole band of allowed difficulties (maxD and the
    // level just below), so the large bank rarely repeats.
    let pool = QUESTIONS.filter((q) => q.difficulty <= maxD && q.difficulty >= maxD - 1);
    if (pool.length < count) pool = QUESTIONS.filter((q) => q.difficulty <= maxD);
    this.questions = this.rng.shuffle(pool).slice(0, count);
    this.timeLimit = count * p.perQuestion;
    this.counter = this.stage.text(this.stage.cx, 50, '', { size: 36, color: NEON.dim });
    this.show();
  }

  private show(): void {
    for (const n of this.nodes) n.destroy();
    for (const b of this.buttons) {
      b.bg.destroy();
      b.label.destroy();
    }
    const q = this.questions[this.index][this.lang];
    this.counter.setText(
      this.questions.length > 1 ? `${this.index + 1} / ${this.questions.length}` : '',
    );
    const y = this.stage.height * 0.22;
    const card = this.stage.rect(this.stage.cx, y, this.stage.width - 60, 230, {
      fill: NEON.panel,
      radius: 32,
      shadow: 8,
      stroke: NEON.yellow,
      strokeWidth: 3,
      strokeAlpha: 0.35,
    });
    const title = this.stage.text(this.stage.cx, y, q.q, {
      size: q.q.length > 34 ? 40 : 48,
      color: NEON.white,
      wrapWidth: this.stage.width - 120,
    });
    for (const n of [card, title]) {
      n.scale = 0.85;
      this.stage.tween(n, { scale: 1 }, 0.25, 'backOut');
    }
    this.nodes = [card, title];
    const order = this.rng.shuffle(q.answers.map((_, i) => i));
    this.correct = order.indexOf(0);
    this.buttons = choiceButtons(
      this.stage,
      order.map((i) => q.answers[i]),
      this.stage.height * 0.4,
      (i, btn) => this.answer(i, btn),
    );
  }

  private answer(i: number, btn: ChoiceButton): void {
    if (this.finished) return;
    if (i !== this.correct) {
      markWrong(this.stage, btn);
      markRight(this.stage, this.buttons[this.correct], false);
      this.lose();
      return;
    }
    this.ctx.sfx('pop');
    markRight(this.stage, btn);
    this.stage.burst(btn.bg.x, btn.bg.y, NEON.green, 10);
    this.index++;
    if (this.index >= this.questions.length) this.win(this.elapsed < this.timeLimit * 0.5);
    else this.show();
  }
}

export default defineMiniGame({
  id: 'quiz',
  name: { fr: 'Quiz', en: 'Quiz' },
  category: 'quiz',
  instruction: { fr: 'Bonne réponse, vite !', en: 'Right answer, fast!' },
  help: {
    fr: 'Lis la question et touche la bonne réponse avant la fin du temps.',
    en: 'Read the question and tap the right answer in time.',
  },
  create: () => new QuizGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.1, 6, 0.97),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return Math.round(p.count) * p.perQuestion * (0.55 - 0.25 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as QuizGame;
      for (let i = 0; i < 10 && !g.finished; i++) {
        stage.tap(g.buttons[g.correct].bg);
        step(0.05);
      }
    },
    fail(game, stage, step) {
      const g = game as QuizGame;
      stage.tap(g.buttons[(g.correct + 1) % g.buttons.length].bg);
      step(0.05);
    },
  },
});
