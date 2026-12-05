import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode } from '../sdk/Stage';

/**
 * SPIRALE INFERNALE / SPIRAL HELL - a turret in the middle of the screen fires
 * rotating spirals, alternating rings and aimed fans. Drag anywhere to steer
 * your dot (relative drag: the finger never hides it). Survive.
 *
 * Fairness / readability: patterns are announced by the turret (it swells and
 * takes the colour of the next pattern during a short pause), the player can
 * never enter the turret's zone, bullets are spaced so that the gaps at the
 * player's usual distance are several times the (tiny) hitbox, and the
 * test driver proves over many seeds that a path exists.
 */
const LEVELS = [
  {
    duration: 6,
    speed: 250,
    arms: 3,
    emit: 0.15,
    twist: 1.5,
    ring: 14,
    ringEvery: 0.55,
    fan: 3,
    phase: 1.9,
    ramp: 0.25,
  },
  {
    duration: 6.5,
    speed: 275,
    arms: 3,
    emit: 0.14,
    twist: 1.7,
    ring: 16,
    ringEvery: 0.5,
    fan: 3,
    phase: 1.8,
    ramp: 0.27,
  },
  {
    duration: 7,
    speed: 300,
    arms: 3.5,
    emit: 0.13,
    twist: 1.9,
    ring: 17,
    ringEvery: 0.46,
    fan: 5,
    phase: 1.7,
    ramp: 0.29,
  },
  {
    duration: 7.5,
    speed: 320,
    arms: 4,
    emit: 0.125,
    twist: 2.05,
    ring: 18,
    ringEvery: 0.42,
    fan: 5,
    phase: 1.6,
    ramp: 0.31,
  },
  {
    duration: 8,
    speed: 340,
    arms: 4,
    emit: 0.12,
    twist: 2.2,
    ring: 20,
    ringEvery: 0.38,
    fan: 5,
    phase: 1.5,
    ramp: 0.33,
  },
];

type Pattern = 'spiral' | 'rings' | 'fan' | 'flower';

/** Player hitbox (tiny, bullet-hell style) and bullet hitbox. */
const PLAYER_HIT = 7;
const BULLET_R = 11;
const BULLET_HIT = 9;
const MAX_SPEED = 1500;
const PAUSE = 0.32;
/** The player cannot come closer than this to the turret. */
const KEEP_OUT = 150;

export interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  node: CircleNode;
  grazed: boolean;
}

export class SpiralHellGame extends MiniGame {
  bullets: Bullet[] = [];
  px = 0;
  py = 0;
  /** Where the drag wants the dot (the dot follows at a capped speed). */
  tx = 0;
  ty = 0;
  turretX = 0;
  turretY = 0;
  private p = LEVELS[0];
  private lastX = 0;
  private lastY = 0;
  /** The player's hero (drawn larger than its tiny bullet-hell hitbox). */
  private dot!: AvatarNode;
  private halo!: CircleNode;
  private trail: CircleNode[] = [];
  private hist: Array<{ x: number; y: number }> = [];
  private turret!: PolyNode;
  private turretCore!: CircleNode;
  private patterns: Pattern[] = [];
  private phaseIdx = -1;
  private phaseStart = 0;
  private emitIn = 0;
  private ringIn = 0;
  private ringFlip = false;
  private aim = 0;
  private spinDir = 1;
  private color: number = NEON.magenta;
  private grazeCooldown = 0;

