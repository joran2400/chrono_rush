import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, mix, NEON } from '../sdk/palette';
import type { RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * OMBRE / SHADOW MATCH - a colorful composite figure is shown: pick its exact
 * silhouette among 4 shadows. Wrong shadows are mirrored, have one part
 * moved, turned, resized or swapped. Subtler (and rotated) at high levels.
 */
const LEVELS = [
  { parts: 2, move: 72, turn: 0.9, grow: 0.42, swap: 1, rot: 0, minDiff: 0.2, rounds: 1, per: 5.5 },
  {
    parts: 3,
    move: 56,
    turn: 0.72,
    grow: 0.33,
    swap: 0.6,
    rot: 0,
    minDiff: 0.15,
    rounds: 1,
    per: 5.2,
  },
  {
    parts: 3,
    move: 44,
    turn: 0.58,
    grow: 0.26,
    swap: 0.2,
    rot: 0.7,
    minDiff: 0.12,
    rounds: 1,
    per: 5.2,
  },
  {
    parts: 4,
    move: 34,
    turn: 0.48,
    grow: 0.2,
    swap: 0,
    rot: 1.8,
    minDiff: 0.09,
    rounds: 2,
    per: 4.8,
  },
  {
    parts: 4,
    move: 26,
    turn: 0.4,
    grow: 0.16,
    swap: 0,
    rot: Math.PI,
    minDiff: 0.07,
    rounds: 2,
    per: 4.5,
  },
];

const KINDS = ['circle', 'square', 'bar', 'wedge', 'triangle', 'half', 'star'] as const;
type Kind = (typeof KINDS)[number];

export interface Part {
  kind: Kind;
  x: number;
  y: number;
  size: number;
  rot: number;
  color: number;
}

/** A baked primitive in figure space: a circle or a polygon. */
type Prim = { c: [number, number, number] } | { p: number[] };

function outline(kind: Kind, s: number): number[] {
  const h = s / 2;
  switch (kind) {
    case 'square':
      return [-h, -h, h, -h, h, h, -h, h];
    case 'bar':
      return [-h, -h * 0.42, h, -h * 0.42, h, h * 0.42, -h, h * 0.42];
    case 'wedge': // right triangle: chiral, great for mirror tricks
      return [-h, -h, h, h, -h, h];
    case 'triangle': {
      const pts: number[] = [];
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
        pts.push(Math.cos(a) * h * 1.15, Math.sin(a) * h * 1.15 + h * 0.15);
      }
      return pts;
    }
    case 'half': {
      const pts: number[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI + (i / 12) * Math.PI;
        pts.push(Math.cos(a) * h, Math.sin(a) * h + h * 0.4);
      }
      return pts;
    }
    case 'star': {
      const pts: number[] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? h * 1.1 : h * 0.5;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      return pts;
    }
    default:
      return [];
  }
}

/** Bakes parts into primitives, optionally mirrored, rotated by `angle`, scaled. */
export function bake(parts: Part[], mirror = false, angle = 0, k = 1, ox = 0, oy = 0): Prim[] {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const tf = (x: number, y: number): [number, number] => {
    const mx = mirror ? -x : x;
    return [ox + (mx * ca - y * sa) * k, oy + (mx * sa + y * ca) * k];
  };
  return parts.map((p) => {
    if (p.kind === 'circle') {
      const [x, y] = tf(p.x, p.y);
      return { c: [x, y, (p.size / 2) * k] };
    }
    const o = outline(p.kind, p.size);
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const pts: number[] = [];
    for (let i = 0; i < o.length; i += 2) {
      const [x, y] = tf(p.x + o[i] * c - o[i + 1] * s, p.y + o[i] * s + o[i + 1] * c);
      pts.push(x, y);
    }
    return { p: pts };
  });
}

function inside(prims: Prim[], x: number, y: number): boolean {
  for (const q of prims) {
    if ('c' in q) {
      const dx = x - q.c[0];
      const dy = y - q.c[1];
      if (dx * dx + dy * dy <= q.c[2] * q.c[2]) return true;
    } else {
      const p = q.p;
      let inPoly = false;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const yi = p[i + 1];
        const yj = p[j + 1];
        if (yi > y !== yj > y && x < ((p[j] - p[i]) * (y - yi)) / (yj - yi) + p[i]) {
          inPoly = !inPoly;
        }
      }
      if (inPoly) return true;
    }
  }
  return false;
}

const GRID = 36;
const CELL = 10;

