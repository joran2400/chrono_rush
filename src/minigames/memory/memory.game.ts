import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, mix, NEON } from '../sdk/palette';
import { drawShape, SHAPES, type ShapeKind } from '../sdk/shapes';
import type { RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * MEMORY - classic pairs game. Cards are shown face up for a short preview,
 * then flipped. Find all pairs before the time / move budget runs out.
 */
const LEVELS = [
  { pairs: 4, preview: 1.4, extraMoves: 4, time: 15 },
  { pairs: 5, preview: 1.2, extraMoves: 4, time: 17 },
  { pairs: 6, preview: 1.0, extraMoves: 3, time: 19 },
  { pairs: 8, preview: 0.85, extraMoves: 3, time: 23 },
  { pairs: 10, preview: 0.7, extraMoves: 3, time: 26 },
];

type Theme = 'shapes' | 'colors' | 'symbols';
/** Card colors: face down = glossy violet back, face up = light-ish panel. */
const BACK = mix(NEON.purple, NEON.panel, 0.35);
const FRONT = NEON.panelLight;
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
  /** Moves HUD: pill, card icon, big number and small label. */
  private movesPill!: RectNode;
  private movesIcon: RectNode[] = [];
  private movesText!: TextNode;
  private movesLabel!: TextNode;
  private low = false;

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

    this.buildMovesHud(width / 2, 74);

    const keys = this.rng.shuffle([...Array(pairs).keys(), ...Array(pairs).keys()]);
    const shapeOrder = this.rng.shuffle(SHAPES);
    const colorOrder = this.rng.shuffle(DISTINCT);
    const symbolOrder = this.rng.shuffle(SYMBOLS);

    keys.forEach((key, i) => {
      const x = x0 + (i % cols) * cell;
      const y = y0 + Math.floor(i / cols) * cell;
      const back = this.stage.rect(x, y, cw, ch, {
        fill: FRONT,
        radius: 20,
        shadow: 6,
        shine: true,
        stroke: NEON.white,
        strokeWidth: 3,
        strokeAlpha: 0.25,
      });
      back.setTag('card', { key, index: i });
      let face: StageNode;
      if (theme === 'colors') {
        face = this.stage.circle(x, y, cw * 0.3, {
          fill: colorOrder[key % colorOrder.length],
          shadow: 4,
          shine: true,
        });
      } else if (theme === 'symbols') {
        face = this.stage.text(x, y, symbolOrder[key], { size: cw * 0.5, color: NEON.yellow });
      } else {
        const kind: ShapeKind = shapeOrder[key % shapeOrder.length];
        // Beyond 8 pairs shapes repeat with a different color.
        const color = key < shapeOrder.length ? NEON.cyan : NEON.magenta;
        face = drawShape(this.stage, kind, x, y, cw * 0.6, { fill: color, shadow: 4 });
      }
      // Staggered pop-in (capped so it is over before the preview ends).
      const delay = Math.min(i * 0.02, 0.25);
      for (const n of [back, face]) {
        n.scale = 0.6;
        n.alpha = 0;
        this.stage.tween(n, { scale: 1, alpha: 1 }, 0.3, 'backOut', undefined, delay);
      }
      const card: Card = { back, face, key, up: true, matched: false };
      back.onTap(() => this.flip(card));
      this.cards.push(card);
    });
    this.refreshMoves();

    // Preview, then everything flips face down.
    this.stage.delay(p.preview, () => {
      for (const c of this.cards) this.turn(c, false);
      this.stage.delay(0.2, () => (this.locked = false));
    });
  }

  /** Big, always-visible counter of the moves left (two flipped cards = one move). */
  private buildMovesHud(x: number, y: number): void {
    const S = this.stage;
    this.movesPill = S.rect(x, y, 320, 100, {
      fill: NEON.panel,
      radius: 50,
      shadow: 6,
      shine: true,
      stroke: NEON.yellow,
      strokeWidth: 4,
      strokeAlpha: 0.6,
    });
    this.movesPill.setDepth(500);
    // Icon: two overlapping little cards.
    for (const [dx, rot, fill] of [
      [-10, -0.25, BACK],
      [10, 0.2, mix(NEON.yellow, NEON.white, 0.2)],
    ] as const) {
      const c = S.rect(x - 100 + dx, y, 40, 54, {
        fill,
        radius: 9,
        shadow: 3,
        stroke: NEON.white,
        strokeWidth: 3,
        strokeAlpha: 0.6,
      });
      c.rotation = rot;
      c.setDepth(501);
      this.movesIcon.push(c);
    }
    this.movesText = S.text(x - 4, y - 2, '', { size: 72, color: NEON.yellow });
    this.movesText.setDepth(502);
    this.movesLabel = S.text(x + 104, y + 6, this.ctx.lang === 'fr' ? 'coups' : 'moves', {
      size: 28,
      color: NEON.dim,
    });
    this.movesLabel.setDepth(502);
  }

  private refreshMoves(): void {
    this.movesText.setText(`${this.movesLeft}`);
    const pairsLeft = this.cards.filter((c) => !c.matched).length / 2;
    // Low: (almost) no spare move left.
    this.low = this.movesLeft <= 3 || this.movesLeft - pairsLeft <= 1;
    this.movesText.setColor(this.low ? NEON.white : NEON.yellow);
    this.movesLabel.setColor(this.low ? NEON.white : NEON.dim);
    this.movesPill.setStyle({
      fill: this.low ? NEON.red : NEON.panel,
      stroke: this.low ? NEON.white : NEON.yellow,
    });
  }

  /** Pop of the moves counter each time a move is spent. */
  private bumpMoves(): void {
    this.movesText.scale = 1.6;
    this.stage.tween(this.movesText, { scale: 1 }, 0.35, 'backOut');
    if (this.low) this.stage.shake(4);
  }

  protected override step(_dt: number): void {
    // Low on moves: the whole counter pulses.
    const k = this.low ? 1 + 0.07 * Math.sin(this.elapsed * 12) : 1;
    this.movesPill.scale = k;
    for (const n of this.movesIcon) n.scale = k;
  }

  private turn(card: Card, up: boolean): void {
    card.up = up;
    const sx = card.back.scaleX;
    this.stage.tween(card.back, { scaleX: 0 }, 0.08, 'linear', () => {
      card.back.setFill(up ? FRONT : BACK);
      card.face.visible = up;
      if (up) {
        card.face.scale = 0.7;
        this.stage.tween(card.face, { scale: 1 }, 0.2, 'backOut');
      }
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
    if (a.key === b.key) a.matched = b.matched = true;
    this.refreshMoves();
    this.bumpMoves();
    if (a.key === b.key) {
      a.matched = b.matched = true;
      this.ctx.sfx('pop');
      for (const c of [a, b]) {
        c.back.setStyle({ stroke: NEON.green, strokeWidth: 6, strokeAlpha: 1 });
        // After the flip animation (which owns scaleX and the fill) has ended.
        this.stage.delay(0.2, () => {
          c.back.setFill(mix(NEON.green, NEON.panel, 0.7));
          c.back.scale = 1.1;
          this.stage.tween(c.back, { scale: 1 }, 0.3, 'backOut');
        });
        this.stage.burst(c.back.x, c.back.y, NEON.green, 8);
      }
      if (this.cards.every((c) => c.matched)) {
        this.win(this.mistakes === 0);
        return;
      }
    } else {
      this.mistakes++;
      this.locked = true;
      this.stage.shake(5);
      for (const c of [a, b]) c.back.setStyle({ stroke: NEON.red, strokeWidth: 6, strokeAlpha: 1 });
      this.stage.delay(0.45, () => {
        for (const c of [a, b])
          c.back.setStyle({ stroke: NEON.white, strokeWidth: 3, strokeAlpha: 0.25 });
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
  help: {
    fr: 'Mémorise les cartes, puis retourne-les deux par deux pour trouver les paires.',
    en: 'Memorize the cards, then flip them two at a time to find pairs.',
  },
  create: () => new MemoryGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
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
