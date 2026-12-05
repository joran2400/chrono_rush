import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * TRANCHE / SLICE - fruits are tossed up in arcs: swipe through them to slice
 * them. Slice the quota before time runs out, but never touch a bomb.
 * `bomb` is the chance that a launched item is a bomb; `pair` the chance that
 * a volley also carries an extra bomb flying among the fruits.
 */
const LEVELS = [
  {
    quota: 6,
    time: 6.0,
    interval: 0.5,
    bomb: 0.24,
    pair: 0.2,
    size: 64,
    gravity: 1500,
    multi: 0.15,
  },
  {
    quota: 7,
    time: 6.0,
    interval: 0.45,
    bomb: 0.3,
    pair: 0.3,
    size: 60,
    gravity: 1650,
    multi: 0.25,
  },
  {
    quota: 8,
    time: 6.0,
    interval: 0.4,
    bomb: 0.35,
    pair: 0.38,
    size: 56,
    gravity: 1800,
    multi: 0.35,
  },
  {
    quota: 9,
    time: 6.5,
    interval: 0.36,
    bomb: 0.4,
    pair: 0.46,
    size: 52,
    gravity: 1950,
    multi: 0.45,
  },
  {
    quota: 10,
    time: 6.5,
    interval: 0.32,
    bomb: 0.44,
    pair: 0.54,
    size: 48,
    gravity: 2100,
    multi: 0.55,
  },
];

/** Fruits launched later than this before the end cannot count for fairness. */
const LATE_MARGIN = 0.9;
/** At least this many times the quota of fruits is always launched in time. */
const FRUIT_SURPLUS = 1.4;

interface FruitKind {
  color: number;
  flesh: number;
  leaf: boolean;
}

const FRUITS: FruitKind[] = [
  { color: NEON.red, flesh: mix(NEON.yellow, NEON.white, 0.6), leaf: true },
  { color: NEON.orange, flesh: mix(NEON.orange, NEON.white, 0.55), leaf: true },
  { color: NEON.green, flesh: mix(NEON.green, NEON.white, 0.6), leaf: false },
  { color: NEON.purple, flesh: mix(NEON.yellow, NEON.white, 0.45), leaf: true },
  { color: NEON.yellow, flesh: mix(NEON.yellow, NEON.white, 0.7), leaf: false },
  { color: NEON.magenta, flesh: mix(NEON.magenta, NEON.white, 0.65), leaf: true },
];

/** A node attached to a moving body at a local offset (rotates with it). */
interface Part {
  node: StageNode;
  lx: number;
  ly: number;
  lr: number;
}

function placeParts(parts: Part[], x: number, y: number, rot: number): void {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (const p of parts) {
    p.node.x = x + p.lx * c - p.ly * s;
    p.node.y = y + p.lx * s + p.ly * c;
    p.node.rotation = rot + p.lr;
  }
}

/** Half-disc points (flat side on the x axis, bulge towards -y). */
function halfDisc(r: number, n = 12): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = Math.PI + (i / n) * Math.PI;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return pts;
}

/** Distance from point (px, py) to segment (ax, ay)-(bx, by). */
export function segmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export interface Launch {
  t: number;
  bomb: boolean;
  kind: number;
  x: number;
  peakX: number;
  peakY: number;
}

export interface SliceItem {
  bomb: boolean;
  kind: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  r: number;
  body: CircleNode;
  parts: Part[];
  alive: boolean;
}

interface Debris {
  parts: Part[];
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  age: number;
}

export class SliceGame extends MiniGame {
  quota = 6;
  sliced = 0;
  launches: Launch[] = [];
  items: SliceItem[] = [];
  private p = LEVELS[0];
  private next = 0;
  private debris: Debris[] = [];
  private counter!: TextNode;
  private last: { x: number; y: number } | null = null;
  private missed = 0;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.time;
    this.quota = Math.round(this.p.quota);
    this.launches = this.plan();

