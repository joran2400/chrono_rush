import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, PolyNode, RectNode } from '../sdk/Stage';

/**
 * ESQUIVE / DODGE - slide your finger to move the ship and avoid the falling
 * walls. Survive until the end: running out of time is a WIN here.
 */
const LEVELS = [
  { duration: 6.5, fall: 600, interval: 0.75, gaps: 1 },
  { duration: 7, fall: 680, interval: 0.66, gaps: 1 },
  { duration: 7.5, fall: 760, interval: 0.58, gaps: 1 },
  { duration: 8, fall: 840, interval: 0.52, gaps: 1 },
  { duration: 8.5, fall: 920, interval: 0.47, gaps: 1 },
];

const LANES = 5;
const SHIP_SPEED = 2200;

interface Wave {
  blocks: RectNode[];
  gapLanes: number[];
  y: number;
}

export class DodgeGame extends MiniGame {
  ship!: PolyNode;
  targetX = 0;
  waves: Wave[] = [];
  private p = LEVELS[0];
  private spawnIn = 0.4;
  private lastGap = 2;
  private laneW = 144;
  private shipY = 0;
  /** Cosmetic parts that follow the ship. */
  private cockpit!: CircleNode;
  private flame!: PolyNode;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.duration;
    this.laneW = this.stage.width / LANES;
    this.shipY = this.stage.height - 110;
    for (let i = 1; i < LANES; i++) {
      this.stage.rect(i * this.laneW, this.stage.cy, 4, this.stage.height, {
        fill: NEON.panelLight,
        fillAlpha: 0.45,
        radius: 2,
      });
    }
    this.flame = this.stage.poly(this.stage.cx, this.shipY + 30, [-12, 0, 12, 0, 0, 34], {
      fill: NEON.orange,
    });
    this.ship = this.stage.poly(this.stage.cx, this.shipY, [0, -40, 34, 32, 0, 18, -34, 32], {
      fill: NEON.cyan,
      shadow: 6,
      stroke: mix(NEON.cyan, NEON.white, 0.5),
      strokeWidth: 3,
    });
    this.ship.setTag('ship');
    this.cockpit = this.stage.circle(this.stage.cx, this.shipY + 2, 10, {
      fill: NEON.white,
      shine: true,
    });
    this.ship.scale = 0.3;
    this.stage.tween(this.ship, { scale: 1 }, 0.35, 'backOut');
    this.targetX = this.ship.x;
    const follow = (x: number) => {
      if (this.stage.pointerIsDown) this.targetX = Math.max(30, Math.min(this.stage.width - 30, x));
    };
    this.stage.onPointerDown(follow);
    this.stage.onPointerMove(follow);
  }

  laneCenter(i: number): number {
    return (i + 0.5) * this.laneW;
  }

  private spawnWave(): void {
    const gaps = Math.round(this.p.gaps);
    // Next gap reachable from the previous one (max 2 lanes away).
    const g0 = Math.max(0, Math.min(LANES - 1, this.lastGap + this.rng.int(-2, 2)));
    const gapLanes = [g0];
    if (gaps > 1) gapLanes.push(g0 + 1 < LANES ? g0 + 1 : g0 - 1);
    this.lastGap = g0;
    const blocks: RectNode[] = [];
    for (let i = 0; i < LANES; i++) {
      if (gapLanes.includes(i)) continue;
      const b = this.stage.rect(this.laneCenter(i), -40, this.laneW - 16, 56, {
        fill: NEON.magenta,
        radius: 18,
        shadow: 6,
        shine: true,
      });
      b.setTag('wall');
      blocks.push(b);
    }
    this.waves.push({ blocks, gapLanes, y: -40 });
  }

  protected override step(dt: number): void {
    // Ship follows the finger at a capped speed.
    const dx = this.targetX - this.ship.x;
    const maxStep = SHIP_SPEED * dt;
    this.ship.x += Math.abs(dx) <= maxStep ? dx : Math.sign(dx) * maxStep;
    this.ship.rotation = Math.max(-0.35, Math.min(0.35, dx / 300));
    this.cockpit.x = this.ship.x + Math.sin(this.ship.rotation) * -2;
    this.cockpit.scale = this.ship.scaleX;
    this.flame.x = this.ship.x - Math.sin(this.ship.rotation) * 24;
    this.flame.rotation = this.ship.rotation;
    this.flame.scaleY = 0.75 + 0.35 * Math.abs(Math.sin(this.elapsed * 22));
    this.flame.scaleX = this.ship.scaleX;

    this.spawnIn -= dt;
    if (this.spawnIn <= 0 && this.elapsed < this.timeLimit - 0.6) {
      this.spawnWave();
      this.spawnIn = this.p.interval;
    }
    for (const w of this.waves.slice()) {
      w.y += this.p.fall * dt;
      for (const b of w.blocks) b.y = w.y;
      // Collision: ship roughly a 56x60 box.
      if (Math.abs(w.y - this.shipY) < 28 + 26) {
        const lane = Math.floor(this.ship.x / this.laneW);
        const edgeL = Math.floor((this.ship.x - 26) / this.laneW);
        const edgeR = Math.floor((this.ship.x + 26) / this.laneW);
        const blocked = [lane, edgeL, edgeR].some(
          (l) => l >= 0 && l < LANES && !w.gapLanes.includes(l),
        );
        if (blocked) {
          this.stage.burst(this.ship.x, this.shipY, NEON.cyan, 16);
          this.ship.visible = false;
          this.cockpit.visible = false;
          this.flame.visible = false;
          this.lose();
          return;
        }
      }
      if (w.y > this.stage.height + 60) {
        for (const b of w.blocks) b.destroy();
        this.waves.splice(this.waves.indexOf(w), 1);
      }
    }
  }

  protected override onTimeout(): void {
    this.win(true);
  }
}

