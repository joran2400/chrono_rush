import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode } from '../sdk/Stage';

/**
 * PLUIE DE METEORES / METEOR RAIN - drag the ship along the bottom zone while
 * meteors of mixed sizes and speeds rain down. Every meteor is announced by a
 * blinking marker at the top of its column. Survive until the end.
 *
 * Fairness: an invisible "safe corridor" wanders across the screen at a speed
 * well below the ship's. A meteor is only spawned in a column that stays clear
 * of the corridor during the whole time it crosses the ship's row, so a path
 * always exists (the test driver simply follows the corridor).
 */
const LEVELS = [
  { duration: 6, fall: 760, spawn: 0.13, warn: 0.5, rMin: 26, rMax: 50, drift: 300, ramp: 0.35 },
  {
    duration: 6.5,
    fall: 840,
    spawn: 0.115,
    warn: 0.44,
    rMin: 28,
    rMax: 56,
    drift: 360,
    ramp: 0.38,
  },
  { duration: 7, fall: 920, spawn: 0.1, warn: 0.4, rMin: 28, rMax: 62, drift: 420, ramp: 0.4 },
  {
    duration: 7.5,
    fall: 1000,
    spawn: 0.09,
    warn: 0.36,
    rMin: 30,
    rMax: 66,
    drift: 470,
    ramp: 0.43,
  },
  { duration: 8, fall: 1080, spawn: 0.08, warn: 0.32, rMin: 30, rMax: 70, drift: 520, ramp: 0.45 },
];

const SHIP_SPEED = 1800;
/** Collision radius of the ship (forgiving: smaller than the drawing). */
const SHIP_R = 22;
/** Extra clearance between a meteor and the safe corridor. */
const CORRIDOR_MARGIN = 30;
const KEY_EVERY = 0.45;

export interface Meteor {
  x: number;
  y: number;
  r: number;
  v: number;
  /** Time the meteor starts falling (after its warning). */
  dropAt: number;
  spin: number;
  angle: number;
  body: CircleNode | null;
  crater: CircleNode | null;
  trail: CircleNode[];
  marker: PolyNode | null;
  column: RectNode | null;
  grazed: boolean;
  color: number;
}

export class MeteorRainGame extends MiniGame {
  ship!: PolyNode;
  shipY = 0;
  targetX = 0;
  meteors: Meteor[] = [];
  /** Safe corridor keyframes (x every KEY_EVERY seconds). */
  keys: number[] = [];
  private p = LEVELS[0];
  private spawnIn = 0.25;
  private cockpit!: CircleNode;
  /** The player's hero, seated in the cockpit window. */
  pilot!: AvatarNode;
  private flame!: PolyNode;
  private shipTrail: CircleNode[] = [];
  private hist: Array<{ x: number; y: number }> = [];
  private grazeCooldown = 0;

