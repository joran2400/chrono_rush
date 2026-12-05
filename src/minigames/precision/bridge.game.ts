import { defineMiniGame } from '../sdk/define';
import { MiniGame } from '../sdk/MiniGame';
import { durationFromLimit, levelParams, logisticSuccess } from '../sdk/params';
import { mix, NEON } from '../sdk/palette';
import type { CircleNode, RectNode, StageNode } from '../sdk/Stage';

/**
 * PONT / BRIDGE - hold anywhere to grow a stick from the edge of your
 * pillar, release to drop it. It must land on the next pillar: too short or
 * too long and the hero falls. Cross N gaps. The small glowing notch in the
 * middle of each pillar is a "perfect" bonus spot.
 *
 * Fairness: every next pillar is fully on screen before you start growing,
 * the landing window is the whole pillar (>= 72 units) and the growth speed
 * keeps that window >= 0.12 s of holding.
 */
const LEVELS = [
  { gaps: 3, gMin: 120, gMax: 280, wMin: 110, wMax: 150, grow: 430, notch: 28, perGap: 3.0 },
  { gaps: 4, gMin: 125, gMax: 300, wMin: 104, wMax: 142, grow: 455, notch: 26, perGap: 2.8 },
  { gaps: 4, gMin: 130, gMax: 315, wMin: 98, wMax: 134, grow: 480, notch: 24, perGap: 2.6 },
  { gaps: 5, gMin: 135, gMax: 325, wMin: 92, wMax: 126, grow: 500, notch: 22, perGap: 2.5 },
  { gaps: 5, gMin: 140, gMax: 335, wMin: 88, wMax: 120, grow: 520, notch: 20, perGap: 2.4 },
];

/** Screen x of the current pillar's right edge once the camera settled. */
const EDGE_X = 200;
const HERO_R = 26;
const STICK_W = 14;
const WALK_SPEED = 640;
const FALL_TIME = 0.3;

export interface Pillar {
  left: number;
  w: number;
}

type Phase = 'idle' | 'grow' | 'fall' | 'walk' | 'scroll' | 'drop';

export class BridgeGame extends MiniGame {
  pillars: Pillar[] = [];
  /** Index of the pillar the hero stands on. */
  cur = 0;
  phase: Phase = 'idle';
  stickLen = 0;
  cam = 0;
  groundY = 0;
  growSpeed = 0;
  perfects = 0;
  private notch = 0;
  private heroX = 0;
  private heroY = 0;
  private angle = 0;
  private phaseT = 0;
  private camFrom = 0;
  private camTo = 0;
  private walkTo = 0;
  private landed = false;
  private stick: RectNode | null = null;
  private world: Array<{ node: StageNode; wx: number }> = [];
  private planks: Array<{ node: RectNode; base: number; len: number }> = [];
  private hero: StageNode[] = [];
  private heroBody!: CircleNode;
  private dots: CircleNode[] = [];

