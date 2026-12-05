import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, RectNode, TextNode } from '../sdk/Stage';
import type { Localized } from '../sdk/types';

/**
 * MÉLANGE / COLOR MIX - reproduce the target color by adding drops of paint
 * (red, yellow, blue, white) into the bowl, then validate. An exact match wins
 * immediately. Targets are built from integer drop recipes: always reachable.
 */
const LEVELS = [
  { pigments: 2, minDrops: 2, maxDrops: 3, white: 0, tol: 0.09, time: 7, hint: 1 },
  { pigments: 2, minDrops: 3, maxDrops: 4, white: 0.35, tol: 0.075, time: 7, hint: 1 },
  { pigments: 3, minDrops: 3, maxDrops: 5, white: 0.4, tol: 0.06, time: 7.5, hint: 1 },
  { pigments: 3, minDrops: 4, maxDrops: 6, white: 0.45, tol: 0.045, time: 8, hint: 0 },
  { pigments: 4, minDrops: 5, maxDrops: 7, white: 0.5, tol: 0.035, time: 8, hint: 0 },
];

/** Pigment order: red, yellow, blue, white. */
export type Recipe = [number, number, number, number];
export const CAPACITY = 12;

type RGB = [number, number, number];

/** RYB cube corners (Gossett & Chen): intuitive paint mixing (yellow + blue = green). */
const RYB_CORNERS: Record<string, RGB> = {
  '000': [1, 1, 1],
  '100': [1, 0, 0],
  '010': [1, 1, 0],
  '001': [0.163, 0.373, 0.6],
  '110': [1, 0.5, 0],
  '101': [0.5, 0, 0.5],
  '011': [0, 0.66, 0.2],
  '111': [0.2, 0.094, 0],
};

function ryb(r: number, y: number, b: number): RGB {
  const out: RGB = [0, 0, 0];
  for (const key of Object.keys(RYB_CORNERS)) {
    const w =
      (key[0] === '1' ? r : 1 - r) * (key[1] === '1' ? y : 1 - y) * (key[2] === '1' ? b : 1 - b);
    const c = RYB_CORNERS[key];
    for (let i = 0; i < 3; i++) out[i] += c[i] * w;
  }
  return out;
}

/** Color of a mix of drops (null when the bowl is empty). */
export function paintColor(d: readonly number[]): RGB | null {
  const total = d[0] + d[1] + d[2] + d[3];
  if (total === 0) return null;
  const m = Math.max(d[0], d[1], d[2]);
  const base = m > 0 ? ryb(d[0] / m, d[1] / m, d[2] / m) : ([1, 1, 1] as RGB);
  const wf = (d[3] / total) * 0.85;
  return base.map((c) => c + (1 - c) * wf) as RGB;
}

/** Perceptually weighted distance, 0 (same) .. ~1. */
export function colorDistance(a: RGB, b: RGB): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt((2 * dr * dr + 4 * dg * dg + 3 * db * db) / 9);
}

