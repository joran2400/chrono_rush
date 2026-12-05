import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { AvatarNode, CircleNode, PolyNode, RectNode, StageNode, TextNode } from '../sdk/Stage';

/**
 * BAGARRE / FIGHT - a cute but tough robot boxer. Tap it to punch; hold the
 * lower part of the screen to raise your guard and block its attacks, which
 * are telegraphed by a glowing wind-up. While its guard is up punches are
 * useless: wait for an opening. A blocked attack leaves it dizzy (double
 * damage). KO it before time runs out without losing all your hearts.
 * The player's fighter is their own hero (avatar), facing the robot.
 */
const LEVELS = [
  {
    hp: 30,
    time: 10.5,
    lives: 3,
    windup: 0.55,
    openTime: 0.9,
    guard: 0.2,
    counter: 0.1,
    stun: 0.6,
  },
  {
    hp: 32,
    time: 11,
    lives: 3,
    windup: 0.48,
    openTime: 0.78,
    guard: 0.28,
    counter: 0.2,
    stun: 0.6,
  },
  {
    hp: 35,
    time: 11.5,
    lives: 3,
    windup: 0.42,
    openTime: 0.68,
    guard: 0.34,
    counter: 0.3,
    stun: 0.6,
  },
  { hp: 38, time: 12, lives: 2, windup: 0.36, openTime: 0.58, guard: 0.4, counter: 0.4, stun: 0.6 },
  { hp: 41, time: 12, lives: 2, windup: 0.3, openTime: 0.5, guard: 0.45, counter: 0.5, stun: 0.6 },
];

/** Minimal delay between two punches (fast but human). */
const PUNCH_COOLDOWN = 0.08;
/** Strike animation before the attack resolves. */
const STRIKE = 0.08;
const RECOVER = 0.4;
const KO_TIME = 0.75;
const COMBO_WINDOW = 0.6;
/** Duration of a player jab (out and back). */
const JAB = 0.16;

export type BotState = 'open' | 'guard' | 'windup' | 'strike' | 'stunned' | 'recover' | 'ko';

interface Part {
  node: StageNode;
  dx: number;
  dy: number;
}

interface Glove {
  ball: CircleNode;
  cuff: RectNode;
  x: number;
  y: number;
  s: number;
  /** Player jab: time left and target point. */
  jab: number;
  jx: number;
  jy: number;
}

function heartPoints(size: number): number[] {
  const pts: number[] = [];
  const k = size / 34;
  for (let i = 0; i < 28; i++) {
    const t = (i / 28) * Math.PI * 2;
    pts.push(
      16 * Math.pow(Math.sin(t), 3) * k,
      -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * k,
    );
  }
  return pts;
}

export class FightGame extends MiniGame {
  state: BotState = 'open';
  /** Time left in the current bot state. */
  stateLeft = 0;
  hp = 14;
  hpMax = 14;
  lives = 3;
  livesMax = 3;
  guarding = false;
  /** Side (-1 / 1) of the attacking glove. */
  side = 1;
  botX = 0;
  botY = 0;
  botZone!: RectNode;
  guardZone!: RectNode;
  private p = LEVELS[0];
  private afterGuard = false;
  private parts: Part[] = [];
  private head!: RectNode;
  private eyes: CircleNode[] = [];
  private antennaBall!: CircleNode;
  private gloves: Glove[] = [];
  private glow!: CircleNode;
  private warn!: TextNode;
  private dizzy: PolyNode[] = [];
  private hpFill!: RectNode;
  private hpLeft = 0;
  private hpW = 0;
  private hearts: PolyNode[] = [];
  private playerGloves: Glove[] = [];
  private playerHead: StageNode[] = [];
  /** The player's hero, boxing gloves on. */
  fighter!: AvatarNode;
  private shield!: PolyNode;
  private guardPad!: RectNode;
  private comboText!: TextNode;
  private lastPunch = -1;
  private lastHit = -10;
  private combo = 0;
  private punchSide = 0;
  private flinch = 0;
  private koT = 0;
  private headFlash = 0;
  private bodyColor = 0;