    const { width, height } = this.stage;
    // Soft ambient blobs for depth.
    this.stage.circle(width * 0.15, height * 0.25, 220, { fill: NEON.purple, fillAlpha: 0.06 });
    this.stage.circle(width * 0.9, height * 0.7, 260, { fill: NEON.cyan, fillAlpha: 0.05 });
    const pill = this.stage.rect(this.stage.cx, 62, 210, 76, {
      fill: NEON.panel,
      radius: 38,
      shadow: 5,
      shine: true,
    });
    pill.setDepth(500);
    this.stage.circle(this.stage.cx - 62, 62, 22, { fill: NEON.red, shine: true }).setDepth(501);
    this.counter = this.stage.text(this.stage.cx + 20, 62, '', { size: 40, color: NEON.white });
    this.counter.setDepth(501);
    this.refresh();

    this.stage.onPointerDown((x, y) => {
      this.last = { x, y };
    });
    this.stage.onPointerMove((x, y) => this.swipe(x, y));
    this.stage.onPointerUp(() => {
      this.last = null;
    });
  }

  /** Pre-computes every launch so that enough fruits always fly in time. */
  private plan(): Launch[] {
    const { width, height } = this.stage;
    const r = this.p.size;
    const out: Launch[] = [];
    let t = 0.2;
    while (t < this.timeLimit - 0.5) {
      const count = this.rng.chance(this.p.multi) ? 2 : 1;
      // Extra bomb thrown among the fruits of this volley.
      const pair = t > 0.6 && this.rng.chance(this.p.pair);
      const xs: number[] = [];
      for (let i = 0; i < count + (pair ? 1 : 0); i++) {
        let x = 0;
        for (let k = 0; k < 12; k++) {
          x = this.rng.range(width * 0.16, width * 0.84);
          if (xs.every((o) => Math.abs(o - x) > r * 3)) break;
        }
        xs.push(x);
        const bomb = t > 0.6 && (i === count || this.rng.chance(this.p.bomb));
        out.push({
          t,
          bomb,
          kind: this.rng.int(0, FRUITS.length - 1),
          x,
          peakX: Math.max(r * 1.6, Math.min(width - r * 1.6, x + this.rng.range(-160, 160))),
          peakY: this.rng.range(height * 0.2, height * 0.46),
        });
      }
      t += this.p.interval * this.rng.range(0.8, 1.2);
    }
    // Fairness: enough fruits early enough, bombs never alone with nothing to cut.
    const need = Math.ceil(this.quota * FRUIT_SURPLUS);
    const inTime = () => out.filter((l) => !l.bomb && l.t < this.timeLimit - LATE_MARGIN).length;
    for (const l of out) {
      if (inTime() >= need) break;
      if (l.bomb && l.t < this.timeLimit - LATE_MARGIN) l.bomb = false;
    }
    return out;
  }

  private refresh(): void {
    this.counter.setText(`${this.sliced}/${this.quota}`);
  }

  private spawn(l: Launch): void {
    const r = this.p.size;
    const g = this.p.gravity;
    const startY = this.stage.height + r + 10;
    const vy = -Math.sqrt(2 * g * (startY - l.peakY));
    const tUp = -vy / g;
    const parts: Part[] = [];
    let body: CircleNode;
    if (l.bomb) {
      const shell = mix(NEON.bg, NEON.white, 0.14);
      body = this.stage.circle(0, 0, r * 0.92, {
        fill: shell,
        stroke: NEON.red,
        strokeWidth: 6,
        strokeAlpha: 0.9,
        shadow: 7,
        shine: true,
      });
      const cap = this.stage.rect(0, 0, r * 0.5, r * 0.3, {
        fill: mix(shell, NEON.white, 0.3),
        radius: 5,
      });
      const fuse = this.stage.rect(0, 0, 8, r * 0.45, { fill: mix(NEON.orange, NEON.bg, 0.4) });
      const spark = this.stage.star(0, 0, 6, 18, 7, { fill: NEON.yellow });
      parts.push(
        { node: body, lx: 0, ly: 0, lr: 0 },
        { node: cap, lx: 0, ly: -r * 0.92, lr: 0 },
        { node: fuse, lx: r * 0.12, ly: -r * 1.2, lr: 0.3 },
        { node: spark, lx: r * 0.2, ly: -r * 1.45, lr: 0 },
      );
      body.setTag('bomb');
    } else {
      const k = FRUITS[l.kind];
      body = this.stage.circle(0, 0, r, { fill: k.color, shadow: 7, shine: true });
      const stem = this.stage.rect(0, 0, 8, r * 0.36, {
        fill: mix(NEON.orange, NEON.bg, 0.55),
        radius: 3,
      });
      parts.push({ node: body, lx: 0, ly: 0, lr: 0 }, { node: stem, lx: 0, ly: -r * 1.02, lr: 0 });
      if (k.leaf) {
        const leaf = this.stage.poly(0, 0, [0, 0, 14, -10, 34, -6, 22, 6], {
          fill: mix(NEON.green, NEON.bg, 0.15),
        });
        parts.push({ node: leaf, lx: 4, ly: -r * 1.02, lr: -0.2 });
      }
      body.setTag('fruit');
    }
    for (const p of parts) p.node.setDepth(100);
    const item: SliceItem = {
      bomb: l.bomb,
      kind: l.kind,
      x: l.x,
      y: startY,
      vx: (l.peakX - l.x) / tUp,
      vy,
      rot: this.rng.range(-0.5, 0.5),
      spin: this.rng.range(-3, 3),
      r,
      body,
      parts,
      alive: true,
    };
    placeParts(parts, item.x, item.y, item.rot);
    this.items.push(item);
  }

  private swipe(x: number, y: number): void {
    if (!this.last || this.finished) return;
    const a = this.last;
    const len = Math.hypot(x - a.x, y - a.y);
    if (len < 6) return;
    this.trail(a.x, a.y, x, y, len);
    this.last = { x, y };
    // A bomb on the path wins over any fruit: the swipe explodes.
    for (const it of this.items) {
      if (it.alive && it.bomb && segmentDistance(it.x, it.y, a.x, a.y, x, y) < it.r * 0.85) {
        this.explode(it);
        return;
      }
    }
    const angle = Math.atan2(y - a.y, x - a.x);
    for (const it of this.items.slice()) {
      if (it.alive && !it.bomb && segmentDistance(it.x, it.y, a.x, a.y, x, y) < it.r + 8) {
        this.cut(it, angle);
        if (this.finished) return;
      }
    }
  }

  private trail(ax: number, ay: number, bx: number, by: number, len: number): void {
    const seg = this.stage.rect((ax + bx) / 2, (ay + by) / 2, len + 14, 14, {
      fill: mix(NEON.cyan, NEON.white, 0.65),
      fillAlpha: 0.9,
      radius: 7,
    });
    seg.rotation = Math.atan2(by - ay, bx - ax);
    seg.setDepth(400);
    this.stage.tween(seg, { alpha: 0, scaleY: 0.2 }, 0.22, 'quadOut', () => seg.destroy());
  }

  private removeItem(it: SliceItem): void {
    it.alive = false;
    for (const p of it.parts) p.node.destroy();
    this.items.splice(this.items.indexOf(it), 1);
  }

  private cut(it: SliceItem, angle: number): void {
    const k = FRUITS[it.kind];
    this.removeItem(it);
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    this.stage.burst(it.x, it.y, k.flesh, 10, 320);
    // Two halves fly apart, perpendicular to the cut, then fall.
    for (const side of [1, -1]) {
      const rind = this.stage.poly(0, 0, halfDisc(it.r), { fill: k.color, shadow: 5 });
      const flesh = this.stage.poly(0, 0, halfDisc(it.r * 0.8), { fill: k.flesh });
      rind.setDepth(90);
      flesh.setDepth(91);
      const rot = angle + (side === 1 ? 0 : Math.PI);
      const nx = Math.cos(angle - Math.PI / 2) * side;
      const ny = Math.sin(angle - Math.PI / 2) * side;
      const d: Debris = {
        parts: [
          { node: rind, lx: 0, ly: 0, lr: 0 },
          { node: flesh, lx: 0, ly: -1, lr: 0 },
        ],
        x: it.x + nx * 6,
        y: it.y + ny * 6,
        vx: it.vx * 0.5 + nx * 260,
        vy: Math.min(it.vy, 0) * 0.3 + ny * 260,
        rot,
        spin: side * 4,
        age: 0,
      };
      placeParts(d.parts, d.x, d.y, d.rot);
      this.debris.push(d);
    }
    this.sliced++;
    this.refresh();
    this.counter.scale = 1.35;
    this.stage.tween(this.counter, { scale: 1 }, 0.25, 'backOut');
    if (this.sliced >= this.quota) this.win(this.missed === 0);
  }

  private explode(it: SliceItem): void {
    const { x, y } = it;
    this.removeItem(it);
    this.stage.burst(x, y, NEON.orange, 16, 460);
    this.stage.burst(x, y, NEON.yellow, 10, 280);
    const flash = this.stage.circle(x, y, 40, { fill: NEON.white, fillAlpha: 0.9 });
    flash.setDepth(900);
    this.stage.tween(flash, { scale: 6, alpha: 0 }, 0.4, 'quadOut', () => flash.destroy());
    this.lose();
  }

  protected override step(dt: number): void {
    while (this.next < this.launches.length && this.launches[this.next].t <= this.elapsed) {
      this.spawn(this.launches[this.next++]);
    }
    const g = this.p.gravity;
    const bottom = this.stage.height + this.p.size * 2 + 20;
    for (const it of this.items.slice()) {
      it.vy += g * dt;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.rot += it.spin * dt;
      placeParts(it.parts, it.x, it.y, it.rot);
      if (it.bomb) {
        const spark = it.parts[3].node;
        spark.scale = 0.75 + 0.35 * Math.abs(Math.sin(this.elapsed * 22 + it.x));
      }
      if (it.vy > 0 && it.y > bottom) {
        if (!it.bomb) this.missed++;
        this.removeItem(it);
      }
    }
    for (const d of this.debris.slice()) {
      d.age += dt;
      d.vy += g * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.spin * dt;
      placeParts(d.parts, d.x, d.y, d.rot);
      const fade = Math.max(0, 1 - Math.max(0, d.age - 0.5) / 0.5);
      for (const p of d.parts) p.node.alpha = fade;
      if (fade <= 0 || d.y > bottom) {
        for (const p of d.parts) p.node.destroy();
        this.debris.splice(this.debris.indexOf(d), 1);
      }
    }
  }
}