  protected setup(): void {
    const s = this.stage;
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.duration;
    this.shipY = s.height - 130;

    // Safe corridor: a bounded random walk, starting under the ship.
    const span = this.p.drift * KEY_EVERY;
    let x = s.cx;
    this.keys = [x];
    const n = Math.ceil((this.timeLimit + 2) / KEY_EVERY) + 1;
    for (let i = 1; i < n; i++) {
      const lo = Math.max(70, x - span);
      const hi = Math.min(s.width - 70, x + span);
      // Push towards big moves so the player has to travel.
      const r = this.rng.next();
      x = r < 0.5 ? lo + (hi - lo) * r * 0.6 : hi - (hi - lo) * (1 - r) * 0.6;
      this.keys.push(x);
    }

    // Decor: bottom flight zone and a glowing ground line.
    s.rect(s.cx, this.shipY + 30, s.width - 24, 200, {
      fill: NEON.panel,
      fillAlpha: 0.45,
      radius: 28,
    }).setDepth(1);
    s.rect(s.cx, this.shipY + 56, s.width - 70, 6, {
      fill: mix(NEON.cyan, NEON.panel, 0.55),
      radius: 3,
    }).setDepth(1);

    for (let i = 0; i < 4; i++) {
      const t = s.circle(s.cx, this.shipY, 16 - i * 3, {
        fill: NEON.cyan,
        fillAlpha: 0.32 - i * 0.07,
      });
      t.setDepth(40);
      this.shipTrail.push(t);
    }
    this.flame = s.poly(s.cx, this.shipY + 38, [-13, 0, 13, 0, 0, 32], {
      fill: NEON.orange,
    });
    this.flame.setDepth(49);
    // Rocket (drawing only: the hitbox stays the forgiving SHIP_R circle).
    this.ship = s.poly(
      s.cx,
      this.shipY,
      [0, -56, 26, -24, 42, 30, 14, 22, 0, 30, -14, 22, -42, 30, -26, -24],
      { fill: NEON.cyan, shadow: 7, stroke: mix(NEON.cyan, NEON.white, 0.5), strokeWidth: 3 },
    );
    this.ship.setDepth(50).setTag('ship');
    // Cockpit window with the hero inside.
    this.cockpit = s.circle(s.cx, this.shipY - 6, 25, {
      fill: mix(NEON.bg, NEON.cyan, 0.25),
      stroke: NEON.white,
      strokeWidth: 4,
    });
    this.cockpit.setDepth(51);
    this.pilot = s.avatar(s.cx, this.shipY - 4, 20);
    this.pilot.setDepth(52);
    for (const n of [this.ship, this.cockpit, this.pilot]) {
      n.scale = 0.2;
      s.tween(n, { scale: 1 }, 0.35, 'backOut');
    }

    this.targetX = this.ship.x;
    const follow = (px: number) => {
      if (s.pointerIsDown) this.targetX = Math.max(36, Math.min(s.width - 36, px));
    };
    s.onPointerDown(follow);
    s.onPointerMove(follow);
  }

  /** Speed multiplier: everything accelerates during the round. */
  speedFactor(t: number): number {
    return 1 + this.p.ramp * Math.min(1, t / this.timeLimit);
  }

  /** X of the safe corridor at time t (smooth interpolation of the keys). */
  corridorAt(t: number): number {
    const f = Math.max(0, t) / KEY_EVERY;
    const i = Math.min(this.keys.length - 2, Math.floor(f));
    const u = Math.min(1, f - i);
    const e = u * u * (3 - 2 * u);
    return this.keys[i] + (this.keys[i + 1] - this.keys[i]) * e;
  }

  /** Time window during which a meteor overlaps the ship's row. */
  private dangerWindow(r: number, v: number, dropAt: number): [number, number] {
    const y0 = -r;
    const reach = r + SHIP_R;
    return [dropAt + (this.shipY - reach - y0) / v, dropAt + (this.shipY + reach - y0) / v];
  }

  private isFair(x: number, r: number, v: number, dropAt: number): boolean {
    const [a, b] = this.dangerWindow(r, v, dropAt);
    const clear = r + SHIP_R + CORRIDOR_MARGIN;
    for (let t = a - 0.06; t <= b + 0.06; t += 0.02) {
      if (Math.abs(this.corridorAt(t) - x) < clear) return false;
    }
    return true;
  }