  protected setup(): void {
    const s = this.stage;
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.duration;
    this.turretX = s.cx;
    this.turretY = s.height * 0.34;
    this.px = this.tx = s.cx;
    this.py = this.ty = s.height * 0.78;

    const pool: Pattern[] =
      this.difficulty < 0.3 ? ['spiral', 'rings', 'fan'] : ['spiral', 'rings', 'fan', 'flower'];
    let last: Pattern | null = null;
    for (let i = 0; i < 12; i++) {
      const choices = pool.filter((q) => q !== last);
      last = i === 0 ? 'spiral' : this.rng.pick(choices);
      this.patterns.push(last);
    }

    s.circle(this.turretX, this.turretY, KEEP_OUT, {
      fill: NEON.panel,
      fillAlpha: 0.45,
      stroke: NEON.panelLight,
      strokeWidth: 4,
      strokeAlpha: 0.6,
    }).setDepth(1);
    this.turret = s.regular(this.turretX, this.turretY, 6, 54, {
      fill: mix(NEON.panelLight, NEON.white, 0.12),
      shadow: 8,
    });
    this.turret.setDepth(60);
    this.turretCore = s.circle(this.turretX, this.turretY, 28, {
      fill: this.color,
      shine: true,
    });
    this.turretCore.setDepth(61);
    this.turret.scale = 0;
    s.tween(this.turret, { scale: 1 }, 0.35, 'backOut');

    for (let i = 0; i < 4; i++) {
      const t = s.circle(this.px, this.py, 12 - i * 2, {
        fill: NEON.cyan,
        fillAlpha: 0.3 - i * 0.06,
      });
      t.setDepth(48);
      this.trail.push(t);
    }
    this.halo = s.circle(this.px, this.py, 30, { fill: NEON.cyan, fillAlpha: 0.2 });
    this.halo.setDepth(49);
    this.dot = s.avatar(this.px, this.py, 20);
    this.dot.setDepth(50).setTag('player');

    s.onPointerDown((x, y) => {
      this.lastX = x;
      this.lastY = y;
    });
    s.onPointerMove((x, y) => {
      if (!s.pointerIsDown) return;
      const c = this.clampPos(this.tx + (x - this.lastX), this.ty + (y - this.lastY));
      this.tx = c.x;
      this.ty = c.y;
      this.lastX = x;
      this.lastY = y;
    });
    this.nextPhase();
  }

  /** Keeps a point inside the arena and out of the turret zone. */
  clampPos(x: number, y: number): { x: number; y: number } {
    const s = this.stage;
    x = Math.max(22, Math.min(s.width - 22, x));
    y = Math.max(22, Math.min(s.height - 22, y));
    const dx = x - this.turretX;
    const dy = y - this.turretY;
    const d = Math.hypot(dx, dy);
    if (d < KEEP_OUT + 14) {
      const k = (KEEP_OUT + 14) / Math.max(1, d);
      x = this.turretX + (d < 1 ? 0 : dx * k);
      y = this.turretY + (d < 1 ? KEEP_OUT + 14 : dy * k);
    }
    return { x, y };
  }

  speedFactor(): number {
    return 1 + this.p.ramp * Math.min(1, this.elapsed / this.timeLimit);
  }

  get pattern(): Pattern {
    return this.patterns[Math.min(this.patterns.length - 1, Math.max(0, this.phaseIdx))];
  }

  private nextPhase(): void {
    this.phaseIdx++;
    this.phaseStart = this.elapsed;
    this.emitIn = PAUSE;
    this.ringIn = PAUSE;
    this.spinDir = this.rng.chance(0.5) ? 1 : -1;
    this.aim = this.rng.range(0, Math.PI * 2);
    this.color = DISTINCT[(this.phaseIdx * 3 + 1) % DISTINCT.length];
    if (this.color === NEON.cyan) this.color = NEON.magenta;
    this.turretCore.setFill(this.color);
    // Telegraph: the turret swells before the new pattern starts.
    this.turret.scale = 1.3;
    this.stage.tween(this.turret, { scale: 1 }, PAUSE, 'backOut');
    if (this.phaseIdx > 0) this.ctx.sfx('tick');
  }