  protected setup(): void {
    this.p = levelParams(LEVELS, this.difficulty);
    this.timeLimit = this.p.time;
    this.hp = this.hpMax = Math.round(this.p.hp);
    this.lives = this.livesMax = Math.round(this.p.lives);
    const { height, cx } = this.stage;
    this.botX = cx;
    this.botY = Math.round(Math.max(380, height * 0.39));
    this.drawArena();
    this.drawBot();
    this.drawPlayer();
    this.drawHud();
    // A calm opening so the player can find the rhythm.
    this.enter('open', 0.9 + this.rng.range(0, 0.3));
    this.stage.onPointerUp(() => this.setGuard(false));
  }

  // --- Drawing -----------------------------------------------------------------

  private drawArena(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    S.circle(cx, this.botY - 40, 330, { fill: NEON.purple, fillAlpha: 0.1 }).setDepth(1);
    S.circle(cx, this.botY - 40, 230, { fill: NEON.purple, fillAlpha: 0.08 }).setDepth(1);
    // Ring floor and ropes.
    const floorY = this.botY + 200;
    S.rect(cx, (floorY + height) / 2 + 20, width + 40, height - floorY + 40, {
      fill: mix(NEON.blue, NEON.bg, 0.72),
    }).setDepth(2);
    for (const [k, y] of [
      [0, this.botY - 60],
      [1, this.botY + 40],
      [2, this.botY + 140],
    ] as const) {
      S.rect(cx, y, width + 40, 12, {
        fill: k === 1 ? NEON.white : NEON.red,
        fillAlpha: 0.55,
        radius: 6,
      }).setDepth(3);
    }
    for (const x of [26, width - 26]) {
      S.rect(x, this.botY + 40, 30, 300, {
        fill: mix(NEON.panelLight, NEON.white, 0.2),
        radius: 14,
        shadow: 5,
        shine: true,
      }).setDepth(4);
    }
  }

  private drawBot(): void {
    const S = this.stage;
    this.bodyColor = mix(NEON.purple, NEON.white, 0.18);
    const body = this.bodyColor;
    const dark = mix(NEON.bg, NEON.panel, 0.4);
    const add = <T extends StageNode>(node: T, dx: number, dy: number, depth: number): T => {
      node.setDepth(depth);
      this.parts.push({ node, dx, dy });
      return node;
    };
    add(S.rect(0, 0, 10, 46, { fill: mix(body, NEON.bg, 0.3), radius: 5 }), 0, -232, 10);
    this.antennaBall = add(S.circle(0, 0, 16, { fill: NEON.yellow, shine: true }), 0, -258, 11);
    add(S.rect(0, 0, 70, 40, { fill: mix(body, NEON.bg, 0.3), radius: 14 }), 0, -20, 10);
    add(
      S.rect(0, 0, 270, 200, {
        fill: mix(body, NEON.bg, 0.15),
        radius: 80,
        shadow: 8,
        shine: true,
      }),
      0,
      90,
      11,
    );
    add(S.circle(0, 0, 26, { fill: NEON.yellow, shine: true }), 0, 70, 12);
    add(S.rect(0, 0, 210, 26, { fill: mix(body, NEON.bg, 0.45), radius: 13 }), 0, 164, 12);
    this.head = add(
      S.rect(0, 0, 240, 186, { fill: body, radius: 64, shadow: 8, shine: true }),
      0,
      -118,
      13,
    );
    for (const s of [-1, 1]) {
      add(S.circle(0, 0, 24, { fill: mix(body, NEON.bg, 0.25), shine: true }), s * 128, -118, 12);
    }
    add(S.rect(0, 0, 188, 116, { fill: dark, radius: 42 }), 0, -112, 14);
    for (const s of [-1, 1]) {
      this.eyes.push(add(S.circle(0, 0, 20, { fill: NEON.cyan, shine: true }), s * 44, -124, 15));
      add(S.circle(0, 0, 12, { fill: NEON.magenta, fillAlpha: 0.45 }), s * 72, -86, 15);
    }
    add(S.rect(0, 0, 54, 12, { fill: NEON.cyan, radius: 6 }), 0, -80, 15);

    // Wind-up glow, warning mark and dizzy stars.
    this.glow = S.circle(0, 0, 92, { fill: NEON.orange, fillAlpha: 0.35 }).setDepth(19);
    this.glow.visible = false;
    this.warn = S.text(0, 0, '!', { size: 84, color: NEON.yellow }).setDepth(30);
    this.warn.visible = false;
    for (let i = 0; i < 3; i++) {
      const st = S.star(0, 0, 5, 20, 9, { fill: NEON.yellow }).setDepth(30);
      st.visible = false;
      this.dizzy.push(st);
    }
    for (let i = 0; i < 2; i++) {
      const cuff = S.rect(0, 0, 64, 36, { fill: NEON.white, radius: 14, shadow: 4 }).setDepth(20);
      const ball = S.circle(0, 0, 58, { fill: NEON.red, shadow: 7, shine: true }).setDepth(21);
      const s = i === 0 ? -1 : 1;
      this.gloves.push({ ball, cuff, x: s * 150, y: 40, s: 1, jab: 0, jx: 0, jy: 0 });
    }
    // Big tap zone over the robot.
    this.botZone = S.rect(this.botX, this.botY - 30, 440, 520, { fill: 0, fillAlpha: 0 });
    this.botZone.setDepth(300).setTag('bot');
    this.botZone.hitPadding = 0;
    this.botZone.onTap(() => this.punch());
  }

