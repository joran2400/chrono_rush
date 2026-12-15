import type { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * DINO RUN - the player's hero runs on its own (T-Rex game style) and speeds
 * up. Tap anywhere to jump over cacti and rocks, swipe down (and hold) to duck
 * under low birds; high birds pass overhead only if you stay on the ground.
 * Survive until the time runs out; any hit is a failure.
 *
 * Fairness: obstacles are laid out on a timeline with the real jump physics.
 * The generator tracks the earliest moment the runner can be back on the
 * ground (taking off as early as possible over each cactus) and only places an
 * obstacle when it can still be handled with `SLACK` seconds to spare, plus a
 * human margin per level. Fast-falling (duck in the air) only helps.
 */
const LEVELS = [
  {
    speed: 480,
    accel: 0.15,
    time: 7,
    first: 1.3,
    margin: 0.55,
    spread: 0.55,
    low: 0.15,
    high: 0,
    cluster: 1.4,
  },
  {
    speed: 540,
    accel: 0.2,
    time: 7.5,
    first: 1.2,
    margin: 0.46,
    spread: 0.5,
    low: 0.22,
    high: 0.1,
    cluster: 2,
  },
  {
    speed: 600,
    accel: 0.25,
    time: 8,
    first: 1.1,
    margin: 0.38,
    spread: 0.45,
    low: 0.26,
    high: 0.14,
    cluster: 2.4,
  },
  {
    speed: 660,
    accel: 0.3,
    time: 8.5,
    first: 1.05,
    margin: 0.31,
    spread: 0.4,
    low: 0.3,
    high: 0.17,
    cluster: 2.8,
  },
  {
    speed: 720,
    accel: 0.35,
    time: 9,
    first: 1.0,
    margin: 0.25,
    spread: 0.35,
    low: 0.33,
    high: 0.2,
    cluster: 3,
  },
];

/** Jump physics (virtual units, seconds). */
export const JUMP_V = 1250;
export const GRAVITY = 3800;
export const AIRTIME = (2 * JUMP_V) / GRAVITY;
/** A held press with no swipe down jumps after this delay (s); releasing jumps at once. */
const INTENT = 0.06;
/** Vertical drag (virtual px) that counts as a swipe. */
const SWIPE = 28;
/** Gravity multiplier while ducking in the air (fast fall). */
const FAST_FALL = 2.8;
/** Runner: screen x, avatar radius, hitbox half width and heights. */
export const PX = 170;
const R = 40;
export const HW = 26;
export const STAND_H = 72;
export const DUCK_H = 42;
const GROUND = mix(NEON.panel, NEON.bg, 0.35);
/** Collision forgiveness on each obstacle side. */
const SHRINK = 5;
/** Seconds to spare for a perfect player (the generator's guarantee). */
export const SLACK = 0.07;
/** Driver safety when taking off as early as possible. */
export const SAFE = 0.03;

export type ObstacleKind = 'cactus' | 'low' | 'high';
export interface Obstacle {
  kind: ObstacleKind;
  /** World x of the left edge, width. */
  x: number;
  w: number;
  /** Vertical span above the ground (lo = 0 for ground obstacles). */
  lo: number;
  hi: number;
  /** Time at which its left edge reaches the runner's hitbox. */
  t: number;
  /** Cactus count (1..3), 0 for a rock / bird. */
  count: number;
  nodes: StageNode[] | null;
}

/** Time to rise to height h after a take-off. */
export const riseTime = (h: number) =>
  (JUMP_V - Math.sqrt(JUMP_V * JUMP_V - 2 * GRAVITY * h)) / GRAVITY;
/** Time to come back down to height h after a take-off. */
export const fallTime = (h: number) =>
  (JUMP_V + Math.sqrt(JUMP_V * JUMP_V - 2 * GRAVITY * h)) / GRAVITY;

export interface RunPlan {
  v0: number;
  /** Speed gain per second. */
  a: number;
  duration: number;
  obstacles: Obstacle[];
}

/** World distance covered after t seconds. */
export const travelled = (plan: RunPlan, t: number) => plan.v0 * t + (plan.a * t * t) / 2;
export const speedAt = (plan: RunPlan, t: number) => plan.v0 + plan.a * t;

/** Builds a fair obstacle course (see the fairness note at the top). */
export function planRun(rng: Rng, p: (typeof LEVELS)[number]): RunPlan {
  const plan: RunPlan = {
    v0: p.speed,
    a: (p.speed * p.accel) / p.time,
    duration: p.time,
    obstacles: [],
  };
  const maxCluster = Math.max(1, Math.min(3, Math.floor(p.cluster)));
  let free = 0; // earliest time the runner can be on the ground
  let t = p.first;
  for (let i = 0; i < 80; i++) {
    const roll = rng.next();
    const kind: ObstacleKind =
      i === 0 ? 'cactus' : roll < p.low ? 'low' : roll < p.low + p.high ? 'high' : 'cactus';
    let w = 64;
    let lo = 0;
    let hi: number;
    let count = 0;
    if (kind === 'cactus') {
      if (rng.chance(0.3)) {
        w = 46;
        hi = rng.range(50, 60); // rock
      } else {
        count = rng.int(1, maxCluster);
        w = 34 + (count - 1) * 30;
        hi = rng.range(66, 92);
      }
    } else if (kind === 'low') {
      lo = 54;
      hi = 98;
    } else {
      lo = 112;
      hi = 160;
    }
    const need = kind === 'cactus' ? free + riseTime(hi) + SLACK : free + SLACK;
    t = Math.max(t, need);
    const dur = (w + 2 * HW) / speedAt(plan, t);
    if (t + dur > p.time - 0.3) break;
    plan.obstacles.push({
      kind,
      x: travelled(plan, t) + PX + HW,
      w,
      lo,
      hi,
      t,
      count,
      nodes: null,
    });
    if (kind === 'cactus') {
      // Earliest take-off still clearing the back edge, then the landing.
      const takeoff = Math.max(free, t + dur - fallTime(hi) + SAFE);
      free = takeoff + AIRTIME;
    } else free = Math.max(free, t + dur);
    t += dur + p.margin + rng.range(0, p.spread);
  }
  return plan;
}

export class DinoRunGame extends MiniGame {
  plan!: RunPlan;
  scroll = 0;
  speed = 0;
  /** Altitude of the runner's feet above the ground, vertical speed (up > 0). */
  alt = 0;
  vy = 0;
  onGround = true;
  duckHeld = false;
  groundY = 0;
  private avatar!: AvatarNode;
  private shadow!: CircleNode;
  private groundTop!: RectNode;
  private groundBody!: RectNode;
  private pebbles: RectNode[] = [];
  private hills: RectNode[] = [];
  private clouds: StageNode[][] = [];
  private hints: StageNode[] = [];
  private meter!: TextNode;
  private actions = 0;
  private puffClock = 0;
  private downY = 0;
  private pointerMode: 'none' | 'pending' | 'jump' | 'duck' = 'none';
  /** When the current press started (it jumps after INTENT unless swiped down). */
  private downAt = 0;

  protected setup(): void {
    const s = this.stage;
    const p = levelParams(LEVELS, this.difficulty);
    this.plan = planRun(this.rng, p);
    this.timeLimit = p.time;
    this.speed = p.speed;
    const W = s.width;
    const H = s.height;
    const gy = Math.round(H * 0.6);
    this.groundY = gy;

    // Sky: sun + far hills + clouds (decor, parallax).
    s.circle(W - 120, gy - 450, 120, { fill: NEON.yellow, fillAlpha: 0.08 }).setDepth(1);
    s.circle(W - 120, gy - 450, 62, {
      fill: mix(NEON.yellow, NEON.orange, 0.3),
      shine: true,
    }).setDepth(1);
    for (let i = 0; i < 4; i++) {
      const h = 110 + (i % 2) * 80;
      const hill = s.rect(i * 260 + 80, gy - h / 2 + 40, 240, h, {
        fill: mix(NEON.purple, NEON.bg, 0.7),
        radius: 100,
      });
      hill.setDepth(2);
      this.hills.push(hill);
    }
    for (let i = 0; i < 3; i++) {
      const cx = 120 + i * 260 + this.rng.range(-40, 40);
      const cy = gy - 230 - (i % 2) * 170 - this.rng.range(0, 25);
      const body = s.rect(cx, cy, 130, 40, { fill: NEON.white, fillAlpha: 0.16, radius: 20 });
      const puff = s.circle(cx - 12, cy - 18, 28, { fill: NEON.white, fillAlpha: 0.16 });
      body.setDepth(2);
      puff.setDepth(2);
      this.clouds.push([body, puff]);
    }

    // Ground: the lower part is the "duck" zone.
    this.groundBody = s.rect(W / 2, (gy + H) / 2, W, H - gy, {
      fill: GROUND,
    });
    this.groundBody.setDepth(3);
    this.groundTop = s.rect(W / 2, gy + 6, W + 40, 12, {
      fill: mix(NEON.green, NEON.panel, 0.3),
      radius: 6,
      shine: true,
    });
    this.groundTop.setDepth(4);
    for (let i = 0; i < 8; i++) {
      const pb = s.rect(
        i * 100 + this.rng.range(0, 60),
        gy + 24 + this.rng.range(0, 50),
        14 + this.rng.range(0, 18),
        6,
        {
          fill: mix(NEON.panelLight, NEON.panel, 0.3),
          radius: 3,
        },
      );
      pb.setDepth(4);
      this.pebbles.push(pb);
    }

    // Control hints (fade out after the start): tap = jump, swipe down = duck.
    const fr = this.ctx.lang === 'fr';
    const hint = (y: number, up: boolean, label: string): StageNode[] => {
      const k = up ? 1 : -1;
      const arrow = s.poly(s.cx - 150, y, [-24, 14 * k, 0, -16 * k, 24, 14 * k], {
        fill: up ? NEON.green : NEON.cyan,
      });
      const txt = s.text(s.cx + 30, y, label, { size: 32, color: NEON.white });
      return [arrow, txt];
    };
    const upY = Math.max(150, gy - 320);
    const downY = Math.round((gy + 20 + H) / 2);
    this.hints = [
      ...hint(upY, true, fr ? 'Tape : saute' : 'Tap: jump'),
      ...hint(downY, false, fr ? 'Glisse ↓ : baisse-toi' : 'Swipe ↓: duck'),
    ];
    for (const h of this.hints) {
      h.setDepth(5);
      s.tween(h, { alpha: 0 }, 0.6, 'quadIn', () => h.destroy(), 2.4);
    }

    this.meter = s.text(W - 90, 60, '00000', { size: 30, color: NEON.dim, align: 'right' });
    this.meter.setDepth(50);

    this.shadow = s.circle(PX, gy + 4, R * 0.9, { fill: NEON.bg, fillAlpha: 0.4 });
    this.shadow.scaleY = 0.22;
    this.shadow.setDepth(19);
    this.avatar = s.avatar(PX, gy - R, R);
    this.avatar.setDepth(30).setTag('runner');

    // Anywhere on screen: a tap (or swipe up) jumps, a swipe down ducks while held.
    // A press waits a few ms (INTENT) for a swipe down before it becomes a jump.
    s.onPointerDown((_x, y) => {
      this.downY = y;
      this.downAt = this.elapsed;
      this.pointerMode = 'pending';
    });
    s.onPointerMove((_x, y) => {
      if (this.pointerMode === 'none') return;
      if (this.pointerMode !== 'duck' && y - this.downY > SWIPE) {
        this.pointerMode = 'duck';
        this.downY = y;
        this.setDuck(true);
      } else if (this.pointerMode !== 'jump' && this.downY - y > SWIPE) {
        this.pointerMode = 'jump';
        this.downY = y;
        this.setDuck(false);
        this.jump();
      }
    });
    s.onPointerUp(() => {
      const tap = this.pointerMode === 'pending';
      this.pointerMode = 'none';
      this.setDuck(false);
      if (tap) this.jump();
    });
    this.layout();
  }

  get obstacles(): Obstacle[] {
    return this.plan.obstacles;
  }

  get ducking(): boolean {
    return this.duckHeld && this.onGround;
  }

  private setDuck(on: boolean): void {
    if (this.finished || on === this.duckHeld) return;
    this.duckHeld = on;
    if (on) {
      this.actions++;
      this.ctx.sfx('whoosh');
      this.groundBody.setFill(mix(GROUND, NEON.panelLight, 0.35));
    } else this.groundBody.setFill(GROUND);
  }

  jump(): void {
    if (this.finished || !this.onGround) return;
    this.onGround = false;
    this.vy = JUMP_V;
    this.actions++;
    this.ctx.sfx('tap');
    this.avatar.scaleX = 0.85;
    this.avatar.scaleY = 1.15;
  }

  /** Creates the nodes of an obstacle entering the screen. */
  private build(o: Obstacle): StageNode[] {
    const s = this.stage;
    const gy = this.groundY;
    const nodes: StageNode[] = [];
    if (o.kind === 'cactus' && o.count === 0) {
      const h = o.hi;
      const rock = s.poly(
        0,
        gy - h / 2,
        [-23, h / 2, -19, -h * 0.1, -6, -h / 2, 12, -h * 0.42, 22, -h * 0.05, 23, h / 2],
        {
          fill: mix(NEON.purple, NEON.dim, 0.45),
          shadow: 5,
          stroke: mix(NEON.purple, NEON.white, 0.4),
          strokeWidth: 3,
        },
      );
      rock.data.dx = 23;
      nodes.push(rock);
    } else if (o.kind === 'cactus') {
      for (let k = 0; k < o.count; k++) {
        const h = o.hi * (k === 1 ? 0.84 : 1);
        const cx = 17 + k * 30;
        const green = mix(NEON.green, NEON.bg, k === 1 ? 0.2 : 0);
        const trunk = s.rect(0, gy - h / 2, 22, h, {
          fill: green,
          radius: 11,
          shine: true,
          shadow: 4,
        });
        trunk.data.dx = cx;
        // Two L-shaped arms (elbow + upright), at different heights.
        for (const sgn of [-1, 1]) {
          const ey = gy - h * (sgn > 0 ? 0.42 : 0.56);
          const elbow = s.rect(0, ey, 15, 9, { fill: green, radius: 4.5 });
          elbow.data.dx = cx + sgn * 9;
          const up = s.rect(0, ey - h * 0.13, 9, h * 0.28, { fill: green, radius: 4.5 });
          up.data.dx = cx + sgn * 13;
          nodes.push(elbow, up);
        }
        nodes.push(trunk);
      }
    } else {
      const low = o.kind === 'low';
      const col = low ? NEON.magenta : NEON.cyan;
      const cy = gy - (o.lo + o.hi) / 2;
      const body = s.circle(0, cy, 22, { fill: col, shine: true, shadow: 4 });
      body.scaleX = 1.35;
      body.data.dx = 34;
      const wing = s.poly(0, cy - 6, [-18, 0, 14, 0, -4, -30], { fill: mix(col, NEON.white, 0.3) });
      wing.data.dx = 36;
      wing.data.wing = true;
      const beak = s.poly(0, cy + 2, [0, -6, 14, 0, 0, 6], { fill: NEON.yellow });
      beak.data.dx = 4;
      beak.rotation = Math.PI;
      const eye = s.circle(0, cy - 6, 4.5, { fill: NEON.bg });
      eye.data.dx = 20;
      nodes.push(body, wing, beak, eye);
    }
    for (const n of nodes) n.setDepth(20).setTag('obstacle', { kind: o.kind });
    return nodes;
  }

  private layout(): void {
    const W = this.stage.width;
    for (const o of this.plan.obstacles) {
      const sx = o.x - this.scroll;
      if (!o.nodes) {
        if (sx < W + 80 && sx + o.w > -80) o.nodes = this.build(o);
        else continue;
      }
      if (sx + o.w < -80) {
        for (const n of o.nodes) n.destroy();
        o.nodes = [];
        continue;
      }
      for (const n of o.nodes) {
        n.x = sx + (n.data.dx as number);
        if (n.data.wing) n.scaleY = 0.35 + 0.65 * Math.abs(Math.sin(this.elapsed * 11 + o.x));
      }
    }
  }

  /** Runner hitbox (feet altitude, top altitude). */
  private hitbox(): [number, number] {
    return [this.alt, this.alt + (this.ducking ? DUCK_H : STAND_H)];
  }

  protected override step(dt: number): void {
    const s = this.stage;
    if (this.pointerMode === 'pending' && this.elapsed - this.downAt >= INTENT) {
      this.pointerMode = 'jump';
      this.jump();
    }
    this.scroll = travelled(this.plan, this.elapsed);
    this.speed = speedAt(this.plan, this.elapsed);

    // Physics.
    if (!this.onGround) {
      this.vy -= GRAVITY * (this.duckHeld ? FAST_FALL : 1) * dt;
      this.alt += this.vy * dt;
      if (this.alt <= 0) {
        this.alt = 0;
        this.vy = 0;
        this.onGround = true;
        this.avatar.scaleX = 1.2;
        this.avatar.scaleY = 0.8;
        s.burst(PX, this.groundY - 6, mix(NEON.green, NEON.white, 0.5), 6, 150);
      }
    }

    // Collisions.
    const [bottom, top] = this.hitbox();
    const left = this.scroll + PX - HW;
    const right = this.scroll + PX + HW;
    for (const o of this.plan.obstacles) {
      if (o.x > right + 20) break;
      if (right <= o.x + SHRINK || left >= o.x + o.w - SHRINK) continue;
      const hit = o.lo === 0 ? bottom < o.hi - 4 : top > o.lo + 2 && bottom < o.hi - 2;
      if (hit) {
        this.avatar.mood = 'scared';
        s.burst(PX, this.groundY - bottom - R, NEON.red, 14, 280);
        this.layout();
        this.lose();
        return;
      }
    }

    // Visuals.
    const ducking = this.ducking;
    const a = this.avatar;
    const targetX = ducking ? 1.2 : this.onGround ? 1 : 0.92;
    const targetY = ducking ? 0.6 : this.onGround ? 1 : 1.08;
    const k = Math.min(1, dt * 16);
    a.scaleX += (targetX - a.scaleX) * k;
    a.scaleY += (targetY - a.scaleY) * k;
    const bob = this.onGround && !ducking ? Math.abs(Math.sin(this.elapsed * 15)) * 6 : 0;
    a.y = this.groundY - this.alt - R * a.scaleY - bob;
    a.rotation = this.onGround ? Math.sin(this.elapsed * 15) * 0.05 : -0.12;
    this.shadow.scaleX = Math.max(0.35, 1 - this.alt / 300);
    this.shadow.alpha = Math.max(0.2, 1 - this.alt / 260);
    if (this.onGround && !ducking) {
      this.puffClock += dt;
      if (this.puffClock > 0.2) {
        this.puffClock = 0;
        const puff = s.circle(PX - 20, this.groundY - 8, 7, {
          fill: mix(NEON.dim, NEON.white, 0.4),
          fillAlpha: 0.5,
        });
        puff.setDepth(18);
        s.tween(
          puff,
          { x: PX - 90, y: this.groundY - 22, alpha: 0, scale: 1.8 },
          0.45,
          'quadOut',
          () => puff.destroy(),
        );
      }
    }
    const W = s.width;
    for (const h of this.hills) {
      h.x -= this.speed * 0.15 * dt;
      if (h.x < -130) h.x += 4 * 260;
    }
    for (const c of this.clouds) {
      for (const n of c) n.x -= (this.speed * 0.05 + 10) * dt;
      if (c[0].x < -90) for (const n of c) n.x += W + 180;
    }
    for (const pb of this.pebbles) {
      pb.x -= this.speed * dt;
      if (pb.x < -20) pb.x += 800;
    }
    this.meter.setText(String(Math.floor(this.scroll / 40)).padStart(5, '0'));
    this.layout();
  }

  protected override onTimeout(): void {
    this.avatar.mood = 'happy';
    this.stage.burst(PX, this.avatar.y, NEON.green, 18, 300);
    this.win(this.actions <= this.plan.obstacles.length + 1);
  }
}

/** Driver decision helpers (also used by the tests). */
export function upcoming(g: DinoRunGame): Obstacle | undefined {
  const left = g.scroll + PX - HW;
  return g.obstacles.find((o) => o.x + o.w > left);
}

export default defineMiniGame({
  id: 'dino-run',
  name: { fr: 'Dino Run', en: 'Dino Run' },
  category: 'arcade',
  instruction: { fr: 'Tape pour sauter, glisse ↓ baisse-toi', en: 'Tap: jump. Swipe ↓: duck!' },
  help: {
    fr: 'Tape l’écran pour sauter les cactus. Glisse vers le bas et maintiens sous les oiseaux.',
    en: 'Tap anywhere to jump cacti. Swipe down and hold to duck under birds.',
  },
  create: () => new DinoRunGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.3),
  simulateDuration: (skill, d) =>
    levelParams(LEVELS, d).time * (0.55 + 0.45 * logisticSuccess(skill, d, 1.3)),
  testDriver: {
    solve(game, stage, step) {
      const g = game as DinoRunGame;
      const jumpY = g.groundY - 250;
      const duckY = g.groundY + 150;
      let holding = false;
      const duck = () => {
        stage.pointerDown(stage.cx, duckY - 60);
        stage.pointerMove(stage.cx, duckY);
      };
      for (let i = 0; i < 4000 && !g.finished; i++) {
        const o = upcoming(g);
        let wantDuck = false;
        if (o && g.onGround) {
          const left = g.scroll + PX - HW;
          const right = g.scroll + PX + HW;
          if (o.kind === 'cactus') {
            // Take off as early as possible while still clearing its back edge.
            const toBack = (o.x + o.w - left) / g.speed;
            if (toBack <= fallTime(o.hi) - SAFE) {
              if (holding) stage.pointerUp(stage.cx, duckY);
              holding = false;
              stage.pointerDown(stage.cx, jumpY);
              stage.pointerUp(stage.cx, jumpY);
            }
          } else if (o.kind === 'low') {
            wantDuck = (o.x - right) / g.speed <= 0.12;
          }
        }
        if (g.onGround && wantDuck && !holding) {
          duck();
          holding = true;
        } else if (g.onGround && !wantDuck && holding) {
          stage.pointerUp(stage.cx, duckY);
          holding = false;
        }
        step(1 / 120);
      }
      if (holding) stage.pointerUp(stage.cx, duckY);
    },
    fail(game, _stage, step) {
      // Never jump: the first cactus ends the run.
      for (let i = 0; i < 4000 && !game.finished; i++) step(1 / 60);
    },
  },
});