export function toHex(c: RGB): number {
  const k = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return (k(c[0]) << 16) | (k(c[1]) << 8) | k(c[2]);
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

const POT_NAMES = ['red', 'yellow', 'blue', 'white'];
const RESET: Localized = { fr: 'VIDER', en: 'EMPTY' };

export class ColorMixGame extends MiniGame {
  target: Recipe = [1, 1, 0, 0];
  drops: Recipe = [0, 0, 0, 0];
  tolerance = 0.09;
  private targetRGB: RGB = [1, 1, 1];
  private p = LEVELS[0];
  private paint!: CircleNode;
  private bowlY = 0;
  private bowlX = 0;
  private counts: TextNode[] = [];
  private meter: RectNode | null = null;
  private meterW = 420;
  private resets = 0;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.time;
    this.tolerance = this.p.tol;
    this.target = this.makeRecipe();
    this.targetRGB = paintColor(this.target)!;
    this.draw();
  }

  /** Random reduced integer recipe matching the level. */
  makeRecipe(): Recipe {
    const k = Math.round(this.p.pigments);
    let best: Recipe = [1, 1, 0, 0];
    for (let tries = 0; tries < 40; tries++) {
      const withWhite = k >= 4 || (k >= 2 && this.rng.chance(this.p.white));
      const colored = this.rng.shuffle([0, 1, 2]).slice(0, Math.min(3, withWhite ? k - 1 : k));
      const used = withWhite ? [...colored, 3] : colored;
      const r: Recipe = [0, 0, 0, 0];
      for (const i of used) r[i] = 1;
      const total = this.rng.int(Math.round(this.p.minDrops), Math.round(this.p.maxDrops));
      for (let n = used.length; n < total; n++) r[this.rng.pick(used)]++;
      const g = r.reduce((a, b) => gcd(a, b));
      const red = r.map((v) => v / g) as Recipe;
      best = red;
      if (red.reduce((a, b) => a + b) >= Math.round(this.p.minDrops)) return red;
    }
    return best;
  }

  private draw(): void {
    const { width, height, cx } = this.stage;
    const top = Math.max(250, height * 0.26);
    this.bowlX = cx + 160;
    this.bowlY = top;
    const ceramic = mix(NEON.white, NEON.dim, 0.2);

    // Target card on the left.
    this.stage.rect(cx - 160, top, 230, 230, {
      fill: toHex(this.targetRGB),
      radius: 48,
      shadow: 10,
      shine: true,
      stroke: NEON.white,
      strokeWidth: 6,
      strokeAlpha: 0.9,
    });
    // "=" sign.
    for (const dy of [-14, 14]) {
      this.stage.rect(cx, top + dy, 46, 12, { fill: NEON.dim, radius: 6 });
    }
    // Bowl on the right.
    this.stage.circle(this.bowlX, this.bowlY, 125, { fill: ceramic, shadow: 10 });
    this.paint = this.stage.circle(this.bowlX, this.bowlY, 100, {
      fill: mix(ceramic, NEON.dim, 0.45),
      shine: true,
    });

    if (this.p.hint >= 0.5) {
      const my = top + 165;
      this.meterW = Math.min(440, width - 120);
      this.stage.rect(cx, my, this.meterW, 22, { fill: NEON.panel, radius: 11 });
      this.meter = this.stage.rect(cx - this.meterW / 2, my, 1, 22, {
        fill: NEON.red,
        radius: 11,
      });
      const tick = cx - this.meterW / 2 + this.meterW * (1 - this.tolerance / 0.5);
      this.stage.rect(tick, my, 5, 36, { fill: NEON.white, radius: 2 });
    }

    // Paint pots.
    const potY = Math.max(top + 300, height * 0.62);
    for (let i = 0; i < 4; i++) {
      const color = toHex(
        paintColor([i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, i === 3 ? 1 : 0])!,
      );
      const x = cx + (i - 1.5) * 165;
      const body = this.stage.rect(x, potY, 132, 124, {
        fill: color,
        radius: 32,
        shadow: 8,
        shine: true,
      });
      const lid = this.stage.rect(x, potY - 72, 104, 26, {
        fill: mix(color, NEON.bg, 0.35),
        radius: 12,
      });
      body.setTag('pot', { pigment: i, name: POT_NAMES[i] });
      body.hitPadding = 16;
      body.onTap(() => this.add(i, body, lid));
      this.counts.push(this.stage.text(x, potY + 96, '0', { size: 34, color: NEON.dim }));
    }

    // Buttons.
    const by = Math.min(height - 80, potY + 230);
    const reset = this.stage.rect(cx - 170, by, 230, 110, {
      fill: NEON.panelLight,
      radius: 34,
      shadow: 7,
      shine: true,
    });
    this.stage.text(reset.x, by, RESET[this.ctx.lang], { size: 38, color: NEON.white });
    reset.setTag('reset');
    reset.onTap(() => this.reset());
    const ok = this.stage.rect(cx + 150, by, 270, 110, {
      fill: NEON.green,
      radius: 34,
      shadow: 7,
      shine: true,
    });
    this.stage.text(ok.x, by, 'OK', { size: 52, color: NEON.bg });
    ok.setTag('validate');
    ok.onTap(() => this.validate(ok));
  }

  private get total(): number {
    return this.drops[0] + this.drops[1] + this.drops[2] + this.drops[3];
  }

  get distance(): number {
    const c = paintColor(this.drops);
    return c ? colorDistance(c, this.targetRGB) : 1;
  }

  private add(i: number, body: RectNode, lid: RectNode): void {
    if (this.finished) return;
    body.scale = 0.88;
    this.stage.tween(body, { scale: 1 }, 0.25, 'backOut');
    if (this.total >= CAPACITY) {
      this.stage.shake(5);
      this.ctx.sfx('bad');
      return;
    }
    this.drops[i]++;
    this.ctx.sfx(`note${i + 1}` as 'note1');
    this.ctx.haptic('light');
    const color = body.style.fill ?? NEON.white;
    const drop = this.stage.circle(body.x, lid.y, 18, { fill: color, shine: true, shadow: 4 });
    drop.setDepth(800);
    this.stage.tween(drop, { x: this.bowlX, y: this.bowlY }, 0.22, 'quadIn', () => {
      drop.destroy();
      this.stage.burst(this.bowlX, this.bowlY, color, 6, 180);
    });
    this.counts[i].setText(`${this.drops[i]}`);
    this.counts[i].setColor(NEON.white);
    this.refresh();
    if (this.distance < 1e-4) {
      this.stage.burst(this.bowlX, this.bowlY, NEON.white, 14, 360);
      this.win(this.resets === 0);
    }
  }

  private refresh(): void {
    const c = paintColor(this.drops);
    const ceramic = mix(NEON.white, NEON.dim, 0.2);
    this.paint.setFill(c ? toHex(c) : mix(ceramic, NEON.dim, 0.45));
    this.paint.scale = 1.08;
    this.stage.tween(this.paint, { scale: 1 }, 0.3, 'backOut');
    if (this.meter) {
      const m = c ? Math.max(0, 1 - this.distance / 0.5) : 0;
      const w = Math.max(1, this.meterW * m);
      this.meter.setSize(w, 22);
      this.meter.x = this.stage.cx - this.meterW / 2 + w / 2;
      this.meter.setFill(
        this.distance <= this.tolerance ? NEON.green : mix(NEON.red, NEON.yellow, m),
      );
    }
  }

  private reset(): void {
    if (this.finished || this.total === 0) return;
    this.drops = [0, 0, 0, 0];
    this.resets++;
    this.ctx.sfx('whoosh');
    for (const t of this.counts) {
      t.setText('0');
      t.setColor(NEON.dim);
    }
    this.refresh();
  }

  private validate(btn: RectNode): void {
    if (this.finished || this.total === 0) return;
    btn.scale = 0.9;
    this.stage.tween(btn, { scale: 1 }, 0.25, 'backOut');
    if (this.distance <= this.tolerance) {
      this.stage.burst(this.bowlX, this.bowlY, NEON.green, 14, 360);
      this.win(false);
    } else this.lose();
  }
}

