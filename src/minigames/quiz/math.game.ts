import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { choiceButtons, markRight, markWrong, type ChoiceButton } from '../sdk/choices';
import { levelParams, logisticSuccess } from '../sdk/params';
import { NEON } from '../sdk/palette';
import type { StageNode, TextNode } from '../sdk/Stage';

/**
 * CALCUL MENTAL / MENTAL MATH - solve the operation, pick the answer.
 * ops: 0 = additions, 1 = +/-, 2 = +/-/x, 3 = two-step operations.
 */
const LEVELS = [
  { count: 3, perProblem: 3.8, ops: 1, range: 20 },
  { count: 3, perProblem: 3.5, ops: 2, range: 30 },
  { count: 4, perProblem: 3.3, ops: 2.5, range: 50 },
  { count: 4, perProblem: 3.1, ops: 3, range: 80 },
  { count: 5, perProblem: 2.9, ops: 3, range: 120 },
];

export interface Problem {
  text: string;
  answer: number;
  choices: number[];
}

export class MathGame extends MiniGame {
  problems: Problem[] = [];
  index = 0;
  buttons: ChoiceButton[] = [];
  private nodes: StageNode[] = [];
  private counter!: TextNode;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const count = Math.round(p.count);
    this.timeLimit = count * p.perProblem;
    for (let i = 0; i < count; i++) this.problems.push(this.generate(p.ops, Math.round(p.range)));
    this.counter = this.stage.text(this.stage.cx, 50, '', { size: 36, color: NEON.dim });
    this.show();
  }

  /** Builds a problem with 4 plausible, distinct answers. */
  generate(opsLevel: number, range: number): Problem {
    const r = this.rng;
    const level = Math.floor(opsLevel + r.next() * (opsLevel % 1 || 0.0001));
    let text: string;
    let answer: number;
    const a = r.int(2, range);
    const b = r.int(2, range);
    if (level <= 0) {
      text = `${a} + ${b}`;
      answer = a + b;
    } else if (level === 1) {
      if (r.chance(0.5)) {
        text = `${a} + ${b}`;
        answer = a + b;
      } else {
        const [x, y] = a >= b ? [a, b] : [b, a];
        text = `${x} − ${y}`;
        answer = x - y;
      }
    } else if (level === 2) {
      const op = r.int(0, 2);
      if (op === 2) {
        const x = r.int(2, 12);
        const y = r.int(2, Math.min(12, Math.max(3, Math.round(range / 5))));
        text = `${x} × ${y}`;
        answer = x * y;
      } else if (op === 1) {
        const [x, y] = a >= b ? [a, b] : [b, a];
        text = `${x} − ${y}`;
        answer = x - y;
      } else {
        text = `${a} + ${b}`;
        answer = a + b;
      }
    } else {
      const x = r.int(2, 9);
      const y = r.int(2, 9);
      const z = r.int(2, range);
      if (r.chance(0.5)) {
        text = `${x} × ${y} + ${z}`;
        answer = x * y + z;
      } else {
        text = `${z} + ${x} × ${y}`;
        answer = z + x * y;
      }
    }
    const set = new Set<number>([answer]);
    const deltas = [1, -1, 2, -2, 10, -10, 3, 5];
    while (set.size < 4) {
      const cand = answer + r.pick(deltas) * (r.chance(0.3) ? 2 : 1);
      if (cand >= 0) set.add(cand);
    }
    return { text, answer, choices: r.shuffle([...set]) };
  }

  private show(): void {
    for (const n of this.nodes) n.destroy();
    for (const b of this.buttons) {
      b.bg.destroy();
      b.label.destroy();
    }
    const pb = this.problems[this.index];
    this.counter.setText(`${this.index + 1} / ${this.problems.length}`);
    const y = this.stage.height * 0.24;
    const card = this.stage.rect(this.stage.cx, y, this.stage.width - 80, 190, {
      fill: NEON.panel,
      radius: 32,
      shadow: 8,
      stroke: NEON.yellow,
      strokeWidth: 3,
      strokeAlpha: 0.35,
    });
    const title = this.stage.text(this.stage.cx, y, `${pb.text} = ?`, {
      size: pb.text.length > 12 ? 72 : 84,
      color: NEON.yellow,
    });
    for (const n of [card, title]) {
      n.scale = 0.8;
      this.stage.tween(n, { scale: 1 }, 0.25, 'backOut');
    }
    this.nodes = [card, title];
    this.buttons = choiceButtons(
      this.stage,
      pb.choices.map(String),
      this.stage.height * 0.42,
      (i, btn) => this.answer(i, btn),
    );
  }

  get correctIndex(): number {
    const pb = this.problems[Math.min(this.index, this.problems.length - 1)];
    return pb.choices.indexOf(pb.answer);
  }

  private answer(i: number, btn: ChoiceButton): void {
    if (this.finished) return;
    if (i !== this.correctIndex) {
      markWrong(this.stage, btn);
      markRight(this.stage, this.buttons[this.correctIndex], false);
      this.lose();
      return;
    }
    this.ctx.sfx('pop');
    this.stage.burst(btn.bg.x, btn.bg.y, NEON.green, 10);
    this.index++;
    if (this.index >= this.problems.length) this.win(this.elapsed < this.timeLimit * 0.5);
    else this.show();
  }
}

export default defineMiniGame({
  id: 'math',
  name: { fr: 'Calcul mental', en: 'Mental Math' },
  category: 'quiz',
  instruction: { fr: 'Calcule vite !', en: 'Quick maths!' },
  help: {
    fr: 'Calcule de tête et touche le bon résultat avant la fin du temps.',
    en: 'Work it out in your head and tap the right result.',
  },
  create: () => new MathGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return Math.round(p.count) * p.perProblem * (0.6 - 0.3 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as MathGame;
      for (let i = 0; i < 10 && !g.finished; i++) {
        stage.tap(g.buttons[g.correctIndex].bg);
        step(0.05);
      }
    },
    fail(game, stage, step) {
      const g = game as MathGame;
      stage.tap(g.buttons[(g.correctIndex + 1) % 4].bg);
      step(0.05);
    },
  },
});
