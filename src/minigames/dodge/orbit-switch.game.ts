import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, Stage } from '../sdk/Stage';

/**
 * ORBITE / ORBIT SWITCH - the player orbits a glowing core, faster and faster.
 * Tap anywhere to hop to the next ring (outward, the outermost wraps to the
 * innermost). Spiky mines travel along the rings, mostly head-on. Survive.
 *
 * Fairness: a hidden "safe route" (a ring per time slice, changing by one hop
 * at a time, never faster than a human can tap) is drawn first; mines are only
 * placed where they never meet that route. Mines pop in well before they reach
 * the player, so every threat is visible in advance.
 */
const LEVELS = [
  {
    duration: 6,
    rings: 2,
    spin: 1.35,
    gapMin: 0.5,
    gapMax: 0.75,
    holdMin: 0.8,
    holdMax: 1.3,
    double: 0.05,
    lead: 1.35,
    ramp: 0.2,
  },
  {
    duration: 6.5,
    rings: 2.4,
    spin: 1.5,
    gapMin: 0.42,
    gapMax: 0.65,
    holdMin: 0.7,
    holdMax: 1.2,
    double: 0.2,
    lead: 1.22,
    ramp: 0.25,
  },
  {
    duration: 7,
    rings: 3,
    spin: 1.75,
    gapMin: 0.34,
    gapMax: 0.55,
    holdMin: 0.6,
    holdMax: 1.0,
    double: 0.35,
    lead: 1.08,
    ramp: 0.3,
  },
  {
    duration: 7,
    rings: 3,
    spin: 1.95,
    gapMin: 0.27,
    gapMax: 0.45,
    holdMin: 0.5,
    holdMax: 0.88,
    double: 0.48,
    lead: 0.98,
    ramp: 0.33,
  },
  {
    duration: 7.5,
    rings: 3,
    spin: 2.15,
    gapMin: 0.24,
    gapMax: 0.4,
    holdMin: 0.45,
    holdMax: 0.8,
    double: 0.58,
    lead: 0.9,
    ramp: 0.35,
  },
];

/** Drawn radius of the hero (the hitbox is the smaller PLAYER_HIT). */
const PLAYER_R = 21;
const PLAYER_HIT = 14;
const MINE_R = 22;
const MINE_HIT = 17;
/** Safety margin (seconds) between a mine and the safe route. */
const ROUTE_MARGIN = 0.09;

interface Segment {
  from: number;
  to: number;
  ring: number;
}

export interface Mine {
  ring: number;
  /** Time it meets the player's angle. */
  meetAt: number;
  /** Angular speed (rad/s, the player's is positive). */
  w: number;
  /** Angle at meetAt. */
  angle0: number;
  showAt: number;
  hideAt: number;
  node: PolyNode | null;
  passed: boolean;
}

export class OrbitSwitchGame extends MiniGame {
  ring = 0;
  ringCount = 2;
  radii: number[] = [];
  route: Segment[] = [];
  mines: Mine[] = [];
  private p = LEVELS[0];
  private cx = 360;
  private cy = 550;
  private angle0 = 0;
  private dispR = 0;
  private player!: AvatarNode;
  private trail: CircleNode[] = [];
  private hist: Array<{ x: number; y: number }> = [];
  private core!: CircleNode;
  private coreStar!: PolyNode;
  private ringNodes: CircleNode[] = [];

  protected setup(): void {
    const s = this.stage;
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.duration;
    this.ringCount = Math.round(this.p.rings);
    this.cx = s.cx;
    this.cy = s.cy;
    const outer = Math.min(s.width / 2 - 52, s.height * 0.3);
    this.radii =
      this.ringCount === 2 ? [outer * 0.55, outer] : [outer * 0.45, outer * 0.725, outer];
    this.angle0 = -Math.PI / 2;

    // Decor: rings as soft tracks, glossy core with a spinning star.
    s.circle(this.cx, this.cy, outer + 44, { fill: NEON.panel, fillAlpha: 0.55 }).setDepth(1);
    this.radii.forEach((r, i) => {
      const ring = s.circle(this.cx, this.cy, r, {
        fill: NEON.panel,
        fillAlpha: 0,
        stroke: mix(NEON.panelLight, NEON.cyan, 0.25),
        strokeWidth: 16,
        strokeAlpha: 0.55,
      });
      ring.setDepth(2);
      ring.scale = 0.3;
      s.tween(ring, { scale: 1 }, 0.35, 'backOut', undefined, i * 0.05);
      this.ringNodes.push(ring);
    });
    this.core = s.circle(this.cx, this.cy, Math.min(48, this.radii[0] * 0.5), {
      fill: NEON.purple,
      shadow: 8,
      shine: true,
    });
    this.core.setDepth(5);
    this.coreStar = s.star(this.cx, this.cy, 6, this.core.r * 0.62, this.core.r * 0.3, {
      fill: mix(NEON.magenta, NEON.white, 0.25),
    });
    this.coreStar.setDepth(6);

    this.planRoute();
    this.ring = this.route[0].ring;
    this.dispR = this.radii[this.ring];
    this.planMines();

    for (let i = 0; i < 5; i++) {
      const t = s.circle(this.cx, this.cy, PLAYER_R * (0.85 - i * 0.13), {
        fill: NEON.cyan,
        fillAlpha: 0.35 - i * 0.06,
      });
      t.setDepth(39);
      this.trail.push(t);
    }
    const pos = this.playerPos();
    this.player = s.avatar(pos.x, pos.y, PLAYER_R);
    this.player.setDepth(40).setTag('player');
    this.player.scale = 0;
    s.tween(this.player, { scale: 1 }, 0.3, 'backOut');

    s.onPointerDown(() => this.hop());
  }