  private drawPlayer(): void {
    const S = this.stage;
    const { width, height, cx } = S;
    const top = this.botY + 260;
    // Guard zone: everything below the robot.
    this.guardZone = S.rect(cx, (top + height) / 2, width, height - top, {
      fill: 0,
      fillAlpha: 0,
    });
    this.guardZone.setDepth(300).setTag('guard');
    this.guardZone.hitPadding = 0;
    this.guardZone.onTap(() => this.setGuard(true));

    const hy = Math.min(height - 250, top + 150);
    // The player's hero, boxing gloves on, standing in the ring.
    this.fighter = S.avatar(cx, hy + 40, 100);
    this.playerHead = [
      S.circle(cx, hy + 150, 120, { fill: 0x000000, fillAlpha: 0.18 }),
      this.fighter,
    ];
    this.playerHead[0].scaleY = 0.18;
    this.playerHead.forEach((n, i) => n.setDepth(200 + i * 0.1));
    for (const s of [-1, 1]) {
      const cuff = S.rect(0, 0, 70, 40, { fill: NEON.white, radius: 16, shadow: 4 }).setDepth(210);
      const ball = S.circle(0, 0, 64, { fill: NEON.blue, shadow: 7, shine: true }).setDepth(211);
      const g: Glove = { ball, cuff, x: cx + s * 170, y: hy - 30, s: 1, jab: 0, jx: 0, jy: 0 };
      this.playerGloves.push(g);
      this.placeGlove(g);
    }
    // Guard pad hint at the bottom.
    const padY = height - 74;
    this.guardPad = S.rect(cx, padY, 360, 104, {
      fill: mix(NEON.cyan, NEON.panel, 0.6),
      fillAlpha: 0.85,
      radius: 52,
      shadow: 6,
      shine: true,
    }).setDepth(220);
    this.shield = S.poly(
      cx,
      padY,
      [0, -36, 30, -26, 30, 4, 18, 24, 0, 36, -18, 24, -30, 4, -30, -26],
      { fill: NEON.cyan, shine: true },
    ).setDepth(221);
  }

