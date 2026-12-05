import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, RectNode, StageNode } from '../sdk/Stage';

/**
 * ATTRAPE / CATCH - drag the player's hero (carrying a basket over its head)
 * to catch N falling fruits (apples, oranges, pears) while dodging rocks and
 * bombs. Progress: a row of fruit slots at the top fills up.
 *
 * Fairness: the whole fall schedule is generated up front around a hidden
 * "reference path" that the basket can follow at 60% of its top speed. Each of
 * the N required goodies lands exactly on that path, and bad items only land
 * where they stay clear of it. Extra goodies are sprinkled anywhere as bonus.
 */
const LEVELS = [
  { need: 6, fall: 520, every: 0.85, bad: 0.6, extra: 0.35, w: 200 },
  { need: 7, fall: 590, every: 0.78, bad: 0.48, extra: 0.3, w: 188 },
  { need: 8, fall: 660, every: 0.72, bad: 0.4, extra: 0.25, w: 176 },
  { need: 9, fall: 740, every: 0.66, bad: 0.33, extra: 0.2, w: 164 },
  { need: 10, fall: 820, every: 0.6, bad: 0.28, extra: 0.15, w: 152 },
];

/** Basket top speed (units / s). */
export const BASKET_SPEED = 1700;
const SPAWN_Y = -60;
/** Clearance between a bad item and the reference path when it lands. */
const BAD_CLEAR = 40;

export type ItemKind = 'apple' | 'orange' | 'pear' | 'rock' | 'bomb';

const FRUIT_COLOR: Partial<Record<ItemKind, number>> = {
  apple: NEON.red,
  orange: NEON.orange,
  pear: mix(NEON.green, NEON.yellow, 0.45),
};

export interface FallItem {
  kind: ItemKind;
  good: boolean;
  /** On the reference path (required for the fairness guarantee). */
  planned: boolean;
  x: number;
  y: number;
  r: number;
  v: number;
  spawnAt: number;
  landAt: number;
  spin: number;
  parts: Array<{ node: StageNode; dx: number; dy: number }>;
  done: boolean;
}

export class CatchGame extends MiniGame {
  items: FallItem[] = [];
  /** Reference path keyframes (t, x). */
  keys: Array<{ t: number; x: number }> = [];
  basketX = 0;
  targetX = 0;
  catchY = 0;
  halfW = 0;
  caught = 0;
  need = 0;
  private body!: RectNode;
  private rim!: RectNode;
  /** The player's hero, holding the basket over its head. */
  hero!: AvatarNode;
  /** Progress: one slot per required fruit, filled with the fruit caught. */
  private slots: CircleNode[] = [];
  private basketParts: RectNode[] = [];
  private missed = 0;
  private happyFor = 0;

