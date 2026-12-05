import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { hsl, mix, NEON } from '../sdk/palette';
import { drawShape, type ShapeKind } from '../sdk/shapes';
import type { StageNode, TextNode } from '../sdk/Stage';
import type { Lang } from '../sdk/types';

/**
 * TROUVER L'INTRUS / ODD ONE OUT - a grid of near-identical items, tap the
 * single different one. Variants: color, shape, orientation, size, word
 * category. Several successive intruders at higher difficulty.
 */
const LEVELS = [
  { grid: 4, subtlety: 0.35, perFind: 4.5, finds: 1 },
  { grid: 5, subtlety: 0.55, perFind: 4.2, finds: 2 },
  { grid: 6, subtlety: 0.72, perFind: 3.9, finds: 2 },
  { grid: 7, subtlety: 0.86, perFind: 3.6, finds: 3 },
  { grid: 7, subtlety: 1.0, perFind: 3.3, finds: 3 },
];

type Variant = 'color' | 'shape' | 'rotation' | 'size' | 'word';

/** Near-identical shape pairs, from obvious to subtle. */
const SHAPE_PAIRS: Array<[ShapeKind, ShapeKind]> = [
  ['circle', 'triangle'],
  ['square', 'star'],
  ['diamond', 'square'],
  ['pentagon', 'hexagon'],
  ['hexagon', 'circle'],
];

const WORDS: Record<Lang, Record<string, string[]>> = {
  fr: {
    animal: ['CHAT', 'CHIEN', 'LION', 'LOUP', 'OURS', 'VACHE', 'TIGRE', 'ZÈBRE', 'CERF', 'RAT'],
    fruit: ['POMME', 'POIRE', 'KIWI', 'MANGUE', 'FRAISE', 'CERISE', 'PRUNE', 'CITRON'],
    couleur: ['ROUGE', 'BLEU', 'VERT', 'JAUNE', 'ROSE', 'NOIR', 'BLANC', 'VIOLET'],
    pays: ['FRANCE', 'ITALIE', 'JAPON', 'CHILI', 'PÉROU', 'INDE', 'MAROC', 'CUBA'],
  },
  en: {
    animal: ['CAT', 'DOG', 'LION', 'WOLF', 'BEAR', 'COW', 'TIGER', 'ZEBRA', 'DEER', 'RAT'],
    fruit: ['APPLE', 'PEAR', 'KIWI', 'MANGO', 'LEMON', 'CHERRY', 'PLUM', 'GRAPE'],
    color: ['RED', 'BLUE', 'GREEN', 'YELLOW', 'PINK', 'BLACK', 'WHITE', 'PURPLE'],
    country: ['FRANCE', 'ITALY', 'JAPAN', 'CHILE', 'PERU', 'INDIA', 'CUBA', 'SPAIN'],
  },
};

