import { Rng } from '../../core/rng';
import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode, StageNode, TextNode } from '../sdk/Stage';
import type { Lang } from '../sdk/types';

/**
 * LANCER DE DÉ / DICE - pure luck with tension: tap to roll a big 3D die,
 * roll a 6 before the time runs out. Each miss fills a "luck" gauge: when it
 * is full the next roll is a guaranteed 6 (only the fastest tappers get there).
 * Higher levels: longer tumbles and cursed skull faces that freeze the die.
 *
 * The rolls are drawn up-front from a fork of the seeded rng (`outcomes`), so a
 * round is fully deterministic. A hidden safety net also guarantees that a
 * flawless tapper can always reach a 6 in time (needed for a fair, testable
 * game): it only kicks in when bad luck plus skulls would make it impossible.
 */
const LEVELS = [
  { time: 9, roll: 0.72, skulls: 0, curse: 0, pity: 11 },
  { time: 9, roll: 0.75, skulls: 0, curse: 0, pity: 11 },
  { time: 9.2, roll: 0.78, skulls: 1, curse: 0.5, pity: 11 },
  { time: 9.3, roll: 0.8, skulls: 1, curse: 0.6, pity: 10 },
  { time: 9.4, roll: 0.84, skulls: 2, curse: 0.6, pity: 10 },
];

/** Resting tilt of the cube (radians): shows a sliver of its top face (3D look). */
const REST = 0.26;
const QUARTER = Math.PI / 2;
const PIP_INK = 0x1e2244;
const CURSED = 0x3b1f5e;

const TEXT: Record<
  Lang,
  {
    tap: string;
    luck: string;
    full: string;
    six: string;
    curse: string;
    misses: string[];
    close: string;
    lost: string;
  }
> = {
  fr: {
    tap: 'Touche pour lancer !',
    luck: 'CHANCE',
    full: '6 GARANTI !',
    six: 'SIX ! GAGNÉ !',
    curse: 'Maudit ! Dé gelé…',
    misses: ['Raté…', 'Encore !', 'Allez !', 'Relance !', 'Pas de chance…', 'Courage !'],
    close: 'Si près !',
    lost: 'Pas de 6…',
  },
  en: {
    tap: 'Tap to roll!',
    luck: 'LUCK',
    full: '6 GUARANTEED!',
    six: 'SIX! YOU WIN!',
    curse: 'Cursed! Die frozen…',
    misses: ['Missed…', 'Again!', 'Come on!', 'Roll again!', 'No luck…', 'Keep going!'],
    close: 'So close!',
    lost: 'No 6…',
  },
};

/** Pip layout of each value, in units of the pip spacing (-1..1). */
const PIPS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
};

/** A part of a face, at local offset (lx, ly) in face units (before squash). */
interface Part {
  node: StageNode;
  lx: number;
  ly: number;
}

/** One visible face of the cube (front or top), able to show any value. */
interface FaceSlot {
  body: RectNode;
  pips: Part[];
  skull: Part[];
  value: number;
}

export type DiceState = 'ready' | 'rolling' | 'cursed' | 'done';

/** Builds the roll sequence: uniform faces, pity at `pity`, time safety net. */
export function diceOutcomes(
  rng: Rng,
  p: { pity: number; roll: number; curse: number; time: number },
  skulls: number,
): number[] {
  const pity = Math.max(2, Math.round(p.pity));
  const out: number[] = [];
  for (let i = 0; i < pity; i++) out.push(i === pity - 1 ? 6 : rng.int(1, 6));
  // Fastest possible timeline (a tap right after each landing).
  const deadline = p.time - 0.25;
  let t = 0;
  let lastFit = -1;
  for (let i = 0; i < out.length; i++) {
    t += p.roll + 0.05;
    if (t > deadline) break;
    lastFit = i;
    if (out[i] === 6) return out.slice(0, i + 1);
    if (out[i] <= skulls) t += p.curse;
  }
  if (lastFit >= 0) out[lastFit] = 6;
  return out.slice(0, Math.max(1, out.indexOf(6) + 1));
}