  private spawnMeteor(): void {
    const s = this.stage;
    const t = this.elapsed;
    const sf = this.speedFactor(t);
    // Mixed sizes: big meteors are a bit slower.
    const size = this.rng.next();
    const r = this.p.rMin + (this.p.rMax - this.p.rMin) * size;
    const v = this.p.fall * sf * this.rng.range(0.95, 1.2) * (1.12 - 0.24 * size);
    const warn = this.p.warn;
    const dropAt = t + warn;
    let x = -1;
    for (let k = 0; k < 10 && x < 0; k++) {
      const c = this.rng.range(r + 8, s.width - r - 8);
      if (this.isFair(c, r, v, dropAt)) x = c;
    }
    if (x < 0) return;

    const color = mix(NEON.orange, NEON.red, this.rng.range(0, 0.8));
    const column = s.rect(x, s.cy, r * 2, s.height, { fill: NEON.red, fillAlpha: 0.07 });
    column.setDepth(2);
    const marker = s.regular(x, 34, 3, 18, { fill: NEON.yellow, shadow: 3 });
    marker.rotation = Math.PI;
    marker.setDepth(60);
    marker.scale = 0.2;
    s.tween(marker, { scale: 1 }, 0.18, 'backOut');
    this.meteors.push({
      x,
      y: -r,
      r,
      v,
      dropAt,
      spin: this.rng.range(-4, 4),
      angle: this.rng.range(0, Math.PI * 2),
      body: null,
      crater: null,
      trail: [],
      marker,
      column,
      grazed: false,
      color,
    });
  }

  private drop(m: Meteor): void {
    const s = this.stage;
    m.marker?.destroy();
    m.column?.destroy();
    m.marker = null;
    m.column = null;
    for (let i = 0; i < 2; i++) {
      const tr = s.circle(m.x, m.y, m.r * (0.75 - i * 0.2), {
        fill: mix(m.color, NEON.yellow, 0.4),
        fillAlpha: 0.28 - i * 0.1,
      });
      tr.setDepth(20);
      m.trail.push(tr);
    }
    m.body = s.circle(m.x, m.y, m.r, { fill: m.color, shadow: 6, shine: true });
    m.body.setDepth(30).setTag('meteor');
    m.crater = s.circle(m.x, m.y, m.r * 0.28, {
      fill: mix(m.color, NEON.bg, 0.35),
      fillAlpha: 0.8,
    });
    m.crater.setDepth(31);
  }

  private removeMeteor(m: Meteor): void {
    m.body?.destroy();
    m.crater?.destroy();
    m.marker?.destroy();
    m.column?.destroy();
    for (const tr of m.trail) tr.destroy();
    this.meteors.splice(this.meteors.indexOf(m), 1);
  }