  /** Player's angular speed at time t. */
  spinAt(t: number): number {
    return this.p.spin * (1 + this.p.ramp * Math.min(1, t / this.timeLimit));
  }

  /** Player's angle at time t (closed form of the ramped spin). */
  angleAt(t: number): number {
    const T = this.timeLimit;
    const tt = Math.min(t, T);
    const a = this.p.spin * (tt + (this.p.ramp * tt * tt) / (2 * T));
    return this.angle0 + a + (t > T ? this.p.spin * (1 + this.p.ramp) * (t - T) : 0);
  }

  routeRingAt(t: number): number {
    for (const seg of this.route) if (t < seg.to) return seg.ring;
    return this.route[this.route.length - 1].ring;
  }

  private planRoute(): void {
    let t = 0;
    let ring = this.rng.int(0, this.ringCount - 1);
    while (t < this.timeLimit + 1) {
      const first = t === 0;
      const hold = first
        ? this.rng.range(0.9, 1.3)
        : this.rng.range(this.p.holdMin, this.p.holdMax);
      this.route.push({ from: t, to: t + hold, ring });
      t += hold;
      ring = (ring + 1) % this.ringCount;
    }
  }

  /** True if a mine on `ring` over [a, b] never meets the safe route. */
  private clearOfRoute(ring: number, a: number, b: number): boolean {
    return !this.route.some((seg) => seg.ring === ring && seg.from < b && seg.to > a);
  }

  private planMines(): void {
    // First mine a little later at low levels: time to read the rings.
    let t = 1.0 + 0.4 * (1 - Math.min(1, this.difficulty));
    while (t < this.timeLimit) {
      const spin = this.spinAt(t);
      const max = this.ringCount > 1 && this.rng.chance(this.p.double) ? 2 : 1;
      let placed = 0;
      for (const ring of this.rng.shuffle([...Array(this.ringCount).keys()])) {
        if (placed >= max) break;
        // Mostly head-on; sometimes a slow mine going the same way.
        const w = this.rng.chance(0.75)
          ? -this.p.spin * this.rng.range(0.45, 1.0)
          : this.p.spin * this.rng.range(0.1, 0.3);
        const rel = spin - w;
        const hw = this.halfWindow(ring, rel * 0.95);
        if (!this.clearOfRoute(ring, t - hw - ROUTE_MARGIN, t + hw + ROUTE_MARGIN)) continue;
        // Keep the whole visible trip under one lap (no surprise second meeting).
        const lead = Math.min(this.p.lead, 3.6 / rel);
        const after = Math.min(0.45, 1.3 / rel);
        this.mines.push({
          ring,
          meetAt: t,
          w,
          angle0: this.angleAt(t),
          showAt: t - lead,
          hideAt: t + after,
          node: null,
          passed: false,
        });
        placed++;
      }
      t += this.rng.range(this.p.gapMin, this.p.gapMax) * (1.15 - 0.15 * (t / this.timeLimit));
    }
  }

  /** Seconds (half) during which a mine on ring k overlaps the player. */
  private halfWindow(k: number, rel: number): number {
    const ang = (PLAYER_HIT + MINE_HIT + 4) / this.radii[k];
    return ang / rel;
  }

  mineAngle(m: Mine, t: number): number {
    return m.angle0 + m.w * (t - m.meetAt);
  }

  private playerPos(): { x: number; y: number } {
    const a = this.angleAt(this.elapsed);
    return { x: this.cx + Math.cos(a) * this.dispR, y: this.cy + Math.sin(a) * this.dispR };
  }

  private hop(): void {
    if (this.finished) return;
    const pos = this.playerPos();
    this.ring = (this.ring + 1) % this.ringCount;
    this.ctx.sfx('tap');
    this.stage.burst(pos.x, pos.y, NEON.cyan, 4, 150);
    const ringNode = this.ringNodes[this.ring];
    ringNode.alpha = 1.6;
    this.stage.tween(ringNode, { alpha: 1 }, 0.25);
    this.player.scale = 1.35;
    this.stage.tween(this.player, { scale: 1 }, 0.22, 'backOut');
  }