export class DiceGame extends MiniGame {
  state: DiceState = 'ready';
  /** Pre-drawn results of each roll (the last one is always a 6). */
  outcomes: number[] = [];
  rolls = 0;
  skulls = 0;
  /** The node tapped by the driver (any tap on the screen also rolls). */
  die!: RectNode;
  private p!: (typeof LEVELS)[number];
  private lang: Lang = 'fr';
  private vis!: Rng;
  private size = 230;
  private dieX = 360;
  private dieY = 500;
  private front!: FaceSlot;
  private top!: FaceSlot;
  private shadow!: CircleNode;
  private glow!: PolyNode;
  private msg!: TextNode;
  private hint!: TextNode;
  private avatar!: AvatarNode;
  private segs: RectNode[] = [];
  private luckText!: TextNode;
  private historyCount = 0;
  // Animation state.
  private theta = REST;
  private rot = 0;
  private hop = 0;
  private squash = 0;
  private t = 0;
  private dur = 0.7;
  private flips = 4;
  private seq: number[] = [];
  private spin = 1;
  private curseLeft = 0;

  protected setup(): void {
    const p = levelParams(LEVELS, this.difficulty);
    this.p = p;
    this.lang = this.ctx.lang;
    this.timeLimit = p.time;
    this.skulls = Math.min(2, Math.max(0, Math.round(p.skulls)));
    this.outcomes = diceOutcomes(this.rng.fork(), p, this.skulls);
    this.vis = this.rng.fork();
    const st = this.stage;
    const H = st.height;
    this.size = Math.min(240, H * 0.22);
    this.dieX = st.cx;
    this.dieY = Math.max(380, H * 0.5);

    // Felt table under the die.
    const table = st.circle(st.cx, this.dieY + this.size * 0.62, 320, {
      fill: mix(NEON.green, NEON.bg, 0.68),
      stroke: mix(NEON.green, NEON.white, 0.2),
      strokeWidth: 5,
      strokeAlpha: 0.35,
    });
    table.scaleY = 0.3;
    table.setDepth(1);
    const inner = st.circle(st.cx, this.dieY + this.size * 0.62, 250, {
      fillAlpha: 0,
      stroke: NEON.yellow,
      strokeWidth: 3,
      strokeAlpha: 0.25,
    });
    inner.scaleY = 0.3;
    inner.setDepth(1);
    this.glow = st.star(this.dieX, this.dieY, 14, this.size * 1.05, this.size * 0.62, {
      fill: NEON.yellow,
      stroke: mix(NEON.yellow, NEON.white, 0.5),
      strokeWidth: 4,
    });
    this.glow.setDepth(2);
    this.glow.alpha = 0;
    this.shadow = st.circle(this.dieX, this.dieY + this.size * 0.62, this.size * 0.55, {
      fill: 0x000000,
      fillAlpha: 0.35,
    });
    this.shadow.setDepth(2);
    this.shadow.scaleY = 0.25;

    this.top = this.makeFace(10);
    this.front = this.makeFace(20);
    this.die = this.front.body;
    this.die.setTag('dice');
    // Never start on a 6 (it would look like a win).
    this.seq = [this.vis.int(1, 5)];
    this.seq.push(this.sideOf(this.seq[0]));
    this.setFace(this.front, this.seq[0]);
    this.setFace(this.top, this.seq[1]);

    // Luck gauge.
    const gy = 150;
    const n = Math.max(1, Math.round(p.pity) - 1);
    const gw = Math.min(520, st.width - 200);
    const panel = st.rect(st.cx, gy, gw + 170, 70, {
      fill: NEON.panel,
      radius: 35,
      shadow: 5,
      stroke: NEON.yellow,
      strokeWidth: 3,
      strokeAlpha: 0.3,
    });
    panel.setDepth(5);
    this.luckText = st.text(st.cx - gw / 2 - 20, gy, TEXT[this.lang].luck, {
      size: 24,
      color: NEON.yellow,
    });
    this.luckText.setDepth(6);
    const sw = (gw - 40) / n;
    for (let i = 0; i < n; i++) {
      const s = st.rect(st.cx - gw / 2 + 60 + sw * (i + 0.5), gy, sw - 6, 30, {
        fill: NEON.panelLight,
        radius: 8,
      });
      s.setDepth(6);
      this.segs.push(s);
    }

    this.msg = st.text(st.cx, this.dieY + this.size * 1.3, '', { size: 44, color: NEON.white });
    this.msg.setDepth(30);
    this.hint = st.text(st.cx + 60, H - 120, TEXT[this.lang].tap, { size: 34, color: NEON.dim });
    this.hint.setDepth(30);
    this.avatar = st.avatar(110, H - 130, 62);
    this.avatar.setDepth(30);

    st.onPointerDown(() => this.roll());
    this.layout();
  }

