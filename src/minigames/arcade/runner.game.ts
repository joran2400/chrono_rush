import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, RectNode, StageNode } from '../sdk/Stage';

/**
 * SAUT / RUNNER - the hero runs on its own and speeds up: tap to jump, tap
 * again in the air for a double jump. Spikes, tall walls (double jump), pits,
 * low ceilings (do NOT double jump), tunnels (do not jump at all), rolling
 * spike balls and bobbing saws, chained tighter and faster with difficulty.
 *
 * Fairness: the course is built segment by segment around a planned sequence
 * of taps. Each segment is replayed with the real physics with every tap
 * shifted by up to +/- `tol` seconds (the timing window); a segment that does
 * not survive every variant is rebuilt. The test driver plays the plan.
 */
const LEVELS = [
  {
    speed: 560,
    accel: 0,
    segments: 5,
    tol: 0.075,
    react: 0.42,
    gap: 0.3,
    multi: 0.15,
    wall: 0,
    pit: 0.2,
    ceil: 0,
    moving: 0,
  },
  {
    speed: 620,
    accel: 15,
    segments: 6,
    tol: 0.066,
    react: 0.34,
    gap: 0.25,
    multi: 0.3,
    wall: 0.2,
    pit: 0.35,
    ceil: 0.2,
    moving: 0.15,
  },
  {
    speed: 680,
    accel: 30,
    segments: 8,
    tol: 0.058,
    react: 0.27,
    gap: 0.2,
    multi: 0.45,
    wall: 0.35,
    pit: 0.5,
    ceil: 0.35,
    moving: 0.3,
  },
  {
    speed: 740,
    accel: 45,
    segments: 9,
    tol: 0.051,
    react: 0.21,
    gap: 0.15,
    multi: 0.6,
    wall: 0.5,
    pit: 0.6,
    ceil: 0.5,
    moving: 0.45,
  },
  {
    speed: 800,
    accel: 60,
    segments: 10,
    tol: 0.045,
    react: 0.16,
    gap: 0.11,
    multi: 0.75,
    wall: 0.65,
    pit: 0.7,
    ceil: 0.65,
    moving: 0.6,
  },
];

/** Physics (heights in virtual units above the ground, y up). */
const G = 3800;
const JUMP_V = 1200;
const DJUMP_V = 1050;
/** Single jump: time to apex, apex height, total air time. */
const APEX_T = JUMP_V / G;
const APEX_H = (JUMP_V * JUMP_V) / (2 * G);
const AIRTIME = 2 * APEX_T;
/** Player hitbox (square), smaller than the drawn avatar (radius 30). */
const HB = 48;
const AV_R = 30;
const PX = 170;
const SPIKE_W = 46;
const SPIKE_H = 60;
const SUB = 1 / 240;

export type HazardKind = 'spike' | 'wall' | 'pit' | 'ceil' | 'roller' | 'saw';

export interface Hazard {
  kind: HazardKind;
  /** World x of the left edge (fixed hazards) or of the centre (saw). */
  x: number;
  w: number;
  /** spike / wall: height; ceil: height of its lowest point. */
  h: number;
  /** roller: centre x at t = 0 and leftward speed. */
  x0: number;
  v: number;
  r: number;
  /** saw: centre height = lo + (hi - lo) * (1 - cos(2pi (t - phase) / period)) / 2. */
  lo: number;
  hi: number;
  period: number;
  phase: number;
  nodes: StageNode[];
}

interface Body {
  y: number;
  vy: number;
  air: boolean;
  /** Double jump still available. */
  dbl: boolean;
  dead: boolean;
}

type SegKind =
  'spike' | 'double' | 'wall' | 'pit' | 'bigpit' | 'ceil' | 'tunnel' | 'roller' | 'saw';

function hazard(kind: HazardKind, fields: Partial<Hazard>): Hazard {
  return {
    kind,
    x: 0,
    w: 0,
    h: 0,
    x0: 0,
    v: 0,
    r: 0,
    lo: 0,
    hi: 0,
    period: 1,
    phase: 0,
    nodes: [],
    ...fields,
  };
}

function sawY(h: Hazard, t: number): number {
  return h.lo + ((h.hi - h.lo) * (1 - Math.cos((2 * Math.PI * (t - h.phase)) / h.period))) / 2;
}