  protected setup(): void {
    const s = this.stage;
    const p = levelParams(LEVELS, this.difficulty);
    this.need = Math.round(p.need);
    this.halfW = p.w / 2;
    this.catchY = s.height - 200;
    this.basketX = s.cx;
    this.targetX = s.cx;
    const fallTime = (v: number) => (this.catchY - SPAWN_Y) / v;

    // Reference path: catch points (T_i, g_i) reachable at 60% speed (smoothstep peak 1.5x).
    const maxStep = (BASKET_SPEED * 0.6 * p.every) / 1.5;
    const lo = this.halfW + 10;
    const hi = s.width - lo;
    let t = fallTime(p.fall) + 0.5;
    let x = s.cx;
    for (let i = 0; i < this.need; i++) {
      const a = Math.max(lo, x - maxStep);
      const b = Math.min(hi, x + maxStep);
      const r = this.rng.next();
      // Bias towards long moves so the player really has to travel.
      x = r < 0.5 ? a + (b - a) * r * 0.7 : b - (b - a) * (1 - r) * 0.7;
      this.keys.push({ t, x });
      t += p.every * this.rng.range(0.95, 1.15);
    }
    const lastT = this.keys[this.keys.length - 1].t;
    this.timeLimit = lastT + 1.2;

    const goods: ItemKind[] = ['apple', 'orange', 'pear'];
    for (const k of this.keys) {
      const v = p.fall * this.rng.range(0.92, 1.1);
      this.addItem(this.rng.pick(goods), true, k.x, v, k.t - fallTime(v));
    }
    // Bonus goodies anywhere.
    const extras = Math.round(this.need * p.extra);
    for (let i = 0; i < extras; i++) {
      const v = p.fall * this.rng.range(0.92, 1.1);
      const land = this.rng.range(fallTime(v) + 0.3, lastT);
      this.addItem(this.rng.pick(goods), false, this.rng.range(lo, hi), v, land - fallTime(v));
    }
    // Bad items, only where the reference path is clear at landing time.
    for (let spawn = 0.2; spawn < lastT - 0.4; spawn += p.bad * this.rng.range(0.75, 1.25)) {
      const v = p.fall * this.rng.range(0.95, 1.2);
      const land = spawn + fallTime(v);
      const r = 36;
      for (let k = 0; k < 14; k++) {
        const near = this.rng.chance(0.5);
        const px = this.pathAt(land);
        const c = near
          ? px +
            (this.rng.chance(0.5) ? 1 : -1) * (this.halfW + r + BAD_CLEAR + this.rng.range(5, 140))
          : this.rng.range(50, s.width - 50);
        if (c < 46 || c > s.width - 46) continue;
        if (this.badIsFair(c, r, land)) {
          this.addItem(this.rng.chance(0.5) ? 'rock' : 'bomb', false, c, v, spawn);
          break;
        }
      }
    }
    this.items.sort((a, b) => a.spawnAt - b.spawnAt);

    // Ground, then the hero carrying the basket over its head.
    s.rect(s.cx, this.catchY + 120, s.width - 30, 150, {
      fill: mix(NEON.green, NEON.panel, 0.7),
      radius: 40,
      shadow: 6,
    }).setDepth(2);
    this.hero = s.avatar(s.cx, this.catchY + 96, 42);
    this.hero.setDepth(55).setTag('hero');
    this.body = s.rect(s.cx, this.catchY + 30, p.w - 24, 52, {
      fill: mix(NEON.orange, NEON.bg, 0.25),
      radius: 22,
      shadow: 7,
      shine: true,
    });
    this.body.setDepth(60).setTag('basket');
    this.rim = s.rect(s.cx, this.catchY + 6, p.w, 24, {
      fill: mix(NEON.orange, NEON.white, 0.3),
      radius: 12,
      shine: true,
    });
    this.rim.setDepth(61);
    // Wicker stripes on the basket.
    const stripes: RectNode[] = [];
    for (let i = -2; i <= 2; i++) {
      const st = s.rect(s.cx + i * (p.w / 6), this.catchY + 32, 6, 38, {
        fill: mix(NEON.orange, NEON.bg, 0.5),
        radius: 3,
      });
      st.setDepth(62);
      stripes.push(st);
    }
    this.basketParts = [this.body, this.rim, ...stripes];
    for (const n of [...this.basketParts, this.hero]) {
      n.data.dx = n.x - s.cx;
      n.scale = 0.3;
      s.tween(n, { scale: 1 }, 0.35, 'backOut');
    }

    // Progress: a row of empty fruit slots that fill up as fruits are caught.
    const gap = Math.min(58, (s.width - 120) / this.need);
    const rowW = gap * this.need;
    s.rect(s.cx, 62, rowW + 34, 72, {
      fill: mix(NEON.green, NEON.panel, 0.72),
      radius: 36,
      shadow: 5,
    }).setDepth(200);
    for (let i = 0; i < this.need; i++) {
      const slot = s.circle(s.cx - rowW / 2 + gap * (i + 0.5), 64, gap * 0.36, {
        fill: NEON.bg,
        fillAlpha: 0.45,
        stroke: NEON.white,
        strokeWidth: 3,
        strokeAlpha: 0.35,
      });
      slot.setDepth(201).setTag('slot');
      this.slots.push(slot);
    }

    const follow = (px: number) => {
      if (s.pointerIsDown) this.targetX = Math.max(this.halfW, Math.min(s.width - this.halfW, px));
    };
    s.onPointerDown(follow);
    s.onPointerMove(follow);
  }

  /** X of the reference path at time t (smoothstep between catch points). */
  pathAt(t: number): number {
    let t0 = 0;
    let x0 = this.stage.cx;
    for (const k of this.keys) {
      if (t <= k.t) {
        const u = Math.max(0, Math.min(1, (t - t0) / (k.t - t0)));
        return x0 + (k.x - x0) * u * u * (3 - 2 * u);
      }
      t0 = k.t;
      x0 = k.x;
    }
    return x0;
  }

  badIsFair(x: number, r: number, land: number): boolean {
    for (let t = land - 0.12; t <= land + 0.12; t += 0.02) {
      if (Math.abs(this.pathAt(t) - x) < this.halfW + r + BAD_CLEAR) return false;
    }
    return true;
  }