/** Silhouette raster centered on its own centroid. */
export interface Raster {
  cells: Uint8Array;
  /** Grid coordinates (relative to the center) of the filled cells. */
  on: Float32Array;
  cx: number;
  cy: number;
  area: number;
}

export function rasterize(parts: Part[], mirror = false): Raster {
  const prims = bake(parts, mirror);
  // Centroid first (coarse), then the centered grid.
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = -200; y <= 200; y += 8) {
    for (let x = -200; x <= 200; x += 8) {
      if (inside(prims, x, y)) {
        sx += x;
        sy += y;
        n++;
      }
    }
  }
  const cx = n ? sx / n : 0;
  const cy = n ? sy / n : 0;
  const cells = new Uint8Array(GRID * GRID);
  const on: number[] = [];
  const half = GRID / 2 - 0.5;
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      if (inside(prims, cx + (i - half) * CELL, cy + (j - half) * CELL)) {
        cells[j * GRID + i] = 1;
        on.push(i - half, j - half);
      }
    }
  }
  return { cells, on: Float32Array.from(on), cx, cy, area: on.length / 2 };
}

/** XOR / union of two silhouettes, B rotated by `angle` around its centroid. */
function diffAt(a: Raster, b: Raster, angle: number): number {
  const c = Math.cos(-angle);
  const s = Math.sin(-angle);
  const half = GRID / 2 - 0.5;
  let both = 0;
  const on = a.on;
  for (let k = 0; k < on.length; k += 2) {
    const x = on[k];
    const y = on[k + 1];
    const bi = Math.round(x * c - y * s + half);
    const bj = Math.round(x * s + y * c + half);
    if (bi >= 0 && bj >= 0 && bi < GRID && bj < GRID && b.cells[bj * GRID + bi]) both++;
  }
  const uni = a.area + b.area - both;
  return uni > 0 ? (uni - both) / uni : 0;
}

/**
 * Smallest difference over the rotations a player could assume (any when
 * rotating). Stops early once it is known to be below `floor`.
 */
export function silhouetteDiff(a: Raster, b: Raster, rotating: boolean, floor = -1): number {
  if (!rotating) return diffAt(a, b, 0);
  let best = 1;
  for (let deg = 0; deg < 360 && best >= floor; deg += 8) {
    best = Math.min(best, diffAt(a, b, (deg * Math.PI) / 180));
  }
  return best;
}

export interface Option {
  parts: Part[];
  mirror: boolean;
  correct: boolean;
  op: string;
  raster: Raster;
}