  private drawHud(): void {
    const S = this.stage;
    const cx = S.cx;
    this.hpW = 440;
    this.hpLeft = cx - this.hpW / 2 + 30;
    S.rect(cx + 30, 60, this.hpW + 28, 56, {
      fill: NEON.panel,
      radius: 28,
      shadow: 5,
      shine: true,
    }).setDepth(500);
    S.circle(cx - this.hpW / 2 - 18, 60, 40, {
      fill: this.bodyColor,
      shadow: 5,
      shine: true,
    }).setDepth(501);
    for (const s of [-1, 1]) {
      S.circle(cx - this.hpW / 2 - 18 + s * 13, 56, 7, { fill: NEON.cyan }).setDepth(502);
    }
    S.rect(cx + 30, 60, this.hpW, 30, { fill: mix(NEON.bg, NEON.red, 0.2), radius: 15 }).setDepth(
      501,
    );
    this.hpFill = S.rect(cx + 30, 60, this.hpW, 30, {
      fill: NEON.red,
      radius: 15,
      shine: true,
    }).setDepth(502);
    for (let i = 0; i < this.livesMax; i++) {
      // Player hearts: bottom-left, next to the guard pad.
      const x = 48 + i * 50;
      this.hearts.push(
        S.poly(x, S.height - 74, heartPoints(44), { fill: NEON.magenta, shadow: 4 }).setDepth(501),
      );
    }
    this.comboText = S.text(0, 0, '', { size: 54, color: NEON.yellow }).setDepth(620);
    this.comboText.visible = false;
    this.refreshHp();
  }

  private refreshHp(): void {
    const w = Math.max(0.001, (this.hp / this.hpMax) * this.hpW);
    this.hpFill.setSize(Math.max(30, w), 30);
    this.hpFill.x = this.hpLeft + Math.max(30, w) / 2;
    this.hpFill.visible = this.hp > 0;
  }

  // --- Bot logic ---------------------------------------------------------------

  private enter(state: BotState, duration: number): void {
    this.state = state;
    this.stateLeft = duration;
    const windup = state === 'windup';
    this.glow.visible = windup;
    this.warn.visible = windup;
    for (const e of this.eyes) e.setFill(windup || state === 'strike' ? NEON.red : NEON.cyan);
    this.antennaBall.setFill(windup ? NEON.red : NEON.yellow);
    for (const d of this.dizzy) d.visible = state === 'stunned';
    if (windup) {
      this.side = this.rng.chance(0.5) ? -1 : 1;
      this.ctx.sfx('tick');
      this.warn.scale = 0.3;
      this.stage.tween(this.warn, { scale: 1 }, 0.18, 'backOut');
    }
  }

  private nextState(): void {
    switch (this.state) {
      case 'open':
        if (!this.afterGuard && this.rng.chance(this.p.guard)) {
          this.afterGuard = true;
          this.enter('guard', this.rng.range(0.6, 0.9));
        } else {
          this.afterGuard = false;
          this.enter('windup', this.p.windup);
        }
        break;
      case 'guard':
        this.enter('open', this.rng.range(0.4, 0.6));
        break;
      case 'windup':
        this.enter('strike', STRIKE);
        break;
      case 'strike':
        this.resolveStrike();
        break;
      default:
        this.enter('open', this.p.openTime * this.rng.range(0.75, 1.25));
    }
  }

  private resolveStrike(): void {
    const g = this.gloves[this.side < 0 ? 0 : 1];
    if (this.guarding) {
      this.ctx.sfx('tick');
      this.ctx.haptic('medium');
      this.stage.burst(g.ball.x, g.ball.y, NEON.cyan, 12, 360);
      this.stage.burst(g.ball.x, g.ball.y, NEON.white, 6, 200);
      this.shield.scale = 1.5;
      this.stage.tween(this.shield, { scale: 1 }, 0.3, 'backOut');
      this.flinch = 0.6;
      this.enter('stunned', this.p.stun);
      return;
    }
    // Hit!
    this.lives--;
    this.ctx.sfx('bad');
    this.ctx.haptic('heavy');
    this.stage.shake(18);
    const S = this.stage;
    const flash = S.rect(S.cx, S.cy, S.width, S.height, { fill: NEON.red, fillAlpha: 0.4 });
    flash.setDepth(800);
    S.tween(flash, { alpha: 0 }, 0.4, 'quadOut', () => flash.destroy());
    S.burst(S.cx, this.fighter.y - 40, NEON.orange, 14, 420);
    const heart = this.hearts[this.lives];
    if (heart) {
      heart.setFill(mix(NEON.bg, NEON.panel, 0.6));
      heart.scale = 1.5;
      S.tween(heart, { scale: 1 }, 0.3, 'backOut');
    }
    for (const n of this.playerHead) {
      const y = n.y;
      n.y += 26;
      S.tween(n, { y }, 0.35, 'backOut');
    }
    this.fighter.mood = 'sad';
    if (this.lives <= 0) {
      this.lose();
      return;
    }
    this.enter('recover', RECOVER);
  }

