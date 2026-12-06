import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, PolyNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * CIRCUIT - a little logic circuit: switches at the bottom feed AND / OR / XOR
 * gates (some switches go through a NOT first) up to a bulb. Light the bulb
 * with a limited number of switch flips: the budget is the minimum needed
 * (+1 at low levels), so the player has to reason, not try. Higher levels:
 * more switches, XOR and NOT, a bigger minimum, and "dark wires" (only the
 * switches and the bulb show their state, the rest must be worked out).
 */
const LEVELS = [
  { inputs: 3, xor: 0, not: 0, dist: 1, slack: 1, hidden: 0, time: 12 },
  { inputs: 3, xor: 0, not: 0.3, dist: 2, slack: 1, hidden: 0, time: 13 },
  { inputs: 4, xor: 0.2, not: 0.3, dist: 2, slack: 1, hidden: 0, time: 15 },
  { inputs: 4, xor: 0.3, not: 0.35, dist: 2, slack: 0, hidden: 1, time: 15 },
  { inputs: 5, xor: 0.35, not: 0.4, dist: 3, slack: 0, hidden: 1, time: 16 },
];

export type GateOp = 'and' | 'or' | 'xor';
export type Expr = { op: 'in'; i: number; neg: boolean } | { op: GateOp; a: Expr; b: Expr };

export function evalExpr(e: Expr, bits: number): boolean {
  if (e.op === 'in') return (((bits >> e.i) & 1) === 1) !== e.neg;
  const a = evalExpr(e.a, bits);
  const b = evalExpr(e.b, bits);
  return e.op === 'and' ? a && b : e.op === 'or' ? a || b : a !== b;
}

export function depth(e: Expr): number {
  return e.op === 'in' ? 0 : 1 + Math.max(depth(e.a), depth(e.b));
}

function popcount(x: number): number {
  let c = 0;
  for (let v = x; v; v &= v - 1) c++;
  return c;
}

/** Minimum number of flips from `bits` to a state that lights the bulb (Infinity if none). */
export function minFlips(e: Expr, n: number, bits: number): number {
  let best = Infinity;
  for (let m = 0; m < 1 << n; m++) {
    if (evalExpr(e, bits ^ m)) best = Math.min(best, popcount(m));
  }
  return best;
}

/** Random binary tree over leaves lo..hi-1 (left to right = switch order). */
function buildTree(rng: Rng, lo: number, hi: number, xorP: number, notP: number): Expr {
  if (hi - lo === 1) return { op: 'in', i: lo, neg: rng.chance(notP) };
  const k = rng.int(lo + 1, hi - 1);
  const op: GateOp = rng.chance(xorP) ? 'xor' : rng.chance(0.5) ? 'and' : 'or';
  return { op, a: buildTree(rng, lo, k, xorP, notP), b: buildTree(rng, k, hi, xorP, notP) };
}

export interface Puzzle {
  expr: Expr;
  n: number;
  /** Initial switch states (bit i = switch i up). The bulb is off. */
  start: number;
  /** Minimum flips to light the bulb. */
  dist: number;
}

/**
 * Generates a circuit where every switch matters, the bulb starts off and the
 * closest lighting state is exactly `want` flips away when possible.
 */
export function generateCircuit(
  rng: Rng,
  n: number,
  xorP: number,
  notP: number,
  want: number,
): Puzzle {
  let fallback: Puzzle | null = null;
  for (let tries = 0; tries < 80; tries++) {
    const expr = buildTree(rng, 0, n, xorP, notP);
    if (depth(expr) > 3) continue;
    const size = 1 << n;
    let on = 0;
    for (let b = 0; b < size; b++) if (evalExpr(expr, b)) on++;
    if (on === 0 || on === size) continue;
    let allMatter = true;
    for (let i = 0; i < n && allMatter; i++) {
      let matters = false;
      for (let b = 0; b < size && !matters; b++) {
        if (evalExpr(expr, b) !== evalExpr(expr, b ^ (1 << i))) matters = true;
      }
      allMatter = matters;
    }
    if (!allMatter) continue;
    const byDist = new Map<number, number[]>();
    for (let b = 0; b < size; b++) {
      if (evalExpr(expr, b)) continue;
      const d = minFlips(expr, n, b);
      if (!byDist.has(d)) byDist.set(d, []);
      byDist.get(d)!.push(b);
    }
    const exact = byDist.get(want);
    if (exact) return { expr, n, start: rng.pick(exact), dist: want };
    const below = [...byDist.keys()].filter((d) => d < want).sort((a, b) => b - a);
    if (below.length && (!fallback || below[0] > fallback.dist)) {
      fallback = { expr, n, start: rng.pick(byDist.get(below[0])!), dist: below[0] };
    }
  }
  if (fallback) return fallback;
  // Always solvable last resort: AND chain of all switches, all down.
  let expr: Expr = { op: 'in', i: 0, neg: false };
  for (let i = 1; i < n; i++) expr = { op: 'and', a: expr, b: { op: 'in', i, neg: false } };
  return { expr, n, start: 0, dist: n };
}

