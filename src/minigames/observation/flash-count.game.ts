import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { choiceButtons, markRight, markWrong, type ChoiceButton } from '../sdk/choices';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import { drawShape, type ShapeKind } from '../sdk/shapes';
import type { StageNode, TextNode } from '../sdk/Stage';
import type { Lang } from '../sdk/types';

/**
 * COMPTE ÉCLAIR / FLASH COUNT - shapes flash on screen for a split second,
 * then vanish: tap how many there were. Higher levels: more shapes, a shorter
 * flash, 4 answers instead of 3 and "count only the stars / the red ones"
 * among distractor shapes.
 *
 * `filter` = probability that the round asks to count only one kind.
 */
const LEVELS = [
  { min: 3, max: 5, flash: 1.2, filter: 0, choices: 3, size: 110, answer: 3.6 },
  { min: 4, max: 7, flash: 1.05, filter: 0.15, choices: 3, size: 100, answer: 3.4 },
  { min: 5, max: 9, flash: 0.9, filter: 0.4, choices: 3.6, size: 92, answer: 3.2 },
  { min: 7, max: 11, flash: 0.75, filter: 0.65, choices: 4, size: 84, answer: 3.0 },
  { min: 9, max: 14, flash: 0.6, filter: 0.85, choices: 4, size: 76, answer: 2.8 },
];

/** "Get ready" pause before the flash. */
const CUE = 0.55;

type Filter =
  | { kind: 'all' }
  | { kind: 'shape'; shape: ShapeKind; label: Record<Lang, string> }
  | { kind: 'color'; color: number; label: Record<Lang, string> };

const SHAPE_TARGETS: Array<{ shape: ShapeKind; label: Record<Lang, string> }> = [
  { shape: 'star', label: { fr: 'les étoiles', en: 'the stars' } },
  { shape: 'circle', label: { fr: 'les ronds', en: 'the circles' } },
  { shape: 'triangle', label: { fr: 'les triangles', en: 'the triangles' } },
  { shape: 'square', label: { fr: 'les carrés', en: 'the squares' } },
];
const ALL_SHAPES: ShapeKind[] = ['star', 'circle', 'triangle', 'square', 'diamond', 'hexagon'];

const COLOR_TARGETS: Array<{ color: number; label: Record<Lang, string> }> = [
  { color: NEON.red, label: { fr: 'les rouges', en: 'the red ones' } },
  { color: NEON.yellow, label: { fr: 'les jaunes', en: 'the yellow ones' } },
  { color: NEON.blue, label: { fr: 'les bleus', en: 'the blue ones' } },
  { color: NEON.green, label: { fr: 'les verts', en: 'the green ones' } },
];
/** Clearly distinct colors (no near-duplicates such as red / magenta / orange). */
const ALL_COLORS = [NEON.red, NEON.yellow, NEON.blue, NEON.green, NEON.purple];

const TEXT: Record<Lang, { look: string; count: string; howMany: string }> = {
  fr: { look: 'Regarde bien !', count: 'Compte {x} !', howMany: 'Combien ?' },
  en: { look: 'Watch closely!', count: 'Count {x}!', howMany: 'How many?' },
};

interface Item {
  node: StageNode;
  target: boolean;
}

export class FlashCountGame extends MiniGame {
  /** The right answer. */
  answer = 0;
  choices: number[] = [];
  buttons: ChoiceButton[] = [];
  items: Item[] = [];
  filter: Filter = { kind: 'all' };
  private flash = 1;
  private answerTime = 3;
  private choiceCount = 3;
  private askedAt = 0;
  private header!: TextNode;
  private cueRing!: StageNode;
  private mark!: TextNode;

  get correctIndex(): number {
    return this.choices.indexOf(this.answer);
  }

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.flash = Math.max(0.4, p.flash);
    this.answerTime = p.answer;
    this.choiceCount = Math.max(3, Math.min(4, Math.round(p.choices)));
    this.timeLimit = CUE + this.flash + this.answerTime;
    const lo = Math.max(2, Math.round(p.min));
    const hi = Math.max(lo, Math.round(p.max));
    const total = this.rng.int(lo, hi);