  /** Whether a punch would hurt the robot right now. */
  get vulnerable(): boolean {
    return this.state !== 'guard' && this.state !== 'ko';
  }

  private punch(): void {
    if (this.finished || this.state === 'ko' || this.guarding) return;
    if (this.elapsed - this.lastPunch < PUNCH_COOLDOWN) return;
    this.lastPunch = this.elapsed;
    // Player glove jab (alternating).
    const g = this.playerGloves[this.punchSide];
    this.punchSide = 1 - this.punchSide;
    const hx = this.botX + (this.punchSide === 0 ? 40 : -40);
    const hy = this.botY - 80;
    const S = this.stage;
    if (!this.vulnerable) {
      // Clink on the guard.
      this.jab(g, hx, hy + 20);
      this.ctx.sfx('tick');
      S.burst(hx, hy - 30, NEON.white, 6, 220);
      for (const bg of this.gloves) bg.s = 1.28;
      if (this.rng.chance(this.p.counter)) {
        this.afterGuard = false;
        this.enter('windup', this.p.windup);
      }
      return;
    }
    this.jab(g, hx, hy);
    const dmg = this.state === 'stunned' ? 2 : 1;
    this.hp = Math.max(0, this.hp - dmg);
    this.combo = this.elapsed - this.lastHit < COMBO_WINDOW ? this.combo + 1 : 1;
    this.lastHit = this.elapsed;
    this.flinch = 1;
    this.headFlash = 0.08;
    this.ctx.sfx('pop');
    this.ctx.haptic('light');
    const px = hx + this.rng.range(-50, 50);
    const py = hy + this.rng.range(-30, 30);
    S.burst(px, py, dmg > 1 ? NEON.orange : NEON.yellow, dmg > 1 ? 12 : 8, 340);
    const pow = S.star(px, py, 8, 66, 30, { fill: dmg > 1 ? NEON.orange : NEON.yellow });
    pow.setDepth(610);
    pow.scale = 0.3;
    pow.rotation = this.rng.range(-0.4, 0.4);
    S.tween(pow, { scale: 1, alpha: 0 }, 0.28, 'quadOut', () => pow.destroy());
    if (this.combo >= 3) {
      this.comboText.setText(`x${this.combo}`);
      this.comboText.visible = true;
      this.comboText.x = this.botX + 190;
      this.comboText.y = this.botY - 230;
      this.comboText.alpha = 1;
      this.comboText.scale = 1.6;
      this.comboText.setColor(this.combo % 2 ? NEON.yellow : NEON.magenta);
      S.tween(this.comboText, { scale: 1 }, 0.22, 'backOut');
      S.tween(this.comboText, { alpha: 0 }, 0.3, 'quadIn', undefined, 0.45);
    }
    this.refreshHp();
    if (this.hp <= 0) this.knockOut();
  }

  private jab(g: Glove, x: number, y: number): void {
    g.jab = JAB;
    g.jx = x;
    g.jy = y + 60;
  }

  private knockOut(): void {
    this.enter('ko', KO_TIME);
    this.koT = 0;
    this.ctx.sfx('whoosh');
    this.ctx.haptic('heavy');
    this.stage.shake(12);
    const S = this.stage;
    S.burst(this.botX, this.botY - 120, NEON.yellow, 18, 520);
    S.burst(this.botX, this.botY - 120, NEON.white, 10, 300);
    const ko = S.text(S.cx, this.botY - 300, 'K.O.!', { size: 120, color: NEON.yellow });
    ko.setDepth(700);
    ko.scale = 0.2;
    ko.rotation = -0.15;
    S.tween(ko, { scale: 1, rotation: -0.06 }, 0.4, 'backOut');
    for (const e of this.eyes) {
      e.setFill(NEON.white);
      e.scaleY = 0.25;
    }
  }