/** Candidate swipe directions tried by the driver (short strokes through a fruit). */
const STROKES = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];

export default defineMiniGame({
  id: 'slice',
  name: { fr: 'Tranche', en: 'Slice' },
  category: 'arcade',
  instruction: { fr: 'Tranche tout sauf les bombes !', en: 'Slice fruit, avoid bombs!' },
  help: {
    fr: 'Glisse le doigt sur les fruits pour les couper. Ne touche jamais les bombes !',
    en: 'Swipe across fruits to slice them. Never touch the bombs!',
  },
  create: () => new SliceGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.27),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.95 - 0.25 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as SliceGame;
      for (let i = 0; i < 2000 && !g.finished; i++) {
        const targets = g.items
          .filter((it) => it.alive && !it.bomb && it.y > 110 && it.y < stage.height - 40)
          .sort((a, b) => b.y - a.y);
        let done = false;
        for (const it of targets) {
          for (const a of STROKES) {
            const reach = it.r + 30;
            const ax = it.x - Math.cos(a) * reach;
            const ay = it.y - Math.sin(a) * reach;
            const bx = it.x + Math.cos(a) * reach;
            const by = it.y + Math.sin(a) * reach;
            const safe = g.items.every(
              (o) => !o.alive || !o.bomb || segmentDistance(o.x, o.y, ax, ay, bx, by) > o.r + 30,
            );
            if (!safe) continue;
            stage.pointerDown(ax, ay);
            stage.pointerMove(bx, by);
            stage.pointerUp(bx, by);
            done = true;
            break;
          }
          if (done) break;
        }
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as SliceGame;
      for (let i = 0; i < 2000 && !g.finished; i++) {
        const bomb = g.items.find((it) => it.alive && it.bomb && it.y < stage.height);
        if (bomb) {
          stage.pointerDown(bomb.x - 80, bomb.y);
          stage.pointerMove(bomb.x + 80, bomb.y);
          stage.pointerUp(bomb.x + 80, bomb.y);
        }
        step(1 / 60);
      }
    },
  },
});
