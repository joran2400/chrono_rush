import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { NEON } from '../sdk/palette';
import type { PolyNode, TextNode } from '../sdk/Stage';

/**
 * AIGUILLE / NEEDLE - a needle spins around a dial: tap while it is inside
 * the green zone. Several hits at higher levels (zone moves, direction flips).
 */
const LEVELS = [
  { speed: 150, zone: 70, hits: 1, time: 6 },
  { speed: 200, zone: 55, hits: 2, time: 8 },
  { speed: 250, zone: 45, hits: 2, time: 8 },
  { speed: 310, zone: 34, hits: 3, time: 9 },
  { speed: 380, zone: 24, hits: 3, time: 9 },
];

const DEG = Math.PI / 180;

/** Normalizes an angle (deg) into [0, 360). */
const norm = (a: number) => ((a % 360) + 360) % 360;

export class NeedleGame extends MiniGame {
  angle = 0;
  zoneCenter = 0;
  zoneHalf = 30;
  hits = 0;
  needed = 1;
  private dir = 1;
  private speed = 0;
  private radius = 230;
  private zone!: PolyNode;
  private needle!: PolyNode;
  private counter!: TextNode;
  private perfectSoFar = true;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.speed = p.speed;
    this.zoneHalf = p.zone / 2;
    this.needed = Math.round(p.hits);
    this.timeLimit = p.time;
    const { cx, cy } = this.stage;
    this.radius = Math.min(260, this.stage.width * 0.36);
    this.stage.circle(cx, cy, this.radius + 26, {
      fill: NEON.panel,
      stroke: NEON.purple,
      strokeWidth: 6,
    });
    this.zone = this.stage.poly(cx, cy, [], { fill: NEON.green, fillAlpha: 0.9 });
    this.stage.circle(cx, cy, this.radius - 50, { fill: NEON.bg });
    this.needle = this.stage.poly(cx, cy, [-9, 0, 0, -this.radius - 10, 9, 0], {
      fill: NEON.yellow,
    });
    this.stage.circle(cx, cy, 22, { fill: NEON.yellow });
    this.counter = this.stage.text(cx, cy + this.radius + 110, '', { size: 44, color: NEON.dim });
    this.angle = this.rng.range(0, 360);
    this.placeZone();
    // Tap anywhere.
    this.stage.onPointerDown(() => this.press());
  }

  private placeZone(): void {
    // Far enough from the needle so it cannot be hit instantly.
    this.zoneCenter = norm(this.angle + this.dir * this.rng.range(110, 250));
    const pts: number[] = [];
    const steps = 16;
    const r1 = this.radius - 50;
    const r2 = this.radius + 18;
    for (let i = 0; i <= steps; i++) {
      const a = (this.zoneCenter - this.zoneHalf + (2 * this.zoneHalf * i) / steps - 90) * DEG;
      pts.push(Math.cos(a) * r2, Math.sin(a) * r2);
    }
    for (let i = steps; i >= 0; i--) {
      const a = (this.zoneCenter - this.zoneHalf + (2 * this.zoneHalf * i) / steps - 90) * DEG;
      pts.push(Math.cos(a) * r1, Math.sin(a) * r1);
    }
    this.zone.points = pts;
    this.zone.dirty = true;
    this.counter.setText(this.needed > 1 ? `${this.hits} / ${this.needed}` : '');
  }

  /** Signed distance (deg) between the needle and the zone center. */
  get offset(): number {
    const d = norm(this.angle - this.zoneCenter);
    return d > 180 ? d - 360 : d;
  }

  protected override step(dt: number): void {
    this.angle = norm(this.angle + this.dir * this.speed * dt);
    this.needle.rotation = this.angle * DEG;
  }

  private press(): void {
    if (this.finished) return;
    const off = Math.abs(this.offset);
    if (off > this.zoneHalf) {
      this.lose();
      return;
    }
    if (off > this.zoneHalf * 0.4) this.perfectSoFar = false;
    this.hits++;
    this.ctx.sfx('pop');
    this.stage.burst(this.stage.cx, this.stage.cy - this.radius * 0.7, NEON.green, 10);
    this.stage.tween(this.zone, { scale: 1.08 }, 0.06, 'quadOut', () =>
      this.stage.tween(this.zone, { scale: 1 }, 0.1),
    );
    if (this.hits >= this.needed) {
      this.win(this.perfectSoFar);
      return;
    }
    this.dir = this.rng.chance(0.5) ? -this.dir : this.dir;
    this.placeZone();
  }
}

export default defineMiniGame({
  id: 'needle',
  name: { fr: 'Aiguille', en: 'Needle' },
  category: 'reflex',
  instruction: { fr: 'Touche dans la zone verte !', en: 'Tap in the green zone!' },
  create: () => new NeedleGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.05),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    // One lap at most per hit, on average ~0.6 lap.
    return Math.round(p.hits) * ((360 * 0.6) / p.speed + 0.3 * (1 - skill));
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as NeedleGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        if (Math.abs(g.offset) < g.zoneHalf * 0.3) stage.pointerDown(0, 0);
        step(1 / 240);
      }
    },
    fail(game, stage, step) {
      const g = game as NeedleGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        if (Math.abs(g.offset) > g.zoneHalf + 10) stage.pointerDown(0, 0);
        step(1 / 240);
      }
    },
  },
});
