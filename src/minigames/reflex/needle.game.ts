import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { PolyNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * AIGUILLE / NEEDLE - a needle spins around a dial: tap while it is inside
 * the green zone. Several hits at higher levels (zone moves, direction flips).
 */
const LEVELS = [
  { speed: 240, zone: 48, hits: 2, time: 7 },
  { speed: 290, zone: 40, hits: 2, time: 7 },
  { speed: 340, zone: 34, hits: 3, time: 8 },
  { speed: 400, zone: 28, hits: 3, time: 8 },
  { speed: 460, zone: 22, hits: 4, time: 9 },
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
    // Dial: glossy bezel, dark track, inner face with ticks.
    const bezel = this.stage.circle(cx, cy, this.radius + 34, {
      fill: NEON.panelLight,
      shadow: 8,
      shine: true,
    });
    const track = this.stage.circle(cx, cy, this.radius + 20, {
      fill: mix(NEON.panel, NEON.bg, 0.5),
      stroke: NEON.purple,
      strokeWidth: 3,
      strokeAlpha: 0.4,
    });
    this.zone = this.stage.poly(cx, cy, [], {
      fill: NEON.green,
      stroke: mix(NEON.green, NEON.white, 0.5),
      strokeWidth: 3,
    });
    const face = this.stage.circle(cx, cy, this.radius - 50, {
      fill: NEON.panel,
      stroke: NEON.white,
      strokeWidth: 2,
      strokeAlpha: 0.12,
    });
    const decor: StageNode[] = [bezel, track, face];
    const tickR = this.radius - 72;
    for (let i = 0; i < 24; i++) {
      const major = i % 6 === 0;
      const a = (i * 15 - 90) * DEG;
      const len = major ? 22 : 12;
      const tick = this.stage.rect(
        cx + Math.cos(a) * (tickR - len / 2),
        cy + Math.sin(a) * (tickR - len / 2),
        len,
        major ? 6 : 4,
        { fill: major ? NEON.white : NEON.dim, fillAlpha: major ? 0.8 : 0.45, radius: 2 },
      );
      tick.rotation = a;
      decor.push(tick);
    }
    this.needle = this.stage.poly(cx, cy, [-10, 14, 0, -this.radius - 10, 10, 14], {
      fill: NEON.yellow,
      shadow: 5,
    });
    const hub = this.stage.circle(cx, cy, 26, { fill: NEON.yellow, shadow: 4, shine: true });
    const pin = this.stage.circle(cx, cy, 8, { fill: mix(NEON.yellow, NEON.bg, 0.5) });
    // Pop-in of the whole dial.
    for (const n of [...decor, this.zone, this.needle, hub, pin]) {
      const x = n.x;
      const y = n.y;
      n.scale = 0.7;
      n.alpha = 0;
      // Ticks sit off-center: slide them in from the center with the scale.
      n.x = cx + (x - cx) * 0.7;
      n.y = cy + (y - cy) * 0.7;
      this.stage.tween(n, { scale: 1, alpha: 1, x, y }, 0.35, 'backOut');
    }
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
      this.needle.setFill(NEON.red);
      this.lose();
      return;
    }
    if (off > this.zoneHalf * 0.4) this.perfectSoFar = false;
    this.hits++;
    this.ctx.sfx('pop');
    this.stage.burst(this.stage.cx, this.stage.cy - this.radius * 0.7, NEON.green, 10);
    this.zone.alpha = 1;
    this.zone.setFill(NEON.white);
    this.stage.tween(this.zone, { scale: 1.08 }, 0.06, 'quadOut', () => {
      this.zone.setFill(NEON.green);
      this.stage.tween(this.zone, { scale: 1 }, 0.1);
    });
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
  help: {
    fr: "Touche quand l'aiguille passe dans la zone verte.",
    en: 'Tap when the needle is inside the green zone.',
  },
  create: () => new NeedleGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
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
