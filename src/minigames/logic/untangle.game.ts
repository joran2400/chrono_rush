import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { Rng } from '../../core/rng';
import type { CircleNode, RectNode } from '../sdk/Stage';

/**
 * DEMELE LES FILS / UNTANGLE - dots linked by wires; drag the dots until no
 * wire crosses another. Crossing wires glow red, free wires green; the game is
 * won the instant there is no crossing left.
 *
 * Generation: dots are placed on a jittered grid (the "home" layout), wires
 * come from a greedy planar triangulation of those points (shortest
 * non-crossing segments first), thinned down while staying connected. So the
 * home layout is a proof of solvability. The dots are then shuffled around a
 * circle until enough wires cross.
 *
 * A dot lying on a wire that is not its own also counts as a conflict (no
 * cheating by stacking dots on top of each other).
 */
const LEVELS = [
  { dots: 5, edges: 6, minCross: 2, time: 16 },
  { dots: 6, edges: 8, minCross: 3, time: 15.5 },
  { dots: 7, edges: 9, minCross: 3, time: 15 },
  { dots: 8, edges: 11, minCross: 4, time: 14 },
  { dots: 9, edges: 12, minCross: 5, time: 13 },
];

const DOT_R = 36;
/** Pointer pick radius (fat fingers): >= 90 units wide target. */
const PICK_R = 72;
const WIRE_W = 14;
/** A dot closer than this to a foreign wire is "on" it. */
const ON_WIRE = DOT_R * 0.75;

export interface Pt {
  x: number;
  y: number;
}
export type Edge = [number, number];

