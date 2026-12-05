import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * TAUPES / MOLES - whack-a-mole on a 3x3 lawn. Cute moles pop out of their
 * holes: tap them before they hide again. Traps pop up too, more and more
 * of them: bombs, hedgehogs and robot moles (all with a red danger ring).
 * Tapping a single trap is an immediate loss. Hit the quota before time runs out.
 */
const LEVELS = [
  { quota: 5, time: 6.5, interval: 0.42, up: 0.8, decoy: 0.35, maxUp: 3 },
  { quota: 6, time: 6.5, interval: 0.36, up: 0.7, decoy: 0.42, maxUp: 3 },
  { quota: 8, time: 6.8, interval: 0.32, up: 0.6, decoy: 0.47, maxUp: 3 },
  { quota: 9, time: 7, interval: 0.26, up: 0.52, decoy: 0.53, maxUp: 4 },
  { quota: 10, time: 7, interval: 0.21, up: 0.45, decoy: 0.58, maxUp: 4 },
];

/** Seconds to pop up / to hide. */
const RISE = 0.14;
const HIDE = 0.16;
/** A hole stays empty at least this long between two creatures. */
const HOLE_GAP = 0.4;
/** At least this many times the quota of moles pop up early enough. */
const MOLE_SURPLUS = 1.35;
/** Vertical offsets of a creature's center: hidden (below the rim) and fully up. */
const HIDDEN_DY = 104;
const UP_DY = -40;
const HOLE_RX = 96;
const HOLE_RY = 44;

export type CreatureKind = 'mole' | 'bomb' | 'hedgehog' | 'robot';

export interface MoleEvent {
  t: number;
  hole: number;
  kind: CreatureKind;
  up: number;
}

interface Part {
  node: StageNode;
  lx: number;
  ly: number;
}

export interface Creature {
  kind: CreatureKind;
  hole: number;
  phase: 'rising' | 'up' | 'hiding' | 'whacked';
  /** Time spent in the current phase. */
  t: number;
  up: number;
  /** 0 = hidden, 1 = fully up. */
  rise: number;
  parts: Part[];
}

interface Hole {
  x: number;
  y: number;
  zone: RectNode;
  creature: Creature | null;
}

function ellipseArc(rx: number, ry: number, from: number, to: number, n: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = from + ((to - from) * i) / n;
    pts.push(Math.cos(a) * rx, Math.sin(a) * ry);
  }
  return pts;
}