  protected setup(): void {
    const s = this.stage;
    const p = levelParams(LEVELS, this.difficulty);
    const gaps = Math.round(p.gaps);
    this.growSpeed = p.grow;
    this.notch = p.notch;
    this.timeLimit = gaps * p.perGap + 1.5;
    this.groundY = Math.round(s.height * 0.6);

    this.pillars.push({ left: EDGE_X - 170, w: 170 });
    for (let i = 0; i < gaps; i++) {
      const prev = this.pillars[i];
      const right = prev.left + prev.w;
      const w = this.rng.range(p.wMin, p.wMax);
      // Keep the whole next pillar on screen.
      const gap = Math.min(this.rng.range(p.gMin, p.gMax), s.width - 24 - EDGE_X - w);
      this.pillars.push({ left: right + gap, w });
    }

    // Decor: soft hills far away and a few stars.
    for (let i = 0; i < 3; i++) {
      s.circle(120 + i * 260, this.groundY + 220, 260, {
        fill: mix(NEON.purple, NEON.bg, 0.7),
        fillAlpha: 0.6,
      }).setDepth(1);
    }
    for (let i = 0; i < 6; i++) {
      s.circle(this.rng.range(30, s.width - 30), this.rng.range(140, this.groundY - 260), 4, {
        fill: NEON.white,
        fillAlpha: 0.35,
      }).setDepth(1);
    }

    const h = s.height - this.groundY + 60;
    this.pillars.forEach((pl, i) => {
      const color = i === 0 ? NEON.blue : [NEON.cyan, NEON.purple, NEON.magenta][i % 3];
      const body = s.rect(0, this.groundY + h / 2, pl.w, h, {
        fill: mix(color, NEON.panel, 0.45),
        radius: 18,
        shadow: 8,
      });
      body.setDepth(10).setTag('pillar', { index: i });
      this.addWorld(body, pl.left + pl.w / 2);
      const cap = s.rect(0, this.groundY + 9, pl.w, 18, {
        fill: mix(color, NEON.white, 0.15),
        radius: 9,
        shine: true,
      });
      cap.setDepth(11);
      this.addWorld(cap, pl.left + pl.w / 2);
      if (i > 0) {
        const n = s.rect(0, this.groundY + 6, p.notch, 12, {
          fill: NEON.yellow,
          radius: 6,
          shadow: 2,
        });
        n.setDepth(12);
        this.addWorld(n, pl.left + pl.w / 2);
      }
    });

    // Hero: a round ninja-ish blob with a headband.
    this.heroX = EDGE_X - HERO_R - 8;
    this.heroY = this.groundY - HERO_R;
    this.heroBody = s.circle(0, 0, HERO_R, { fill: NEON.yellow, shadow: 6, shine: true });
    this.heroBody.setDepth(40).setTag('hero');
    const band = s.rect(0, 0, HERO_R * 2 + 2, 12, { fill: NEON.magenta, radius: 6 });
    band.setDepth(41);
    const tail = s.rect(0, 0, 22, 9, { fill: NEON.magenta, radius: 4.5 });
    tail.setDepth(41);
    const eye = s.circle(0, 0, 7, { fill: NEON.white });
    eye.setDepth(42);
    const pupil = s.circle(0, 0, 3.5, { fill: NEON.bg });
    pupil.setDepth(43);
    this.hero = [this.heroBody, band, tail, eye, pupil];
    this.heroBody.scale = 0.2;
    s.tween(this.heroBody, { scale: 1 }, 0.35, 'backOut');

    for (let i = 0; i < gaps; i++) {
      const d = s.circle(s.cx + (i - (gaps - 1) / 2) * 44, 70, 13, {
        fill: mix(NEON.dim, NEON.panel, 0.5),
      });
      d.setDepth(100);
      this.dots.push(d);
    }

    s.onPointerDown(() => {
      if (this.phase !== 'idle' || this.finished) return;
      this.phase = 'grow';
      this.stickLen = 0;
      this.angle = 0;
      this.stick = s.rect(0, 0, STICK_W, 1, {
        fill: mix(NEON.orange, NEON.yellow, 0.3),
        radius: STICK_W / 2,
        shadow: 3,
      });
      this.stick.setDepth(30);
    });
    s.onPointerUp(() => {
      if (this.phase !== 'grow') return;
      this.phase = 'fall';
      this.phaseT = 0;
      this.ctx.sfx('whoosh');
    });
    this.layout();
  }

  private addWorld(node: StageNode, wx: number): void {
    this.world.push({ node, wx });
  }

  get current(): Pillar {
    return this.pillars[this.cur];
  }

  get nextPillar(): Pillar | undefined {
    return this.pillars[this.cur + 1];
  }

  /** World x of the stick base (current pillar's right edge). */
  get baseX(): number {
    return this.current.left + this.current.w;
  }

  private layout(): void {
    for (const w of this.world) w.node.x = w.wx - this.cam;
    if (this.stick) this.placeStick(this.stick, this.baseX, this.stickLen, this.angle);
    for (const pk of this.planks) this.placeStick(pk.node, pk.base, pk.len, Math.PI / 2);
    const x = this.heroX - this.cam;
    const [body, band, tail, eye, pupil] = this.hero;
    body.x = x;
    body.y = this.heroY;
    band.x = x;
    band.y = this.heroY - 8;
    tail.x = x - HERO_R - 6;
    tail.y = this.heroY - 4 + Math.sin(this.elapsed * 12) * 3;
    tail.rotation = 0.4 + Math.sin(this.elapsed * 12) * 0.2;
    eye.x = x + 10;
    eye.y = this.heroY - 8;
    pupil.x = x + 12;
    pupil.y = this.heroY - 8;
  }

  private placeStick(n: RectNode, base: number, len: number, a: number): void {
    const l = Math.max(1, len);
    n.setSize(STICK_W, l);
    n.rotation = a;
    n.x = base - this.cam + Math.sin(a) * (l / 2);
    n.y = this.groundY - Math.cos(a) * (l / 2);
  }

  protected override step(dt: number): void {
    const s = this.stage;
    this.phaseT += dt;
    switch (this.phase) {
      case 'grow': {
        const before = Math.floor(this.stickLen / 60);
        this.stickLen = Math.min(s.width, this.stickLen + this.growSpeed * dt);
        if (Math.floor(this.stickLen / 60) > before) this.ctx.sfx('tick');
        break;
      }
      case 'fall': {
        const u = Math.min(1, this.phaseT / FALL_TIME);
        this.angle = (Math.PI / 2) * u * u;
        if (u >= 1) this.resolveFall();
        break;
      }
      case 'walk': {
        this.heroX = Math.min(this.walkTo, this.heroX + WALK_SPEED * dt);
        this.heroY = this.groundY - HERO_R - Math.abs(Math.sin(this.phaseT * 16)) * 6;
        if (this.heroX >= this.walkTo) {
          this.heroY = this.groundY - HERO_R;
          if (this.landed) this.arrive();
          else this.drop();
        }
        break;
      }
      case 'scroll': {
        const u = Math.min(1, this.phaseT / 0.35);
        const e = 1 - (1 - u) * (1 - u);
        this.cam = this.camFrom + (this.camTo - this.camFrom) * e;
        if (u >= 1) this.phase = 'idle';
        break;
      }
      default:
        break;
    }
    this.layout();
  }

