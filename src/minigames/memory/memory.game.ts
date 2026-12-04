import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, NEON } from '../sdk/palette';
import { drawShape, SHAPES, type ShapeKind } from '../sdk/shapes';
import type { RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * MEMORY - classic pairs game. Cards are shown face up for a short preview,
 * then flipped. Find all pairs before the time / move budget runs out.
 */
const LEVELS = [
  { pairs: 3, preview: 2.0, extraMoves: 6, time: 18 },
  { pairs: 4, preview: 1.7, extraMoves: 5, time: 20 },
  { pairs: 6, preview: 1.5, extraMoves: 5, time: 24 },
  { pairs: 8, preview: 1.2, extraMoves: 4, time: 28 },
  { pairs: 10, preview: 0.9, extraMoves: 4, time: 30 },
];

type Theme = 'shapes' | 'colors' | 'symbols';
const SYMBOLS = ['A', 'K', '7', 'Z', '3', 'M', 'X', 'Q', '8', 'R', 'W', '5'];

interface Card {
  back: RectNode;
  face: StageNode;
  key: number;
  up: boolean;
  matched: boolean;
}

export class MemoryGame extends MiniGame {
  cards: Card[] = [];
  movesLeft = 0;
  mistakes = 0;
  locked = true;
  private open: Card[] = [];
  private movesText!: TextNode;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const pairs = Math.round(p.pairs);
    this.timeLimit = p.time + p.preview;
    this.movesLeft = pairs + Math.round(p.extraMoves);

    // Theme: colors only work up to 8 distinct hues, symbols are the hardest to memorize.
    const themes: Theme[] = pairs <= 8 ? ['shapes', 'colors', 'symbols'] : ['shapes', 'symbols'];
    const theme = this.rng.pick(themes);

    const cols = pairs <= 3 ? 3 : 4;
    const rows = Math.ceil((pairs * 2) / cols);
    const { width, height } = this.stage;
    const top = 150;
    const cell = Math.min((width - 80) / cols, (height - top - 40) / rows, 190);
    const cw = cell * 0.86;
    const ch = cell * 0.86;
    const x0 = width / 2 - (cols * cell) / 2 + cell / 2;
    const y0 = top + (height - top - rows * cell) / 2 + cell / 2;

    this.movesText = this.stage.text(width / 2, 70, '', { size: 40, color: NEON.dim });
    this.refreshMoves();

    const keys = this.rng.shuffle([...Array(pairs).keys(), ...Array(pairs).keys()]);
    const shapeOrder = this.rng.shuffle(SHAPES);
    const colorOrder = this.rng.shuffle(DISTINCT);
    const symbolOrder = this.rng.shuffle(SYMBOLS);

    keys.forEach((key, i) => {
      const x = x0 + (i % cols) * cell;
      const y = y0 + Math.floor(i / cols) * cell;
      const back = this.stage.rect(x, y, cw, ch, {
        fill: NEON.panelLight,
        radius: 18,
        stroke: NEON.purple,
        strokeWidth: 4,
      });
      back.setTag('card', { key, index: i });
      let face: StageNode;
      if (theme === 'colors') {
        face = this.stage.circle(x, y, cw * 0.3, { fill: colorOrder[key % colorOrder.length] });
      } else if (theme === 'symbols') {
        face = this.stage.text(x, y, symbolOrder[key], { size: cw * 0.5, color: NEON.yellow });
      } else {
        const kind: ShapeKind = shapeOrder[key % shapeOrder.length];
        // Beyond 8 pairs shapes repeat with a different color.
        const color = key < shapeOrder.length ? NEON.cyan : NEON.magenta;
        face = drawShape(this.stage, kind, x, y, cw * 0.6, { fill: color });
      }
      const card: Card = { back, face, key, up: true, matched: false };
      back.onTap(() => this.flip(card));
      this.cards.push(card);
    });

    // Preview, then everything flips face down.
    this.stage.delay(p.preview, () => {
      for (const c of this.cards) this.turn(c, false);
      this.stage.delay(0.2, () => (this.locked = false));
    });
  }

  private refreshMoves(): void {
    const label = this.ctx.lang === 'fr' ? 'Coups' : 'Moves';
    this.movesText.setText(`${label} : ${this.movesLeft}`);
  }

  private turn(card: Card, up: boolean): void {
    card.up = up;
    const sx = card.back.scaleX;
    this.stage.tween(card.back, { scaleX: 0 }, 0.08, 'linear', () => {
      card.back.setFill(up ? NEON.panel : NEON.panelLight);
      card.face.visible = up;
      this.stage.tween(card.back, { scaleX: sx || 1 }, 0.08, 'linear');
    });
    if (!up) card.face.visible = false;
  }

  private flip(card: Card): void {
    if (this.locked || card.up || card.matched || this.finished) return;
    this.ctx.sfx('tap');
    this.turn(card, true);
    this.open.push(card);
    if (this.open.length < 2) return;

    const [a, b] = this.open;
    this.open = [];
    this.movesLeft--;
    this.refreshMoves();
    if (a.key === b.key) {
      a.matched = b.matched = true;
      this.ctx.sfx('pop');
      for (const c of [a, b]) {
        c.back.setStyle({ stroke: NEON.green });
        this.stage.burst(c.back.x, c.back.y, NEON.green, 8);
      }
      if (this.cards.every((c) => c.matched)) {
        this.win(this.mistakes === 0);
        return;
      }
    } else {
      this.mistakes++;
      this.locked = true;
      this.stage.delay(0.45, () => {
        this.turn(a, false);
        this.turn(b, false);
        this.locked = false;
      });
    }
    if (this.movesLeft <= 0 && !this.cards.every((c) => c.matched)) {
      this.locked = true;
      this.stage.delay(0.3, () => this.lose());
    }
  }
}

function waitUnlocked(g: MemoryGame, step: (dt: number) => void): void {
  for (let i = 0; i < 600 && g.locked && !g.finished; i++) step(1 / 60);
}

export default defineMiniGame({
  id: 'memory',
  name: { fr: 'Memory', en: 'Memory' },
  category: 'memory',
  instruction: { fr: 'Trouve toutes les paires !', en: 'Find all the pairs!' },
  create: () => new MemoryGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.05),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return p.preview + durationFromLimit(skill, p.time, 0.4, 0.85);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as MemoryGame;
      waitUnlocked(g, step);
      const byKey = new Map<number, StageNode[]>();
      for (const n of stage.find('card')) {
        const k = n.data.key as number;
        byKey.set(k, [...(byKey.get(k) ?? []), n]);
      }
      for (const [a, b] of byKey.values()) {
        stage.tap(a);
        stage.tap(b);
        step(0.2);
        waitUnlocked(g, step);
      }
    },
    fail(game, stage, step) {
      const g = game as MemoryGame;
      for (let guard = 0; guard < 100 && !g.finished; guard++) {
        waitUnlocked(g, step);
        const cards = g.cards.filter((c) => !c.matched);
        const a = cards[0];
        const b = cards.find((c) => c.key !== a.key)!;
        stage.tap(a.back);
        stage.tap(b.back);
        step(0.6);
      }
    },
  },
});