export class ShadowMatchGame extends MiniGame {
  options: Option[] = [];
  round = 0;
  rounds = 1;
  /** Smallest silhouette difference of the current board (fairness check). */
  minDiff = 1;
  private p = LEVELS[0];
  private board: StageNode[] = [];
  private cards: RectNode[] = [];
  private counter: TextNode | null = null;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.rounds = Math.round(this.p.rounds);
    this.timeLimit = this.p.per * this.rounds;
    if (this.rounds > 1) {
      this.counter = this.stage.text(this.stage.cx, 46, '', { size: 34, color: NEON.dim });
    }
    this.nextBoard();
  }

  private get rotating(): boolean {
    return this.p.rot > 0.05;
  }

  /** A connected, mirror-asymmetric figure. */
  makeFigure(): Part[] {
    const n = Math.round(this.p.parts);
    const colors = this.rng.shuffle(DISTINCT);
    for (let tries = 0; ; tries++) {
      const parts: Part[] = [];
      for (let i = 0; i < n; i++) {
        const kind =
          i === 0 ? this.rng.pick(KINDS.filter((k) => k !== 'star')) : this.rng.pick(KINDS);
        const size = i === 0 ? this.rng.range(120, 150) : this.rng.range(72, 108);
        let x = 0;
        let y = 0;
        if (i > 0) {
          const host = parts[this.rng.int(0, i - 1)];
          const a = this.rng.range(0, Math.PI * 2);
          const d = (host.size + size) * 0.36;
          x = host.x + Math.cos(a) * d;
          y = host.y + Math.sin(a) * d;
        }
        parts.push({ kind, x, y, size, rot: this.rng.range(0, Math.PI * 2), color: colors[i] });
      }
      const r = rasterize(parts);
      const fits = Math.max(...parts.map((q) => Math.hypot(q.x - r.cx, q.y - r.cy) + q.size * 0.6));
      if (fits > 150 && tries < 30) continue;
      // Its mirror image must not be one of its own rotations.
      if (
        silhouetteDiff(r, rasterize(parts, true), this.rotating, this.p.minDiff) < this.p.minDiff &&
        tries < 30
      ) {
        continue;
      }
      return parts;
    }
  }

  private distractor(base: Part[], op: string): { parts: Part[]; mirror: boolean } {
    const parts = base.map((q) => ({ ...q }));
    const i = this.rng.int(base.length > 2 ? 1 : 0, base.length - 1);
    const q = parts[i];
    switch (op) {
      case 'mirror':
        return { parts, mirror: true };
      case 'move': {
        const a = this.rng.range(0, Math.PI * 2);
        q.x += Math.cos(a) * this.p.move;
        q.y += Math.sin(a) * this.p.move;
        break;
      }
      case 'turn': {
        const target = parts.filter((z) => z.kind !== 'circle');
        const t = target.length ? this.rng.pick(target) : q;
        t.rot += this.p.turn * (this.rng.chance(0.5) ? 1 : -1);
        break;
      }
      case 'grow':
        q.size *= 1 + this.p.grow * (this.rng.chance(0.5) ? 1 : -0.75);
        break;
      case 'swap':
        q.kind = this.rng.pick(KINDS.filter((k) => k !== q.kind));
        break;
    }
    return { parts, mirror: false };
  }

  /** Builds the correct option plus 3 distractors that differ enough from it. */
  makeOptions(): Option[] {
    for (let attempt = 0; attempt < 6; attempt++) {
      const base = this.makeFigure();
      const ref = rasterize(base);
      const opts: Option[] = [
        { parts: base, mirror: false, correct: true, op: 'none', raster: ref },
      ];
      const pool = ['mirror', 'move', 'turn', 'grow'];
      if (this.rng.chance(this.p.swap)) pool.push('swap');
      for (const op of this.rng.shuffle(pool)) {
        if (opts.length === 4) break;
        for (let k = 0; k < 12; k++) {
          const d = this.distractor(base, op);
          const raster = rasterize(d.parts, d.mirror);
          const vsRef = silhouetteDiff(ref, raster, this.rotating, this.p.minDiff);
          const vsOthers = opts
            .slice(1)
            .every(
              (o) =>
                silhouetteDiff(o.raster, raster, this.rotating, this.p.minDiff * 0.5) >=
                this.p.minDiff * 0.5,
            );
          if (vsRef >= this.p.minDiff && vsOthers) {
            opts.push({ ...d, correct: false, op, raster });
            break;
          }
          if (op === 'mirror') break;
        }
      }
      if (opts.length === 4) return opts;
    }
    // Practically unreachable: very visible fallbacks.
    const base = this.makeFigure();
    const ref = rasterize(base);
    const opts: Option[] = [{ parts: base, mirror: false, correct: true, op: 'none', raster: ref }];
    for (const s of [1.8, 0.45, 2.4]) {
      const parts = base.map((q, i) => (i === base.length - 1 ? { ...q, size: q.size * s } : q));
      opts.push({ parts, mirror: false, correct: false, op: 'grow', raster: rasterize(parts) });
    }
    return opts;
  }

  private nextBoard(): void {
    for (const n of this.board) n.destroy();
    this.board = [];
    this.cards = [];
    this.counter?.setText(`${this.round + 1} / ${this.rounds}`);
    const opts = this.rng.shuffle(this.makeOptions());
    this.options = opts;
    const ref = opts.find((o) => o.correct)!.raster;
    this.minDiff = Math.min(
      ...opts.filter((o) => !o.correct).map((o) => silhouetteDiff(ref, o.raster, this.rotating)),
    );

    const { width, height, cx } = this.stage;
    // Hero figure on a spotlight.
    const topH = Math.min(380, height * 0.36);
    const heroY = 70 + topH / 2;
    const glow = this.stage.circle(cx, heroY, topH * 0.48, {
      fill: NEON.panel,
      shadow: 8,
      shine: true,
    });
    this.board.push(glow);
    const heroK = (topH * 0.82) / 340;
    this.board.push(
      ...this.drawFigure(
        opts.find((o) => o.correct)!,
        cx,
        heroY,
        0,
        heroK,
        false,
      ),
    );

    // 2 x 2 shadow cards.
    const gap = 26;
    const cw = (width - gap * 3) / 2;
    const top = heroY + topH / 2 + 34;
    const ch = Math.min(cw, (height - top - gap * 2) / 2);
    const k = (Math.min(cw, ch) * 0.86) / 340;
    opts.forEach((o, i) => {
      const x = cx + (i % 2 === 0 ? -1 : 1) * (cw / 2 + gap / 2);
      const y = top + ch / 2 + Math.floor(i / 2) * (ch + gap);
      const card = this.stage.rect(x, y, cw, ch, {
        fill: mix(NEON.panelLight, NEON.white, 0.62),
        radius: 30,
        shadow: 8,
        shine: true,
      });
      // Explicit: cards must stay under their shadows (which live at depth 20).
      card.setDepth(10);
      card.setTag('card', { index: i, correct: o.correct });
      card.hitPadding = 4;
      card.onTap(() => this.pick(i));
      this.cards.push(card);
      this.board.push(card);
      const angle = this.rotating ? this.rng.range(-this.p.rot, this.p.rot) : 0;
      const nodes = this.drawFigure(o, x, y, angle, k, true);
      this.board.push(...nodes);
      for (const n of [card, ...nodes]) {
        const tx = n.x;
        const ty = n.y;
        n.x = x + (tx - x) * 0.6;
        n.y = y + (ty - y) * 0.6;
        n.scale = 0.6;
        this.stage.tween(n, { scale: 1, x: tx, y: ty }, 0.26, 'backOut', undefined, i * 0.04);
      }
    });
  }

  private drawFigure(
    o: Option,
    x: number,
    y: number,
    angle: number,
    k: number,
    shadow: boolean,
  ): StageNode[] {
    const r = o.raster;
    // Center the figure on its centroid (in the possibly mirrored space).
    const shifted = bake(
      o.parts.map((q) => ({ ...q, x: q.x - (o.mirror ? -r.cx : r.cx), y: q.y - r.cy })),
      o.mirror,
      angle,
      k,
      x,
      y,
    );
    const dark = mix(NEON.bg, NEON.panel, 0.25);
    return shifted.map((q, i) => {
      const style = shadow
        ? { fill: dark }
        : {
            fill: o.parts[i].color,
            shadow: 5,
            stroke: NEON.white,
            strokeWidth: 3,
            strokeAlpha: 0.5,
          };
      let n: StageNode;
      if ('c' in q) n = this.stage.circle(q.c[0], q.c[1], q.c[2], style);
      else {
        // Points relative to the polygon's own center, for nicer pop-in tweens.
        let mx = 0;
        let my = 0;
        for (let j = 0; j < q.p.length; j += 2) {
          mx += q.p[j];
          my += q.p[j + 1];
        }
        mx /= q.p.length / 2;
        my /= q.p.length / 2;
        n = this.stage.poly(
          mx,
          my,
          q.p.map((v, j) => v - (j % 2 ? my : mx)),
          style,
        );
      }
      n.setDepth(shadow ? 20 : 30);
      return n;
    });
  }

  private pick(i: number): void {
    if (this.finished) return;
    const o = this.options[i];
    const card = this.cards[i];
    if (o.correct) {
      this.ctx.sfx('pop');
      this.stage.burst(card.x, card.y, NEON.green, 12, 320);
      card.setStyle({ stroke: NEON.green, strokeWidth: 8 });
      this.round++;
      if (this.round >= this.rounds) this.win(this.elapsed < this.timeLimit * 0.5);
      else this.nextBoard();
    } else {
      card.setStyle({ stroke: NEON.red, strokeWidth: 8 });
      const good = this.cards[this.options.findIndex((q) => q.correct)];
      good.setStyle({ stroke: NEON.green, strokeWidth: 8 });
      this.lose();
    }
  }
}

export default defineMiniGame({
  id: 'shadow-match',
  name: { fr: 'Ombre', en: 'Shadow Match' },
  category: 'observation',
  instruction: { fr: 'Trouve la bonne ombre !', en: 'Find the matching shadow!' },
  help: {
    fr: "Touche l'ombre qui correspond exactement à la figure en couleur.",
    en: 'Tap the shadow that exactly matches the colored figure.',
  },
  create: () => new ShadowMatchGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return Math.round(p.rounds) * p.per * (0.75 - 0.35 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as ShadowMatchGame;
      for (let i = 0; i < 10 && !g.finished; i++) {
        step(0.3);
        const card = stage.find('card').find((c) => c.data.correct);
        if (card) stage.tap(card);
      }
    },
    fail(game, stage, step) {
      step(0.3);
      const card = stage.find('card').find((c) => !c.data.correct);
      if (card) stage.tap(card);
      step(0.1);
      void game;
    },
  },
});