function orient(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** Proper crossing of segments ab and cd (shared endpoints do not count). */
export function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

export function pointSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Indices of the wires in conflict (crossing another wire, or under a foreign dot). */
export function conflicts(pos: Pt[], edges: Edge[]): Set<number> {
  const bad = new Set<number>();
  for (let i = 0; i < edges.length; i++) {
    const [a, b] = edges[i];
    for (let j = i + 1; j < edges.length; j++) {
      const [c, d] = edges[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (segmentsCross(pos[a], pos[b], pos[c], pos[d])) {
        bad.add(i);
        bad.add(j);
      }
    }
    for (let k = 0; k < pos.length; k++) {
      if (k === a || k === b) continue;
      if (pointSegDist(pos[k], pos[a], pos[b]) < ON_WIRE) bad.add(i);
    }
  }
  return bad;
}

/** Number of crossing pairs (for the scramble). */
export function crossingCount(pos: Pt[], edges: Edge[]): number {
  let n = 0;
  for (let i = 0; i < edges.length; i++) {
    const [a, b] = edges[i];
    for (let j = i + 1; j < edges.length; j++) {
      const [c, d] = edges[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (segmentsCross(pos[a], pos[b], pos[c], pos[d])) n++;
    }
  }
  return n;
}

function connected(n: number, edges: Edge[]): boolean {
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) {
    const v = stack.pop()!;
    for (const [a, b] of edges) {
      const w = a === v ? b : b === v ? a : -1;
      if (w >= 0 && !seen.has(w)) {
        seen.add(w);
        stack.push(w);
      }
    }
  }
  return seen.size === n;
}

export interface Puzzle {
  home: Pt[];
  edges: Edge[];
  start: Pt[];
}

/**
 * Builds a planar puzzle inside the box [x0, x0+w] x [y0, y0+h].
 */
export function makePuzzle(
  rng: Rng,
  dots: number,
  edgeTarget: number,
  minCross: number,
  box: { x: number; y: number; w: number; h: number },
): Puzzle {
  // 1. Home layout: n slots of a jittered 3 x 4 grid.
  const gc = 3;
  const gr = 4;
  const sx = box.w / gc;
  const sy = box.h / gr;
  const slots = rng.shuffle([...Array(gc * gr).keys()]).slice(0, dots);
  const home: Pt[] = slots.map((s) => ({
    x: box.x + ((s % gc) + 0.5 + rng.range(-0.22, 0.22)) * sx,
    y: box.y + (Math.floor(s / gc) + 0.5 + rng.range(-0.22, 0.22)) * sy,
  }));
  // 2. Greedy planar triangulation: shortest segments first, skipping any
  //    that would cross a kept one or pass close to another dot.
  const clear = Math.min(sx, sy) * 0.3;
  const cand: Array<[number, number, number]> = [];
  for (let i = 0; i < dots; i++)
    for (let j = i + 1; j < dots; j++)
      cand.push([i, j, Math.hypot(home[i].x - home[j].x, home[i].y - home[j].y)]);
  cand.sort((a, b) => a[2] - b[2]);
  const tri: Edge[] = [];
  for (const [i, j] of cand) {
    if (home.some((p, k) => k !== i && k !== j && pointSegDist(p, home[i], home[j]) < clear))
      continue;
    const crosses = tri.some(
      ([a, b]) =>
        a !== i &&
        a !== j &&
        b !== i &&
        b !== j &&
        segmentsCross(home[i], home[j], home[a], home[b]),
    );
    if (!crosses) tri.push([i, j]);
  }
  // 3. Thin it down (stay connected, keep degrees >= 2 when possible).
  let edges = tri.slice();
  const deg = (v: number, es: Edge[]) => es.filter(([a, b]) => a === v || b === v).length;
  for (const e of rng.shuffle(tri)) {
    if (edges.length <= edgeTarget) break;
    if (deg(e[0], edges) <= 2 || deg(e[1], edges) <= 2) continue;
    const rest = edges.filter((x) => x !== e);
    if (connected(dots, rest)) edges = rest;
  }
  for (const e of rng.shuffle(tri)) {
    if (edges.length <= edgeTarget) break;
    if (!edges.includes(e)) continue;
    const rest = edges.filter((x) => x !== e);
    if (connected(dots, rest) && deg(e[0], rest) >= 1 && deg(e[1], rest) >= 1) edges = rest;
  }
  // 4. Scramble: dots around a circle in a random order, with enough crossings.
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const R = Math.min(box.w, box.h) / 2 - 10;
  const ring = (order: number[]): Pt[] => {
    const out: Pt[] = [];
    const a0 = rng.range(0, Math.PI * 2);
    order.forEach((v, k) => {
      const a = a0 + (k / dots) * Math.PI * 2;
      out[v] = { x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R };
    });
    return out;
  };
  let start = ring(rng.shuffle([...Array(dots).keys()]));
  let best = crossingCount(start, edges);
  for (let k = 0; k < 200 && best < minCross; k++) {
    const s = ring(rng.shuffle([...Array(dots).keys()]));
    const c = crossingCount(s, edges);
    if (c > best) {
      best = c;
      start = s;
    }
  }
  return { home, edges, start };
}

interface Wire {
  node: RectNode;
  glow: RectNode;
  bad: boolean;
}

export class UntangleGame extends MiniGame {
  puzzle!: Puzzle;
  pos: Pt[] = [];
  edges: Edge[] = [];
  dots: CircleNode[] = [];
  wires: Wire[] = [];
  dragging = -1;
  private offset: Pt = { x: 0, y: 0 };
  private box = { x: 0, y: 0, w: 0, h: 0 };
  private crossPill!: RectNode;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    const s = this.stage;
    this.timeLimit = p.time;
    const top = 150;
    const bottom = s.height - 70;
    this.box = { x: 70, y: top, w: s.width - 140, h: bottom - top };
    this.puzzle = makePuzzle(
      this.rng,
      Math.round(p.dots),
      Math.round(p.edges),
      Math.round(p.minCross),
      this.box,
    );
    this.edges = this.puzzle.edges;
    this.pos = this.puzzle.start.map((q) => ({ ...q }));

    // Soft play panel.
    s.rect(s.cx, (top + bottom) / 2, s.width - 60, bottom - top + 110, {
      fill: mix(NEON.purple, NEON.panel, 0.82),
      radius: 40,
      shadow: 8,
    }).setDepth(1);
    // Tension meter: a pill that turns green when everything is free.
    this.crossPill = s.rect(s.cx, top - 70, 200, 22, {
      fill: NEON.red,
      radius: 11,
      shine: true,
    });
    this.crossPill.setDepth(2);

    this.edges.forEach((_, i) => {
      const glow = s.rect(0, 0, 10, WIRE_W + 14, {
        fill: NEON.red,
        fillAlpha: 0.25,
        radius: (WIRE_W + 14) / 2,
      });
      glow.setDepth(4);
      const node = s.rect(0, 0, 10, WIRE_W, { fill: NEON.green, radius: WIRE_W / 2, shadow: 4 });
      node.setDepth(5).setTag('wire', { index: i });
      node.alpha = 0;
      s.tween(node, { alpha: 1 }, 0.3, 'quadOut', undefined, 0.15);
      this.wires.push({ node, glow, bad: false });
    });
    this.pos.forEach((q, i) => {
      const dot = s.circle(q.x, q.y, DOT_R, {
        fill: mix(NEON.white, NEON.cyan, 0.25),
        shine: true,
        shadow: 6,
        stroke: NEON.cyan,
        strokeWidth: 5,
      });
      dot.setDepth(10).setTag('dot', { index: i });
      dot.scale = 0.4;
      dot.alpha = 0;
      s.tween(dot, { scale: 1, alpha: 1 }, 0.32, 'backOut', undefined, i * 0.03);
      this.dots.push(dot);
    });
    this.refresh(false);

    s.onPointerDown((x, y) => this.grab(x, y));
    s.onPointerMove((x, y) => this.drag(x, y));
    s.onPointerUp(() => this.release());
  }

  private grab(x: number, y: number): void {
    if (this.finished) return;
    let best = -1;
    let bestD = PICK_R;
    this.pos.forEach((q, i) => {
      const d = Math.hypot(q.x - x, q.y - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0) return;
    this.dragging = best;
    this.offset = { x: this.pos[best].x - x, y: this.pos[best].y - y };
    const dot = this.dots[best];
    dot.setDepth(11);
    this.stage.tween(dot, { scale: 1.22 }, 0.15, 'backOut');
    this.ctx.sfx('tap');
    this.ctx.haptic('light');
  }

  private drag(x: number, y: number): void {
    if (this.dragging < 0 || this.finished) return;
    const b = this.box;
    const q = this.pos[this.dragging];
    q.x = Math.max(b.x - 20, Math.min(b.x + b.w + 20, x + this.offset.x));
    q.y = Math.max(b.y - 20, Math.min(b.y + b.h + 20, y + this.offset.y));
    this.dots[this.dragging].x = q.x;
    this.dots[this.dragging].y = q.y;
    this.refresh(true);
  }

  private release(): void {
    if (this.dragging < 0) return;
    const dot = this.dots[this.dragging];
    dot.setDepth(10);
    this.stage.tween(dot, { scale: 1 }, 0.25, 'backOut');
    this.dragging = -1;
  }

  /** Repositions the wires, recolors them, and wins when nothing conflicts. */
  private refresh(live: boolean): void {
    const bad = conflicts(this.pos, this.edges);
    this.edges.forEach(([a, b], i) => {
      const w = this.wires[i];
      const pa = this.pos[a];
      const pb = this.pos[b];
      const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      const rot = Math.atan2(pb.y - pa.y, pb.x - pa.x);
      for (const n of [w.node, w.glow]) {
        n.x = (pa.x + pb.x) / 2;
        n.y = (pa.y + pb.y) / 2;
        n.rotation = rot;
        n.setSize(len, n === w.node ? WIRE_W : WIRE_W + 14);
      }
      const isBad = bad.has(i);
      if (isBad !== w.bad || !live) {
        w.bad = isBad;
        w.node.setFill(isBad ? NEON.red : NEON.green);
        w.glow.visible = isBad;
        if (live && !isBad) this.ctx.sfx('tick');
      }
    });
    const ratio = bad.size / Math.max(1, this.edges.length);
    this.crossPill.setSize(40 + 360 * ratio, 22);
    this.crossPill.setFill(mix(NEON.green, NEON.red, Math.min(1, ratio * 2)));
    if (live && bad.size === 0 && !this.finished) this.solved();
  }

  private solved(): void {
    const s = this.stage;
    this.release();
    this.dots.forEach((d, i) => {
      d.setStyle({ stroke: NEON.green, fill: mix(NEON.white, NEON.green, 0.3) });
      s.tween(d, { scale: 1.2 }, 0.2, 'backOut', undefined, i * 0.03);
      s.burst(d.x, d.y, NEON.green, 4, 180);
    });
    this.crossPill.setSize(400, 22);
    s.burst(s.cx, this.crossPill.y, NEON.green, 10, 300);
    this.win(this.elapsed < this.timeLimit * 0.5);
  }
}

export default defineMiniGame({
  id: 'untangle',
  name: { fr: 'Démêle les fils', en: 'Untangle' },
  category: 'logic',
  instruction: { fr: 'Démêle les fils !', en: 'Untangle the wires!' },
  help: {
    fr: 'Déplace les points pour qu’aucun fil ne croise un autre : les fils rouges se croisent.',
    en: 'Drag the dots until no wire crosses another: red wires are crossing.',
  },
  create: () => new UntangleGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  simulateDuration: (skill, d) => durationFromLimit(skill, levelParams(LEVELS, d).time, 0.4, 0.8),
  testDriver: {
    solve(game, stage, step) {
      const g = game as UntangleGame;
      step(0.4);
      // Drag every dot to its home (planar) position.
      for (let i = 0; i < g.pos.length && !g.finished; i++) {
        const from = { ...g.pos[i] };
        const to = g.puzzle.home[i];
        stage.pointerDown(from.x, from.y);
        for (let k = 1; k <= 4; k++) {
          stage.pointerMove(from.x + ((to.x - from.x) * k) / 4, from.y + ((to.y - from.y) * k) / 4);
          step(1 / 60);
        }
        stage.pointerUp(to.x, to.y);
        step(0.05);
      }
    },
    fail(game, _stage, step) {
      for (let i = 0; i < 2000 && !game.finished; i++) step(1 / 30);
    },
  },
});