  protected override step(dt: number): void {
    const s = this.stage;
    const t = this.elapsed;
    // Smooth radial glide towards the logical ring (logic switches instantly).
    const targetR = this.radii[this.ring];
    this.dispR += (targetR - this.dispR) * Math.min(1, dt * 28);
    const pos = this.playerPos();
    this.player.x = pos.x;
    this.player.y = pos.y;
    this.hist.unshift(pos);
    if (this.hist.length > 16) this.hist.pop();
    this.trail.forEach((n, i) => {
      const h = this.hist[Math.min(this.hist.length - 1, (i + 1) * 3)];
      n.x = h.x;
      n.y = h.y;
    });
    this.coreStar.rotation += dt * 2.2;
    this.core.scale = 1 + 0.05 * Math.sin(t * 6);

    const pa = this.angleAt(t);
    let danger = false;
    for (const m of this.mines) {
      if (t >= m.hideAt) {
        if (m.node) {
          const n = m.node;
          m.node = null;
          s.tween(n, { scale: 0, alpha: 0 }, 0.15, 'quadIn', () => n.destroy());
        }
        continue;
      }
      if (t < m.showAt) continue;
      const a = this.mineAngle(m, t);
      const r = this.radii[m.ring];
      if (!m.node) {
        m.node = s.star(0, 0, 7, MINE_R, MINE_R * 0.62, {
          fill: mix(NEON.orange, NEON.red, 0.35 + 0.15 * m.ring),
          shadow: 5,
        });
        m.node.setDepth(30).setTag('mine');
        m.node.scale = 0;
        s.tween(m.node, { scale: 1 }, 0.22, 'backOut');
      }
      m.node.x = this.cx + Math.cos(a) * r;
      m.node.y = this.cy + Math.sin(a) * r;
      m.node.rotation += dt * 5;

      let diff = (a - pa) % (Math.PI * 2);
      if (diff > Math.PI) diff -= Math.PI * 2;
      if (diff < -Math.PI) diff += Math.PI * 2;
      if (m.ring === this.ring && diff > -0.1 && diff < 1.3) danger = true;
      if (m.ring === this.ring) {
        const chord = 2 * this.radii[this.ring] * Math.abs(Math.sin(diff / 2));
        if (chord < PLAYER_HIT + MINE_HIT) {
          s.burst(this.player.x, this.player.y, NEON.cyan, 18);
          s.burst(m.node.x, m.node.y, NEON.orange, 8);
          for (const n of this.trail) n.visible = false;
          this.player.mood = 'sad';
          s.tween(this.player, { rotation: 3, scale: 0.7 }, 0.5, 'quadOut');
          this.lose();
          return;
        }
      }
      if (!m.passed && t > m.meetAt) {
        m.passed = true;
        // Near miss on a neighbouring ring: a spark.
        if (Math.abs(m.ring - this.ring) === 1) {
          s.burst(
            (m.node.x + this.player.x) / 2,
            (m.node.y + this.player.y) / 2,
            NEON.yellow,
            3,
            120,
          );
        }
      }
    }
    this.player.mood = danger ? 'scared' : 'idle';
  }

  protected override onTimeout(): void {
    this.stage.burst(this.player.x, this.player.y, NEON.green, 12);
    this.player.mood = 'happy';
    this.win(true);
  }
}

function tapAnywhere(stage: Stage): void {
  stage.pointerDown(stage.cx, stage.height - 60);
  stage.pointerUp(stage.cx, stage.height - 60);
}

export default defineMiniGame({
  id: 'orbit-switch',
  name: { fr: 'Orbite', en: 'Orbit Switch' },
  category: 'dodge',
  instruction: { fr: 'Touche pour changer d’orbite !', en: 'Tap to switch orbit!' },
  help: {
    fr: "Touche pour changer d'anneau et éviter les mines qui arrivent.",
    en: 'Tap to hop to another ring and avoid incoming mines.',
  },
  create: () => new OrbitSwitchGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) =>
    levelParams(LEVELS, d).duration * (0.5 + 0.5 * logisticSuccess(skill, d, 1.2)),
  simulatePerfectRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  testDriver: {
    solve(game, stage, step) {
      const g = game as OrbitSwitchGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        if (g.ring !== g.routeRingAt(g.elapsed)) tapAnywhere(stage);
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as OrbitSwitchGame;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const next = g.mines.find((m) => m.meetAt > g.elapsed + 0.05);
        if (next && g.ring !== next.ring) tapAnywhere(stage);
        step(1 / 60);
      }
    },
  },
});
