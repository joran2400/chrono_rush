import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { DISTINCT, mix, NEON } from '../sdk/palette';
import type { CircleNode, PolyNode, RectNode, TextNode } from '../sdk/Stage';

/**
 * BALLONS / BALLOONS - numbered balloons float up from the bottom while
 * swaying. Pop them in ascending order (numbers may skip at higher levels).
 * Popping the wrong one, or letting one fly away, is a fail.
 *
 * Fairness: a reference schedule pops balloon k at
 *   t_k = max(t_{k-1} + gap, enter_k + react)
 * and each balloon's rise speed is capped so that it is still well inside the
 * screen (center below DEADLINE_Y) `slack` seconds after t_k. Taps that cover
 * several overlapping balloons always pick the expected one.
 */
const LEVELS = [
  { count: 5, travel: 5.8, spread: 1.6, sway: 30, gap: 0.62, slack: 0.75, skip: 0, r: 60 },
  { count: 6, travel: 5.1, spread: 1.9, sway: 45, gap: 0.56, slack: 0.62, skip: 0.15, r: 58 },
  { count: 7, travel: 4.6, spread: 2.2, sway: 60, gap: 0.52, slack: 0.52, skip: 0.3, r: 56 },
  { count: 8, travel: 4.1, spread: 2.4, sway: 75, gap: 0.48, slack: 0.44, skip: 0.45, r: 54 },
  { count: 9, travel: 3.7, spread: 2.6, sway: 90, gap: 0.45, slack: 0.36, skip: 0.6, r: 52 },
];

/** Reaction time assumed after a balloon fully enters the screen. */
const REACT = 0.3;
/** A balloon must still have its center below this y at its deadline. */
const DEADLINE_Y = 110;
const STRING_LEN = 78;

export interface Balloon {
  value: number;
  color: number;
  r: number;
  x0: number;
  amp: number;
  freq: number;
  phase: number;
  delay: number;
  speed: number;
  /** Reference pop time of the fairness schedule. */
  plannedAt: number;
  /** Time the center reaches DEADLINE_Y. */
  deadline: number;
  x: number;
  y: number;
  popped: boolean;
  body: CircleNode;
  knot: PolyNode;
  string: RectNode;
  label: TextNode;
}

export class BalloonsGame extends MiniGame {
  balloons: Balloon[] = [];
  /** Index (in `balloons`, sorted by value) of the next balloon to pop. */
  next = 0;
  startY = 0;
  scheduleEnd = 0;
  private nextDot!: CircleNode;
  private nextText!: TextNode;
  private clouds: Array<{ node: CircleNode; v: number }> = [];