  private setGuard(on: boolean): void {
    if (this.finished && on) return;
    if (on === this.guarding) return;
    this.guarding = on;
    this.guardPad.setStyle({ fill: on ? NEON.cyan : mix(NEON.cyan, NEON.panel, 0.6) });
    this.shield.setFill(on ? NEON.white : NEON.cyan);
    this.guardPad.scale = on ? 0.94 : 1;
  }

  // --- Frame -----------------------------------------------------------------

  private placeGlove(g: Glove): void {
    g.ball.x = g.x;
    g.ball.y = g.y;
    g.ball.scale = g.s;
    g.cuff.x = g.x;
    g.cuff.y = g.y + 56 * g.s;
    g.cuff.scale = g.s;
  }

  protected override step(dt: number): void {
    this.stateLeft -= dt;
    if (this.state === 'ko') {
      this.koT += dt;
      if (this.stateLeft <= 0) {
        this.win(this.lives === this.livesMax);
        return;
      }
    } else if (this.stateLeft <= 0) {
      this.nextState();
      if (this.finished) return;
    }
    this.flinch = Math.max(0, this.flinch - dt * 5);
    this.headFlash -= dt;
    const headFill = this.headFlash > 0 ? mix(this.bodyColor, NEON.white, 0.7) : this.bodyColor;
    if (this.head.style.fill !== headFill) this.head.setFill(headFill);

    // Body pose: bob, flinch, lean during the wind-up, fall when KO.
    const t = this.elapsed;
    let ox = Math.sin(t * 40) * 10 * this.flinch;
    let oy = Math.sin(t * 3.2) * 6 - this.flinch * 14;
    let tilt = 0;
    let squash = this.flinch * 0.06;
    if (this.state === 'windup') {
      const k = 1 - Math.max(0, this.stateLeft) / this.p.windup;
      tilt = -this.side * 0.08 * k;
      oy -= 14 * k;
    } else if (this.state === 'strike') {
      tilt = this.side * 0.08;
      oy += 16;
    } else if (this.state === 'stunned') {
      ox += Math.sin(t * 6) * 14;
      tilt = Math.sin(t * 6) * 0.06;
    } else if (this.state === 'ko') {
      const k = Math.min(1, this.koT / 0.5);
      tilt = 0.5 * k;
      oy += 260 * k * k;
      ox += 60 * k;
      squash = 0;
    }
    const bx = this.botX + ox;
    const by = this.botY + oy;
    const c = Math.cos(tilt);
    const s = Math.sin(tilt);
    for (const p of this.parts) {
      const dx = p.dx * (1 + squash);
      const dy = p.dy * (1 - squash);
      p.node.x = bx + dx * c - dy * s;
      p.node.y = by + dx * s + dy * c;
      p.node.rotation = tilt;
    }
    if (this.state !== 'ko') {
      for (const e of this.eyes) e.scaleY = this.flinch > 0.4 ? 0.3 : 1;
    }

    // Robot gloves: ease towards the pose of the current state.
    this.gloves.forEach((g, i) => {
      const gs = i === 0 ? -1 : 1;
      let tx = gs * 150;
      let ty = 40;
      let ts = 1;
      switch (this.state) {
        case 'guard':
          tx = gs * 58;
          ty = -100;
          ts = 1.18;
          break;
        case 'windup':
          if (gs === this.side) {
            tx = gs * 200;
            ty = -170;
            ts = 1.3;
          } else {
            tx = gs * 110;
            ty = -10;
          }
          break;
        case 'strike':
          if (gs === this.side) {
            tx = gs * 30;
            ty = this.fighter.y - this.botY - 40;
            ts = 2.1;
          }
          break;
        case 'stunned':
          tx = gs * 170;
          ty = 130;
          ts = 0.9;
          break;
        case 'ko':
          tx = gs * 190;
          ty = 260;
          break;
      }
      const rate = this.state === 'strike' ? 30 : 14;
      const k = Math.min(1, dt * rate);
      const wx = bx + tx;
      const wy = by + ty;
      g.x += (wx - g.x) * k;
      g.y += (wy - g.y) * k;
      g.s += (ts - g.s) * k;
      this.placeGlove(g);
      // Gloves in front of the face when guarding / striking.
      const front = this.state === 'guard' || (gs === this.side && this.state === 'strike');
      g.cuff.setDepth(front ? 40 : 20);
      g.ball.setDepth(front ? 41 : 21);
    });

    // Telegraph: pulsing glow around the attacking glove.
    if (this.state === 'windup') {
      const g = this.gloves[this.side < 0 ? 0 : 1];
      const k = 1 - Math.max(0, this.stateLeft) / this.p.windup;
      this.glow.x = g.x;
      this.glow.y = g.y;
      this.glow.scale = 0.9 + 0.5 * k + Math.sin(t * 30) * 0.06;
      this.glow.setFill(mix(NEON.orange, NEON.red, k), 0.3 + 0.3 * k);
      this.warn.x = bx;
      this.warn.y = by - 310;
    }
    if (this.state === 'stunned') {
      this.dizzy.forEach((d, i) => {
        const a = t * 5 + (i * Math.PI * 2) / 3;
        d.x = bx + Math.cos(a) * 110;
        d.y = by - 230 + Math.sin(a) * 24;
        d.rotation = t * 4;
      });
    }

    // Fighter's face: scared by an incoming blow, sad when hit, happy on a KO.
    if (this.state === 'ko') this.fighter.mood = 'happy';
    else if (this.state === 'recover') this.fighter.mood = 'sad';
    else if ((this.state === 'windup' || this.state === 'strike') && !this.guarding)
      this.fighter.mood = 'scared';
    else this.fighter.mood = this.flinch > 0.3 || this.combo >= 3 ? 'happy' : 'idle';

    // Player guard pose.
    const { cx } = this.stage;
    const hy = this.fighter.y;
    this.playerGloves.forEach((g, i) => {
      const gs = i === 0 ? -1 : 1;
      const tx = this.guarding ? cx + gs * 62 : cx + gs * 170;
      const ty = this.guarding ? hy - 120 : hy - 30;
      const ts = this.guarding ? 1.12 : 1;
      const k = Math.min(1, dt * 24);
      g.x += (tx - g.x) * k;
      g.y += (ty - g.y) * k;
      g.s += (ts - g.s) * k;
      g.jab = Math.max(0, g.jab - dt);
      if (g.jab > 0) {
        // Out fast, back a bit slower: sin bump over the jab duration.
        const e = Math.sin((1 - g.jab / JAB) * Math.PI);
        const saved = { x: g.x, y: g.y, s: g.s };
        g.x += (g.jx - g.x) * e;
        g.y += (g.jy - g.y) * e;
        g.s += (0.7 - g.s) * e;
        this.placeGlove(g);
        Object.assign(g, saved);
      } else this.placeGlove(g);
    });
  }

