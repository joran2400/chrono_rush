import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * TIR A L'ARC / ARCHERY - drag back anywhere and release to shoot an arrow
 * along a ballistic arc. Hit the target N times before time runs out.
 * Low levels show a short dotted aim guide; higher levels add wind and a
 * target bobbing up and down. A bullseye on every shot is a perfect.
 */
const LEVELS = [
  { hits: 2, time: 9, radius: 78, guide: 7, wind: 0, amp: 0, speed: 0 },
  { hits: 2, time: 9, radius: 70, guide: 5, wind: 140, amp: 40, speed: 1.1 },
  { hits: 3, time: 10.5, radius: 64, guide: 3, wind: 240, amp: 70, speed: 1.3 },
  { hits: 3, time: 10, radius: 57, guide: 0, wind: 330, amp: 100, speed: 1.5 },
  { hits: 3, time: 10, radius: 50, guide: 0, wind: 420, amp: 125, speed: 1.7 },
];

export const GRAVITY = 1500;
/** Launch speed per unit of pull. */
export const POWER = 5.6;
export const MAX_PULL = 240;
const MIN_PULL = 36;
const GUIDE_STEP = 0.05;
const RELOAD = 0.35;
const ARROW_LEN = 96;
/** Bullseye radius as a fraction of the target radius. */
const BULL = 0.3;

interface ArrowView {
  shaft: RectNode;
  head: PolyNode;
  fletch: PolyNode;
}

interface Flight {
  view: ArrowView;
  t0: number;
  vx: number;
  vy: number;
  /** Time at which the tip crosses the target plane (Infinity if never). */
  tc: number;
  done: boolean;
}

interface Stuck {
  view: ArrowView;
  dy: number;
  rot: number;
}