  /** A face value that can sit on top of `v` (not v, not its opposite). */
  private sideOf(v: number): number {
    const ok = [1, 2, 3, 4, 5, 6].filter((x) => x !== v && x !== 7 - v);
    return this.vis.pick(ok);
  }

  private makeFace(depth: number): FaceSlot {
    const st = this.stage;
    const s = this.size;
    const body = st.rect(this.dieX, this.dieY, s, s, {
      fill: NEON.white,
      radius: s * 0.2,
      stroke: 0xc9cce6,
      strokeWidth: 5,
      shine: true,
    });
    body.setDepth(depth);
    const pips: Part[] = [];
    for (let i = 0; i < 6; i++) {
      const c = st.circle(this.dieX, this.dieY, s * 0.085, { fill: PIP_INK });
      c.setDepth(depth + 1);
      pips.push({ node: c, lx: 0, ly: 0 });
    }
    const skull: Part[] = [];
    const add = (node: StageNode, lx: number, ly: number, d = 1) => {
      node.setDepth(depth + d);
      skull.push({ node, lx, ly });
    };
    add(st.circle(0, 0, s * 0.27, { fill: NEON.white }), 0, -s * 0.06);
    add(st.rect(0, 0, s * 0.3, s * 0.2, { fill: NEON.white, radius: s * 0.04 }), 0, s * 0.16);
    add(st.circle(0, 0, s * 0.075, { fill: CURSED }), -s * 0.1, -s * 0.06, 2);
    add(st.circle(0, 0, s * 0.075, { fill: CURSED }), s * 0.1, -s * 0.06, 2);
    add(st.regular(0, 0, 3, s * 0.04, { fill: CURSED }), 0, s * 0.06, 2);
    for (let i = -1; i <= 1; i++)
      add(st.rect(0, 0, s * 0.025, s * 0.1, { fill: CURSED }), i * s * 0.07, s * 0.2, 2);
    return { body, pips, skull, value: 1 };
  }

  private isSkull(v: number): boolean {
    return v <= this.skulls;
  }

  private setFace(f: FaceSlot, v: number): void {
    f.value = v;
    const skull = this.isSkull(v);
    f.body.setStyle({
      fill: skull ? CURSED : NEON.white,
      stroke: skull ? NEON.purple : 0xc9cce6,
    });
    const layout = PIPS[v];
    const gap = this.size * 0.26;
    f.pips.forEach((pp, i) => {
      const at = layout[i];
      pp.node.visible = !skull && at !== undefined;
      if (at) {
        pp.lx = at[0] * gap;
        pp.ly = at[1] * gap;
      }
    });
    for (const sp of f.skull) sp.node.visible = skull;
  }

  /** Places both faces from the cube angle, spin, hop and squash. */
  private layout(): void {
    const s = this.size;
    const k = Math.floor((this.theta + 1e-6) / QUARTER);
    const phi = this.theta - k * QUARTER;
    const frontV = this.seq[Math.min(k, this.seq.length - 1)];
    const topV = this.seq[Math.min(k + 1, this.seq.length - 1)];
    if (this.front.value !== frontV) this.setFace(this.front, frontV);
    if (this.top.value !== topV) this.setFace(this.top, topV);
    const sx = 1 + this.squash * 0.18;
    const sy = 1 - this.squash * 0.22;
    const cx = this.dieX;
    const cy = this.dieY - this.hop + (s * (1 - sy)) / 2;
    const c = Math.cos(this.rot);
    const sn = Math.sin(this.rot);
    const place = (f: FaceSlot, oy: number, h: number) => {
      const put = (node: StageNode, lx: number, ly: number) => {
        const x = lx * sx;
        const y = (oy + ly * h) * sy;
        node.x = cx + x * c - y * sn;
        node.y = cy + x * sn + y * c;
        node.rotation = this.rot;
        node.scaleX = sx;
        node.scaleY = Math.max(0.001, h * sy);
      };
      put(f.body, 0, 0);
      for (const pp of f.pips) put(pp.node, pp.lx, pp.ly);
      for (const sp of f.skull) put(sp.node, sp.lx, sp.ly);
    };
    const hf = Math.cos(phi);
    const ht = Math.sin(phi);
    place(this.front, (s / 2) * ht, hf);
    place(this.top, (-s / 2) * hf, ht);
    // Light comes from above: the top face is bright, the front darkens as it turns.
    const shadeF = mix(0xffffff, 0xb9bdd9, Math.min(1, phi / QUARTER) * 0.8);
    const shadeT = mix(0xb9bdd9, 0xffffff, Math.min(1, phi / QUARTER));
    if (!this.isSkull(frontV)) this.front.body.setStyle({ fill: shadeF });
    if (!this.isSkull(topV)) this.top.body.setStyle({ fill: shadeT });
    const lift = Math.min(1, this.hop / 220);
    this.shadow.scaleX = 1 - lift * 0.45;
    this.shadow.scaleY = 0.25 * (1 - lift * 0.45);
    this.shadow.alpha = 1 - lift * 0.6;
    this.glow.x = cx;
    this.glow.y = cy;
  }