export class MolesGame extends MiniGame {
  quota = 6;
  hits = 0;
  missed = 0;
  events: MoleEvent[] = [];
  holes: Hole[] = [];
  creatures: Creature[] = [];
  private p = LEVELS[0];
  private next = 0;
  private counter!: TextNode;
  private lawn = 0;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.time;
    this.quota = Math.round(this.p.quota);
    this.drawScene();
    // Fairness: re-plan a little denser until enough moles pop up in time.
    for (let k = 0; k < 8; k++) {
      this.events = this.plan(Math.pow(0.92, k));
      if (this.molesInTime(this.events) >= Math.ceil(this.quota * MOLE_SURPLUS)) break;
    }
  }

  private drawScene(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    this.lawn = mix(NEON.green, NEON.bg, 0.42);
    const sp = Math.min(235, (height - 330) / 2.5);
    const yc = 200 + (height - 200) / 2;
    const top = yc - sp - 150;
    // Lawn: a big soft panel with a lighter band and a few flowers.
    S.rect(cx, (top + height + 60) / 2, width - 24, height + 60 - top, {
      fill: this.lawn,
      radius: 44,
      shadow: 8,
    }).setDepth(1);
    S.circle(width * 0.12, top + 40, 120, { fill: NEON.green, fillAlpha: 0.08 }).setDepth(2);
    S.circle(width * 0.92, height * 0.78, 160, { fill: NEON.green, fillAlpha: 0.07 }).setDepth(2);

    // HUD pill.
    S.rect(cx, 62, 230, 80, { fill: NEON.panel, radius: 40, shadow: 5, shine: true }).setDepth(500);
    S.circle(cx - 66, 62, 24, {
      fill: mix(NEON.orange, NEON.bg, 0.4),
      shine: true,
    }).setDepth(501);
    S.circle(cx - 66, 68, 10, { fill: mix(NEON.orange, NEON.white, 0.55) }).setDepth(502);
    this.counter = S.text(cx + 22, 62, '', { size: 40, color: NEON.white }).setDepth(501);
    this.refresh();

    const rimFill = mix(NEON.orange, NEON.bg, 0.55);
    const holeFill = mix(NEON.bg, NEON.orange, 0.12);
    for (let i = 0; i < 9; i++) {
      const r = Math.floor(i / 3);
      const x = cx + ((i % 3) - 1) * 222;
      const y = yc + (r - 1) * sp;
      const base = 10 + r * 10;
      S.circle(x, y - 2, HOLE_RX, { fill: rimFill, shadow: 4 }).setDepth(base).scaleY = 0.5;
      S.circle(x, y, HOLE_RX - 12, { fill: holeFill }).setDepth(base + 1).scaleY = 0.44;
      // Lawn cover below the front rim: hides the creature's lower part.
      const cover = [-HOLE_RX - 30, 0, ...ellipseArc(HOLE_RX, HOLE_RY, Math.PI, 0, 16)];
      cover.push(HOLE_RX + 30, 0, HOLE_RX + 30, 178, -HOLE_RX - 30, 178);
      S.poly(x, y, cover, { fill: this.lawn }).setDepth(base + 7);
      // Front lip of the hole (a dirt crescent).
      const lip = [
        ...ellipseArc(HOLE_RX, HOLE_RY + 6, Math.PI, 0, 16),
        ...ellipseArc(HOLE_RX - 12, HOLE_RY - 6, 0, Math.PI, 16),
      ];
      S.poly(x, y, lip, { fill: mix(rimFill, NEON.white, 0.12) }).setDepth(base + 8);
      // Tuft of grass between the holes.
      if (i % 3 !== 2) {
        S.poly(x + 111, y + 70, [-16, 0, -8, -26, 0, -6, 8, -30, 14, -4, 20, -20, 22, 0], {
          fill: mix(NEON.green, NEON.white, 0.1),
          fillAlpha: 0.7,
        }).setDepth(base + 8);
      }
      // Big invisible tap zone covering the hole and the popped-up creature.
      const zone = S.rect(x, y - 50, 210, Math.min(220, sp - 8), { fill: 0, fillAlpha: 0 });
      zone.setDepth(400).setTag('hole', { index: i });
      zone.hitPadding = 4;
      const hole: Hole = { x, y, zone, creature: null };
      zone.onTap(() => this.hit(hole));
      this.holes.push(hole);
    }
  }

  /** Pre-computes every pop-up so that enough moles always appear in time. */
  /** Moles fully up for a while before the end. */
  molesInTime(events: readonly MoleEvent[]): number {
    return events.filter((e) => e.kind === 'mole' && e.t + RISE + e.up * 0.6 < this.timeLimit)
      .length;
  }

  private plan(density: number): MoleEvent[] {
    const out: MoleEvent[] = [];
    const freeAt = new Array<number>(9).fill(0);
    const end = (e: MoleEvent) => e.t + RISE + e.up + HIDE;
    let t = 0.35;
    while (t < this.timeLimit - 0.35) {
      const active = out.filter((e) => end(e) > t).length;
      const free = [...Array(9).keys()].filter((h) => freeAt[h] <= t);
      if (active < Math.round(this.p.maxUp) && free.length) {
        const hole = this.rng.pick(free);
        const decoy = t > 0.8 && this.rng.chance(this.p.decoy);
        const kind: CreatureKind = decoy
          ? this.rng.pick(['bomb', 'hedgehog', 'robot'] as const)
          : 'mole';
        const e: MoleEvent = { t, hole, kind, up: this.p.up * this.rng.range(0.9, 1.12) };
        out.push(e);
        freeAt[hole] = end(e) + HOLE_GAP;
        t += this.p.interval * density * this.rng.range(0.75, 1.25);
      } else t += 0.05;
    }
    // Fairness: enough moles fully up for a while before the end.
    const need = Math.ceil(this.quota * MOLE_SURPLUS);
    for (const e of out) {
      if (this.molesInTime(out) >= need) break;
      if (e.kind !== 'mole' && e.t + RISE + e.up * 0.6 < this.timeLimit) e.kind = 'mole';
    }
    return out;
  }

  private refresh(): void {
    this.counter.setText(`${this.hits}/${this.quota}`);
  }

  private spawn(e: MoleEvent): void {
    const hole = this.holes[e.hole];
    const S = this.stage;
    const base = 12 + Math.floor(e.hole / 3) * 10;
    const parts: Part[] = [];
    const add = (node: StageNode, lx: number, ly: number, d = 0, rot = 0) => {
      node.setDepth(base + d);
      node.rotation = rot;
      parts.push({ node, lx, ly });
    };
    const dark = mix(NEON.bg, NEON.panel, 0.3);
    if (e.kind === 'mole') {
      const fur = mix(NEON.orange, NEON.bg, 0.48);
      add(S.circle(0, 0, 56, { fill: fur, shine: true }), 0, 0);
      add(S.circle(0, 0, 32, { fill: mix(NEON.orange, NEON.white, 0.55) }), 0, 20, 1);
      const blush = { fill: NEON.magenta, fillAlpha: 0.35 };
      add(S.circle(0, 0, 10, blush), -33, 6, 1);
      add(S.circle(0, 0, 10, blush), 33, 6, 1);
      add(S.circle(0, 0, 12, { fill: mix(NEON.magenta, NEON.white, 0.2), shine: true }), 0, 8, 2);
      add(S.circle(0, 0, 9, { fill: dark }), -21, -16, 2);
      add(S.circle(0, 0, 9, { fill: dark }), 21, -16, 2);
      add(S.circle(0, 0, 3.5, { fill: NEON.white }), -18, -19, 3);
      add(S.circle(0, 0, 3.5, { fill: NEON.white }), 24, -19, 3);
      add(S.rect(0, 0, 16, 11, { fill: NEON.white, radius: 3 }), 0, 30, 2);
    } else if (e.kind === 'robot') {
      // Fake mole: grey metal, red eyes, antenna and teeth, red danger ring.
      const metal = mix(NEON.dim, NEON.bg, 0.45);
      add(S.rect(0, 0, 6, 30, { fill: metal, radius: 3 }), 0, -66);
      add(S.circle(0, 0, 9, { fill: NEON.red, shine: true }), 0, -82, 1);
      add(
        S.circle(0, 0, 56, {
          fill: metal,
          stroke: NEON.red,
          strokeWidth: 6,
          strokeAlpha: 0.9,
          shine: true,
        }),
        0,
        0,
      );
      add(S.rect(0, 0, 70, 26, { fill: dark, radius: 10 }), 0, -14, 1);
      add(S.circle(0, 0, 8, { fill: NEON.red, shine: true }), -17, -14, 2);
      add(S.circle(0, 0, 8, { fill: NEON.red, shine: true }), 17, -14, 2);
      add(S.rect(0, 0, 26, 7, { fill: dark, radius: 3 }), -19, -36, 2, 0.45);
      add(S.rect(0, 0, 26, 7, { fill: dark, radius: 3 }), 19, -36, 2, -0.45);
      add(S.poly(0, 0, [-22, 0, -11, 14, 0, 0, 11, 14, 22, 0], { fill: NEON.white }), 0, 22, 2);
    } else if (e.kind === 'hedgehog') {
      add(
        S.star(0, 0, 13, 70, 50, {
          fill: mix(NEON.orange, NEON.bg, 0.68),
          shadow: 4,
          stroke: NEON.red,
          strokeWidth: 5,
          strokeAlpha: 0.9,
        }),
        0,
        -6,
      );
      add(S.circle(0, 0, 44, { fill: mix(NEON.yellow, NEON.orange, 0.5), shine: true }), 0, 10, 1);
      add(S.circle(0, 0, 11, { fill: dark, shine: true }), 0, 22, 2);
      add(S.circle(0, 0, 8, { fill: dark }), -17, -6, 2);
      add(S.circle(0, 0, 8, { fill: dark }), 17, -6, 2);
      add(S.circle(0, 0, 3, { fill: NEON.white }), -14, -9, 3);
      add(S.circle(0, 0, 3, { fill: NEON.white }), 20, -9, 3);
    } else {
      const shell = mix(NEON.bg, NEON.white, 0.16);
      add(
        S.circle(0, 0, 52, {
          fill: shell,
          stroke: NEON.red,
          strokeWidth: 6,
          strokeAlpha: 0.9,
          shine: true,
        }),
        0,
        4,
      );
      add(S.rect(0, 0, 30, 18, { fill: mix(shell, NEON.white, 0.3), radius: 5 }), 0, -50, 1);
      add(S.rect(0, 0, 9, 26, { fill: mix(NEON.orange, NEON.bg, 0.4), radius: 4 }), 8, -66, 1);
      add(S.star(0, 0, 6, 20, 8, { fill: NEON.yellow }), 12, -82, 2);
      add(S.rect(0, 0, 24, 9, { fill: NEON.red, radius: 4 }), -17, -6, 2, 0.4);
      add(S.rect(0, 0, 24, 9, { fill: NEON.red, radius: 4 }), 17, -6, 2, -0.4);
    }
    const c: Creature = {
      kind: e.kind,
      hole: e.hole,
      phase: 'rising',
      t: 0,
      up: e.up,
      rise: 0,
      parts,
    };
    hole.creature = c;
    this.creatures.push(c);
    this.place(c, 0);
  }

  private place(c: Creature, squash: number): void {
    const hole = this.holes[c.hole];
    const cy = hole.y + HIDDEN_DY + (UP_DY - HIDDEN_DY) * c.rise;
    for (const p of c.parts) {
      p.node.x = hole.x + p.lx * (1 + squash * 0.3);
      p.node.y = cy + p.ly * (1 - squash * 0.35) + squash * 26;
      p.node.visible = c.rise > 0.01;
    }
  }

  /** Whether a creature can be hit right now. */
  tappable(c: Creature | null): c is Creature {
    return !!c && (c.phase === 'up' || (c.phase === 'rising' && c.rise > 0.45));
  }

  private hit(hole: Hole): void {
    if (this.finished) return;
    const c = hole.creature;
    if (!this.tappable(c)) {
      this.ctx.sfx('tap');
      const puff = this.stage.circle(hole.x, hole.y, 30, { fill: NEON.white, fillAlpha: 0.25 });
      puff.setDepth(450);
      this.stage.tween(puff, { scale: 2.2, alpha: 0 }, 0.3, 'quadOut', () => puff.destroy());
      return;
    }
    if (c.kind !== 'mole') {
      this.explode(c);
      return;
    }
    c.phase = 'whacked';
    c.t = 0;
    this.hits++;
    this.refresh();
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    const y = hole.y + UP_DY;
    this.stage.burst(hole.x, y, NEON.yellow, 9, 300);
    const star = this.stage.star(hole.x, y - 30, 8, 62, 30, { fill: NEON.yellow, shine: true });
    star.setDepth(460);
    star.scale = 0.3;
    this.stage.tween(star, { scale: 1, rotation: 0.5, alpha: 0 }, 0.35, 'quadOut', () =>
      star.destroy(),
    );
    this.counter.scale = 1.35;
    this.stage.tween(this.counter, { scale: 1 }, 0.25, 'backOut');
    if (this.hits >= this.quota) this.win(this.missed === 0);
  }

  private explode(c: Creature): void {
    const hole = this.holes[c.hole];
    const y = hole.y + UP_DY;
    this.stage.burst(hole.x, y, NEON.orange, 16, 460);
    this.stage.burst(hole.x, y, NEON.red, 8, 260);
    const flash = this.stage.circle(hole.x, y, 50, { fill: NEON.white, fillAlpha: 0.85 });
    flash.setDepth(900);
    this.stage.tween(flash, { scale: 5, alpha: 0 }, 0.4, 'quadOut', () => flash.destroy());
    for (const p of c.parts) {
      this.stage.tween(p.node, { scale: 1.3 }, 0.15, 'backOut');
      if (p.node.style.fill !== undefined && p.node.kind !== 'text') {
        p.node.setStyle({ stroke: NEON.red, strokeWidth: 6 });
      }
    }
    this.lose();
  }

  private remove(c: Creature): void {
    for (const p of c.parts) p.node.destroy();
    this.creatures.splice(this.creatures.indexOf(c), 1);
    const hole = this.holes[c.hole];
    if (hole.creature === c) hole.creature = null;
  }

  protected override step(dt: number): void {
    while (this.next < this.events.length && this.events[this.next].t <= this.elapsed) {
      this.spawn(this.events[this.next++]);
    }
    for (const c of this.creatures.slice()) {
      c.t += dt;
      let squash = 0;
      switch (c.phase) {
        case 'rising': {
          const k = Math.min(1, c.t / RISE);
          // backOut-like overshoot for a lively pop.
          c.rise = 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2);
          if (k >= 1) {
            c.phase = 'up';
            c.t = 0;
            c.rise = 1;
          }
          break;
        }
        case 'up':
          c.rise = 1 + Math.sin(c.t * 9) * 0.03;
          if (c.kind === 'bomb') c.parts[3].node.scale = 0.75 + 0.35 * Math.abs(Math.sin(c.t * 20));
          if (c.kind === 'robot') c.parts[1].node.alpha = Math.sin(c.t * 18) > 0 ? 1 : 0.3;
          if (c.t >= c.up) {
            c.phase = 'hiding';
            c.t = 0;
            if (c.kind === 'mole') this.missed++;
          }
          break;
        case 'hiding':
          c.rise = Math.max(0, 1 - c.t / HIDE);
          if (c.rise <= 0) {
            this.remove(c);
            continue;
          }
          break;
        case 'whacked':
          squash = Math.max(0, 1 - Math.abs(c.t - 0.08) / 0.08);
          c.rise = c.t < 0.16 ? 1 : Math.max(0, 1 - (c.t - 0.16) / 0.18);
          if (c.t >= 0.34) {
            this.remove(c);
            continue;
          }
          break;
      }
      this.place(c, squash);
    }
  }
}

export default defineMiniGame({
  id: 'moles',
  name: { fr: 'Taupes', en: 'Moles' },
  category: 'reflex',
  instruction: { fr: 'Tape les taupes, évite les pièges', en: 'Whack moles, not the traps!' },
  help: {
    fr: 'Touche les taupes. Un seul piège touché (bombe, hérisson, robot) et c’est perdu !',
    en: 'Tap the moles. Touch a single trap (bomb, hedgehog, robot) and you lose!',
  },
  create: () => new MolesGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.4),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.92 - 0.2 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as MolesGame;
      for (let i = 0; i < 2000 && !g.finished; i++) {
        for (const h of g.holes) {
          if (g.tappable(h.creature) && h.creature.kind === 'mole') stage.tap(h.zone);
          if (g.finished) break;
        }
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as MolesGame;
      // Whack whatever pops up first, traps included... or just let the time run out.
      for (let i = 0; i < 2000 && !g.finished; i++) {
        const h = g.holes.find((o) => g.tappable(o.creature) && o.creature.kind !== 'mole');
        if (h) stage.tap(h.zone);
        step(1 / 60);
      }
    },
  },
});