export class ArcheryGame extends MiniGame {
  hitsNeeded = 2;
  hits = 0;
  bulls = 0;
  shots = 0;
  /** Bow pivot = launch point of the arrow tip. */
  bowX = 0;
  bowY = 0;
  groundY = 0;
  /** Target plane x, base height, bobbing phase. */
  tx = 0;
  baseY = 0;
  phase = 0;
  radius = 70;
  /** Horizontal wind acceleration (px/s^2, + = towards the target). */
  wind = 0;
  ready = true;
  flight: Flight | null = null;
  private p = LEVELS[0];
  private reloadIn = 0;
  private aim: { sx: number; sy: number; px: number; py: number } | null = null;
  private bow!: PolyNode;
  private grip!: RectNode;
  private strings: RectNode[] = [];
  private nocked!: ArrowView;
  private dots: CircleNode[] = [];
  private knob!: CircleNode;
  private anchor!: CircleNode;
  /** Target nodes; `leg` is -1 / 1 for the stand legs, 0 for the face. */
  private targetParts: { node: StageNode; leg: number }[] = [];
  private stuck: Stuck[] = [];
  private counter!: TextNode;
  /** The player's hero, the archer. */
  archer!: AvatarNode;
  /** Seconds left of a happy / sad reaction after a shot. */
  private reactFor = 0;
  private reaction: 'happy' | 'sad' = 'happy';

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.time;
    this.hitsNeeded = Math.round(this.p.hits);
    this.radius = this.p.radius;
    const { height } = this.stage;
    this.groundY = Math.round(height * 0.8);
    this.bowX = 150;
    this.bowY = Math.round(this.groundY - 190);
    if (this.p.wind > 1) {
      this.wind = this.rng.range(0.55, 1) * this.p.wind * (this.rng.chance(0.5) ? 1 : -1);
    }
    this.phase = this.rng.range(0, Math.PI * 2);
    this.drawScene();
    this.placeTarget(true);
    this.stage.onPointerDown((x, y) => this.down(x, y));
    this.stage.onPointerMove((x, y) => this.move(x, y));
    this.stage.onPointerUp(() => this.release());
  }

  // --- Scene -------------------------------------------------------------------

  private drawScene(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    // Sky glow, hills and ground.
    S.circle(width * 0.8, height * 0.2, 90, {
      fill: mix(NEON.yellow, NEON.white, 0.3),
      fillAlpha: 0.9,
      shine: true,
    }).setDepth(1);
    S.circle(width * 0.8, height * 0.2, 150, { fill: NEON.yellow, fillAlpha: 0.08 }).setDepth(1);
    S.circle(width * 0.2, this.groundY + 120, 330, {
      fill: mix(NEON.green, NEON.bg, 0.6),
    }).setDepth(2);
    S.circle(width * 0.85, this.groundY + 160, 380, {
      fill: mix(NEON.green, NEON.bg, 0.66),
    }).setDepth(2);
    S.rect(cx, (this.groundY + height + 40) / 2, width + 40, height + 40 - this.groundY, {
      fill: mix(NEON.green, NEON.bg, 0.45),
      shadow: 0,
    }).setDepth(3);
    S.rect(cx, this.groundY + 8, width + 40, 16, {
      fill: mix(NEON.green, NEON.white, 0.1),
      radius: 8,
    }).setDepth(3);

    // Archer: the player's hero on a wooden stand, holding the bow.
    const ax = this.bowX - 80;
    const ay = this.bowY + 70;
    S.rect(ax, this.groundY - 22, 116, 44, {
      fill: mix(NEON.orange, NEON.bg, 0.4),
      radius: 12,
      shadow: 5,
      shine: true,
    }).setDepth(10);
    // Quiver on the back.
    S.rect(ax - 40, ay + 4, 30, 96, {
      fill: mix(NEON.orange, NEON.bg, 0.45),
      radius: 12,
    }).setDepth(9).rotation = -0.3;
    for (const dx of [-8, 6]) {
      S.poly(ax - 48 + dx, ay - 46, [0, -14, 9, 0, 0, 14, -9, 0], {
        fill: NEON.magenta,
      }).setDepth(9);
    }
    this.archer = S.avatar(ax, this.groundY - 44 - 50, 50);
    this.archer.setDepth(12).setTag('archer');

    // Bow (rotates with the aim), grip and string.
    const pts: number[] = [];
    const R = 96;
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const a = -1.15 + (2.3 * i) / n;
      pts.push(Math.cos(a) * R - R + 12, Math.sin(a) * R);
    }
    for (let i = n; i >= 0; i--) {
      const a = -1.15 + (2.3 * i) / n;
      const w = 4 + 10 * Math.cos(((i / n) * 2 - 1) * (Math.PI / 2));
      pts.push(Math.cos(a) * (R - w) - R + 12, Math.sin(a) * (R - w));
    }
    this.bow = S.poly(this.bowX, this.bowY, pts, {
      fill: mix(NEON.orange, NEON.bg, 0.3),
      shadow: 4,
    }).setDepth(20);
    for (let i = 0; i < 2; i++) {
      this.strings.push(
        S.rect(0, 0, 10, 5, { fill: NEON.white, fillAlpha: 0.85, radius: 2 }).setDepth(19),
      );
    }
    this.grip = S.rect(this.bowX, this.bowY, 22, 40, {
      fill: mix(NEON.red, NEON.bg, 0.2),
      radius: 9,
    }).setDepth(21);
    this.nocked = this.makeArrow(22);

    // Aim guide, drag anchor and knob.
    for (let i = 0; i < Math.round(this.p.guide); i++) {
      const d = S.circle(0, 0, 8 - i * 0.5, { fill: NEON.white, fillAlpha: 0.75 - i * 0.07 });
      d.setDepth(30);
      d.visible = false;
      this.dots.push(d);
    }
    this.anchor = S.circle(0, 0, 34, {
      fill: NEON.white,
      fillAlpha: 0.08,
      stroke: NEON.white,
      strokeWidth: 4,
      strokeAlpha: 0.35,
    }).setDepth(40);
    this.knob = S.circle(0, 0, 22, { fill: NEON.cyan, fillAlpha: 0.7, shine: true }).setDepth(41);
    this.anchor.visible = this.knob.visible = false;

    // Target on its stand.
    const R0 = this.radius;
    const stand = mix(NEON.orange, NEON.bg, 0.5);
    const leg = (side: number, rot: number) => {
      const l = S.rect(0, 0, 16, 1, { fill: stand, radius: 6 }).setDepth(49);
      l.rotation = rot;
      this.targetParts.push({ node: l, leg: side });
    };
    leg(-1, 0.12);
    leg(1, -0.12);
    const rings = [
      { r: 1.0, fill: NEON.white },
      { r: 0.8, fill: NEON.blue },
      { r: 0.6, fill: NEON.red },
      { r: BULL, fill: NEON.yellow },
    ];
    rings.forEach((ring, i) => {
      const node = S.circle(0, 0, R0 * ring.r, {
        fill: ring.fill,
        shadow: i === 0 ? 7 : 0,
        shine: i === 0 || i === 3,
      }).setDepth(50 + i);
      this.targetParts.push({ node, leg: 0 });
    });
    const dot = S.circle(0, 0, Math.max(6, R0 * 0.08), { fill: NEON.white, fillAlpha: 0.9 });
    this.targetParts.push({ node: dot.setDepth(55), leg: 0 });

    // HUD: hits counter and wind indicator.
    S.rect(cx - 150, 62, 210, 80, {
      fill: NEON.panel,
      radius: 40,
      shadow: 5,
      shine: true,
    }).setDepth(500);
    for (const r of [24, 15, 7]) {
      S.circle(cx - 204, 62, r, { fill: r === 15 ? NEON.white : NEON.red }).setDepth(501);
    }
    this.counter = S.text(cx - 126, 62, '', { size: 40, color: NEON.white }).setDepth(501);
    this.refresh();
    if (this.wind !== 0) {
      S.rect(cx + 150, 62, 230, 80, {
        fill: mix(NEON.cyan, NEON.panel, 0.7),
        radius: 40,
        shadow: 5,
        shine: true,
      }).setDepth(500);
      const dir = Math.sign(this.wind);
      const k = Math.abs(this.wind) / 420;
      const chevrons = k > 0.7 ? 3 : k > 0.4 ? 2 : 1;
      for (let i = 0; i < chevrons; i++) {
        const x = cx + 150 + (i - (chevrons - 1) / 2) * 46;
        const c = S.poly(x, 62, [-14 * dir, -22, 10 * dir, 0, -14 * dir, 22, -2 * dir, 0], {
          fill: NEON.cyan,
        }).setDepth(501);
        c.alpha = 0.6 + 0.4 * ((i + 1) / chevrons);
        this.stage.tween(c, { x: x + 10 * dir }, 0.6, 'sineInOut');
      }
    }
  }

  private makeArrow(depth: number): ArrowView {
    const S = this.stage;
    const shaft = S.rect(0, 0, ARROW_LEN, 8, {
      fill: mix(NEON.orange, NEON.white, 0.35),
      radius: 4,
    }).setDepth(depth);
    const head = S.poly(0, 0, [8, 0, -16, -12, -10, 0, -16, 12], {
      fill: mix(NEON.dim, NEON.white, 0.5),
    }).setDepth(depth + 0.1);
    const fletch = S.poly(0, 0, [0, 0, -26, -14, -32, -14, -20, 0, -32, 14, -26, 14], {
      fill: NEON.magenta,
    }).setDepth(depth + 0.1);
    return { shaft, head, fletch };
  }

  /** Places an arrow by its tip position and direction. */
  private placeArrow(a: ArrowView, x: number, y: number, rot: number): void {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    a.head.x = x;
    a.head.y = y;
    a.shaft.x = x - c * (ARROW_LEN / 2 + 4);
    a.shaft.y = y - s * (ARROW_LEN / 2 + 4);
    a.fletch.x = x - c * (ARROW_LEN - 4);
    a.fletch.y = y - s * (ARROW_LEN - 4);
    a.head.rotation = a.shaft.rotation = a.fletch.rotation = rot;
  }

  private refresh(): void {
    this.counter.setText(`${this.hits}/${this.hitsNeeded}`);
  }

  /** Target center height at game time t. */
  targetY(t: number): number {
    return this.baseY + this.p.amp * Math.sin(this.p.speed * t + this.phase);
  }

  private placeTarget(first: boolean): void {
    const { height } = this.stage;
    const minY = Math.max(240, height * 0.24) + this.p.amp;
    const maxY = this.groundY - 150 - this.p.amp;
    let y = this.rng.range(minY, Math.max(minY, maxY));
    if (!first) {
      // Move the target somewhere clearly different.
      for (let k = 0; k < 6 && Math.abs(y - this.baseY) < 120; k++) {
        y = this.rng.range(minY, Math.max(minY, maxY));
      }
    }
    this.tx = this.rng.range(540, 600);
    this.baseY = y;
    if (!first) {
      for (const tp of this.targetParts) {
        tp.node.scale = 0.6;
        this.stage.tween(tp.node, { scale: 1 }, 0.3, 'backOut');
      }
    }
    this.layoutTarget();
  }

  private layoutTarget(): void {
    const y = this.targetY(this.elapsed);
    const R0 = this.radius;
    const legLen = Math.max(40, this.groundY - y);
    for (const tp of this.targetParts) {
      if (tp.leg === 0) {
        tp.node.x = this.tx;
        tp.node.y = y;
      } else {
        const leg = tp.node as RectNode;
        leg.setSize(16, legLen + 10);
        leg.x = this.tx + tp.leg * R0 * 0.45;
        leg.y = y + legLen / 2;
      }
    }
    for (const s of this.stuck) this.placeArrow(s.view, this.tx + 6, y + s.dy, s.rot);
  }

  // --- Aiming ------------------------------------------------------------------

  private pull(): { x: number; y: number } {
    if (!this.aim) return { x: 0, y: 0 };
    let x = this.aim.sx - this.aim.px;
    let y = this.aim.sy - this.aim.py;
    const len = Math.hypot(x, y);
    if (len > MAX_PULL) {
      x *= MAX_PULL / len;
      y *= MAX_PULL / len;
    }
    return { x, y };
  }

  private down(x: number, y: number): void {
    if (this.finished) return;
    this.aim = { sx: x, sy: y, px: x, py: y };
    this.anchor.x = x;
    this.anchor.y = y;
    this.anchor.visible = true;
    this.anchor.scale = 0.5;
    this.stage.tween(this.anchor, { scale: 1 }, 0.2, 'backOut');
    this.move(x, y);
  }

  private move(x: number, y: number): void {
    if (!this.aim || this.finished) return;
    this.aim.px = x;
    this.aim.py = y;
    const p = this.pull();
    this.knob.visible = true;
    this.knob.x = this.aim.sx - p.x;
    this.knob.y = this.aim.sy - p.y;
    this.drawBow();
  }

  private release(): void {
    if (!this.aim || this.finished) return;
    const p = this.pull();
    this.aim = null;
    this.anchor.visible = this.knob.visible = false;
    for (const d of this.dots) d.visible = false;
    if (Math.hypot(p.x, p.y) >= MIN_PULL && this.ready) this.shoot(p.x * POWER, p.y * POWER);
    this.drawBow();
  }

  private aimAngle(): number {
    const p = this.pull();
    return Math.hypot(p.x, p.y) > 4 ? Math.atan2(p.y, p.x) : -0.35;
  }

  private drawBow(): void {
    const rot = this.aimAngle();
    const p = this.pull();
    const draw = this.aim ? Math.min(1, Math.hypot(p.x, p.y) / MAX_PULL) : 0;
    this.bow.rotation = rot;
    this.grip.rotation = rot;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    // Bow tips in local space (see drawScene), string nock pulled back with the draw.
    const R = 96;
    const tipX = Math.cos(1.15) * R - R + 12;
    const tipY = Math.sin(1.15) * R;
    const nockX = tipX - 8 - 70 * draw;
    for (const [i, sy] of [
      [0, -1],
      [1, 1],
    ] as const) {
      const ax = tipX;
      const ay = tipY * sy;
      const mx = (ax + nockX) / 2;
      const my = ay / 2;
      const len = Math.hypot(nockX - ax, -ay);
      const str = this.strings[i];
      str.setSize(len, 5);
      str.x = this.bowX + mx * c - my * s;
      str.y = this.bowY + mx * s + my * c;
      str.rotation = rot + Math.atan2(-ay, nockX - ax);
    }
    const showNocked = this.ready && !this.finished;
    for (const n of [this.nocked.shaft, this.nocked.head, this.nocked.fletch]) {
      n.visible = showNocked;
    }
    const tip = nockX + ARROW_LEN + 6;
    this.placeArrow(this.nocked, this.bowX + tip * c, this.bowY + tip * s, rot);

    // Dotted guide (exact trajectory, wind included).
    const show = !!this.aim && Math.hypot(p.x, p.y) >= MIN_PULL && this.ready;
    this.dots.forEach((d, i) => {
      d.visible = show;
      if (!show) return;
      const t = (i + 1) * GUIDE_STEP + 0.04;
      d.x = this.bowX + p.x * POWER * t + 0.5 * this.wind * t * t;
      d.y = this.bowY + p.y * POWER * t + 0.5 * GRAVITY * t * t;
    });
  }

  // --- Shooting ----------------------------------------------------------------

  /** Smallest positive time at which the tip reaches the target plane, moving forward. */
  crossTime(vx: number): number {
    const a = 0.5 * this.wind;
    const b = vx;
    const c = this.bowX - this.tx;
    let t = Infinity;
    if (Math.abs(a) < 1e-6) {
      if (b > 0) t = -c / b;
    } else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const r = Math.sqrt(disc);
        for (const cand of [(-b - r) / (2 * a), (-b + r) / (2 * a)]) {
          if (cand > 0 && cand < t && vx + this.wind * cand > 0) t = cand;
        }
      }
    }
    return t;
  }

  private shoot(vx: number, vy: number): void {
    this.ready = false;
    this.reloadIn = RELOAD;
    this.shots++;
    this.ctx.sfx('whoosh');
    this.ctx.haptic('light');
    const view = this.makeArrow(60);
    this.flight = { view, t0: this.elapsed, vx, vy, tc: this.crossTime(vx), done: false };
    this.placeArrow(view, this.bowX, this.bowY, Math.atan2(vy, vx));
    this.bow.scaleX = 0.9;
    this.stage.tween(this.bow, { scaleX: 1 }, 0.25, 'backOut');
  }

  private arrowAt(f: Flight, t: number): { x: number; y: number; rot: number } {
    return {
      x: this.bowX + f.vx * t + 0.5 * this.wind * t * t,
      y: this.bowY + f.vy * t + 0.5 * GRAVITY * t * t,
      rot: Math.atan2(f.vy + GRAVITY * t, f.vx + this.wind * t),
    };
  }

  private land(f: Flight): void {
    f.done = true;
    const y = this.targetY(f.t0 + f.tc);
    const at = this.arrowAt(f, f.tc);
    const dy = at.y - y;
    const bull = Math.abs(dy) <= this.radius * BULL;
    this.stuck.push({ view: f.view, dy, rot: at.rot });
    for (const n of [f.view.shaft, f.view.head, f.view.fletch]) n.setDepth(56);
    this.flight = null;
    this.hits++;
    if (bull) this.bulls++;
    this.react('happy');
    this.refresh();
    this.ctx.sfx(bull ? 'good' : 'pop');
    this.ctx.haptic(bull ? 'medium' : 'light');
    this.stage.burst(this.tx, at.y, bull ? NEON.yellow : NEON.white, bull ? 14 : 8, 320);
    const label: StageNode = bull
      ? this.stage.star(this.tx - 40, at.y - 70, 5, 46, 20, { fill: NEON.yellow, shine: true })
      : this.stage.text(this.tx - 40, at.y - 70, '+1', { size: 44, color: NEON.white });
    label.setDepth(600);
    label.scale = 0.4;
    this.stage.tween(label, { scale: 1, y: at.y - 120 }, 0.35, 'backOut');
    this.stage.tween(label, { alpha: 0 }, 0.3, 'quadIn', () => label.destroy(), 0.4);
    this.counter.scale = 1.35;
    this.stage.tween(this.counter, { scale: 1 }, 0.25, 'backOut');
    for (const tp of this.targetParts) {
      if (tp.leg === 0) {
        tp.node.scaleX = 0.88;
        this.stage.tween(tp.node, { scaleX: 1 }, 0.25, 'backOut');
      }
    }
    if (this.hits >= this.hitsNeeded) {
      this.win(this.bulls === this.hits && this.shots === this.hits);
      return;
    }
    // Next target spot, after the hit has been seen.
    this.stage.delay(0.3, () => {
      if (this.finished) return;
      for (const s of this.stuck) {
        for (const n of [s.view.shaft, s.view.head, s.view.fletch]) {
          this.stage.tween(n, { alpha: 0 }, 0.2, 'quadOut', () => n.destroy());
        }
      }
      this.stuck = [];
      this.placeTarget(false);
    });
  }

  private react(mood: 'happy' | 'sad'): void {
    this.reaction = mood;
    this.reactFor = 0.7;
    this.archer.mood = mood;
  }

  private miss(f: Flight): void {
    f.done = true;
    this.flight = null;
    this.react('sad');
    this.ctx.sfx('bad');
    const v = f.view;
    for (const n of [v.shaft, v.head, v.fletch]) {
      this.stage.tween(n, { alpha: 0 }, 0.5, 'quadIn', () => n.destroy(), 0.3);
    }
  }

  protected override step(dt: number): void {
    this.reactFor -= dt;
    this.archer.mood =
      this.reactFor > 0 ? this.reaction : this.timeLeftRatio < 0.25 ? 'scared' : 'idle';
    if (!this.ready) {
      this.reloadIn -= dt;
      if (this.reloadIn <= 0 && !this.flight) {
        this.ready = true;
        for (const n of [this.nocked.shaft, this.nocked.head, this.nocked.fletch]) {
          n.alpha = 0;
          this.stage.tween(n, { alpha: 1 }, 0.15, 'quadOut');
        }
        this.drawBow();
      }
    }
    const f = this.flight;
    if (f) {
      const t = this.elapsed - f.t0;
      if (t >= f.tc) {
        const at = this.arrowAt(f, f.tc);
        if (Math.abs(at.y - this.targetY(f.t0 + f.tc)) <= this.radius) {
          this.land(f);
        } else {
          // Passed the target plane: keep flying until it leaves the field.
          f.tc = Infinity;
          this.stage.burst(at.x, at.y, NEON.dim, 4, 120);
        }
      }
      if (this.flight === f) {
        const at = this.arrowAt(f, t);
        this.placeArrow(f.view, at.x, at.y, at.rot);
        if (at.y > this.groundY + 6 || at.x > this.stage.width + 120 || at.x < -120) {
          this.miss(f);
        }
      }
    }
    this.layoutTarget();
  }

  protected override onTimeout(): void {
    this.archer.mood = 'sad';
    super.onTimeout();
  }
}