  get canRoll(): boolean {
    return this.state === 'ready' && !this.finished;
  }

  private roll(): void {
    if (!this.canRoll) return;
    this.state = 'rolling';
    this.ctx.sfx('whoosh');
    this.ctx.haptic('light');
    const result = this.outcomes[Math.min(this.rolls, this.outcomes.length - 1)];
    this.rolls++;
    this.t = 0;
    this.dur = this.p.roll;
    this.flips = 3 + this.vis.int(0, 2);
    this.spin = this.vis.chance(0.5) ? 1 : -1;
    const current = this.front.value;
    // Keep the visible top face as the first face rolling into view.
    const seq = [current, this.top.value];
    for (let i = 2; i < this.flips; i++) {
      let v = this.vis.int(1, 6);
      if (v === seq[i - 1]) v = (v % 6) + 1;
      seq.push(v);
    }
    if (seq[seq.length - 1] === result) seq[seq.length - 1] = (result % 6) + 1;
    seq.push(result, this.sideOf(result));
    this.seq = seq;
    this.theta = REST;
    this.msg.setText('');
    this.hint.alpha = 0;
    this.glow.alpha = 0;
  }

  protected override step(dt: number): void {
    const low = this.timeLeftRatio < 0.3;
    if (this.state === 'ready' || this.state === 'cursed') {
      this.avatar.mood = low ? 'scared' : this.state === 'cursed' ? 'sad' : 'idle';
    }
    if (this.state === 'ready') {
      this.hint.alpha = 0.6 + 0.4 * Math.sin(this.elapsed * 6);
    }
    if (this.state === 'cursed') {
      this.curseLeft -= dt;
      this.rot = Math.sin(this.elapsed * 50) * 0.05;
      if (this.curseLeft <= 0) {
        this.rot = 0;
        this.state = 'ready';
        this.msg.setText('');
      }
    }
    if (this.state === 'rolling') {
      this.t = Math.min(1, this.t + dt / this.dur);
      const t = this.t;
      const e = 1 - Math.pow(1 - t, 3);
      this.theta = REST + e * this.flips * QUARTER;
      this.rot = this.spin * (1 - e) * Math.PI * 1.2;
      const s = this.size;
      this.hop =
        t < 0.72
          ? Math.sin((Math.PI * t) / 0.72) * s * 0.75
          : Math.sin((Math.PI * (t - 0.72)) / 0.28) * s * 0.12;
      this.squash = t > 0.68 && t < 0.8 ? Math.sin((Math.PI * (t - 0.68)) / 0.12) : 0;
      if (t >= 1) this.land();
    } else if (this.squash > 0) {
      this.squash = Math.max(0, this.squash - dt * 5);
    }
    this.layout();
  }