export class OddOneOutGame extends MiniGame {
  found = 0;
  finds = 1;
  private grid = 3;
  private subtlety = 0;
  private items: StageNode[] = [];
  private oddNode?: StageNode;
  private counter!: TextNode;
  private wrongTaps = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.grid = Math.round(p.grid);
    this.subtlety = p.subtlety;
    this.finds = Math.round(p.finds);
    this.timeLimit = p.perFind * this.finds;
    this.counter = this.stage.text(this.stage.cx, 70, '', { size: 40, color: NEON.dim });
    this.nextBoard();
  }

  private nextBoard(): void {
    for (const n of this.items) n.destroy();
    this.items = [];
    this.counter.setText(this.finds > 1 ? `${this.found + 1} / ${this.finds}` : '');

    const variants: Variant[] = ['color', 'shape', 'rotation', 'size'];
    if (this.grid <= 4) variants.push('word');
    const variant = this.rng.pick(variants);
    const n = variant === 'word' ? Math.min(this.grid, 3) : this.grid;
    const odd = this.rng.int(0, n * n - 1);

    const { width, height } = this.stage;
    const top = 130;
    const size = Math.min((width - 60) / n, (height - top - 30) / n);
    const x0 = width / 2 - (n * size) / 2 + size / 2;
    const y0 = top + (height - top - n * size) / 2 + size / 2;
    const s = this.subtlety;
    // One soft rounded board behind the grid.
    const board = this.stage.rect(
      width / 2,
      y0 - size / 2 + (n * size) / 2,
      n * size + 24,
      n * size + 24,
      {
        fill: NEON.panel,
        radius: 28,
        shadow: 8,
      },
    );
    this.items.push(board);

    const hue = this.rng.int(0, 359);
    const baseShape = this.rng.pick<ShapeKind>(['circle', 'square', 'hexagon', 'diamond']);
    const pair = SHAPE_PAIRS[Math.min(SHAPE_PAIRS.length - 1, Math.floor(s * SHAPE_PAIRS.length))];
    const words = WORDS[this.ctx.lang];
    const cats = this.rng.shuffle(Object.keys(words));
    const mainWords = this.rng.shuffle(words[cats[0]]);
    const oddWord = this.rng.pick(words[cats[1]]);

    for (let i = 0; i < n * n; i++) {
      const isOdd = i === odd;
      const x = x0 + (i % n) * size;
      const y = y0 + Math.floor(i / n) * size;
      const d = size * 0.78;
      // Diagonal pop-in wave (kept short: it is visual only).
      const wave = ((i % n) + Math.floor(i / n)) * 0.015;
      let node: StageNode;
      switch (variant) {
        case 'color': {
          // Lightness gap shrinks with subtlety: 0.22 -> 0.06.
          const gap = 0.22 - 0.16 * s;
          node = drawShape(this.stage, baseShape, x, y, d, {
            fill: hsl(hue, 0.85, isOdd ? 0.55 + gap : 0.55),
            shadow: 4,
            shine: true,
          });
          break;
        }
        case 'shape':
          node = drawShape(this.stage, isOdd ? pair[1] : pair[0], x, y, d, {
            fill: hsl(hue, 0.85, 0.6),
            shadow: 4,
            shine: true,
          });
          break;
        case 'rotation': {
          node = this.stage.poly(
            x,
            y,
            [0, -d * 0.45, d * 0.32, d * 0.4, 0, d * 0.2, -d * 0.32, d * 0.4],
            { fill: hsl(hue, 0.85, 0.6), shadow: 4 },
          );
          // Angle gap shrinks: 180° -> 25°.
          if (isOdd) node.rotation = ((180 - 155 * s) * Math.PI) / 180;
          break;
        }
        case 'size': {
          const shrink = 0.45 - 0.33 * s;
          node = drawShape(this.stage, baseShape, x, y, isOdd ? d * (1 - shrink) : d, {
            fill: hsl(hue, 0.85, 0.6),
            shadow: 4,
            shine: true,
          });
          break;
        }
        case 'word': {
          const bg = this.stage.rect(x, y, size * 0.94, size * 0.6, {
            fill: NEON.panelLight,
            radius: 20,
            shadow: 5,
            shine: true,
          });
          bg.scale = 0.6;
          this.stage.tween(bg, { scale: 1 }, 0.2, 'backOut', undefined, wave);
          if (isOdd) this.oddNode = bg;
          bg.hitPadding = 0;
          this.items.push(bg);
          const label = isOdd ? oddWord : mainWords[i % mainWords.length];
          node = this.stage.text(x, y, label, {
            size: Math.min(40, size * 0.2),
            color: NEON.white,
          });
          bg.setTag(isOdd ? 'odd' : 'item');
          bg.onTap(() => this.pick(isOdd, bg));
          break;
        }
      }
      if (variant !== 'word') {
        node.setTag(isOdd ? 'odd' : 'item');
        node.hitPadding = size * 0.1;
        node.onTap(() => this.pick(isOdd, node));
      }
      if (isOdd && variant !== 'word') this.oddNode = node;
      node.scale = 0.2;
      this.stage.tween(node, { scale: 1 }, 0.2, 'backOut', undefined, wave);
      this.items.push(node);
    }
  }

  private pick(isOdd: boolean, node: StageNode): void {
    if (this.finished) return;
    if (!isOdd) {
      this.wrongTaps++;
      node.setStyle({ stroke: NEON.red, strokeWidth: 6, strokeAlpha: 1 });
      if (node.kind !== 'text') node.setFill(mix(NEON.red, NEON.panel, 0.3));
      this.lose();
      // Reveal where the intruder was.
      const odd = this.oddNode;
      if (odd) {
        odd.setStyle({ stroke: NEON.green, strokeWidth: 6, strokeAlpha: 1 });
        this.stage.tween(odd, { scale: 1.25 }, 0.3, 'backOut');
      }
      return;
    }
    this.ctx.sfx('pop');
    this.stage.burst(node.x, node.y, NEON.green, 12);
    this.found++;
    if (this.found >= this.finds) {
      // Perfect: found everything in less than half of the allowed time.
      this.win(this.elapsed < this.timeLimit / 2);
    } else {
      this.nextBoard();
    }
  }
}

export default defineMiniGame({
  id: 'odd-one-out',
  name: { fr: "Trouve l'intrus", en: 'Odd One Out' },
  category: 'observation',
  instruction: { fr: "Touche l'intrus !", en: 'Tap the odd one!' },
  help: {
    fr: 'Un élément est différent des autres : trouve-le et touche-le vite.',
    en: 'One item differs from the others: find it and tap it fast.',
  },
  create: () => new OddOneOutGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return Math.round(p.finds) * (1.0 + p.grid * 0.35 * (1.3 - skill));
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as OddOneOutGame;
      for (let i = 0; i < 10 && !g.finished; i++) {
        stage.tap(stage.find('odd')[0]);
        step(0.05);
      }
    },
    fail(_game, stage, step) {
      stage.tap(stage.find('item')[0]);
      step(0.05);
    },
  },
});