/** Driver helper: pull vector hitting the target center if released now. */
export function solvePull(g: ArcheryGame): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestScore = Infinity;
  for (let tau = 0.3; tau <= 1.3; tau += 0.01) {
    const tyc = g.targetY(g.elapsed + tau);
    const vx = (g.tx - g.bowX - 0.5 * g.wind * tau * tau) / tau;
    const vy = (tyc - g.bowY - 0.5 * GRAVITY * tau * tau) / tau;
    if (vx <= 0 || vx + g.wind * tau <= 0) continue;
    const px = vx / POWER;
    const py = vy / POWER;
    const len = Math.hypot(px, py);
    if (len > MAX_PULL - 4 || len < MIN_PULL + 4) continue;
    // Prefer medium pulls (natural arcs).
    const score = Math.abs(len - 170);
    if (score < bestScore && Math.abs(g.crossTime(vx) - tau) < 1e-3) {
      bestScore = score;
      best = { x: px, y: py };
    }
  }
  return best;
}

export default defineMiniGame({
  id: 'archery',
  name: { fr: "Tir à l'arc", en: 'Archery' },
  category: 'precision',
  instruction: { fr: 'Tire, relâche, vise la cible !', en: 'Pull back and hit the target!' },
  help: {
    fr: 'Tire vers l’arrière puis relâche pour tirer. Attention au vent et à la cible mobile.',
    en: 'Drag back and release to shoot. Mind the wind and the moving target.',
  },
  create: () => new ArcheryGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.85 - 0.3 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as ArcheryGame;
      for (let i = 0; i < 2000 && !g.finished; i++) {
        if (g.ready && !g.flight) {
          const p = solvePull(g);
          if (p) {
            const sx = stage.cx + 60;
            const sy = stage.height * 0.4;
            stage.pointerDown(sx, sy);
            stage.pointerMove(sx - p.x, sy - p.y);
            stage.pointerUp(sx - p.x, sy - p.y);
          }
        }
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as ArcheryGame;
      // Shoot straight into the ground in front of the bow.
      for (let i = 0; i < 2000 && !g.finished; i++) {
        if (g.ready) {
          stage.pointerDown(300, 300);
          stage.pointerMove(260, 200);
          stage.pointerUp(260, 200);
        }
        step(1 / 60);
      }
    },
  },
});