  protected setup(): void {
    const s = this.stage;
    const p = levelParams(LEVELS, this.difficulty);
    const count = Math.round(p.count);
    const r = p.r;
    this.startY = s.height + r + 40;

    // Soft sky decor: big translucent clouds drifting slowly.
    for (let i = 0; i < 3; i++) {
      const cy = s.height * (0.18 + i * 0.3);
      const cx = this.rng.range(80, s.width - 80);
      for (let j = 0; j < 3; j++) {
        const c = s.circle(cx + (j - 1) * 70, cy + (j === 1 ? -26 : 0), j === 1 ? 70 : 52, {
          fill: NEON.white,
          fillAlpha: 0.05,
        });
        c.setDepth(1);
        this.clouds.push({ node: c, v: 8 + i * 5 });
      }
    }

    // Values: ascending, consecutive at level 0, with random skips later.
    const values: number[] = [];
    let v = 1;
    for (let i = 0; i < count; i++) {
      values.push(v);
      v += this.rng.chance(p.skip) ? this.rng.int(2, 3) : 1;
    }

    // Horizontal slots, shuffled so value order and position are unrelated.
    const margin = r + 18;
    const slotW = (s.width - 2 * margin) / count;
    const slots = this.rng.shuffle(
      Array.from({ length: count }, (_, i) => margin + slotW * (i + 0.5)),
    );
    const baseSpeed = (s.height + 2 * r + 40) / p.travel;
    const reachDead = this.startY - DEADLINE_Y;
    const reachEnter = this.startY - (s.height - r - 10);

    let prev = -Infinity;
    values.forEach((value, i) => {
      const x0 = slots[i] + this.rng.range(-slotW * 0.25, slotW * 0.25);
      const amp = Math.min(p.sway, x0 - margin + 20, s.width - margin + 20 - x0, p.sway);
      const delay = this.rng.range(0, p.spread);
      let speed = baseSpeed * this.rng.range(0.9, 1.15);
      // Cap the speed so the reference schedule always has `slack` seconds left.
      const need = prev + p.gap + p.slack - delay;
      if (need > 0) speed = Math.min(speed, reachDead / need);
      const enter = delay + reachEnter / speed;
      const plannedAt = Math.max(prev + p.gap, enter + REACT);
      prev = plannedAt;
      const color = DISTINCT[(value * 3 + i) % DISTINCT.length];
      const string = s.rect(x0, this.startY, 5, STRING_LEN, {
        fill: mix(NEON.white, color, 0.4),
        fillAlpha: 0.55,
        radius: 2.5,
      });
      string.setDepth(10 + i * 4);
      const knot = s.poly(x0, this.startY, [-11, 10, 11, 10, 0, -4], {
        fill: mix(color, NEON.bg, 0.15),
      });
      knot.setDepth(11 + i * 4);
      const body = s.circle(x0, this.startY, r, { fill: color, shadow: 6, shine: true });
      body.scaleY = 1.12;
      body.setDepth(12 + i * 4).setTag('balloon', { value });
      const label = s.text(x0, this.startY, String(value), { size: r * 0.85, color: NEON.white });
      label.setDepth(13 + i * 4);
      this.balloons.push({
        value,
        color,
        r,
        x0,
        amp: Math.max(0, amp),
        freq: this.rng.range(1.2, 2.2),
        phase: this.rng.range(0, Math.PI * 2),
        delay,
        speed,
        plannedAt,
        deadline: delay + reachDead / speed,
        x: x0,
        y: this.startY,
        popped: false,
        body,
        knot,
        string,
        label,
      });
    });
    this.scheduleEnd = prev;
    this.timeLimit = Math.max(...this.balloons.map((b) => b.delay + (this.startY + b.r) / b.speed));
    this.timeLimit += 1;

    // "Next" pill at the bottom.
    s.rect(s.cx, s.height - 56, 170, 76, {
      fill: mix(NEON.panelLight, NEON.panel, 0.4),
      fillAlpha: 0.85,
      radius: 38,
      shadow: 5,
    }).setDepth(200);
    s.poly(s.cx - 44, s.height - 56, [-14, -16, 14, 0, -14, 16], { fill: NEON.dim }).setDepth(201);
    this.nextDot = s.circle(s.cx + 26, s.height - 56, 30, { shine: true, fill: NEON.cyan });
    this.nextDot.setDepth(201);
    this.nextText = s.text(s.cx + 26, s.height - 56, '', { size: 30 });
    this.nextText.setDepth(202);
    this.refreshNext();

    s.onPointerDown((x, y) => this.onTap(x, y));
    this.place();
  }

  get expected(): Balloon | undefined {
    return this.balloons[this.next];
  }

  private refreshNext(): void {
    const b = this.expected;
    if (!b) return;
    this.nextDot.setFill(b.color);
    this.nextText.setText(String(b.value));
    this.nextDot.scale = 0.5;
    this.stage.tween(this.nextDot, { scale: 1 }, 0.25, 'backOut');
  }

  private hits(b: Balloon, x: number, y: number): boolean {
    return !b.popped && b.body.contains(x, y);
  }