    // Pick the rule of the round.
    if (this.rng.chance(p.filter)) {
      if (this.rng.chance(0.5)) {
        const t = this.rng.pick(SHAPE_TARGETS);
        this.filter = { kind: 'shape', shape: t.shape, label: t.label };
      } else {
        const t = this.rng.pick(COLOR_TARGETS);
        this.filter = { kind: 'color', color: t.color, label: t.label };
      }
    }
    // With a filter, 35-65 % of the shapes are targets (at least 2, and at
    // least 2 distractors).
    this.answer =
      this.filter.kind === 'all'
        ? total
        : Math.max(
            2,
            Math.min(total - 2, this.rng.int(Math.ceil(total * 0.35), Math.floor(total * 0.65))),
          );
    const lang = this.ctx.lang;
    const label =
      this.filter.kind === 'all'
        ? TEXT[lang].look
        : TEXT[lang].count.replace('{x}', this.filter.label[lang]);

    // Board where the shapes flash.
    const { width, height } = this.stage;
    const top = 150;
    const bottom = height * 0.56;
    const boardH = bottom - top;
    const cy = top + boardH / 2;
    this.stage.rect(this.stage.cx, cy, width - 40, boardH + 30, {
      fill: NEON.panel,
      radius: 32,
      shadow: 8,
      stroke: NEON.cyan,
      strokeWidth: 3,
      strokeAlpha: 0.25,
    });
    this.header = this.stage.text(this.stage.cx, 80, label, {
      size: label.length > 22 ? 40 : 48,
      color: this.filter.kind === 'color' ? this.filter.color : NEON.yellow,
    });
    this.header.scale = 0.7;
    this.stage.tween(this.header, { scale: 1 }, 0.25, 'backOut');
    // Pulsing ring in the middle of the board during the cue ("get ready").
    this.cueRing = this.stage.circle(this.stage.cx, cy, 46, {
      fill: NEON.cyan,
      fillAlpha: 0.15,
      stroke: NEON.cyan,
      strokeWidth: 6,
    });
    this.cueRing.scale = 0.4;
    this.stage.tween(this.cueRing, { scale: 1.2 }, CUE * 0.8, 'backOut');
    this.mark = this.stage.text(this.stage.cx, cy, '?', { size: 140, color: NEON.dim });
    this.mark.visible = false;