  private fireBullet(angle: number, speed: number, color: number): void {
    const x = this.turretX + Math.cos(angle) * 46;
    const y = this.turretY + Math.sin(angle) * 46;
    const node = this.stage.circle(x, y, BULLET_R, {
      fill: color,
      stroke: mix(color, NEON.white, 0.7),
      strokeWidth: 3,
      shine: true,
    });
    node.setDepth(30).setTag('bullet');
    this.bullets.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      node,
      grazed: false,
    });
  }

  private emit(dt: number): void {
    const p = this.p;
    const sf = this.speedFactor();
    const speed = p.speed * sf;
    const arms = Math.round(p.arms);
    this.emitIn -= dt;
    this.ringIn -= dt;
    switch (this.pattern) {
      case 'spiral':
        this.aim += this.spinDir * p.twist * dt;
        if (this.emitIn <= 0) {
          this.emitIn += p.emit;
          for (let i = 0; i < arms; i++)
            this.fireBullet(this.aim + (i * Math.PI * 2) / arms, speed, this.color);
        }
        break;
      case 'flower':
        // Two counter-rotating spirals with fewer arms each.
        this.aim += p.twist * 0.8 * dt;
        if (this.emitIn <= 0) {
          this.emitIn += p.emit * 1.5;
          const a = Math.max(2, arms - 1);
          for (let i = 0; i < a; i++) {
            const base = (i * Math.PI * 2) / a;
            this.fireBullet(base + this.aim, speed * 0.95, this.color);
            this.fireBullet(base - this.aim + Math.PI / a, speed * 0.95, NEON.yellow);
          }
        }
        break;
      case 'rings':
        if (this.ringIn <= 0) {
          this.ringIn += p.ringEvery;
          const m = Math.round(p.ring);
          // Each ring is offset by half a slot: weave between them.
          const off = (this.ringFlip ? 0.5 : 0) * ((Math.PI * 2) / m) + this.aim;
          this.ringFlip = !this.ringFlip;
          for (let i = 0; i < m; i++)
            this.fireBullet(off + (i * Math.PI * 2) / m, speed * 0.9, this.color);
        }
        break;
      case 'fan':
        if (this.ringIn <= 0) {
          this.ringIn += p.ringEvery * 0.9;
          const f = Math.round(p.fan);
          const at = Math.atan2(this.py - this.turretY, this.px - this.turretX);
          // A slow background ring keeps the player moving.
          for (let i = 0; i < f; i++)
            this.fireBullet(at + (i - (f - 1) / 2) * 0.17, speed * 1.1, this.color);
          for (let i = 0; i < 8; i++)
            this.fireBullet(at + Math.PI / 8 + (i * Math.PI) / 4, speed * 0.7, NEON.orange);
        }
        break;
    }
  }

  protected override step(dt: number): void {
    const s = this.stage;
    const t = this.elapsed;
    // Dot follows the drag target at a capped speed.
    const dx = this.tx - this.px;
    const dy = this.ty - this.py;
    const d = Math.hypot(dx, dy);
    const max = MAX_SPEED * dt;
    if (d > max) {
      this.px += (dx / d) * max;
      this.py += (dy / d) * max;
    } else {
      this.px = this.tx;
      this.py = this.ty;
    }
    // Slide around the turret zone instead of cutting through it.
    const c = this.clampPos(this.px, this.py);
    this.px = c.x;
    this.py = c.y;
    this.dot.x = this.halo.x = this.px;
    this.dot.y = this.halo.y = this.py;
    this.halo.scale = 1 + 0.15 * Math.sin(t * 10);
    this.hist.unshift({ x: this.px, y: this.py });
    if (this.hist.length > 12) this.hist.pop();
    this.trail.forEach((n, i) => {
      const h = this.hist[Math.min(this.hist.length - 1, (i + 1) * 2)];
      n.x = h.x;
      n.y = h.y;
    });

    this.turret.rotation += dt * (this.pattern === 'spiral' ? this.spinDir * 3 : 1.2);
    if (t - this.phaseStart >= this.p.phase) this.nextPhase();
    if (t < this.timeLimit - 0.25) this.emit(dt);
    this.grazeCooldown -= dt;

    const hit = PLAYER_HIT + BULLET_HIT;
    let scared = false;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.node.x = b.x;
      b.node.y = b.y;
      const bd = Math.hypot(b.x - this.px, b.y - this.py);
      if (bd < hit) {
        s.burst(this.px, this.py, NEON.cyan, 18);
        s.burst(b.x, b.y, b.node.style.fill ?? NEON.white, 6);
        this.halo.visible = false;
        for (const n of this.trail) n.visible = false;
        this.dot.mood = 'sad';
        s.tween(this.dot, { rotation: 2.5, scale: 0.8 }, 0.5, 'quadOut');
        this.lose();
        return;
      }
      if (bd < hit + 55) scared = true;
      if (!b.grazed && bd < hit + 22) {
        b.grazed = true;
        if (this.grazeCooldown <= 0) {
          this.grazeCooldown = 0.15;
          s.burst((b.x + this.px) / 2, (b.y + this.py) / 2, NEON.white, 3, 110);
        }
      }
      if (b.x < -30 || b.x > s.width + 30 || b.y < -30 || b.y > s.height + 30) {
        b.node.destroy();
        this.bullets.splice(i, 1);
      }
    }
    this.dot.mood = scared ? 'scared' : 'idle';
  }

  protected override onTimeout(): void {
    for (const b of this.bullets) {
      const n = b.node;
      this.stage.tween(n, { scale: 0, alpha: 0 }, 0.2, 'quadIn', () => n.destroy());
    }
    this.bullets = [];
    this.stage.burst(this.px, this.py, NEON.green, 12);
    this.dot.mood = 'happy';
    this.win(true);
  }
}