  protected override onTimeout(): void {
    if (this.state === 'ko') this.win(this.lives === this.livesMax);
    else this.lose();
  }
}

export default defineMiniGame({
  id: 'fight',
  name: { fr: 'Bagarre', en: 'Fight' },
  category: 'arcade',
  instruction: { fr: 'Mets le robot K.O. !', en: 'Knock the robot out!' },
  help: {
    fr: 'Touche le robot pour frapper. Maintiens le bas de l’écran pour parer ses coups.',
    en: 'Tap the robot to punch. Hold the bottom of the screen to block its attacks.',
  },
  create: () => new FightGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.25),
  simulateDuration: (skill, d) => levelParams(LEVELS, d).time * (0.9 - 0.3 * skill),
  testDriver: {
    solve(game, stage, step) {
      const g = game as FightGame;
      let lastTap = -1;
      for (let i = 0; i < 3000 && !g.finished; i++) {
        const danger = g.state === 'windup' || g.state === 'strike';
        if (danger && !g.guarding) stage.pointerDown(g.guardZone.x, g.guardZone.y);
        else if (!danger && g.guarding) stage.pointerUp(g.guardZone.x, g.guardZone.y);
        else if (!danger && g.vulnerable && g.state !== 'ko' && g.elapsed - lastTap >= 0.14) {
          stage.tap(g.botZone);
          lastTap = g.elapsed;
        }
        step(1 / 60);
      }
    },
  },
});
