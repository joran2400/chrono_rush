import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { RectNode, StageNode } from '../sdk/Stage';

/**
 * SAUT / RUNNER - a cube runs on its own: tap to jump over the spikes and
 * reach the finish line. One touch, rhythm-based (Geometry Dash-like feel).
 */
const LEVELS = [
  { speed: 540, obstacles: 6, double: 0.25, gapMin: 1.3 },
  { speed: 600, obstacles: 7, double: 0.38, gapMin: 1.22 },
  { speed: 660, obstacles: 8, double: 0.5, gapMin: 1.15 },
  { speed: 730, obstacles: 10, double: 0.62, gapMin: 1.1 },
  { speed: 800, obstacles: 12, double: 0.72, gapMin: 1.06 },
];

const JUMP_V = 1250;
const GRAVITY = 3400;
const SIZE = 60;
const SPIKE_W = 48;
const SPIKE_H = 60;
const AIRTIME = (2 * JUMP_V) / GRAVITY;

interface Obstacle {
  x: number;
  width: number;
  nodes: StageNode[];
}

export class RunnerGame extends MiniGame {
  /** Player's horizontal position on screen (fixed) and world scroll. */
  readonly px = 170;
  scroll = 0;
  y = 0;
  vy = 0;
  onGround = true;
  obstacles: Obstacle[] = [];
  speed = 400;
  finishX = 0;
  private ground = 0;
  private cube!: RectNode;
  private flag!: StageNode;
  private flagPole!: StageNode;
  private trail: RectNode[] = [];
  private jumps = 0;
  /** Cosmetic parallax hills and the cube's eyes (pure visuals). */
  private hills: RectNode[] = [];
  private eyes: StageNode[] = [];

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.speed = p.speed;
    this.ground = this.stage.height * 0.68;
    const W = this.stage.width;
    // Soft parallax hills behind the track (decor only).
    for (let i = 0; i < 4; i++) {
      const h = 120 + (i % 2) * 70;
      this.hills.push(
        this.stage.rect(i * 260 + 60, this.ground - h / 2 + 30, 220, h, {
          fill: mix(NEON.purple, NEON.bg, 0.72),
          radius: 90,
        }),
      );
    }
    this.stage.rect(W / 2, this.ground + 150, W, 300, { fill: mix(NEON.panel, NEON.bg, 0.2) });
    this.stage.rect(W / 2, this.ground + 9, W + 40, 18, {
      fill: mix(NEON.green, NEON.panel, 0.25),
      radius: 9,
      shadow: 5,
      shine: true,
    });

    // Obstacles, spaced so that every one is clearable with a single jump.
    const span = this.speed * AIRTIME;
    // First obstacle ~1.5 s away: time to read the screen.
    let x = W + 350;
    const n = Math.round(p.obstacles);
    for (let i = 0; i < n; i++) {
      const count = this.rng.chance(p.double) ? 2 : 1;
      const width = count * SPIKE_W;
      const nodes: StageNode[] = [];
      for (let k = 0; k < count; k++) {
        const s = this.stage.poly(
          0,
          this.ground - SPIKE_H / 2,
          [-SPIKE_W / 2, SPIKE_H / 2, 0, -SPIKE_H / 2, SPIKE_W / 2, SPIKE_H / 2],
          { fill: NEON.red, shadow: 4, stroke: mix(NEON.red, NEON.white, 0.45), strokeWidth: 3 },
        );
        s.data.offset = k * SPIKE_W + SPIKE_W / 2;
        nodes.push(s);
      }
      this.obstacles.push({ x, width, nodes });
      x += width + span * this.rng.range(p.gapMin, p.gapMin + 0.8);
    }
    this.finishX = x + 100;
    this.timeLimit = (this.finishX - this.px) / this.speed + 2.5;
    this.flagPole = this.stage.rect(0, this.ground - 90, 10, 180, {
      fill: NEON.white,
      radius: 5,
      shadow: 4,
    });
    this.flag = this.stage.poly(0, this.ground - 150, [0, -32, 74, 0, 0, 32], {
      fill: NEON.green,
      shadow: 5,
    });