  private addItem(kind: ItemKind, planned: boolean, x: number, v: number, spawnAt: number): void {
    const good = kind === 'apple' || kind === 'orange' || kind === 'pear';
    this.items.push({
      kind,
      good,
      planned,
      x,
      y: SPAWN_Y,
      r: 34,
      v,
      spawnAt,
      landAt: spawnAt + (this.catchY - SPAWN_Y) / v,
      spin: 0,
      parts: [],
      done: false,
    });
  }

  private draw(it: FallItem): void {
    const s = this.stage;
    const add = (node: StageNode, dx: number, dy: number) => {
      node.setDepth(30 + it.parts.length);
      it.parts.push({ node, dx, dy });
    };
    switch (it.kind) {
      case 'apple':
        add(s.circle(it.x, it.y, it.r, { fill: NEON.red, shadow: 5, shine: true }), 0, 0);
        add(s.rect(it.x, it.y, 8, 20, { fill: mix(NEON.orange, NEON.bg, 0.5), radius: 4 }), 0, -36);
        add(s.circle(it.x, it.y, 11, { fill: NEON.green }), 12, -36);
        break;
      case 'orange':
        add(s.circle(it.x, it.y, it.r, { fill: NEON.orange, shadow: 5, shine: true }), 0, 0);
        add(s.circle(it.x, it.y, 10, { fill: NEON.green }), 8, -32);
        break;
      case 'pear': {
        const c = FRUIT_COLOR.pear ?? NEON.green;
        add(s.circle(it.x, it.y, it.r, { fill: c, shadow: 5, shine: true }), 0, 6);
        add(s.circle(it.x, it.y, it.r * 0.62, { fill: c }), 0, -22);
        add(s.rect(it.x, it.y, 7, 18, { fill: mix(NEON.orange, NEON.bg, 0.5), radius: 3 }), 0, -46);
        break;
      }
      case 'rock': {
        const pts: number[] = [];
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          const rr = it.r * this.rng.range(0.85, 1.05);
          pts.push(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        add(s.poly(it.x, it.y, pts, { fill: 0x7d82a3, shadow: 6 }), 0, 0);
        add(s.circle(it.x, it.y, 10, { fill: 0x5b5f80 }), -9, -6);
        add(s.circle(it.x, it.y, 7, { fill: 0x5b5f80 }), 12, 10);
        break;
      }
      case 'bomb':
        add(s.circle(it.x, it.y, it.r, { fill: 0x2b2f4f, shadow: 6, shine: true }), 0, 0);
        add(s.rect(it.x, it.y, 14, 16, { fill: 0x555a80, radius: 4 }), 14, -32);
        add(s.circle(it.x, it.y, 10, { fill: NEON.orange }), 20, -44);
        break;
    }
    const main = it.parts[0].node;
    main.setTag(it.good ? 'good' : 'bad');
    main.scale = 0.3;
    s.tween(main, { scale: 1 }, 0.25, 'backOut');
  }

  private removeItem(it: FallItem): void {
    it.done = true;
    for (const p of it.parts) p.node.destroy();
    it.parts = [];
  }

  /** Fills the next progress slot with a small icon of the fruit just caught. */
  private fillSlot(kind: ItemKind): void {
    const slot = this.slots[this.caught - 1];
    if (!slot) return;
    const s = this.stage;
    const color = FRUIT_COLOR[kind] ?? NEON.red;
    slot.setStyle({ fill: color, fillAlpha: 1, stroke: NEON.white, strokeAlpha: 0.9, shine: true });
    const leaf = s.circle(slot.x + slot.r * 0.45, slot.y - slot.r * 0.85, slot.r * 0.36, {
      fill: kind === 'orange' ? NEON.green : mix(NEON.green, NEON.bg, 0.2),
    });
    leaf.setDepth(202);
    slot.scale = 1.6;
    s.tween(slot, { scale: 1 }, 0.3, 'backOut');
    leaf.scale = 0;
    s.tween(leaf, { scale: 1 }, 0.3, 'backOut');
  }

  private catchIt(it: FallItem): void {
    const s = this.stage;
    if (!it.good) {
      s.burst(it.x, this.catchY, it.kind === 'bomb' ? NEON.orange : 0x7d82a3, 18, 420);
      s.burst(it.x, this.catchY, NEON.red, 8, 260);
      this.body.setFill(NEON.red);
      this.hero.mood = 'sad';
      this.removeItem(it);
      this.lose();
      return;
    }
    this.caught++;
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    const color = FRUIT_COLOR[it.kind] ?? NEON.yellow;
    s.burst(it.x, this.catchY, color, 10, 300);
    this.removeItem(it);
    this.body.scaleY = 0.8;
    this.body.scaleX = 1.12;
    s.tween(this.body, { scaleX: 1, scaleY: 1 }, 0.25, 'backOut');
    this.fillSlot(it.kind);
    this.happyFor = 0.4;
    if (this.caught >= this.need) {
      this.hero.mood = 'happy';
      this.win(this.missed === 0);
    }
  }

  protected override step(dt: number): void {
    const s = this.stage;
    const t = this.elapsed;
    const dx = this.targetX - this.basketX;
    const max = BASKET_SPEED * dt;
    this.basketX += Math.abs(dx) <= max ? dx : Math.sign(dx) * max;
    const lean = Math.max(-0.25, Math.min(0.25, dx / 400));
    for (const n of [...this.basketParts, this.hero]) {
      n.x = this.basketX + (n.data.dx as number);
    }
    this.body.rotation = lean * 0.5;
    this.rim.rotation = lean * 0.5;
    this.hero.rotation = lean * 0.6;
    // Mood: scared when a rock / bomb is about to land in the basket.
    this.happyFor -= dt;
    const threat = this.items.some(
      (it) =>
        !it.good &&
        !it.done &&
        it.parts.length > 0 &&
        it.landAt - t < 0.7 &&
        it.landAt > t &&
        Math.abs(it.x - this.basketX) < this.halfW + it.r + 30,
    );
    this.hero.mood = threat ? 'scared' : this.happyFor > 0 ? 'happy' : 'idle';

    for (const it of this.items) {
      if (it.done) continue;
      if (!it.parts.length) {
        if (t < it.spawnAt) continue;
        this.draw(it);
      }
      const prevY = it.y;
      it.y = SPAWN_Y + it.v * (t - it.spawnAt);
      it.parts[0].node.rotation += it.spin * dt;
      for (const p of it.parts) {
        p.node.x = it.x + p.dx;
        p.node.y = it.y + p.dy;
      }
      if (it.kind === 'bomb') it.parts[2].node.alpha = 0.5 + 0.5 * Math.abs(Math.sin(t * 20));
      if (prevY < this.catchY && it.y >= this.catchY) {
        const reach = it.good ? this.halfW + it.r * 0.3 : this.halfW - 10 + it.r * 0.3;
        if (Math.abs(it.x - this.basketX) < reach) {
          this.catchIt(it);
          if (this.finished) return;
          continue;
        }
      }
      if (it.y > s.height - 120 && it.y - it.v * dt <= s.height - 120) {
        // Hits the ground: a puff; missed goodies cost the "perfect" bonus.
        s.burst(it.x, s.height - 120, it.good ? NEON.dim : 0x7d82a3, 5, 160);
        if (it.planned) this.missed++;
        this.removeItem(it);
      }
    }
  }
}

export default defineMiniGame({
  id: 'catch',
  name: { fr: 'Attrape-tout', en: 'Catch It' },
  category: 'arcade',
  instruction: { fr: 'Attrape les fruits !', en: 'Catch the fruits!' },
  help: {
    fr: 'Fais glisser le panier pour attraper les fruits, évite pierres et bombes.',
    en: 'Drag the basket to catch the fruits, avoid rocks and bombs.',
  },
  create: () => new CatchGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.15),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    const full = 2 + p.need * p.every;
    return full * (0.6 + 0.4 * logisticSuccess(skill, d, 1.15));
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as CatchGame;
      stage.pointerDown(g.basketX, g.catchY + 40);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        stage.pointerMove(g.pathAt(g.elapsed + 1 / 60), g.catchY + 40);
        step(1 / 60);
      }
      stage.pointerUp(g.basketX, g.catchY + 40);
    },
    fail(game, stage, step) {
      const g = game as CatchGame;
      stage.pointerDown(g.basketX, g.catchY + 40);
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const bad = g.items
          .filter((it) => !it.good && !it.done && it.landAt > g.elapsed)
          .sort((a, b) => a.landAt - b.landAt)[0];
        if (bad) stage.pointerMove(bad.x, g.catchY + 40);
        step(1 / 60);
      }
    },
  },
});