export default defineMiniGame({
  id: 'color-mix',
  name: { fr: 'Mélange', en: 'Color Mix' },
  category: 'observation',
  instruction: { fr: 'Reproduis la couleur !', en: 'Match the color!' },
  help: {
    fr: 'Ajoute des gouttes de peinture pour obtenir la même couleur que le modèle.',
    en: 'Add paint drops until the bowl matches the target color.',
  },
  create: () => new ColorMixGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.85 - 0.35 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as ColorMixGame;
      const pots = stage.find('pot');
      for (let i = 0; i < 4; i++) {
        for (let n = 0; n < g.target[i] && !g.finished; n++) {
          stage.tap(pots.find((p) => p.data.pigment === i)!);
          step(0.1);
        }
      }
      if (!g.finished) stage.tap(stage.find('validate')[0]);
      step(0.1);
    },
    fail(game, stage, step) {
      const g = game as ColorMixGame;
      // Pour a pigment the recipe lacks (or uses least), then validate.
      const order = [0, 1, 2, 3].sort((a, b) => g.target[a] - g.target[b]);
      const pot = stage.find('pot').find((p) => p.data.pigment === order[0])!;
      for (let n = 0; n < 6 && !g.finished; n++) {
        stage.tap(pot);
        step(0.1);
      }
      if (!g.finished) stage.tap(stage.find('validate')[0]);
      step(0.1);
    },
  },
});