  private onTap(x: number, y: number): void {
    if (this.finished) return;
    const exp = this.expected;
    if (exp && this.hits(exp, x, y)) {
      this.pop(exp);
      return;
    }
    const wrong = this.balloons.find((b) => this.hits(b, x, y));
    if (!wrong) return;
    // Wrong balloon: it flashes red, wobbles, and the round is lost.
    wrong.body.setFill(NEON.red);
    wrong.body.scale = 1.25;
    this.stage.tween(wrong.body, { scaleX: 1, scaleY: 1.12 }, 0.3, 'backOut');
    if (exp && exp.y < this.stage.height) {
      exp.body.scale = 1.3;
      this.stage.tween(exp.body, { scaleX: 1, scaleY: 1.12 }, 0.4, 'backOut');
    }
    this.lose();
  }

  private pop(b: Balloon): void {
    const s = this.stage;
    b.popped = true;
    this.next++;
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    s.burst(b.x, b.y, b.color, 10, 380);
    s.burst(b.x, b.y, NEON.white, 3, 200);
    s.tween(b.body, { scale: 1.5, alpha: 0 }, 0.16, 'quadOut', () => b.body.destroy());
    s.tween(b.label, { scale: 1.6, alpha: 0 }, 0.16, 'quadOut', () => b.label.destroy());
    s.tween(b.knot, { y: b.knot.y + 260, alpha: 0 }, 0.6, 'quadIn', () => b.knot.destroy());
    s.tween(
      b.string,
      { y: b.string.y + 260, alpha: 0, rotation: b.string.rotation + 0.8 },
      0.6,
      'quadIn',
      () => b.string.destroy(),
    );
    if (this.next >= this.balloons.length) {
      this.win(this.elapsed <= this.scheduleEnd + 0.6);
      return;
    }
    this.refreshNext();
  }

  private place(): void {
    const t = this.elapsed;
    for (const b of this.balloons) {
      if (b.popped) continue;
      b.y = this.startY - b.speed * Math.max(0, t - b.delay);
      const sw = Math.sin(b.freq * t + b.phase);
      b.x = b.x0 + b.amp * sw;
      b.body.x = b.x;
      b.body.y = b.y;
      b.body.rotation = sw * 0.08;
      b.label.x = b.x;
      b.label.y = b.y;
      const ky = b.y + b.r * 1.12 + 2;
      b.knot.x = b.x;
      b.knot.y = ky;
      const lean = -Math.cos(b.freq * t + b.phase) * 0.18;
      b.string.rotation = lean;
      b.string.x = b.x - Math.sin(lean) * STRING_LEN * 0.5;
      b.string.y = ky + 8 + Math.cos(lean) * STRING_LEN * 0.5;
    }
  }

  protected override step(dt: number): void {
    this.place();
    for (const c of this.clouds) {
      c.node.x += c.v * dt;
      if (c.node.x > this.stage.width + 120) c.node.x = -120;
    }
    for (const b of this.balloons) {
      if (!b.popped && b.y < -b.r * 1.15) {
        // Flew away: a red flash at the top edge.
        const flash = this.stage.rect(this.stage.cx, 0, this.stage.width, 60, {
          fill: NEON.red,
          fillAlpha: 0.5,
        });
        flash.setDepth(300);
        this.stage.tween(flash, { alpha: 0 }, 0.6);
        this.stage.burst(Math.min(this.stage.width - 30, Math.max(30, b.x)), 10, b.color, 10);
        this.lose();
        return;
      }
    }
  }
}

export default defineMiniGame({
  id: 'balloons',
  name: { fr: 'Ballons', en: 'Balloons' },
  category: 'reflex',
  instruction: { fr: 'Éclate-les dans l’ordre !', en: 'Pop them in order!' },
  help: {
    fr: 'Éclate les ballons du plus petit au plus grand numéro avant qu’ils s’envolent.',
    en: 'Pop the balloons from the smallest number up before they fly away.',
  },
  create: () => new BalloonsGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return 1 + p.count * p.gap * (1.6 - 0.6 * skill);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as BalloonsGame;
      for (let i = 0; i < 2000 && !g.finished; i++) {
        const b = g.expected;
        if (b && b.y < stage.height - b.r && b.y > 0) {
          stage.pointerDown(b.x, b.y);
          stage.pointerUp(b.x, b.y);
        }
        step(1 / 60);
      }
    },
  },
});