  private resolveFall(): void {
    const s = this.stage;
    const next = this.nextPillar!;
    const tip = this.baseX + this.stickLen;
    this.landed = tip >= next.left && tip <= next.left + next.w;
    this.ctx.haptic('light');
    if (this.landed) {
      this.ctx.sfx('tap');
      const mid = next.left + next.w / 2;
      if (Math.abs(tip - mid) <= this.notch / 2 + 2) {
        this.perfects++;
        this.ctx.sfx('pop');
        s.burst(mid - this.cam, this.groundY, NEON.yellow, 12, 300);
      }
      this.walkTo = next.left + next.w - HERO_R - 8;
    } else {
      this.walkTo = tip;
    }
    this.phase = 'walk';
    this.phaseT = 0;
    // The dropped stick stays in the world as a bridge (or a falling plank).
    if (this.stick) this.planks.push({ node: this.stick, base: this.baseX, len: this.stickLen });
    this.stick = null;
  }

  private arrive(): void {
    const s = this.stage;
    this.dots[this.cur].setFill(NEON.green);
    this.dots[this.cur].setStyle({ shine: true });
    this.dots[this.cur].scale = 1.5;
    s.tween(this.dots[this.cur], { scale: 1 }, 0.3, 'backOut');
    this.cur++;
    this.heroBody.scaleY = 0.8;
    s.tween(this.heroBody, { scaleY: 1 }, 0.25, 'backOut');
    if (this.cur >= this.pillars.length - 1) {
      s.burst(this.heroX - this.cam, this.heroY, NEON.green, 16, 340);
      this.win(this.perfects * 2 >= this.pillars.length - 1);
      return;
    }
    this.phase = 'scroll';
    this.phaseT = 0;
    this.camFrom = this.cam;
    this.camTo = this.baseX - EDGE_X;
  }

  private drop(): void {
    const s = this.stage;
    this.phase = 'drop';
    const fallTo = s.height + 120;
    for (const n of this.hero) s.tween(n, { y: n.y + (fallTo - this.heroY) }, 0.55, 'quadIn');
    s.tween(this.heroBody, { rotation: 2.5 }, 0.55, 'quadIn');
    const plank = this.planks.pop();
    if (plank) {
      const st = plank.node;
      const len = plank.len;
      // The plank tips over the edge around its base.
      s.tween(
        st,
        {
          rotation: Math.PI,
          x: plank.base - this.cam,
          y: this.groundY + len / 2,
        },
        0.4,
        'quadIn',
      );
    }
    this.lose();
  }
}

export default defineMiniGame({
  id: 'bridge',
  name: { fr: 'Pont', en: 'Bridge' },
  category: 'precision',
  instruction: { fr: 'Maintiens, lâche, traverse !', en: 'Hold, release, cross!' },
  help: {
    fr: 'Maintiens pour allonger le bâton, lâche pour qu’il tombe sur le pilier suivant.',
    en: 'Hold to grow the stick, release so it lands on the next pillar.',
  },
  create: () => new BridgeGame(),
  simulateSuccessRate: (skill, d) => logisticSuccess(skill, d, 1.2),
  simulateDuration: (skill, d) => {
    const p = levelParams(LEVELS, d);
    return durationFromLimit(skill, p.gaps * p.perGap + 1.5, 0.55, 0.85);
  },
  testDriver: {
    solve(game, stage, step) {
      const g = game as BridgeGame;
      for (let i = 0; i < 4000 && !g.finished; i++) {
        const next = g.nextPillar;
        if (g.phase === 'idle' && next) {
          const want = next.left + next.w / 2 - g.baseX;
          stage.pointerDown(stage.cx, stage.cy);
          for (let k = 0; k < 600 && g.stickLen + (g.growSpeed / 60) * 0.5 < want; k++) {
            step(1 / 60);
          }
          stage.pointerUp(stage.cx, stage.cy);
        }
        step(1 / 60);
      }
    },
    fail(game, stage, step) {
      const g = game as BridgeGame;
      step(0.1);
      stage.pointerDown(stage.cx, stage.cy);
      step(1 / 60);
      stage.pointerUp(stage.cx, stage.cy);
      for (let i = 0; i < 600 && !g.finished; i++) step(1 / 60);
    },
  },
});