    for (let i = 0; i < 4; i++) {
      this.trail.push(
        this.stage.rect(this.px, this.ground - SIZE / 2, SIZE * 0.7, SIZE * 0.7, {
          fill: NEON.yellow,
          fillAlpha: 0.22 - i * 0.045,
          radius: 12,
        }),
      );
    }
    this.cube = this.stage.rect(this.px, this.ground - SIZE / 2, SIZE, SIZE, {
      fill: NEON.yellow,
      radius: 16,
      shadow: 6,
      shine: true,
    });
    this.cube.setTag('cube');
    // Eyes: white sclera + dark pupil, glued to the cube in step().
    for (const r of [8, 8, 4.5, 4.5]) {
      this.eyes.push(
        this.stage.circle(this.px, this.cube.y, r, { fill: r > 5 ? NEON.white : NEON.bg }),
      );
    }
    this.cube.scale = 0.4;
    this.stage.tween(this.cube, { scale: 1 }, 0.35, 'backOut');
    this.stage.onPointerDown(() => this.jump());
    this.layout();
  }

  jump(): void {
    if (!this.onGround || this.finished) return;
    this.vy = -JUMP_V;
    this.onGround = false;
    this.jumps++;
    this.ctx.sfx('tap');
    this.cube.scaleX = 0.85;
    this.cube.scaleY = 1.15;
    this.stage.tween(this.cube, { scaleX: 1, scaleY: 1 }, 0.25, 'quadOut');
  }

  /** Keeps the eyes on the cube (they rotate with it). */
  private placeEyes(): void {
    const c = Math.cos(this.cube.rotation);
    const s = Math.sin(this.cube.rotation);
    const k = this.cube.scaleX;
    const look = this.onGround ? 0 : -2;
    const spots = [
      [5, -8],
      [20, -8],
      [7, -8 + look],
      [22, -8 + look],
    ];
    this.eyes.forEach((e, i) => {
      const [lx, ly] = spots[i];
      e.x = this.cube.x + (lx * c - ly * s) * k;
      e.y = this.cube.y + (lx * s + ly * c) * k;
      e.scale = k;
      e.visible = this.cube.visible;
    });
  }

  /** Distance from the cube's right edge to the next obstacle's left edge. */
  get nextDistance(): number {
    const right = this.scroll + this.px + SIZE / 2;
    const next = this.obstacles.find((o) => o.x + o.width > this.scroll + this.px - SIZE / 2);
    return next ? next.x - right : Infinity;
  }

  private layout(): void {
    for (const o of this.obstacles) {
      for (const n of o.nodes) n.x = o.x - this.scroll + (n.data.offset as number);
    }
    this.flagPole.x = this.finishX - this.scroll;
    this.flag.x = this.finishX - this.scroll + 4;
  }

  protected override step(dt: number): void {
    this.scroll += this.speed * dt;
    if (!this.onGround) {
      this.vy += GRAVITY * dt;
      this.y += this.vy * dt;
      this.cube.rotation += dt * 7.5;
      if (this.y >= 0) {
        this.y = 0;
        this.vy = 0;
        this.onGround = true;
        this.cube.rotation = Math.round(this.cube.rotation / (Math.PI / 2)) * (Math.PI / 2);
        // Landing squash.
        this.cube.scaleX = 1.18;
        this.cube.scaleY = 0.82;
        this.stage.tween(this.cube, { scaleX: 1, scaleY: 1 }, 0.22, 'backOut');
      }
    }
    this.cube.y = this.ground - SIZE / 2 + this.y;
    this.placeEyes();
    for (const h of this.hills) {
      h.x -= this.speed * 0.18 * dt;
      if (h.x < -120) h.x += 4 * 260;
    }
    this.trail.forEach((t, i) => {
      t.y += (this.cube.y - t.y) * Math.min(1, dt * (18 - i * 3));
      t.x = this.px - (i + 1) * 16;
      t.rotation = this.cube.rotation;
    });
    this.layout();

    // Collision with spikes (slightly forgiving hitbox).
    const left = this.scroll + this.px - SIZE / 2 + 8;
    const right = this.scroll + this.px + SIZE / 2 - 8;
    const bottom = -this.y; // height of the cube bottom above the ground
    for (const o of this.obstacles) {
      if (right > o.x + 6 && left < o.x + o.width - 6 && bottom < SPIKE_H - 14) {
        this.stage.burst(this.cube.x, this.cube.y, NEON.yellow, 16);
        this.cube.visible = false;
        for (const e of this.eyes) e.visible = false;
        this.lose();
        return;
      }
    }
    if (this.scroll + this.px >= this.finishX) {
      this.stage.burst(this.px, this.cube.y, NEON.green, 20);
      this.win(this.jumps <= this.obstacles.length);
    }
  }
}

export default defineMiniGame({
  id: 'runner',
  name: { fr: 'Saut', en: 'Jump Run' },
  category: 'arcade',
  instruction: { fr: 'Touche pour sauter !', en: 'Tap to jump!' },
  help: {
    fr: "Touche l'écran pour sauter par-dessus les pics jusqu'au drapeau.",
    en: 'Tap to jump over the spikes until you reach the flag.',
  },
  create: () => new RunnerGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.3),
  simulateDuration: (_skill, d) => {
    const p = levelParams(LEVELS, d);
    const span = p.speed * AIRTIME;
    const length = 350 + p.obstacles * (SPIKE_W * 1.3 + span * (p.gapMin + 0.4)) + 100;
    return length / p.speed;
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as RunnerGame;
      for (let i = 0; i < 4000 && !g.finished; i++) {
        if (g.onGround && g.nextDistance < g.speed * 0.05 + 16) stage.pointerDown(0, 0);
        step(1 / 120);
      }
    },
    fail(game, _stage, step) {
      // Never jump: the first spike ends the run.
      for (let i = 0; i < 4000 && !game.finished; i++) step(1 / 60);
    },
  },
});