    this.placeShapes(total, top + 20, bottom - 20, p.size);
    this.stage.delay(CUE, () => this.showShapes());
    this.stage.delay(CUE + this.flash, () => this.hideShapes());
  }

  /** Scatters `total` non-overlapping shapes (rejection sampling, seeded). */
  private placeShapes(total: number, top: number, bottom: number, baseSize: number): void {
    const margin = 40;
    let size = baseSize;
    let spots: Array<[number, number]> = [];
    for (let attempt = 0; attempt < 12; attempt++) {
      spots = [];
      const r = size / 2;
      const minDist = size * 1.2;
      for (let tries = 0; tries < 600 && spots.length < total; tries++) {
        const x = this.rng.range(margin + r, this.stage.width - margin - r);
        const y = this.rng.range(top + r, bottom - r);
        if (spots.every(([sx, sy]) => (sx - x) ** 2 + (sy - y) ** 2 >= minDist * minDist)) {
          spots.push([x, y]);
        }
      }
      if (spots.length >= total) break;
      size *= 0.9; // too crowded: shrink and retry
    }

    // Decide which spots are targets, then the look of every shape.
    const targetFlags = this.rng.shuffle(
      Array.from({ length: spots.length }, (_, i) => i < this.answer),
    );
    const f = this.filter;
    spots.forEach(([x, y], i) => {
      const target = f.kind === 'all' || targetFlags[i];
      let shape: ShapeKind;
      let color: number;
      if (f.kind === 'shape') {
        shape = target ? f.shape : this.rng.pick(ALL_SHAPES.filter((s) => s !== f.shape));
        color = this.rng.pick(ALL_COLORS);
      } else if (f.kind === 'color') {
        shape = this.rng.pick(ALL_SHAPES);
        color = target ? f.color : this.rng.pick(ALL_COLORS.filter((c) => c !== f.color));
      } else {
        shape = this.rng.pick(ALL_SHAPES);
        color = this.rng.pick(ALL_COLORS);
      }
      const node = drawShape(this.stage, shape, x, y, size, {
        fill: color,
        stroke: mix(color, NEON.white, 0.4),
        strokeWidth: 3,
        shadow: 5,
        shine: true,
      });
      node.rotation = shape === 'star' || shape === 'triangle' ? this.rng.range(-0.3, 0.3) : 0;
      node.visible = false;
      node.setTag(target ? 'target' : 'decoy');
      this.items.push({ node, target });
    });
    // Source of truth: what is actually on screen.
    this.answer = this.items.filter((it) => it.target).length;
  }

  private showShapes(): void {
    if (this.finished) return;
    this.cueRing.visible = false;
    this.ctx.sfx('whoosh');
    this.items.forEach(({ node }, i) => {
      node.visible = true;
      node.alpha = 1;
      node.scale = 0.3;
      this.stage.tween(node, { scale: 1 }, 0.12, 'backOut', undefined, (i % 4) * 0.012);
    });
  }

  private hideShapes(): void {
    if (this.finished) return;
    for (const { node } of this.items) {
      this.stage.tween(node, { scale: 0.2, alpha: 0 }, 0.12, 'quadIn', () => {
        node.visible = false;
      });
    }
    this.ask();
  }

  /** Shapes are gone: show the question and close answers. */
  private ask(): void {
    this.ctx.sfx('tick');
    this.header.setText(TEXT[this.ctx.lang].howMany);
    this.header.setColor(NEON.white);
    this.header.scale = 0.7;
    this.stage.tween(this.header, { scale: 1 }, 0.25, 'backOut');
    this.mark.visible = true;
    this.mark.scale = 0.5;
    this.stage.tween(this.mark, { scale: 1.6 }, 0.3, 'backOut');

    // Close distractors: +-1 first, then +-2 / +-3 (never below 1).
    const near = this.rng
      .shuffle([-1, 1])
      .concat(this.rng.shuffle([-2, 2]), this.rng.shuffle([-3, 3]))
      .map((d) => this.answer + d)
      .filter((v) => v >= 1);
    const set = [this.answer, ...near.slice(0, this.choiceCount - 1)];
    this.choices = set.sort((a, b) => a - b);
    this.askedAt = this.elapsed;
    this.buttons = choiceButtons(
      this.stage,
      this.choices.map(String),
      this.stage.height * 0.6,
      (i, btn) => this.pick(i, btn),
    );
  }

  private pick(i: number, btn: ChoiceButton): void {
    if (this.finished) return;
    const right = this.correctIndex;
    if (i !== right) {
      markWrong(this.stage, btn);
      markRight(this.stage, this.buttons[right], false);
      this.reveal();
      this.lose();
      return;
    }
    markRight(this.stage, btn);
    this.ctx.sfx('pop');
    this.stage.burst(btn.bg.x, btn.bg.y, NEON.green, 12);
    this.reveal();
    // Perfect: answered in less than 40 % of the answer window.
    this.win(this.elapsed - this.askedAt < this.answerTime * 0.4);
  }

  /** Shows the shapes again (counted ones bright, decoys faded). */
  private reveal(): void {
    this.mark.visible = false;
    for (const { node, target } of this.items) {
      node.visible = true;
      this.stage.tween(node, { scale: 1, alpha: target ? 1 : 0.25 }, 0.2, 'backOut');
    }
  }
}

export default defineMiniGame({
  id: 'flash-count',
  name: { fr: 'Compte éclair', en: 'Flash count' },
  category: 'observation',
  instruction: { fr: 'Combien y en avait-il ?', en: 'How many were there?' },
  help: {
    fr: 'Des formes apparaissent un instant : compte-les, puis touche le bon nombre.',
    en: 'Shapes flash for an instant: count them, then tap the right number.',
  },
  create: () => new FlashCountGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return CUE + p.flash + 0.2 + p.answer * (0.55 - 0.3 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as FlashCountGame;
      for (let i = 0; i < 600 && g.buttons.length === 0 && !g.finished; i++) step(1 / 60);
      stage.tap(g.buttons[g.correctIndex].bg);
      step(0.05);
    },
    fail(game, stage, step) {
      const g = game as FlashCountGame;
      for (let i = 0; i < 600 && g.buttons.length === 0 && !g.finished; i++) step(1 / 60);
      stage.tap(g.buttons[(g.correctIndex + 1) % g.buttons.length].bg);
      step(0.05);
    },
  },
});