function rollerX(h: Hazard, t: number): number {
  return h.x0 - h.v * t;
}

function leftEdge(h: Hazard, t: number): number {
  if (h.kind === 'roller') return rollerX(h, t) - h.r;
  if (h.kind === 'saw') return h.x - h.r;
  return h.x;
}

function rightEdge(h: Hazard, t: number): number {
  if (h.kind === 'roller') return rollerX(h, t) + h.r;
  if (h.kind === 'saw') return h.x + h.r;
  return h.x + h.w;
}

/** Hitbox [x1, x2, y1, y2] of a hazard at time t (pits have none: no ground instead). */
function hitbox(h: Hazard, t: number): [number, number, number, number] | null {
  switch (h.kind) {
    case 'spike':
      return [h.x + 6, h.x + h.w - 6, 0, h.h - 14];
    case 'wall':
      return [h.x + 4, h.x + h.w - 4, 0, h.h - 4];
    case 'ceil':
      return [h.x + 6, h.x + h.w - 6, h.h + 10, 1e9];
    case 'roller': {
      const cx = rollerX(h, t);
      return [cx - h.r * 0.75, cx + h.r * 0.75, 0, h.r * 1.6];
    }
    case 'saw': {
      const cy = sawY(h, t);
      const k = h.r * 0.72;
      return [h.x - k, h.x + k, cy - k, cy + k];
    }
    default:
      return null;
  }
}

function hits(hz: readonly Hazard[], X: number, y: number, t: number): boolean {
  const x1 = X - HB / 2;
  const x2 = X + HB / 2;
  for (const h of hz) {
    const b = hitbox(h, t);
    if (b && x2 > b[0] && x1 < b[1] && y + HB > b[2] && y < b[3]) return true;
  }
  return false;
}

function groundAt(pits: readonly Hazard[], X: number): boolean {
  for (const p of pits) if (X > p.x + 8 && X < p.x + p.w - 8) return false;
  return true;
}

function press(b: Body): boolean {
  if (b.dead) return false;
  if (!b.air) {
    b.vy = JUMP_V;
    b.air = true;
    return true;
  }
  if (b.dbl) {
    b.vy = DJUMP_V;
    b.dbl = false;
    return true;
  }
  return false;
}

function physics(b: Body, pits: readonly Hazard[], X: number, dt: number): void {
  const ground = groundAt(pits, X);
  if (!b.air) {
    if (ground) return;
    b.air = true;
    b.vy = 0;
  }
  b.vy -= G * dt;
  b.y += b.vy * dt;
  if (b.y <= 0 && b.vy < 0 && ground && b.y > -24) {
    b.y = 0;
    b.vy = 0;
    b.air = false;
    b.dbl = true;
  }
  if (b.y < -30) b.dead = true;
}

const newBody = (): Body => ({ y: 0, vy: 0, air: false, dbl: true, dead: false });