const GATE_W = 108;
const GATE_H = 64;
const WIRE = 8;
const SW_W = 74;
const SW_H = 108;
const GATE_COLORS: Record<GateOp, number> = {
  and: NEON.cyan,
  or: NEON.magenta,
  xor: NEON.purple,
};
const LABELS: Record<GateOp | 'not', { fr: string; en: string }> = {
  and: { fr: 'ET', en: 'AND' },
  or: { fr: 'OU', en: 'OR' },
  xor: { fr: 'XOR', en: 'XOR' },
  not: { fr: 'NON', en: 'NOT' },
};

interface Placed {
  expr: Expr;
  x: number;
  /** Center y (gate) or switch center y (leaf). */
  y: number;
  /** y where the output wire leaves. */
  outY: number;
}

interface WireSeg {
  node: RectNode;
  /** Value source: a gate / leaf (after NOT) or a raw switch. */
  src: Expr | number;
}

interface GateView {
  expr: Exclude<Expr, { op: 'in' }>;
  box: RectNode;
  label: TextNode;
}

export class CircuitGame extends MiniGame {
  puzzle!: Puzzle;
  bits = 0;
  budget = 1;
  flips = 0;
  hidden = false;
  lit = false;
  switches: RectNode[] = [];
  private knobs: CircleNode[] = [];
  private wires: WireSeg[] = [];
  private gates: GateView[] = [];
  private bolts: PolyNode[] = [];
  private bulb!: CircleNode;
  private glow!: CircleNode;
  private filament!: RectNode;
  private swY = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = p.time;
    const n = Math.max(3, Math.min(5, Math.round(p.inputs)));
    const want = Math.max(1, Math.min(n - 1, Math.round(p.dist)));
    this.puzzle = generateCircuit(this.rng, n, Math.min(0.5, p.xor), Math.min(0.5, p.not), want);
    this.bits = this.puzzle.start;
    this.budget = this.puzzle.dist + Math.max(0, Math.round(p.slack));
    this.hidden = p.hidden >= 0.5;
    this.build();
    this.refresh(false);
  }

  get flipsLeft(): number {
    return this.budget - this.flips;
  }

  // --- Layout ------------------------------------------------------------------

  private build(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    const { expr, n } = this.puzzle;
    const lang = this.ctx.lang;
    // Board background: a dark PCB with soft grid dots.
    S.rect(cx, height / 2, width + 40, height + 40, { fill: mix(NEON.bg, NEON.green, 0.06) });
    for (let y = 150; y < height - 40; y += 70) {
      for (let x = 45; x < width; x += 90) {
        S.circle(x + ((y / 70) % 2) * 45, y, 3, { fill: NEON.green, fillAlpha: 0.12 });
      }
    }

    this.swY = Math.round(height * 0.8);
    const spacing = Math.min(170, 580 / (n - 1));
    const xs = Array.from({ length: n }, (_, i) => cx + (i - (n - 1) / 2) * spacing);
    const levels = depth(expr);
    const row1 = this.swY - SW_H / 2 - 130;
    const lampMin = Math.max(205, 120 + height * 0.1);
    const gap = Math.min(200, (row1 - lampMin) / levels);
    const lampY = row1 - gap * (levels - 1) - gap * 0.95;

    const wireStyle = { fill: NEON.dim, radius: WIRE / 2 };
    const seg = (x0: number, y0: number, x1: number, y1: number, src: Expr | number) => {
      const w = Math.abs(x1 - x0) + WIRE;
      const h = Math.abs(y1 - y0) + WIRE;
      if (w <= WIRE && h <= WIRE) return;
      const node = S.rect((x0 + x1) / 2, (y0 + y1) / 2, w, h, wireStyle).setDepth(5);
      this.wires.push({ node, src });
    };

    const place = (e: Expr, lo: number, hi: number): Placed => {
      if (e.op === 'in') {
        return { expr: e, x: xs[e.i], y: this.swY, outY: this.swY - SW_H / 2 };
      }
      const k = leaves(e.a);
      const a = place(e.a, lo, lo + k);
      const b = place(e.b, lo + k, hi);
      const x = (xs[lo] + xs[hi - 1]) / 2;
      const y = row1 - (depth(e) - 1) * gap;
      const bottom = y + GATE_H / 2;
      const mid = bottom + Math.min(30, (gap - GATE_H) / 2);
      for (const [c, dx] of [
        [a, -28],
        [b, 28],
      ] as const) {
        const ix = x + dx;
        if (c.expr.op === 'in') {
          // Leaf wire: raw switch value up to the NOT badge, then the gate input value.
          const badgeY = c.outY - 44;
          if (c.expr.neg) {
            seg(c.x, c.outY, c.x, badgeY, c.expr.i);
            seg(c.x, badgeY, c.x, mid, c.expr);
          } else {
            seg(c.x, c.outY, c.x, mid, c.expr.i);
          }
        } else {
          seg(c.x, c.outY, c.x, mid, c.expr);
        }
        // A plain switch wire shows the switch itself (visible even with dark wires).
        const src = c.expr.op === 'in' && !c.expr.neg ? c.expr.i : c.expr;
        seg(c.x, mid, ix, mid, src);
        seg(ix, mid, ix, bottom, src);
      }
      const color = GATE_COLORS[e.op];
      const box = S.rect(x, y, GATE_W, GATE_H, {
        fill: mix(color, NEON.panel, 0.6),
        radius: 18,
        shadow: 5,
        shine: true,
        stroke: color,
        strokeWidth: 4,
      }).setDepth(10);
      const label = S.text(x, y, LABELS[e.op][lang], { size: 30, color: NEON.white }).setDepth(11);
      this.gates.push({ expr: e, box, label });
      return { expr: e, x, y, outY: y - GATE_H / 2 };
    };
    const root = place(expr, 0, n);
    seg(root.x, root.outY, root.x, lampY + 50, expr);

    // NOT badges (drawn above the wires).
    const leafList: Array<Extract<Expr, { op: 'in' }>> = [];
    collectLeaves(expr, leafList);
    for (const leaf of leafList) {
      if (!leaf.neg) continue;
      const y = this.swY - SW_H / 2 - 44;
      S.rect(xs[leaf.i], y, 70, 36, {
        fill: mix(NEON.orange, NEON.panel, 0.35),
        radius: 12,
        shadow: 4,
        stroke: NEON.orange,
        strokeWidth: 3,
      }).setDepth(12);
      S.text(xs[leaf.i], y, LABELS.not[lang], { size: 20, color: NEON.white }).setDepth(13);
    }

    // Bulb: glow, glass, filament, screw base.
    this.glow = S.circle(root.x, lampY, 120, { fill: NEON.yellow, fillAlpha: 0.22 }).setDepth(19);
    this.glow.alpha = 0;
    S.rect(root.x, lampY + 52, 50, 34, {
      fill: mix(NEON.dim, NEON.bg, 0.3),
      radius: 8,
      shadow: 4,
    }).setDepth(20);
    for (const dy of [44, 56]) {
      S.rect(root.x, lampY + dy, 54, 4, { fill: NEON.bg, fillAlpha: 0.4 }).setDepth(21);
    }
    this.bulb = S.circle(root.x, lampY, 46, {
      fill: mix(NEON.dim, NEON.bg, 0.55),
      shine: true,
      shadow: 6,
      stroke: NEON.dim,
      strokeWidth: 3,
    }).setDepth(22);
    this.bulb.setTag('lamp');
    this.filament = S.rect(root.x, lampY + 6, 26, 6, { fill: NEON.dim, radius: 3 }).setDepth(23);

    // Switches.
    for (let i = 0; i < n; i++) {
      const x = xs[i];
      S.rect(x, this.swY + 6, SW_W + 16, SW_H + 16, {
        fill: NEON.panel,
        radius: 26,
        shadow: 6,
      }).setDepth(30);
      const track = S.rect(x, this.swY, SW_W, SW_H, { fill: NEON.panelLight, radius: SW_W / 2 });
      track.setDepth(31).setTag('switch', { i });
      track.onTap(() => this.flip(i));
      this.switches.push(track);
      const knob = S.circle(x, this.swY, SW_W / 2 - 8, {
        fill: NEON.white,
        shine: true,
        shadow: 4,
      }).setDepth(32);
      this.knobs.push(knob);
    }

    // HUD: flips budget as bolts.
    const bw = this.budget * 52 + 60;
    S.rect(cx, 62, bw, 80, { fill: NEON.panel, radius: 40, shadow: 5, shine: true }).setDepth(500);
    for (let i = 0; i < this.budget; i++) {
      const bolt = S.poly(
        cx + (i - (this.budget - 1) / 2) * 52,
        62,
        [6, -26, -14, 4, -2, 4, -8, 26, 14, -6, 2, -6],
        { fill: NEON.yellow, shadow: 3 },
      ).setDepth(501);
      this.bolts.push(bolt);
    }
  }

  private value(src: Expr | number): boolean {
    return typeof src === 'number' ? ((this.bits >> src) & 1) === 1 : evalExpr(src, this.bits);
  }

  private refresh(animate: boolean): void {
    const off = mix(NEON.dim, NEON.bg, 0.55);
    for (const w of this.wires) {
      const raw = typeof w.src === 'number';
      if (this.hidden && !raw) {
        w.node.setFill(mix(NEON.dim, NEON.bg, 0.4));
        continue;
      }
      w.node.setFill(this.value(w.src) ? NEON.yellow : off);
    }
    for (const g of this.gates) {
      const color = GATE_COLORS[g.expr.op];
      const on = !this.hidden && evalExpr(g.expr, this.bits);
      g.box.setStyle({
        fill: mix(color, NEON.panel, on ? 0.25 : 0.6),
        stroke: on ? NEON.yellow : color,
      });
    }
    this.switches.forEach((sw, i) => {
      const up = ((this.bits >> i) & 1) === 1;
      sw.setFill(up ? mix(NEON.green, NEON.bg, 0.25) : NEON.panelLight);
      const ty = this.swY + (up ? -1 : 1) * (SW_H / 2 - SW_W / 2);
      if (animate) this.stage.tween(this.knobs[i], { y: ty }, 0.12, 'backOut');
      else this.knobs[i].y = ty;
    });
    this.bolts.forEach((b, i) => {
      b.alpha = i < this.flipsLeft ? 1 : 0.18;
    });
  }

  // --- Play ----------------------------------------------------------------------

  private flip(i: number): void {
    if (this.finished || this.lit || this.flipsLeft <= 0) return;
    this.bits ^= 1 << i;
    this.flips++;
    this.ctx.sfx('tick');
    this.ctx.haptic('light');
    const spent = this.bolts[this.flipsLeft];
    if (spent) {
      spent.scale = 1.4;
      this.stage.tween(spent, { scale: 1 }, 0.25, 'backOut');
    }
    this.refresh(true);
    if (evalExpr(this.puzzle.expr, this.bits)) {
      this.light();
      return;
    }
    if (this.flipsLeft <= 0) {
      this.bulb.setStyle({ fill: mix(NEON.red, NEON.bg, 0.5), stroke: NEON.red });
      this.stage.burst(this.bulb.x, this.bulb.y, NEON.red, 6, 160);
      this.stage.delay(0.35, () => this.lose());
    }
  }

  private light(): void {
    this.lit = true;
    const S = this.stage;
    this.bulb.setStyle({ fill: mix(NEON.yellow, NEON.white, 0.35), stroke: NEON.yellow });
    this.filament.setFill(NEON.white);
    this.glow.alpha = 0;
    this.glow.scale = 0.5;
    S.tween(this.glow, { alpha: 1, scale: 1 }, 0.3, 'backOut');
    S.burst(this.bulb.x, this.bulb.y, NEON.yellow, 16, 380);
    this.bulb.scale = 1.25;
    S.tween(this.bulb, { scale: 1 }, 0.3, 'backOut');
    this.win(this.flips === this.puzzle.dist);
  }

  /** Switches to flip (minimum set) to light the bulb from the current state. */
  solution(): number[] {
    const { expr, n } = this.puzzle;
    let best = -1;
    for (let m = 0; m < 1 << n; m++) {
      if (!evalExpr(expr, this.bits ^ m)) continue;
      if (best < 0 || popcount(m) < popcount(best)) best = m;
    }
    const out: number[] = [];
    for (let i = 0; i < n; i++) if ((best >> i) & 1) out.push(i);
    return out;
  }

  protected override onTimeout(): void {
    this.bulb.setStyle({ fill: mix(NEON.red, NEON.bg, 0.5), stroke: NEON.red });
    super.onTimeout();
  }
}

function leaves(e: Expr): number {
  return e.op === 'in' ? 1 : leaves(e.a) + leaves(e.b);
}

function collectLeaves(e: Expr, out: Array<Extract<Expr, { op: 'in' }>>): void {
  if (e.op === 'in') out.push(e);
  else {
    collectLeaves(e.a, out);
    collectLeaves(e.b, out);
  }
}

export default defineMiniGame({
  id: 'circuit',
  name: { fr: 'Circuit logique', en: 'Logic circuit' },
  category: 'logic',
  instruction: { fr: "Allume l'ampoule !", en: 'Light up the bulb!' },
  help: {
    fr: 'Bascule les interrupteurs : ET, OU, XOR et NON mènent le courant. Coups limités !',
    en: 'Flip the switches: AND, OR, XOR and NOT carry the current. Limited flips!',
  },
  create: () => new CircuitGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.05),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.75 - 0.4 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as CircuitGame;
      step(0.4);
      for (const i of g.solution()) {
        if (g.finished) break;
        stage.tap(g.switches[i] as StageNode);
        for (let k = 0; k < 12; k++) step(1 / 60);
      }
      for (let k = 0; k < 30 && !g.finished; k++) step(1 / 60);
    },
  },
});