export default defineMiniGame({
  id: 'dodge',
  name: { fr: 'Esquive', en: 'Dodge' },
  category: 'reflex',
  instruction: { fr: 'Glisse pour esquiver !', en: 'Slide to dodge!' },
  help: {
    fr: 'Fais glisser le vaisseau pour passer dans les trous des murs.',
    en: 'Drag the ship through the gaps in the falling walls.',
  },
  create: () => new DodgeGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.3),
  // Survival game: a win always lasts the full duration.
  simulateDuration: (skill, d) => levelParams(LEVELS, d).duration * (0.75 + 0.25 * skill),
  simulatePerfectRate: (skill, d) => logisticSuccess(skill, d, 1.1),
  testDriver: {
    solve(game, stage, step) {
      const g = game as DodgeGame;
      stage.pointerDown(g.ship.x, g.ship.y);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        // Aim for the gap of the nearest wave that has not passed the ship yet.
        const next = g.waves.filter((w) => w.y < g.ship.y + 50).sort((a, b) => b.y - a.y)[0];
        if (next) {
          const lane = next.gapLanes
            .slice()
            .sort(
              (a, b) => Math.abs(g.laneCenter(a) - g.ship.x) - Math.abs(g.laneCenter(b) - g.ship.x),
            )[0];
          stage.pointerMove(g.laneCenter(lane), g.ship.y);
        }
        step(1 / 60);
      }
      stage.pointerUp(g.ship.x, g.ship.y);
    },
    fail(game, stage, step) {
      const g = game as DodgeGame;
      stage.pointerDown(g.ship.x, g.ship.y);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const next = g.waves.filter((w) => w.y < g.ship.y).sort((a, b) => b.y - a.y)[0];
        if (next) {
          const wall = next.blocks.sort(
            (a, b) => Math.abs(a.x - g.ship.x) - Math.abs(b.x - g.ship.x),
          )[0];
          if (wall) stage.pointerMove(wall.x, g.ship.y);
        }
        step(1 / 60);
      }
    },
  },
});