  private land(): void {
    this.theta = REST + this.flips * QUARTER;
    this.rot = 0;
    this.hop = 0;
    this.squash = 0.8;
    const v = this.seq[this.flips];
    this.ctx.sfx('tap');
    this.ctx.haptic('medium');
    this.addHistory(v);
    const tx = TEXT[this.lang];
    if (v === 6) {
      this.state = 'done';
      this.squash = 0;
      this.glow.alpha = 1;
      this.glow.scale = 0.6;
      this.stage.tween(this.glow, { scale: 1.15 }, 0.4, 'backOut');
      this.stage.burst(this.dieX, this.dieY, NEON.yellow, 18, 420);
      this.stage.burst(this.dieX, this.dieY, NEON.green, 12, 300);
      this.msg.setText(tx.six).setColor(NEON.yellow);
      this.popMsg();
      this.avatar.mood = 'happy';
      this.win(this.elapsed < this.timeLimit * 0.4);
      return;
    }
    if (this.isSkull(v)) {
      this.state = 'cursed';
      this.curseLeft = this.p.curse;
      this.stage.shake(8);
      this.ctx.sfx('bad');
      this.stage.burst(this.dieX, this.dieY, NEON.purple, 12, 260);
      this.msg.setText(tx.curse).setColor(NEON.purple);
    } else {
      this.state = 'ready';
      this.msg.setText(v === 5 ? tx.close : this.vis.pick(tx.misses)).setColor(NEON.white);
    }
    this.popMsg();
    this.segs.forEach((sg, i) => sg.setFill(i < this.rolls ? NEON.yellow : NEON.panelLight));
    const full = this.rolls >= this.segs.length;
    if (full && !this.finished) {
      this.luckText.setText(tx.full);
      this.luckText.setColor(NEON.green);
      for (const sg of this.segs) sg.setFill(NEON.green);
    }
  }

  private popMsg(): void {
    this.msg.scale = 0.5;
    this.stage.tween(this.msg, { scale: 1 }, 0.25, 'backOut');
  }

  /** Small die icon of a past roll, in the row at the top. */
  private addHistory(v: number): void {
    const st = this.stage;
    const n = this.historyCount++;
    const size = 46;
    const per = Math.max(1, Math.floor((st.width - 60) / (size + 10)));
    if (n >= per) return;
    const x = 30 + size / 2 + n * (size + 10);
    const y = 62;
    const six = v === 6;
    const skull = this.isSkull(v);
    const bg = st.rect(x, y, size, size, {
      fill: six ? NEON.yellow : skull ? CURSED : NEON.white,
      radius: 10,
      shadow: 3,
    });
    bg.setDepth(8);
    const parts: StageNode[] = [bg];
    if (skull) {
      parts.push(st.circle(x, y - 2, 13, { fill: NEON.white }));
      parts.push(st.circle(x - 5, y - 3, 3.5, { fill: CURSED }));
      parts.push(st.circle(x + 5, y - 3, 3.5, { fill: CURSED }));
    } else {
      for (const [px, py] of PIPS[v])
        parts.push(st.circle(x + px * 12, y + py * 12, 4.5, { fill: PIP_INK }));
    }
    for (const pnode of parts.slice(1)) pnode.setDepth(9);
    for (const pnode of parts) {
      const y0 = pnode.y;
      pnode.y -= 30;
      pnode.alpha = 0;
      st.tween(pnode, { y: y0, alpha: 1 }, 0.25, 'backOut');
    }
  }

  protected override onTimeout(): void {
    this.state = 'done';
    this.msg.setText(TEXT[this.lang].lost).setColor(NEON.red);
    this.avatar.mood = 'sad';
    this.lose();
  }
}

/** Expected rolls a player of `skill` manages within the time limit. */
function rollsInTime(skill: number, d: number): { n: number; per: number } {
  const p = levelParams(LEVELS, d);
  const react = 0.42 - 0.27 * skill;
  const skullFrac = Math.min(2, Math.max(0, p.skulls)) / 6;
  const per = p.roll + react + skullFrac * p.curse;
  return { n: p.time / per, per };
}

export default defineMiniGame({
  id: 'dice',
  name: { fr: 'Lancer de dé', en: 'Dice roll' },
  category: 'reflex',
  instruction: { fr: "Lance jusqu'au 6 !", en: 'Roll until you get a 6!' },
  help: {
    fr: 'Touche pour lancer le dé. Un 6 et tu gagnes ! Les têtes de mort gèlent le dé.',
    en: 'Tap to roll the die. Roll a 6 to win! Skulls freeze the die.',
  },
  create: () => new DiceGame(),
  // Luck: about 72-85% for everyone, faster tappers get a few more rolls.
  simulateSuccessRate: (skill, d) => Math.min(0.97, 1 - Math.pow(5 / 6, rollsInTime(skill, d).n)),
  simulateDuration: (skill, d) => {
    const { per } = rollsInTime(skill, d);
    return Math.min(levelParams(LEVELS, d).time, per * 4.5);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as DiceGame;
      for (let i = 0; i < 60 * 20 && !g.finished; i++) {
        if (g.canRoll) stage.tap(g.die);
        step(1 / 60);
      }
    },
  },
});