  protected override step(dt: number): void {
    const s = this.stage;
    const t = this.elapsed;

    // Ship follows the finger at a capped speed.
    const dx = this.targetX - this.ship.x;
    const max = SHIP_SPEED * dt;
    this.ship.x += Math.abs(dx) <= max ? dx : Math.sign(dx) * max;
    this.ship.rotation = Math.max(-0.4, Math.min(0.4, dx / 260));
    this.cockpit.x = this.ship.x + Math.sin(this.ship.rotation) * 6;
    this.pilot.x = this.cockpit.x;
    this.pilot.rotation = this.ship.rotation * 0.5;
    this.flame.x = this.ship.x;
    this.flame.rotation = this.ship.rotation;
    this.flame.scaleY = 0.75 + 0.35 * Math.abs(Math.sin(t * 31));
    this.hist.unshift({ x: this.ship.x, y: this.shipY + 18 });
    if (this.hist.length > 16) this.hist.pop();
    this.shipTrail.forEach((n, i) => {
      const h = this.hist[Math.min(this.hist.length - 1, (i + 1) * 3)];
      n.x = h.x;
      n.y = h.y + (i + 1) * 9;
    });

    this.spawnIn -= dt;
    if (this.spawnIn <= 0 && t < this.timeLimit - 0.35) {
      this.spawnMeteor();
      this.spawnIn = this.p.spawn / this.speedFactor(t);
    }
    this.grazeCooldown -= dt;

    // The hero gets scared when a meteor falls close above the rocket.
    const close = this.meteors.some(
      (m) =>
        m.body !== null &&
        m.y < this.shipY &&
        Math.hypot(m.x - this.ship.x, m.y - this.shipY) < m.r + SHIP_R + 150,
    );
    this.pilot.mood = close ? 'scared' : 'idle';

    for (const m of this.meteors.slice()) {
      if (!m.body) {
        if (m.marker) m.marker.alpha = 0.45 + 0.55 * Math.abs(Math.sin(t * 22));
        if (t >= m.dropAt) this.drop(m);
        continue;
      }
      m.y = -m.r + m.v * (t - m.dropAt);
      m.angle += m.spin * dt;
      m.body.y = m.y;
      if (m.crater) {
        m.crater.x = m.x + Math.cos(m.angle) * m.r * 0.42;
        m.crater.y = m.y + Math.sin(m.angle) * m.r * 0.42;
      }
      m.trail.forEach((tr, i) => (tr.y = m.y - m.r * (0.7 + i * 0.75)));

      const d = Math.hypot(m.x - this.ship.x, m.y - this.shipY);
      if (d < m.r + SHIP_R) {
        this.stage.burst(this.ship.x, this.shipY, NEON.cyan, 18);
        this.stage.burst(m.x, m.y, m.color, 10);
        this.ship.visible = false;
        this.cockpit.visible = false;
        this.flame.visible = false;
        for (const n of this.shipTrail) n.visible = false;
        // The hero is ejected, sad, tumbling down.
        this.pilot.mood = 'sad';
        this.pilot.setDepth(70);
        s.tween(this.pilot, { y: this.shipY + 50, rotation: 2.4, scale: 1.4 }, 0.6, 'quadOut');
        this.lose();
        return;
      }
      if (!m.grazed && m.y > this.shipY && d < m.r + SHIP_R + 46) {
        m.grazed = true;
        if (this.grazeCooldown <= 0) {
          this.grazeCooldown = 0.25;
          s.burst((m.x + this.ship.x) / 2, this.shipY, NEON.white, 4, 160);
          this.ctx.sfx('whoosh');
        }
      }
      if (m.y > s.height + m.r) {
        this.removeMeteor(m);
      } else if (m.y - m.r > this.shipY + 60 && m.trail.length) {
        // Impact on the ground line: a puff of dust, then it sinks away.
        s.burst(m.x, this.shipY + 60, m.color, 4, 180);
        for (const tr of m.trail) tr.destroy();
        m.trail = [];
      }
    }
  }

  protected override onTimeout(): void {
    this.stage.burst(this.ship.x, this.shipY, NEON.green, 12);
    this.pilot.mood = 'happy';
    this.win(true);
  }
}

export default defineMiniGame({
  id: 'meteor-rain',
  name: { fr: 'Pluie de météores', en: 'Meteor Rain' },
  category: 'dodge',
  instruction: { fr: 'Glisse, évite les météores !', en: 'Slide, dodge the meteors!' },
  help: {
    fr: 'Fais glisser le vaisseau pour éviter les météores annoncés par les flèches.',
    en: 'Drag the ship to dodge the meteors announced by arrows.',
  },
  create: () => new MeteorRainGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  // Survival: a win lasts the whole round, a loss about half of it.
  simulateDuration: (skill, d) =>
    levelParams(LEVELS, d).duration * (0.5 + 0.5 * logisticSuccess(skill, d, 1.15)),
  simulatePerfectRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  testDriver: {
    solve(game, stage, step) {
      const g = game as MeteorRainGame;
      stage.pointerDown(g.ship.x, g.shipY);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        stage.pointerMove(g.corridorAt(g.elapsed + 1 / 60), g.shipY);
        step(1 / 60);
      }
      stage.pointerUp(g.ship.x, g.shipY);
    },
    fail(game, stage, step) {
      const g = game as MeteorRainGame;
      stage.pointerDown(g.ship.x, g.shipY);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const next = g.meteors
          .filter((m) => m.y < g.shipY)
          .sort((a, b) => b.y - a.y || a.dropAt - b.dropAt)[0];
        if (next) stage.pointerMove(next.x, g.shipY);
        step(1 / 60);
      }
    },
  },
});