/**
 * Bot: tries constant-velocity moves over a short horizon and keeps the one
 * with the largest clearance from every bullet (bullets fly straight).
 */
function bestMove(
  g: SpiralHellGame,
  w: number,
  h: number,
  memo: { k: number },
): { x: number; y: number } {
  const HORIZON = 0.45;
  const near = g.bullets.filter((b) => Math.hypot(b.x - g.px, b.y - g.py) < 420);
  const homeX = w / 2;
  const homeY = h * 0.8;
  // Future bullet positions, computed once per sample time.
  const taus: number[] = [];
  for (let tau = 1 / 30; tau <= HORIZON; tau += 1 / 30) taus.push(tau);
  const fut = taus.map((tau) => near.flatMap((b) => [b.x + b.vx * tau, b.y + b.vy * tau]));
  let best = { x: g.px, y: g.py };
  let bestScore = -Infinity;
  let bestK = 0;
  for (let k = 0; k <= 48; k++) {
    let vx = 0;
    let vy = 0;
    if (k > 0) {
      const a = ((k % 16) / 16) * Math.PI * 2;
      const sp = MAX_SPEED * [0.25, 0.55, 0.95][Math.floor((k - 1) / 16)];
      vx = Math.cos(a) * sp;
      vy = Math.sin(a) * sp;
    }
    let min2 = (80 + BULLET_HIT) ** 2;
    taus.forEach((tau, j) => {
      const p = g.clampPos(g.px + vx * Math.min(tau, 0.2), g.py + vy * Math.min(tau, 0.2));
      const f = fut[j];
      for (let i = 0; i < f.length; i += 2) {
        const dx = f[i] - p.x;
        const dy = f[i + 1] - p.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < min2) min2 = d2;
      }
    });
    const clear = Math.sqrt(min2) - BULLET_HIT;
    const end = g.clampPos(g.px + vx * 0.2, g.py + vy * 0.2);
    const score =
      Math.min(clear, 60) * 10 -
      Math.hypot(end.x - homeX, end.y - homeY) * 0.05 -
      Math.max(0, 40 - Math.min(end.x, w - end.x, h - end.y)) * 2 +
      (k === memo.k ? 25 : 0); // hysteresis: no dithering
    if (score > bestScore) {
      bestScore = score;
      bestK = k;
      // Move one frame along the chosen velocity (the model the bot scored).
      best = g.clampPos(g.px + vx / 60, g.py + vy / 60);
    }
  }
  memo.k = bestK;
  return best;
}

export default defineMiniGame({
  id: 'spiral-hell',
  name: { fr: 'Spirale infernale', en: 'Spiral Hell' },
  category: 'dodge',
  instruction: { fr: 'Glisse entre les tirs !', en: 'Slide between the bullets!' },
  help: {
    fr: 'Fais glisser ton doigt pour guider le point entre les tirs.',
    en: 'Drag anywhere to steer the dot between the bullets.',
  },
  create: () => new SpiralHellGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  simulateDuration: (skill, d) =>
    levelParams(LEVELS, d).duration * (0.5 + 0.5 * logisticSuccess(skill, d, 1.25)),
  simulatePerfectRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  testDriver: {
    solve(game, stage, step) {
      const g = game as SpiralHellGame;
      let fx = stage.cx;
      let fy = stage.height - 40;
      const memo = { k: 0 };
      stage.pointerDown(fx, fy);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const want = bestMove(g, stage.width, stage.height, memo);
        fx += want.x - g.tx;
        fy += want.y - g.ty;
        stage.pointerMove(fx, fy);
        step(1 / 60);
      }
      stage.pointerUp(fx, fy);
    },
    fail(game, stage, step) {
      const g = game as SpiralHellGame;
      let fx = stage.cx;
      let fy = stage.height - 40;
      stage.pointerDown(fx, fy);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        // Walk into the closest incoming bullet.
        const b = g.bullets
          .slice()
          .sort(
            (a, c) => Math.hypot(a.x - g.px, a.y - g.py) - Math.hypot(c.x - g.px, c.y - g.py),
          )[0];
        const goal = b ? g.clampPos(b.x, b.y) : { x: g.turretX, y: g.turretY };
        fx += goal.x - g.tx;
        fy += goal.y - g.ty;
        stage.pointerMove(fx, fy);
        step(1 / 60);
      }
    },
  },
});