export class RunnerGame extends MiniGame {
  /** Planned tap times (seconds since start): the driver plays exactly these. */
  plan: number[] = [];
  hazards: Hazard[] = [];
  /** Kinds of the generated segments (tests / debugging). */
  segments: SegKind[] = [];
  body: Body = newBody();
  speed = 560;
  accel = 0;
  tol = 0.07;
  finishX = 0;
  jumps = 0;
  private t = 0;
  private pending = 0;
  private ground = 0;
  private avatar!: AvatarNode;
  private flag!: StageNode;
  private flagPole!: StageNode;
  private trail: StageNode[] = [];
  private hills: RectNode[] = [];
  private streaks: RectNode[] = [];
  private progress!: RectNode;
  private pits: Hazard[] = [];
  private p = LEVELS[0];

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.speed = this.p.speed;
    this.accel = this.p.accel;
    this.tol = this.p.tol;
    this.ground = this.stage.height * 0.68;
    this.generate();
    this.pits = this.hazards.filter((h) => h.kind === 'pit');
    this.draw();
    this.stage.onPointerDown(() => {
      if (!this.finished) this.pending++;
    });
    this.layout();
  }

  /** World distance scrolled at time t (the run keeps speeding up). */
  scrollAt(t: number): number {
    return this.speed * t + 0.5 * this.accel * t * t;
  }

  /** World x of the player's centre at time t. */
  X(t: number): number {
    return this.scrollAt(t) + PX;
  }

  // --- Course generation -------------------------------------------------------

  private generate(): void {
    const rng = this.rng;
    const d = Math.min(1, this.difficulty);
    let tS = 1.25 - 0.3 * d;
    const n = Math.round(this.p.segments);
    let prev: SegKind | null = null;
    for (let i = 0; i < n; i++) {
      let kind: SegKind = i === 0 ? 'spike' : this.pickKind(rng);
      if (kind === prev && kind !== 'spike') kind = this.pickKind(rng);
      let seg: { hz: Hazard[]; presses: number[]; end: number } | null = null;
      for (let attempt = 0; attempt < 12 && !seg; attempt++) {
        const k: SegKind = attempt < 8 ? kind : 'spike';
        const built = this.build(k, tS + (attempt >= 10 ? 0.3 : 0), rng);
        if (!built) continue;
        const end = this.verify(built.hz, built.presses, tS);
        if (end > 0) {
          seg = { ...built, end };
          kind = k;
        }
      }
      if (!seg) continue;
      this.hazards.push(...seg.hz);
      this.plan.push(...seg.presses);
      this.segments.push(kind);
      prev = kind;
      tS = seg.end + this.p.react + rng.range(0, this.p.gap);
    }
    this.plan.sort((a, b) => a - b);
    const finishT = tS + 0.3;
    this.finishX = this.X(finishT);
    this.timeLimit = finishT + 1.5;
  }

  private pickKind(rng: Rng): SegKind {
    const p = this.p;
    const table: Array<[SegKind, number]> = [
      ['spike', 1],
      ['double', p.multi],
      ['wall', p.wall],
      ['bigpit', p.wall * 0.7],
      ['pit', p.pit],
      ['ceil', p.ceil],
      ['tunnel', p.ceil * 0.8],
      ['roller', p.moving],
      ['saw', p.moving],
    ];
    let total = 0;
    for (const [, w] of table) total += w;
    let r = rng.range(0, total);
    for (const [k, w] of table) {
      r -= w;
      if (r < 0) return k;
    }
    return 'spike';
  }

  private spikes(xCenter: number, count: number): Hazard {
    return hazard('spike', { x: xCenter - (count * SPIKE_W) / 2, w: count * SPIKE_W, h: SPIKE_H });
  }

  private spikeCount(rng: Rng): number {
    return rng.int(1, Math.min(3, 1 + Math.round(this.difficulty * 2)));
  }

  /** Obstacle-free flight from the ground with the given taps. */
  private flight(presses: number[], t0: number): { apexT: number; apexH: number; land: number } {
    const b = newBody();
    let t = t0;
    let i = 0;
    let apexT = t0;
    let apexH = 0;
    while (t < t0 + 4) {
      while (i < presses.length && presses[i] <= t) {
        press(b);
        i++;
      }
      t += SUB;
      physics(b, [], 0, SUB);
      if (b.y > apexH) {
        apexH = b.y;
        apexT = t;
      }
      if (i >= presses.length && !b.air) return { apexT, apexH, land: t };
    }
    return { apexT, apexH, land: t };
  }

  /** Builds one segment whose first tap / hazard comes after tS. */
  private build(kind: SegKind, tS: number, rng: Rng): { hz: Hazard[]; presses: number[] } | null {
    const tol = this.tol;
    const td = tS + 0.08 + rng.range(0, 0.15);
    const X = (t: number) => this.X(t);
    switch (kind) {
      case 'spike': {
        const tp = td;
        return {
          hz: [this.spikes(X(tp + APEX_T) + rng.range(-12, 12), this.spikeCount(rng))],
          presses: [tp],
        };
      }
      case 'double': {
        const groups = this.difficulty > 0.6 && rng.chance(0.4) ? 3 : 2;
        const hz: Hazard[] = [];
        const presses: number[] = [];
        let tp = td;
        for (let g = 0; g < groups; g++) {
          presses.push(tp);
          hz.push(this.spikes(X(tp + APEX_T), rng.int(1, 2)));
          tp += AIRTIME + 2 * tol + rng.range(0.03, 0.06 + this.p.react * 0.5);
        }
        return { hz, presses };
      }
      case 'wall': {
        const presses = [td, td + rng.range(0.18, 0.3)];
        const f = this.flight(presses, td);
        const w = rng.int(44, 64);
        const hMax = f.apexH - 50;
        if (hMax < APEX_H + 22) return null;
        const h = rng.range(APEX_H + 20, hMax);
        return { hz: [hazard('wall', { x: X(f.apexT) - w / 2, w, h })], presses };
      }
      case 'pit': {
        const tp = td;
        const a = X(tp + tol) + 12;
        const b = X(tp + AIRTIME - tol) - 12;
        const w = (b - a) * rng.range(0.55, 0.9);
        if (w < 90) return null;
        const x = a + rng.range(0, b - a - w);
        return { hz: [hazard('pit', { x, w })], presses: [tp] };
      }
      case 'bigpit': {
        const presses = [td, td + rng.range(0.25, 0.4)];
        const f = this.flight(presses, td);
        const a = X(td + tol) + 12;
        const b = X(f.land - 2 * tol) - 12;
        const w = (b - a) * rng.range(0.85, 1);
        if (w < 150) return null;
        return { hz: [hazard('pit', { x: a, w })], presses };
      }
      case 'ceil': {
        const tp = td;
        const hz = [this.spikes(X(tp + APEX_T), this.spikeCount(rng))];
        const x = X(tp) + 4;
        const w = X(tp + AIRTIME + tol) + rng.range(20, 90) - x;
        hz.push(hazard('ceil', { x, w, h: APEX_H + HB + rng.range(24, 40) }));
        return { hz, presses: [tp] };
      }
      case 'tunnel': {
        const len = rng.range(0.4, 0.85);
        const x = X(td) + 10;
        const w = X(td + len) - x;
        const hz = [hazard('ceil', { x, w, h: HB + rng.range(24, 40) })];
        const presses: number[] = [];
        if (rng.chance(0.75)) {
          const tp = td + len + (HB / 2 + 22) / this.speed + tol + rng.range(0, 0.08);
          presses.push(tp);
          hz.push(this.spikes(X(tp + APEX_T), rng.int(1, 2)));
        }
        return { hz, presses };
      }
      case 'roller': {
        const tp = td + 0.1;
        const tm = tp + APEX_T * rng.range(0.9, 1.1);
        const v = rng.range(150, 220 + 120 * this.difficulty);
        const r = 28;
        return { hz: [hazard('roller', { x0: X(tm) + v * tm, v, r })], presses: [tp] };
      }
      case 'saw': {
        const r = 30;
        const period = rng.range(1.5, 1.1 - 0.15 * this.difficulty);
        const lo = r + 4;
        const hi = rng.range(195, 235);
        if (rng.chance(0.5)) {
          // Stay on the ground: the saw is up when you pass under it.
          const tm = td + 0.35;
          return {
            hz: [hazard('saw', { x: X(tm), r, lo, hi, period, phase: tm - period / 2 })],
            presses: [],
          };
        }
        const tp = td;
        const tm = tp + APEX_T;
        return {
          hz: [hazard('saw', { x: X(tm), r, lo, hi, period, phase: tm })],
          presses: [tp],
        };
      }
    }
  }

  /**
   * Replays a segment with every tap shifted within the timing window.
   * Returns the time the player is safely past it (on the ground), or -1.
   */
  private verify(hz: Hazard[], presses: number[], tS: number): number {
    const start = this.X(tS) + HB / 2 + 12;
    for (const h of hz) if (leftEdge(h, tS) < start) return -1;
    const steps = presses.length >= 3 ? [-1, 0, 1] : [-1, -0.5, 0, 0.5, 1];
    let combos: number[][] = [[]];
    for (let i = 0; i < presses.length; i++) {
      const next: number[][] = [];
      for (const c of combos) for (const s of steps) next.push([...c, s * this.tol]);
      combos = next;
    }
    let end = 0;
    for (const c of combos) {
      const r = this.replay(
        hz,
        presses.map((p, i) => p + c[i]),
        tS,
      );
      if (r < 0) return -1;
      end = Math.max(end, r);
    }
    return end;
  }

  private replay(hz: Hazard[], taps: number[], tS: number): number {
    const presses = taps.slice().sort((a, b) => a - b);
    const pits = hz.filter((h) => h.kind === 'pit');
    const b = newBody();
    let t = tS - 0.05;
    let i = 0;
    const tMax = (presses.length ? presses[presses.length - 1] : tS) + 3;
    while (t < tMax) {
      while (i < presses.length && presses[i] <= t) {
        press(b);
        i++;
      }
      t += SUB;
      const X = this.X(t);
      physics(b, pits, X, SUB);
      if (b.dead || hits(hz, X, b.y, t)) return -1;
      if (i >= presses.length && !b.air && hz.every((h) => rightEdge(h, t) < X - HB / 2 - 4)) {
        return t;
      }
    }
    return -1;
  }

  // --- Drawing ------------------------------------------------------------------

  private draw(): void {
    const s = this.stage;
    const W = s.width;
    const gy = this.ground;
    for (let i = 0; i < 4; i++) {
      const h = 120 + (i % 2) * 70;
      this.hills.push(
        s.rect(i * 260 + 60, gy - h / 2 + 30, 220, h, {
          fill: mix(NEON.purple, NEON.bg, 0.72),
          radius: 90,
        }),
      );
    }
    for (let i = 0; i < 6; i++) {
      const st = s.rect(this.rng.range(0, W), this.rng.range(gy - 420, gy - 40), 90, 4, {
        fill: NEON.white,
        fillAlpha: 0.09,
        radius: 2,
      });
      this.streaks.push(st);
    }
    s.rect(W / 2, gy + 150, W, 300, { fill: mix(NEON.panel, NEON.bg, 0.2) });
    s.rect(W / 2, gy + 9, W + 40, 18, {
      fill: mix(NEON.green, NEON.panel, 0.25),
      radius: 9,
      shadow: 5,
      shine: true,
    });
    // Progress bar to the flag.
    s.rect(W / 2, 34, W - 120, 12, { fill: NEON.panel, radius: 6 }).setDepth(50);
    this.progress = s.rect(60, 34, 1, 12, { fill: NEON.green, radius: 6 }).setDepth(51);

    for (const h of this.hazards) this.drawHazard(h);

    this.flagPole = s.rect(0, gy - 90, 10, 180, { fill: NEON.white, radius: 5, shadow: 4 });
    this.flag = s.poly(0, gy - 150, [0, -32, 74, 0, 0, 32], { fill: NEON.green, shadow: 5 });
    this.flagPole.setDepth(8);
    this.flag.setDepth(8);

    for (let i = 0; i < 4; i++) {
      this.trail.push(
        s
          .circle(PX, gy - AV_R, AV_R * (0.6 - i * 0.1), {
            fill: NEON.cyan,
            fillAlpha: 0.22 - i * 0.045,
          })
          .setDepth(19),
      );
    }
    this.avatar = s.avatar(PX, gy - AV_R, AV_R);
    this.avatar.setDepth(20).setTag('player');
    this.avatar.scale = 0.4;
    s.tween(this.avatar, { scale: 1 }, 0.35, 'backOut');
  }

  private drawHazard(h: Hazard): void {
    const s = this.stage;
    const gy = this.ground;
    const add = (n: StageNode, dx: number) => {
      n.data.dx = dx;
      n.setDepth(h.kind === 'pit' ? 5 : 10).setTag(h.kind);
      h.nodes.push(n);
    };
    const spikeStyle = {
      fill: NEON.red,
      shadow: 4,
      stroke: mix(NEON.red, NEON.white, 0.45),
      strokeWidth: 3,
    };
    switch (h.kind) {
      case 'spike': {
        const n = Math.round(h.w / SPIKE_W);
        for (let k = 0; k < n; k++) {
          const sp = s.poly(
            0,
            gy - h.h / 2,
            [-SPIKE_W / 2, h.h / 2, 0, -h.h / 2, SPIKE_W / 2, h.h / 2],
            spikeStyle,
          );
          add(sp, k * SPIKE_W + SPIKE_W / 2);
        }
        break;
      }
      case 'wall': {
        add(
          s.rect(0, gy - h.h / 2 + 8, h.w, h.h - 16, {
            fill: mix(NEON.orange, NEON.panel, 0.35),
            radius: 8,
            shadow: 5,
            stroke: NEON.orange,
            strokeWidth: 3,
          }),
          h.w / 2,
        );
        for (let k = 0; k < 2; k++) {
          const sw = h.w / 2;
          add(
            s.poly(0, gy - h.h + 10, [-sw / 2, 10, 0, -12, sw / 2, 10], spikeStyle),
            sw / 2 + k * sw,
          );
        }
        break;
      }
      case 'pit': {
        add(s.rect(0, gy + 150, h.w, 320, { fill: NEON.bg }), h.w / 2);
        const n = Math.max(1, Math.floor(h.w / 40));
        for (let k = 0; k < n; k++) {
          const sp = s.poly(0, gy + 180, [-18, 18, 0, -18, 18, 18], {
            fill: mix(NEON.red, NEON.bg, 0.35),
          });
          add(sp, ((k + 0.5) * h.w) / n);
        }
        break;
      }
      case 'ceil': {
        const bottom = gy - h.h - 22;
        add(
          s.rect(0, bottom - 400, h.w, 800, {
            fill: mix(NEON.purple, NEON.panel, 0.55),
            stroke: NEON.purple,
            strokeWidth: 3,
            radius: 10,
          }),
          h.w / 2,
        );
        const n = Math.max(1, Math.round(h.w / 40));
        const sw = h.w / n;
        for (let k = 0; k < n; k++) {
          add(
            s.poly(0, bottom + 11, [-sw / 2, -11, sw / 2, -11, 0, 11], {
              fill: mix(NEON.red, NEON.magenta, 0.4),
            }),
            (k + 0.5) * sw,
          );
        }
        break;
      }
      case 'roller': {
        add(s.star(0, gy - h.r, 9, h.r + 8, h.r - 4, spikeStyle), 0);
        add(s.circle(0, gy - h.r, h.r * 0.45, { fill: mix(NEON.red, NEON.bg, 0.4) }), 0);
        break;
      }
      case 'saw': {
        add(
          s.rect(0, gy - (h.lo + h.hi) / 2, 6, h.hi - h.lo + 20, {
            fill: NEON.dim,
            fillAlpha: 0.3,
            radius: 3,
          }),
          0,
        );
        add(
          s.star(0, gy - h.lo, 10, h.r + 6, h.r - 5, {
            fill: mix(NEON.orange, NEON.yellow, 0.25),
            shadow: 5,
          }),
          0,
        );
        add(s.circle(0, gy - h.lo, 9, { fill: mix(NEON.orange, NEON.bg, 0.3) }), 0);
        break;
      }
    }
  }

  private layout(): void {
    const t = this.t;
    const scroll = this.scrollAt(t);
    const W = this.stage.width;
    for (const h of this.hazards) {
      let base = h.x;
      if (h.kind === 'roller') base = rollerX(h, t);
      const sx = base - scroll;
      const vis = sx > -h.w - 220 && sx < W + 220;
      h.nodes.forEach((n, i) => {
        n.visible = vis;
        n.x = sx + (n.data.dx as number);
        if (h.kind === 'roller') n.rotation = -rollerX(h, t) / h.r;
        if (h.kind === 'saw' && i > 0) {
          n.y = this.ground - sawY(h, t);
          if (i === 1) n.rotation = t * 9;
        }
      });
    }
    this.flagPole.x = this.finishX - scroll;
    this.flag.x = this.finishX - scroll + 4;
    const ratio = Math.min(1, (this.X(t) - PX) / Math.max(1, this.finishX - PX));
    const full = W - 120;
    this.progress.setSize(Math.max(12, full * ratio), 12);
    this.progress.x = 60 + this.progress.w / 2;
  }

  /** Distance from the player to the next hazard (mood). */
  private danger(): number {
    const X = this.X(this.t);
    let best = Infinity;
    for (const h of this.hazards) {
      const l = leftEdge(h, this.t) - (X + HB / 2);
      if (rightEdge(h, this.t) > X - HB / 2 && l < best) best = Math.max(0, l);
    }
    return best;
  }

  protected override step(dt: number): void {
    const n = Math.max(1, Math.ceil(dt / SUB - 1e-6));
    const sub = dt / n;
    const b = this.body;
    for (let k = 0; k < n; k++) {
      while (this.pending > 0) {
        this.pending--;
        const wasAir = b.air;
        if (press(b)) this.onJump(wasAir);
      }
      const wasAir = b.air;
      this.t += sub;
      const X = this.X(this.t);
      physics(b, this.pits, X, sub);
      if (wasAir && !b.air) this.onLand();
      if (b.dead) return this.crash(true);
      if (hits(this.hazards, X, b.y, this.t)) return this.crash(false);
      if (X >= this.finishX) {
        this.layout();
        this.placeAvatar(dt);
        this.avatar.mood = 'happy';
        this.stage.burst(PX, this.avatar.y, NEON.green, 20);
        this.win(this.jumps <= this.plan.length);
        return;
      }
    }
    this.placeAvatar(dt);
    for (const h of this.hills) {
      h.x -= this.speed * 0.18 * dt;
      if (h.x < -120) h.x += 4 * 260;
    }
    const v = this.speed + this.accel * this.t;
    for (const st of this.streaks) {
      st.x -= v * 1.4 * dt;
      if (st.x < -60) st.x += this.stage.width + 120;
    }
    this.layout();
  }

  private placeAvatar(dt: number): void {
    const b = this.body;
    const a = this.avatar;
    a.y = this.ground - b.y - AV_R;
    if (!b.air) a.rotation = 0;
    else if (b.dbl) a.rotation = Math.max(-0.35, Math.min(0.35, -b.vy / 3000));
    const near = this.danger();
    a.mood = b.air ? 'happy' : near < 140 ? 'scared' : 'idle';
    this.trail.forEach((tn, i) => {
      tn.y += (a.y - tn.y) * Math.min(1, dt * (18 - i * 3));
      tn.x = PX - (i + 1) * 15;
    });
  }

  private onJump(double: boolean): void {
    this.jumps++;
    this.ctx.sfx(double ? 'whoosh' : 'tap');
    const a = this.avatar;
    if (double) {
      this.stage.burst(PX, a.y + AV_R, NEON.cyan, 8, 200);
      this.stage.tween(a, { rotation: a.rotation - Math.PI * 2 }, 0.35, 'quadOut');
    } else {
      a.scaleX = 0.85;
      a.scaleY = 1.15;
      this.stage.tween(a, { scaleX: 1, scaleY: 1 }, 0.25, 'quadOut');
    }
  }

  private onLand(): void {
    const a = this.avatar;
    a.rotation = 0;
    a.scaleX = 1.18;
    a.scaleY = 0.82;
    this.stage.tween(a, { scaleX: 1, scaleY: 1 }, 0.22, 'backOut');
  }

  private crash(fell: boolean): void {
    this.layout();
    this.placeAvatar(0);
    const a = this.avatar;
    a.mood = 'sad';
    this.stage.burst(PX, a.y, NEON.red, 14);
    for (const tn of this.trail) tn.visible = false;
    if (fell) this.stage.tween(a, { y: a.y + 260, alpha: 0 }, 0.6, 'quadIn');
    else this.stage.tween(a, { rotation: -1.4, y: a.y + 10 }, 0.4, 'quadOut');
    this.lose();
  }
}

export default defineMiniGame({
  id: 'runner',
  name: { fr: 'Saut', en: 'Jump Run' },
  category: 'arcade',
  instruction: { fr: 'Touche pour sauter !', en: 'Tap to jump!' },
  help: {
    fr: 'Touche pour sauter, retouche en l’air pour un double saut. Gare aux plafonds !',
    en: 'Tap to jump, tap again mid-air to double jump. Mind the ceilings!',
  },
  create: () => new RunnerGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.6),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    const total = 1.2 + p.segments * (AIRTIME + 0.25 + p.react + p.gap / 2) + 1.5;
    return total * (0.55 + 0.45 * logisticSuccess(skill, d, 1.6));
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as RunnerGame;
      let k = 0;
      for (let i = 0; i < 20000 && !g.finished; i++) {
        while (k < g.plan.length && g.elapsed >= g.plan[k] - 1e-9) {
          stage.pointerDown(stage.cx, stage.cy);
          stage.pointerUp(stage.cx, stage.cy);
          k++;
        }
        step(1 / 240);
      }
    },
    fail(game, _stage, step) {
      // Never jump: the first spikes end the run.
      for (let i = 0; i < 6000 && !game.finished; i++) step(1 / 60);
    },
  },
});
