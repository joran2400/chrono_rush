import Phaser from 'phaser';
import type { CharacterDef, PaletteName, Rarity, Species } from '../core/characters';
import { hsl, mix } from '../minigames/sdk/palette';
import { COLORS } from './theme';
import { glow } from './widgets';

export type Mood = 'idle' | 'happy' | 'sad' | 'scared';

export const RARITY_COLORS: Record<Rarity, number> = {
  common: 0x9aa6c8,
  rare: COLORS.blue,
  epic: COLORS.purple,
  legendary: COLORS.yellow,
  mythic: 0xff4fd8,
  ultimate: 0xfff0a8,
};

/** Rainbow color at phase t (any real, period 1): the "ultimate" shimmer. */
export function rainbow(t: number, s = 0.95, l = 0.66): number {
  return hsl((((t % 1) + 1) % 1) * 360, s, l);
}

/** Second color of a rarity's gradients (frames, pills, card backgrounds). */
export function rarityAccent(r: Rarity): number {
  switch (r) {
    case 'mythic':
      return 0x7a5cff;
    case 'ultimate':
      return 0x9b4dff;
    case 'legendary':
      return 0xff8a3d;
    default:
      return mix(RARITY_COLORS[r], 0xffffff, 0.35);
  }
}

export function paletteColor(name: PaletteName): number {
  if (name === 'white') return 0xf3f1ff;
  if (name === 'gray') return 0xb9bfd8;
  if (name === 'pink') return 0xffa8cc;
  if (name === 'brown') return 0xb0713f;
  if (name === 'lime') return 0x98d64e;
  return COLORS[name];
}

const INK = 0x1b1d33;
const HIGH_RARITY: ReadonlySet<Rarity> = new Set<Rarity>(['mythic', 'ultimate']);

/**
 * A cute vector creature drawn from its species + color (no image asset).
 * Local size: body radius R = 50, scaled by `size / 50`. Animated: breathing,
 * blinking, moods.
 */
export class CharacterView extends Phaser.GameObjects.Container {
  private readonly bodyG: Phaser.GameObjects.Graphics;
  private readonly face: Phaser.GameObjects.Graphics;
  private readonly extra: Phaser.GameObjects.Graphics;
  /** Jellyfish tentacles, redrawn every frame when animated (behind the bell). */
  private readonly tentG: Phaser.GameObjects.Graphics | null = null;
  private moodValue: Mood = 'idle';
  private blink = false;
  private readonly baseColor: number;
  private readonly locked: boolean;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    readonly def: CharacterDef,
    size = 50,
    /** `aura`: animated light around mythic / ultimate heroes (default: big views only). */
    opts: { locked?: boolean; animate?: boolean; aura?: boolean } = {},
  ) {
    super(scene, x, y);
    this.locked = opts.locked === true;
    this.baseColor = this.locked
      ? 0x2a2f55
      : (SPECIES_COLOR[def.species] ?? paletteColor(def.color));
    if (def.species === 'jellyfish') {
      this.tentG = scene.add.graphics();
      this.add(this.tentG);
    }
    this.bodyG = scene.add.graphics();
    this.face = scene.add.graphics();
    this.extra = scene.add.graphics();
    this.add([this.bodyG, this.face, this.extra]);
    this.setScale(size / 50);
    this.drawBody();
    this.drawTentacles(0);
    this.drawFace();
    scene.add.existing(this);
    const animate = opts.animate !== false && !this.locked;
    if (animate && HIGH_RARITY.has(def.rarity) && (opts.aura ?? size >= 56)) this.addAura();
    if (animate) this.animate();
    if (animate && this.tentG) {
      const sway = (now: number) => this.active && this.drawTentacles(now / 1000);
      scene.events.on('update', sway);
      this.once('destroy', () => scene.events.off('update', sway));
    }
  }

  /** Jellyfish: frilly oral arms + thin swaying tentacles under the bell. */
  private drawTentacles(time: number): void {
    const g = this.tentG;
    if (!g) return;
    const c = this.baseColor;
    const L = this.locked;
    g.clear();
    g.fillStyle(0x000000, 0.14);
    g.fillEllipse(0, 62, 60, 10);
    const ph = time * 2.4;
    // thin rim tentacles
    for (let i = 0; i < 8; i++) {
      const x0 = -44 + (i * 88) / 7;
      const len = 46 + ((i * 7) % 3) * 6;
      const pts: Phaser.Types.Math.Vector2Like[] = [];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12;
        pts.push({
          x: x0 * (1 + t * 0.18) + Math.sin(ph + i * 0.9 + t * 4.2) * 7 * t,
          y: 2 + t * len,
        });
      }
      g.lineStyle(3.4, L ? c : mix(c, 0xffffff, 0.25), L ? 1 : 0.75);
      g.strokePoints(pts.slice(0, 8));
      g.lineStyle(2, L ? c : mix(c, 0xffffff, 0.4), L ? 1 : 0.6);
      g.strokePoints(pts.slice(7));
    }
    // frilly oral arms (wavy ribbons)
    const arm = L ? c : mix(c, 0xffffff, 0.45);
    const frill = L ? c : mix(c, 0xff9fd6, 0.35);
    for (let i = 0; i < 4; i++) {
      const x0 = -15 + i * 10;
      const left: Phaser.Types.Math.Vector2Like[] = [];
      const right: Phaser.Types.Math.Vector2Like[] = [];
      const mid: Phaser.Types.Math.Vector2Like[] = [];
      for (let k = 0; k <= 18; k++) {
        const t = k / 18;
        const x = x0 * (1 + t * 0.6) + Math.sin(ph * 0.8 + i * 1.3 + t * 5) * 6 * t;
        const y = t * 52;
        const hw = (6.5 - 4 * t) * (1 + 0.25 * Math.sin(k * 1.6 + i));
        left.push({ x: x - hw, y });
        right.push({ x: x + hw * (1 + 0.2 * Math.cos(k * 1.4)), y });
        mid.push({ x, y });
      }
      g.fillStyle(arm, L ? 1 : 0.78);
      g.fillPoints([...left, ...right.reverse()], true);
      if (!L) {
        g.lineStyle(2, frill, 0.9);
        g.strokePoints(mid);
      }
    }
  }

  /** Rotating rays, soft light and twinkling sparkles behind a mythic / ultimate hero. */
  private addAura(): void {
    const sc = this.scene;
    const ult = this.def.rarity === 'ultimate';
    const rc = RARITY_COLORS[this.def.rarity];
    const halo = glow(sc, 0, -6, ult ? 128 : 110, ult ? 0xffc23a : rc, ult ? 0.75 : 0.6);
    const halo2 = glow(sc, 0, -6, ult ? 92 : 80, ult ? rainbow(0) : rarityAccent('mythic'), 0.5);
    const rays = sc.add.graphics();
    const n = ult ? 18 : 12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const col = ult ? rainbow(i / n) : i % 2 ? rc : 0xffffff;
      rays.fillStyle(col, ult ? 0.34 : i % 2 ? 0.26 : 0.12);
      const len = ult ? 128 : 112;
      const w = ult ? 0.1 : 0.12;
      rays.fillTriangle(
        0,
        0,
        Math.cos(a - w) * len,
        Math.sin(a - w) * len,
        Math.cos(a + w) * len,
        Math.sin(a + w) * len,
      );
    }
    rays.setPosition(0, -6);
    this.addAt([halo, halo2, rays], 0);
    const tw = [
      sc.tweens.add({ targets: rays, angle: 360, duration: ult ? 9000 : 14000, repeat: -1 }),
      sc.tweens.add({
        targets: halo,
        alpha: ult ? 0.45 : 0.35,
        duration: 1100,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      }),
    ];
    if (ult) {
      const phase = { v: 0 };
      tw.push(
        sc.tweens.add({
          targets: phase,
          v: 1,
          duration: 3000,
          repeat: -1,
          onUpdate: () => halo2.setTint(rainbow(phase.v)),
        }),
      );
    }
    const ev = sc.time.addEvent({
      delay: ult ? 150 : 260,
      loop: true,
      callback: () => {
        if (!this.active) return;
        const g = sc.add.graphics();
        g.fillStyle(ult ? rainbow(Math.random(), 1, 0.8) : Math.random() < 0.5 ? 0xffffff : rc, 1);
        sparkle(g, 0, 0, 3 + Math.random() * 3);
        const a = Math.random() * Math.PI * 2;
        const d = 62 + Math.random() * 40;
        g.setPosition(Math.cos(a) * d, -6 + Math.sin(a) * d * 0.9).setScale(0);
        this.add(g);
        sc.tweens.add({
          targets: g,
          scale: 1,
          angle: 45,
          duration: 420,
          yoyo: true,
          onComplete: () => g.destroy(),
        });
      },
    });
    this.once('destroy', () => {
      ev.remove();
      for (const t of tw) t.remove();
    });
  }

  get mood(): Mood {
    return this.moodValue;
  }

  setMood(m: Mood): this {
    if (m !== this.moodValue) {
      this.moodValue = m;
      this.drawFace();
    }
    return this;
  }

  /** Little happy hop. */
  cheer(): void {
    this.setMood('happy');
    const y0 = this.y;
    this.scene.tweens.add({
      targets: this,
      y: y0 - 16,
      duration: 140,
      yoyo: true,
      ease: 'Quad.easeOut',
      onComplete: () => this.setY(y0),
    });
    this.scene.time.delayedCall(700, () => this.active && this.setMood('idle'));
  }

  /** Ouch: shake + sad face. */
  hurt(): void {
    this.setMood('sad');
    const x0 = this.x;
    this.scene.tweens.add({
      targets: this,
      x: { from: x0 - 8, to: x0 + 8 },
      duration: 50,
      yoyo: true,
      repeat: 2,
      onComplete: () => this.setX(x0),
    });
    this.scene.time.delayedCall(800, () => this.active && this.setMood('idle'));
  }

  private animate(): void {
    const sy = this.scaleY;
    this.scene.tweens.add({
      targets: this,
      scaleY: sy * 1.04,
      scaleX: this.scaleX * 0.98,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    const loop = () => {
      if (!this.active) return;
      this.blink = true;
      this.drawFace();
      this.scene.time.delayedCall(120, () => {
        if (!this.active) return;
        this.blink = false;
        this.drawFace();
      });
      this.scene.time.delayedCall(Phaser.Math.Between(2200, 4600), loop);
    };
    this.scene.time.delayedCall(Phaser.Math.Between(800, 2500), loop);
  }

  // --- drawing (local units, body radius 50) ---------------------------------

  private drawBody(): void {
    const g = this.bodyG;
    const c = this.baseColor;
    const L = this.locked;
    const dark = mix(c, 0x000000, 0.28);
    const light = mix(c, 0xffffff, 0.45);
    const sp: Species = this.def.species;
    const tint = (col: number) => (L ? c : col);
    g.clear();
    // ground shadow (the jellyfish floats: its own shadow is under the tentacles)
    if (sp !== 'jellyfish') {
      g.fillStyle(0x000000, 0.22);
      g.fillEllipse(0, 54, 84, 16);
    }
    if (this.drawCustomBody(g, sp, c, dark, light, tint)) return;

    // --- behind-body parts ---
    g.fillStyle(c, 1);
    switch (sp) {
      case 'coyote': {
        // bushy tail with a dark tip, cheek tufts and big pointed ears
        const tailPts: Array<[number, number, number]> = [];
        for (let k = 0; k <= 12; k++) {
          const t = k / 12;
          tailPts.push([
            34 + t * 54,
            38 + Math.sin(t * Math.PI) * 4 - t * t * 30,
            8 + Math.sin(t * Math.PI * 0.85) * 12,
          ]);
        }
        tailPts.forEach(([x, y, r], k) => {
          g.fillStyle(k >= 11 ? tint(0x33251c) : k >= 10 ? tint(mix(c, 0x33251c, 0.6)) : c, 1);
          g.fillCircle(x, y, r);
        });
        if (!L) {
          g.fillStyle(mix(c, 0x5a4330, 0.4), 1);
          for (const [x, y, r] of tailPts.slice(3, 10))
            g.fillCircle(x - r * 0.45, y - r * 0.1, r * 0.35);
        }
        g.fillStyle(c, 1);
        g.fillTriangle(-48, -6, -66, 12, -46, 26);
        g.fillTriangle(48, -6, 66, 12, 46, 26);
        g.fillStyle(tint(mix(c, 0x5a4330, 0.35)), 1);
        g.fillTriangle(-48, -14, -42, -98, -4, -40);
        g.fillTriangle(48, -14, 42, -98, 4, -40);
        if (!L) {
          g.fillStyle(0x3a2a20, 1);
          g.fillTriangle(-44, -78, -42, -98, -34, -82);
          g.fillTriangle(44, -78, 42, -98, 34, -82);
          g.fillStyle(0xf6e4cc, 1);
          g.fillTriangle(-40, -26, -40, -78, -16, -42);
          g.fillTriangle(40, -26, 40, -78, 16, -42);
          g.fillStyle(0xffc2b0, 0.7);
          g.fillTriangle(-37, -34, -38, -66, -22, -44);
          g.fillTriangle(37, -34, 38, -66, 22, -44);
        }
        break;
      }
      case 'hedgehog': {
        // two rows of spines (dark with pale tips) around the back
        const spines = (n: number, r0: number, r1: number, off: number, col: number) => {
          for (let i = 0; i <= n; i++) {
            const a = Math.PI * 0.92 + ((i + off) / n) * Math.PI * 1.16;
            const w = 0.17;
            const bx = (ra: number, da: number) => Math.cos(a + da) * ra;
            const by = (ra: number, da: number) => -4 + Math.sin(a + da) * ra;
            g.fillStyle(tint(col), 1);
            g.fillTriangle(bx(r0, -w), by(r0, -w), bx(r0, w), by(r0, w), bx(r1, 0), by(r1, 0));
            if (!L) {
              g.fillStyle(0xf0dcc0, 1);
              const k = 0.86;
              g.fillTriangle(
                bx(r1 * k, -w * 0.32),
                by(r1 * k, -w * 0.32),
                bx(r1 * k, w * 0.32),
                by(r1 * k, w * 0.32),
                bx(r1, 0),
                by(r1, 0),
              );
            }
          }
        };
        spines(13, 40, 74, 0.5, 0x4a3020);
        spines(13, 38, 64, 0, 0x6e4a2e);
        if (!L) {
          // a little apple stuck on the spines
          g.fillStyle(0xe8394a, 1);
          g.fillCircle(46, -54, 11);
          g.fillCircle(52, -54, 10);
          g.fillStyle(0xffffff, 0.45);
          g.fillCircle(44, -58, 3);
          g.fillStyle(0x6b4a2a, 1);
          g.fillRect(48, -70, 3, 8);
          g.fillStyle(0x5fbf4a, 1);
          g.fillEllipse(56, -67, 12, 6);
        }
        g.fillStyle(c, 1);
        break;
      }
      case 'owl':
        // ear tufts and folded wings
        g.fillStyle(tint(mix(c, 0x000000, 0.2)), 1);
        g.fillTriangle(-42, -34, -50, -72, -24, -46);
        g.fillTriangle(42, -34, 50, -72, 24, -46);
        g.fillStyle(c, 1);
        g.fillTriangle(-38, -38, -42, -64, -26, -46);
        g.fillTriangle(38, -38, 42, -64, 26, -46);
        g.fillStyle(tint(mix(c, 0x000000, 0.3)), 1);
        g.fillEllipse(-50, 8, 30, 66);
        g.fillEllipse(50, 8, 30, 66);
        break;
      case 'redpanda': {
        // ringed bushy tail curling up on the right
        for (let k = 0; k <= 14; k++) {
          const t = k / 14;
          const x = 36 + Math.sin(t * 2.2) * 34;
          const y = 40 - t * 74;
          const band = Math.floor(t * 6) % 2 === 1;
          g.fillStyle(band ? tint(0x7a2a12) : tint(mix(c, 0xffb070, 0.15)), 1);
          g.fillCircle(x, y, 13 + Math.sin(t * Math.PI) * 6);
        }
        // white-rimmed ears with dark insides
        for (const s of [-1, 1]) {
          g.fillStyle(tint(0xfff4ea), 1);
          g.fillCircle(s * 38, -40, 17);
          g.fillStyle(c, 1);
          g.fillCircle(s * 38, -38, 13);
          if (!L) {
            g.fillStyle(0x5a1e0e, 1);
            g.fillCircle(s * 36, -36, 7);
          }
        }
        g.fillStyle(c, 1);
        break;
      }
      case 'phoenix':
        // flame wings, tail plumes and crest
        for (const s of [-1, 1]) {
          for (const [len, ang, w] of [
            [62, -0.55, 26],
            [56, -0.2, 22],
            [46, 0.15, 18],
          ] as const) {
            flame(g, s * 40, -2, w, len, s * (Math.PI / 2 + ang), s, L ? [c] : FIRE);
          }
        }
        for (const [ang, len] of [
          [-0.35, 46],
          [0, 54],
          [0.35, 46],
        ] as const) {
          flame(g, 0, 30, 20, len, Math.PI + ang, ang >= 0 ? 1 : -1, L ? [c] : FIRE);
        }
        for (const [x, ang, len] of [
          [-12, -0.45, 34],
          [0, -0.1, 44],
          [12, 0.3, 34],
        ] as const) {
          flame(g, x, -42, 15, len, ang, 1, L ? [c] : FIRE);
        }
        g.fillStyle(c, 1);
        break;
      case 'kinglion': {
        // royal cape with ermine trim
        g.fillStyle(tint(0xd8344a), 1);
        g.fillPoints(
          [
            { x: -38, y: -4 },
            { x: 38, y: -4 },
            { x: 72, y: 48 },
            { x: -72, y: 48 },
          ],
          true,
        );
        if (!L) {
          g.fillStyle(0xffd23f, 1);
          g.fillRoundedRect(-74, 42, 148, 9, 4.5);
          g.fillStyle(0xffffff, 0.35);
          g.fillRoundedRect(-68, 43, 136, 3, 1.5);
        }
        // flowing golden mane: three layers of flame-like locks
        const layers: Array<[number, number, number]> = [
          [0xff7a1a, 82, 0],
          [0xffb02e, 72, 0.5],
          [0xffdf6e, 60, 0],
        ];
        g.fillStyle(tint(0xff8f24), 1);
        g.fillCircle(0, -8, 60);
        for (const [col, len, off] of layers) {
          g.fillStyle(tint(col), 1);
          const n = 14;
          for (let i = 0; i < n; i++) {
            const a = ((i + off) / n) * Math.PI * 2 - Math.PI / 2;
            if (Math.sin(a) > 0.8) continue;
            const w = 0.3;
            // locks swirl clockwise on the right, counter-clockwise on the left
            const bend = Math.cos(a) >= 0 ? 0.34 : -0.34;
            g.fillTriangle(
              Math.cos(a - w) * 40,
              -8 + Math.sin(a - w) * 40,
              Math.cos(a + w) * 40,
              -8 + Math.sin(a + w) * 40,
              Math.cos(a + bend) * len,
              -8 + Math.sin(a + bend) * len,
            );
          }
        }
        g.fillStyle(c, 1);
        g.fillCircle(-36, -38, 15);
        g.fillCircle(36, -38, 15);
        if (!L) {
          g.fillStyle(0xff9f6e, 1);
          g.fillCircle(-36, -38, 8);
          g.fillCircle(36, -38, 8);
        }
        break;
      }
      case 'bunny':
        g.fillRoundedRect(-30, -98, 22, 62, 11);
        g.fillRoundedRect(8, -98, 22, 62, 11);
        if (!L) {
          g.fillStyle(0xffc2dc, 1);
          g.fillRoundedRect(-25, -90, 12, 46, 6);
          g.fillRoundedRect(13, -90, 12, 46, 6);
        }
        break;
      case 'cat':
      case 'fox':
      case 'calico':
        g.fillStyle(sp === 'calico' ? tint(0xffa64d) : c, 1);
        g.fillTriangle(-46, -20, -38, -68, -10, -40);
        g.fillStyle(sp === 'calico' ? tint(0x5a4a5e) : c, 1);
        g.fillTriangle(46, -20, 38, -68, 10, -40);
        if (!L) {
          g.fillStyle(sp === 'fox' ? 0xffffff : 0xffb3cf, 1);
          g.fillTriangle(-38, -30, -35, -56, -20, -40);
          g.fillTriangle(38, -30, 35, -56, 20, -40);
        }
        break;
      case 'bear':
      case 'hamster':
      case 'panda':
      case 'lion': {
        const r = sp === 'hamster' ? 12 : 16;
        const ex = sp === 'hamster' ? 32 : 34;
        if (sp === 'lion') {
          // fluffy mane
          g.fillStyle(tint(0xff8a3d), 1);
          for (let i = 0; i < 14; i++) {
            const a = (i / 14) * Math.PI * 2;
            g.fillCircle(Math.cos(a) * 52, -2 + Math.sin(a) * 50, 18);
          }
          g.fillStyle(tint(0xffb057), 1);
          for (let i = 0; i < 14; i++) {
            const a = ((i + 0.5) / 14) * Math.PI * 2;
            g.fillCircle(Math.cos(a) * 48, -2 + Math.sin(a) * 46, 13);
          }
          g.fillStyle(c, 1);
        }
        if (sp === 'panda') g.fillStyle(tint(0x2b2d42), 1);
        g.fillCircle(-ex, -38, r);
        g.fillCircle(ex, -38, r);
        if (!L && sp !== 'panda') {
          g.fillStyle(sp === 'hamster' ? 0xffb3cf : light, 1);
          g.fillCircle(-ex, -38, r / 2);
          g.fillCircle(ex, -38, r / 2);
        }
        break;
      }
      case 'koala':
        g.fillCircle(-44, -34, 24);
        g.fillCircle(44, -34, 24);
        if (!L) {
          g.fillStyle(0xffd6e6, 1);
          g.fillCircle(-44, -34, 13);
          g.fillCircle(44, -34, 13);
          g.fillStyle(0xffffff, 0.5);
          g.fillCircle(-52, -42, 6);
          g.fillCircle(36, -42, 6);
        }
        break;
      case 'puppy':
        // floppy ears are drawn in front of the body (below)
        break;
      case 'unicorn':
        if (!L) {
          // rainbow mane behind
          const mane = [0xff7ab6, 0xb07cff, 0x6fd6ff, 0x7dffb0];
          mane.forEach((mc, i) => {
            g.fillStyle(mc, 1);
            g.fillCircle(30 + i * 6, -40 + i * 18, 16);
            g.fillCircle(-14 + i * 14, -50 + i * 2, 13);
          });
        }
        g.fillStyle(c, 1);
        g.fillTriangle(-40, -26, -32, -62, -14, -40);
        g.fillTriangle(40, -26, 32, -62, 14, -40);
        g.fillStyle(tint(0xffd35a), 1);
        g.fillTriangle(-8, -44, 8, -44, 0, -96);
        if (!L) {
          g.lineStyle(3, 0xffb020, 1);
          g.lineBetween(-5, -56, 5, -60);
          g.lineBetween(-4, -68, 4, -72);
          g.lineBetween(-2, -80, 3, -83);
        }
        break;
      case 'axolotl':
        // gills: three fronds per side
        for (const sx of [-1, 1]) {
          for (let k = 0; k < 3; k++) {
            const a = -0.5 + k * 0.45;
            const x0 = sx * 40;
            const y0 = -26 + k * 14;
            g.fillStyle(tint(0xff4f9a), 1);
            g.fillEllipse(x0 + sx * Math.cos(a) * 18, y0 + Math.sin(a) * 10 - 6, 34, 13);
          }
        }
        g.fillStyle(c, 1);
        break;
      case 'penguin':
        g.fillStyle(c, 1);
        g.fillEllipse(-50, 10, 22, 44);
        g.fillEllipse(50, 10, 22, 44);
        break;
      case 'dragon':
        g.fillStyle(tint(COLORS.yellow), 1);
        g.fillTriangle(-30, -38, -22, -74, -10, -44);
        g.fillTriangle(30, -38, 22, -74, 10, -44);
        g.fillStyle(L ? c : mix(c, 0xffffff, 0.2), 1);
        g.fillTriangle(-58, -10, -86, -40, -50, 14);
        g.fillTriangle(58, -10, 86, -40, 50, 14);
        break;
      case 'alien':
      case 'blob':
      case 'robot':
        g.lineStyle(5, dark, 1);
        if (sp === 'alien') {
          g.lineBetween(-18, -44, -30, -76);
          g.lineBetween(18, -44, 30, -76);
          g.fillStyle(L ? c : light, 1);
          g.fillCircle(-30, -78, 9);
          g.fillCircle(30, -78, 9);
        } else if (sp === 'robot') {
          g.lineBetween(0, -46, 0, -72);
          g.fillStyle(tint(COLORS.red), 1);
          g.fillCircle(0, -76, 9);
        } else {
          g.lineBetween(0, -48, 6, -66);
          g.fillStyle(tint(COLORS.green), 1);
          g.fillEllipse(14, -68, 22, 12);
        }
        break;
      case 'chick':
        g.fillCircle(-8, -54, 9);
        g.fillCircle(4, -58, 10);
        g.fillCircle(14, -52, 8);
        break;
      default:
        break;
    }

    // --- body ---
    g.fillStyle(c, sp === 'ghost' && !L ? 0.92 : 1);
    if (sp === 'robot') {
      g.fillRoundedRect(-48, -48, 96, 96, 22);
    } else if (sp === 'ghost' || sp === 'octo') {
      g.fillCircle(0, -6, 48);
      g.fillRect(-48, -6, 96, 36);
      const bumps = sp === 'ghost' ? 4 : 5;
      const w = 96 / bumps;
      for (let i = 0; i < bumps; i++) g.fillCircle(-48 + w / 2 + i * w, 30, w / 2);
    } else if (sp === 'frog') {
      g.fillEllipse(0, 6, 108, 88);
      g.fillCircle(-26, -36, 18);
      g.fillCircle(26, -36, 18);
    } else if (sp === 'penguin') {
      g.fillEllipse(0, 0, 100, 104);
    } else if (sp === 'hamster') {
      g.fillEllipse(0, 2, 112, 96);
    } else if (sp === 'owl') {
      g.fillEllipse(0, 2, 102, 108);
    } else if (sp === 'hedgehog') {
      g.fillEllipse(0, 4, 104, 94);
    } else {
      g.fillRoundedRect(-50, -46, 100, 96, 42);
    }
    // little feet
    if (sp !== 'ghost' && sp !== 'octo' && sp !== 'robot' && sp !== 'blob') {
      g.fillStyle(L ? c : (FEET_COLOR[sp] ?? dark), 1);
      g.fillEllipse(-20, 48, 24, 12);
      g.fillEllipse(20, 48, 24, 12);
    }

    if (L) {
      g.fillStyle(0xffffff, 0.06);
      g.fillEllipse(-14, -22, 46, 26);
      return;
    }

    // --- front details ---
    switch (sp) {
      case 'coyote': {
        // grizzled forehead, light brows, slender cream muzzle and chest
        g.fillStyle(mix(c, 0x6a5444, 0.3), 1);
        g.fillEllipse(0, -38, 44, 16);
        g.fillStyle(0xf6e6cc, 1);
        g.fillEllipse(-18, -18, 14, 7);
        g.fillEllipse(18, -18, 14, 7);
        g.fillRoundedRect(-8, -14, 16, 26, 8);
        g.fillEllipse(0, 18, 42, 30);
        g.fillTriangle(-18, 32, 0, 50, 18, 32);
        g.fillStyle(mix(c, 0xffffff, 0.3), 1);
        g.fillEllipse(-36, 12, 18, 22);
        g.fillEllipse(36, 12, 18, 22);
        break;
      }
      case 'hedgehog':
        // cream face mask, round ears and a pointy snout
        g.fillStyle(0xf3dcbc, 1);
        g.fillCircle(-30, -34, 10);
        g.fillCircle(30, -34, 10);
        g.fillStyle(0xffb3b3, 1);
        g.fillCircle(-30, -34, 5);
        g.fillCircle(30, -34, 5);
        g.fillStyle(0xf3dcbc, 1);
        g.fillEllipse(0, 6, 82, 74);
        g.fillStyle(0xfbeedb, 1);
        g.fillEllipse(0, 18, 36, 24);
        g.fillStyle(mix(c, 0x000000, 0.15), 1);
        g.fillEllipse(-40, 30, 16, 22);
        g.fillEllipse(40, 30, 16, 22);
        break;
      case 'owl': {
        // heart-shaped facial disc, feathered belly with chevrons
        const rim = mix(c, 0x000000, 0.35);
        g.fillStyle(rim, 1);
        g.fillCircle(-19, -10, 25);
        g.fillCircle(19, -10, 25);
        g.fillTriangle(-40, 0, 40, 0, 0, 24);
        g.fillStyle(0xf6efff, 1);
        g.fillCircle(-19, -10, 21);
        g.fillCircle(19, -10, 21);
        g.fillStyle(mix(c, 0xffffff, 0.55), 1);
        g.fillEllipse(0, 30, 58, 40);
        g.lineStyle(2.5, mix(c, 0x000000, 0.1), 0.8);
        for (const [x, y] of [
          [-14, 22],
          [0, 26],
          [14, 22],
          [-8, 36],
          [8, 36],
        ] as const) {
          g.beginPath();
          g.arc(x, y - 4, 5, 0.5, Math.PI - 0.5);
          g.strokePath();
        }
        break;
      }
      case 'redpanda':
        // white mask marks, dark "tear" stripes, dark arms
        g.fillStyle(0xfff4ea, 1);
        g.fillEllipse(0, 18, 46, 30);
        g.fillEllipse(-31, 8, 24, 20);
        g.fillEllipse(31, 8, 24, 20);
        g.fillEllipse(-18, -22, 15, 9);
        g.fillEllipse(18, -22, 15, 9);
        g.fillStyle(0x8a3418, 0.9);
        beam(g, -24, 8, -21, 20, 4);
        beam(g, 24, 8, 21, 20, 4);
        g.fillStyle(0x3b1a10, 1);
        g.fillEllipse(-42, 30, 18, 28);
        g.fillEllipse(42, 30, 18, 28);
        break;
      case 'phoenix':
        // golden belly feathers
        g.fillStyle(0xffc23a, 1);
        g.fillEllipse(0, 32, 58, 34);
        g.lineStyle(2, 0xff9a2a, 0.7);
        for (const [x, y] of [
          [-12, 24],
          [12, 24],
          [0, 34],
          [-14, 36],
          [14, 36],
        ] as const) {
          g.beginPath();
          g.arc(x, y - 5, 5, 0.6, Math.PI - 0.6);
          g.strokePath();
        }
        break;
      case 'kinglion':
        g.fillStyle(0xfff1c4, 0.95);
        g.fillEllipse(0, 28, 56, 34);
        crown(g, 0, -50);
        break;
      case 'bear':
      case 'dragon':
      case 'chick':
      case 'lion':
      case 'koala':
        g.fillStyle(light, 0.9);
        g.fillEllipse(0, 28, 56, 34);
        break;
      case 'fox':
        g.fillStyle(0xffffff, 0.95);
        g.fillEllipse(0, 28, 56, 34);
        break;
      case 'hamster':
        g.fillStyle(0xfff3dc, 1);
        g.fillEllipse(0, 22, 70, 50);
        g.fillEllipse(-36, 8, 30, 26);
        g.fillEllipse(36, 8, 30, 26);
        break;
      case 'penguin':
        g.fillStyle(0xffffff, 1);
        g.fillEllipse(0, 14, 70, 74);
        g.fillEllipse(-16, -14, 40, 40);
        g.fillEllipse(16, -14, 40, 40);
        break;
      case 'panda':
        g.fillStyle(0x2b2d42, 1);
        g.fillEllipse(-19, -4, 26, 32);
        g.fillEllipse(19, -4, 26, 32);
        g.fillEllipse(-40, 28, 18, 26);
        g.fillEllipse(40, 28, 18, 26);
        break;
      case 'calico':
        g.fillStyle(0xffa64d, 1);
        g.fillEllipse(-30, -30, 40, 30);
        g.fillEllipse(32, 30, 30, 24);
        g.fillStyle(0x5a4a5e, 1);
        g.fillEllipse(34, -34, 30, 22);
        g.fillEllipse(-36, 30, 22, 18);
        break;
      case 'puppy':
        g.fillStyle(mix(c, 0x6b3a1f, 0.55), 1);
        g.fillEllipse(-48, -6, 26, 56);
        g.fillEllipse(48, -6, 26, 56);
        g.fillStyle(0xfff1dd, 1);
        g.fillEllipse(0, 18, 50, 34);
        g.fillStyle(mix(c, 0x6b3a1f, 0.4), 1);
        g.fillCircle(-22, -22, 14);
        break;
      case 'unicorn': {
        const mane = [0xff7ab6, 0xb07cff, 0x6fd6ff];
        mane.forEach((mc, k) => {
          g.fillStyle(mc, 1);
          g.fillCircle(-26 + k * 14, -42 + k * 3, 11);
        });
        break;
      }
      case 'axolotl':
        g.fillStyle(0xffd6e8, 1);
        g.fillEllipse(0, 28, 54, 30);
        break;
      default:
        break;
    }
    if (sp === 'robot') {
      g.fillStyle(INK, 1);
      g.fillRoundedRect(-36, -30, 72, 44, 12);
      g.fillStyle(COLORS.yellow, 1);
      g.fillCircle(-24, 32, 5);
      g.fillStyle(COLORS.green, 1);
      g.fillCircle(-8, 32, 5);
    }
    if (sp === 'dragon') {
      g.fillStyle(dark, 1);
      g.fillTriangle(-6, -48, 0, -60, 6, -48);
    }
    // soft glossy highlights
    g.fillStyle(0xffffff, 0.24);
    g.fillEllipse(-20, -28, 34, 18);
    g.fillStyle(0xffffff, 0.35);
    g.fillCircle(-32, -20, 4);
  }

  /** Species with their own silhouette (no generic round body). True when drawn. */
  private drawCustomBody(
    g: Phaser.GameObjects.Graphics,
    sp: Species,
    c: number,
    dark: number,
    light: number,
    tint: (col: number) => number,
  ): boolean {
    const L = this.locked;
    const gloss = (x: number, y: number, w: number, h: number) => {
      if (L) return;
      g.fillStyle(0xffffff, 0.26);
      g.fillEllipse(x, y, w, h);
      g.fillStyle(0xffffff, 0.4);
      g.fillCircle(x - w * 0.3, y + h * 0.5, 3.5);
    };
    switch (sp) {
      case 'poop': {
        // three soft swirls + a curly tip, each with a darker rim underneath
        const tiers: Array<[number, number, number]> = [
          [34, 118, 46],
          [8, 96, 42],
          [-18, 68, 34],
        ];
        for (const [y, w, h] of tiers) {
          g.fillStyle(L ? c : dark, 1);
          g.fillEllipse(0, y + 5, w, h);
          g.fillStyle(c, 1);
          g.fillEllipse(0, y, w, h);
        }
        g.fillStyle(L ? c : dark, 1);
        g.fillCircle(4, -34, 13);
        g.fillStyle(c, 1);
        g.fillCircle(3, -38, 13);
        g.fillCircle(11, -52, 8);
        g.fillCircle(17, -60, 5);
        if (!L) {
          g.fillStyle(0xffffff, 0.22);
          g.fillEllipse(-32, 22, 26, 9);
          g.fillEllipse(-26, -4, 26, 9);
          gloss(-12, -26, 24, 10);
          g.fillStyle(0xffffff, 0.5);
          g.fillCircle(0, -44, 3);
        }
        return true;
      }
      case 'excavator': {
        const steel = tint(0x8b91b5);
        const arm = tint(mix(c, 0x000000, 0.12));
        // digging arm (behind the cab)
        g.fillStyle(steel, 1);
        beam(g, 44, -16, 66, -46, 6);
        g.fillStyle(arm, 1);
        beam(g, 36, -4, 72, -54, 15);
        beam(g, 72, -54, 90, -16, 12);
        g.fillStyle(tint(0x5d6487), 1);
        g.fillPoints(
          [
            { x: 80, y: -18 },
            { x: 104, y: -14 },
            { x: 98, y: 8 },
            { x: 82, y: 8 },
          ],
          true,
        );
        g.fillTriangle(84, 8, 90, 8, 87, 15);
        g.fillTriangle(92, 8, 98, 8, 95, 15);
        // tracks + wheels
        g.fillStyle(tint(0x343954), 1);
        g.fillRoundedRect(-58, 30, 116, 28, 14);
        g.fillStyle(tint(0x4c5274), 1);
        g.fillRoundedRect(-52, 34, 104, 20, 10);
        for (const x of [-38, -13, 13, 38]) {
          g.fillStyle(steel, 1);
          g.fillCircle(x, 44, 8);
          g.fillStyle(tint(0x343954), 1);
          g.fillCircle(x, 44, 3);
        }
        // exhaust + beacon
        g.fillStyle(tint(0x4c5274), 1);
        g.fillRoundedRect(22, -60, 9, 20, 3);
        g.fillStyle(tint(0xff7a3d), 1);
        g.fillCircle(-20, -46, 8);
        // cab
        g.fillStyle(c, 1);
        g.fillRoundedRect(-44, -44, 88, 80, 22);
        g.fillStyle(L ? c : dark, 1);
        g.fillRoundedRect(-44, 26, 88, 10, 5);
        g.fillStyle(tint(0xbfeaff), 1);
        g.fillRoundedRect(-32, -38, 64, 24, 10);
        if (!L) {
          g.fillStyle(0xffffff, 0.7);
          g.fillRoundedRect(-26, -34, 8, 16, 4);
          g.fillRoundedRect(-14, -34, 5, 16, 2.5);
          g.fillStyle(0xffffff, 0.7);
          g.fillCircle(-22, -48, 2.5);
          g.fillStyle(0xd7dbef, 0.6);
          g.fillCircle(31, -68, 6);
          g.fillCircle(38, -77, 4);
          g.fillStyle(INK, 0.55);
          for (let i = 0; i < 5; i++) {
            const x = -38 + i * 18;
            g.fillTriangle(x, 36, x + 8, 26, x + 14, 26);
          }
          g.fillStyle(0xffffff, 0.2);
          g.fillEllipse(-34, 0, 8, 26);
        }
        return true;
      }
      case 'pickle': {
        // banana-bent cucumber along a quadratic spine, warty outline
        const P0 = { x: 33, y: -62 };
        const P1 = { x: -38, y: -2 };
        const P2 = { x: 43, y: 56 };
        const N = 24;
        const spine: Array<{ x: number; y: number; nx: number; ny: number; w: number }> = [];
        for (let k = 0; k <= N; k++) {
          const t = k / N;
          const x = (1 - t) * (1 - t) * P0.x + 2 * (1 - t) * t * P1.x + t * t * P2.x;
          const y = (1 - t) * (1 - t) * P0.y + 2 * (1 - t) * t * P1.y + t * t * P2.y;
          const tx = 2 * (1 - t) * (P1.x - P0.x) + 2 * t * (P2.x - P1.x);
          const ty = 2 * (1 - t) * (P1.y - P0.y) + 2 * t * (P2.y - P1.y);
          const len = Math.hypot(tx, ty) || 1;
          spine.push({ x, y, nx: -ty / len, ny: tx / len, w: 17 + 19 * Math.sin(Math.PI * t) });
        }
        const side = (sgn: number, k: number) =>
          spine.map((p) => ({ x: p.x + p.nx * p.w * k * sgn, y: p.y + p.ny * p.w * k * sgn }));
        const outline = (k: number) => [...side(1, k), ...side(-1, k).reverse()];
        // stem
        g.fillStyle(tint(0x4f7a2b), 1);
        beam(g, P0.x, P0.y, P0.x + 8, P0.y - 12, 9);
        // body (warts on the silhouette)
        g.fillStyle(L ? c : dark, 1);
        for (let k = 1; k < N; k += 2)
          for (const sgn of [1, -1]) {
            const p = spine[k];
            g.fillCircle(p.x + p.nx * p.w * sgn, p.y + p.ny * p.w * sgn + 1, 4);
          }
        g.fillStyle(c, 1);
        g.fillPoints(outline(1), true);
        g.fillCircle(spine[0].x, spine[0].y, spine[0].w);
        g.fillCircle(spine[N].x, spine[N].y, spine[N].w);
        for (let k = 1; k < N; k += 2)
          for (const sgn of [1, -1]) {
            const p = spine[k];
            g.fillCircle(p.x + p.nx * p.w * sgn, p.y + p.ny * p.w * sgn, 3.6);
          }
        if (L) return true;
        // shading: darker inner (concave) side, light outer side
        g.fillStyle(dark, 0.45);
        g.fillPoints(
          [
            ...side(-1, 1),
            ...spine
              .map((p) => ({ x: p.x - p.nx * p.w * 0.35, y: p.y - p.ny * p.w * 0.35 }))
              .reverse(),
          ],
          true,
        );
        g.fillStyle(light, 0.35);
        g.fillPoints(
          [
            ...side(1, 0.85),
            ...spine
              .map((p) => ({ x: p.x + p.nx * p.w * 0.45, y: p.y + p.ny * p.w * 0.45 }))
              .reverse(),
          ].slice(),
          true,
        );
        // speckles + warts
        const spots: Array<[number, number, number]> = [
          [3, 0.5, 1],
          [5, -0.6, 0],
          [8, 0.75, 1],
          [11, -0.7, 0],
          [16, 0.7, 1],
          [18, -0.5, 0],
          [20, 0.3, 1],
          [21, -0.75, 0],
          [14, -0.82, 1],
          [6, 0.15, 0],
        ];
        for (const [k, f, wart] of spots) {
          const p = spine[k];
          const x = p.x + p.nx * p.w * f;
          const y = p.y + p.ny * p.w * f;
          if (wart) {
            g.fillStyle(dark, 0.6);
            g.fillCircle(x + 0.8, y + 1, 3.4);
            g.fillStyle(light, 0.9);
            g.fillCircle(x, y, 2.4);
          } else {
            g.fillStyle(mix(dark, 0x000000, 0.25), 0.7);
            g.fillEllipse(x, y, 4.5, 3);
          }
        }
        g.fillStyle(0xffffff, 0.3);
        const hl = spine
          .slice(3, 10)
          .map((p) => ({ x: p.x + p.nx * p.w * 0.62, y: p.y + p.ny * p.w * 0.62 }));
        for (const p of hl) g.fillCircle(p.x, p.y, 4.2);
        g.fillStyle(0xffffff, 0.5);
        g.fillCircle(hl[0].x + 1, hl[0].y - 2, 3);
        return true;
      }
      case 'turtle':
        drawTurtle(g, L, tint);
        return true;
      case 'jellyfish': {
        // translucent bell with a frilly rim (tentacles: see drawTentacles)
        const bell: Phaser.Types.Math.Vector2Like[] = [];
        for (let k = 0; k <= 28; k++) {
          const a = Math.PI + (k / 28) * Math.PI;
          bell.push({ x: Math.cos(a) * 56, y: -4 + Math.sin(a) * 66 });
        }
        for (let k = 0; k <= 20; k++) {
          const x = 56 - (k / 20) * 112;
          bell.push({ x, y: -4 + 8 * (1 - (x / 56) ** 2) });
        }
        g.fillStyle(c, L ? 1 : 0.82);
        g.fillPoints(bell, true);
        if (!L) {
          // inner glow dome + translucent ribs
          g.fillStyle(mix(c, 0xffffff, 0.35), 0.35);
          g.fillEllipse(0, -24, 84, 76);
          g.fillStyle(mix(c, 0xffffff, 0.6), 0.25);
          g.fillEllipse(-4, -36, 54, 44);
          g.lineStyle(2.5, 0xffffff, 0.16);
          for (const x of [-34, -12, 12, 34]) {
            g.beginPath();
            g.moveTo(x * 0.2, -66);
            g.lineTo(x * 0.75, -40);
            g.lineTo(x, 0);
            g.strokePath();
          }
        }
        // frilly rim
        const rimDark = L ? c : mix(c, 0x1b1d6a, 0.3);
        const rimLight = L ? c : mix(c, 0xffffff, 0.5);
        for (let k = 0; k <= 13; k++) {
          const x = -54 + (k * 108) / 13;
          const y = -4 + 8 * (1 - (x / 56) ** 2);
          g.fillStyle(rimDark, 1);
          g.fillCircle(x, y + 3, 7);
          g.fillStyle(rimLight, 1);
          g.fillCircle(x, y, 6);
        }
        if (L) return true;
        gloss(-22, -46, 30, 14);
        g.fillStyle(0xffffff, 0.5);
        g.fillCircle(30, -50, 3);
        g.fillCircle(38, -38, 2);
        // bow + bubbles
        g.fillStyle(0xff7ab6, 1);
        g.fillTriangle(30, -62, 14, -74, 14, -50);
        g.fillTriangle(30, -62, 46, -74, 46, -50);
        g.fillStyle(0xff4f9a, 1);
        g.fillCircle(30, -62, 6);
        g.lineStyle(2.5, 0xcfefff, 0.7);
        g.strokeCircle(-62, -58, 6);
        g.strokeCircle(-70, -76, 4);
        return true;
      }
      default:
        return false;
    }
  }

  private drawFace(): void {
    const g = this.face;
    const e = this.extra;
    g.clear();
    e.clear();
    if (this.locked) {
      g.fillStyle(0xffffff, 0.35);
      g.fillCircle(0, -4, 6);
      g.fillRoundedRect(-4, 6, 8, 16, 3);
      g.fillCircle(0, -14, 10);
      g.fillStyle(this.baseColor, 1);
      g.fillCircle(0, -14, 5);
      return;
    }
    const sp = this.def.species;
    const m = this.moodValue;
    if (sp === 'turtle') {
      turtleFace(g, m, this.blink);
      this.drawMoodExtras(e, m);
      return;
    }
    const faceY = FACE_Y[sp] ?? -4;
    const eyeDx = EYE_DX[sp] ?? 18;
    const starEyes = HIGH_RARITY.has(this.def.rarity);
    // dark-furred faces get light pupils' rims
    const onDark = sp === 'panda';

    // eyes
    if (sp === 'robot') {
      g.fillStyle(COLORS.cyan, 1);
      if (this.blink) {
        g.fillRect(-24, faceY, 16, 4);
        g.fillRect(8, faceY, 16, 4);
      } else if (m === 'happy') {
        g.lineStyle(5, COLORS.cyan, 1);
        g.beginPath();
        g.arc(-16, faceY + 4, 8, Math.PI, 0);
        g.strokePath();
        g.beginPath();
        g.arc(16, faceY + 4, 8, Math.PI, 0);
        g.strokePath();
      } else {
        g.fillRoundedRect(-24, faceY - 8, 16, 16, 4);
        g.fillRoundedRect(8, faceY - 8, 16, 16, 4);
      }
    } else if (sp === 'alien') {
      g.fillStyle(INK, 1);
      if (this.blink) {
        g.fillRect(-28, faceY - 2, 20, 4);
        g.fillRect(8, faceY - 2, 20, 4);
      } else {
        g.fillEllipse(-18, faceY - 2, 24, 30);
        g.fillEllipse(18, faceY - 2, 24, 30);
        g.fillStyle(0xffffff, 0.9);
        g.fillCircle(-22, faceY - 8, 4);
        g.fillCircle(14, faceY - 8, 4);
      }
    } else if (this.blink || m === 'happy') {
      g.lineStyle(5, onDark ? 0xffffff : INK, 1);
      for (const s of [-1, 1]) {
        g.beginPath();
        if (m === 'happy') g.arc(s * eyeDx, faceY + 3, 8, Math.PI, 0);
        else g.arc(s * eyeDx, faceY - 2, 8, 0.15, Math.PI - 0.15);
        g.strokePath();
      }
    } else {
      const r = sp === 'frog' ? 13 : 12;
      for (const s of [-1, 1]) {
        const look = m === 'scared' ? -2 : 1;
        if (sp === 'owl' || sp === 'phoenix') {
          // golden iris ring
          g.fillStyle(sp === 'owl' ? 0xffb020 : 0xffd23f, 1);
          g.fillCircle(s * eyeDx + look, faceY + 1, r + 4);
        }
        g.fillStyle(INK, 1);
        g.fillCircle(s * eyeDx + look, faceY + 1, m === 'scared' ? r - 5 : r);
        if (m !== 'scared') {
          // sparkly double highlight
          g.fillStyle(0xffffff, 1);
          if (starEyes) sparkle(g, s * eyeDx - 3, faceY - 4, 2.6);
          else g.fillCircle(s * eyeDx - 3, faceY - 4, 4.5);
          g.fillCircle(s * eyeDx + 4, faceY + 5, 2.2);
          g.fillStyle(0x6f7bff, 0.35);
          g.fillEllipse(s * eyeDx + look, faceY + 7, r * 1.3, r * 0.6);
        } else {
          g.fillStyle(0xffffff, 1);
          g.fillCircle(s * eyeDx - 2, faceY - 2, 2.5);
        }
      }
      if (['axolotl', 'unicorn', 'calico', 'jellyfish'].includes(sp)) {
        // lashes
        g.lineStyle(3, INK, 1);
        g.lineBetween(-eyeDx - 11, faceY - 6, -eyeDx - 16, faceY - 10);
        g.lineBetween(eyeDx + 11, faceY - 6, eyeDx + 16, faceY - 10);
      }
      if (m === 'sad') {
        g.lineStyle(4, onDark ? 0xffffff : INK, 1);
        g.lineBetween(-eyeDx - 10, faceY - 15, -eyeDx + 6, faceY - 22);
        g.lineBetween(eyeDx + 10, faceY - 15, eyeDx - 6, faceY - 22);
      }
    }

    // cheeks
    if (sp !== 'robot') {
      g.fillStyle(0xff6f9f, 0.5);
      g.fillEllipse(-eyeDx - 13, faceY + 17, 20, 11);
      g.fillEllipse(eyeDx + 13, faceY + 17, 20, 11);
    }

    // nose
    const my = faceY + 22;
    const noses = ['puppy', 'koala', 'panda', 'bear', 'lion', 'calico', 'cat', 'hamster'];
    if ([...noses, 'coyote', 'kinglion', 'hedgehog', 'redpanda'].includes(sp)) {
      const big = sp === 'koala';
      g.fillStyle(sp === 'calico' || sp === 'cat' || sp === 'hamster' ? 0xff7aa8 : INK, 1);
      g.fillEllipse(0, my - 9, big ? 20 : 12, big ? 15 : 8);
      g.fillStyle(0xffffff, 0.5);
      g.fillCircle(-2, my - 11, 2);
    }

    // mouth / beak
    if (sp === 'chick' || sp === 'penguin' || sp === 'phoenix') {
      g.fillStyle(sp === 'phoenix' ? 0xff8f1f : COLORS.orange, 1);
      g.fillTriangle(-9, my - 7, 9, my - 7, 0, my + (m === 'sad' ? 1 : 5));
    } else if (sp === 'owl') {
      // small hooked beak between the eyes, opens when happy / scared
      const open = m === 'happy' || m === 'scared';
      g.fillStyle(0xff9a2a, 1);
      g.fillTriangle(-7, faceY + 6, 7, faceY + 6, 0, faceY + 20);
      if (open) {
        g.fillStyle(INK, 1);
        g.fillTriangle(-5, faceY + 15, 5, faceY + 15, 0, faceY + 24);
        g.fillStyle(0xff9a2a, 1);
        g.fillTriangle(-4, faceY + 22, 4, faceY + 22, 0, faceY + 27);
      }
    } else if (sp === 'pickle') {
      pickleMouth(g, m, my);
    } else {
      const col = sp === 'robot' ? COLORS.cyan : INK;
      g.lineStyle(4, col, 1);
      if (m === 'happy') {
        g.fillStyle(INK, 1);
        g.beginPath();
        g.arc(0, my - 3, 10, 0, Math.PI);
        g.closePath();
        g.fillPath();
        g.fillStyle(0xff6b8a, 1);
        g.fillEllipse(0, my + 3, 10, 6);
      } else if (m === 'sad') {
        g.beginPath();
        g.arc(0, my + 9, 8, Math.PI + 0.4, -0.4);
        g.strokePath();
      } else if (m === 'scared') {
        g.fillStyle(INK, 1);
        g.fillEllipse(0, my + 2, 10, 13);
      } else if (sp === 'axolotl') {
        g.beginPath();
        g.arc(0, my - 8, 14, 0.35, Math.PI - 0.35);
        g.strokePath();
      } else {
        // cute "w" mouth
        g.beginPath();
        g.arc(-5, my - 3, 5, 0.2, Math.PI - 0.2);
        g.strokePath();
        g.beginPath();
        g.arc(5, my - 3, 5, 0.2, Math.PI - 0.2);
        g.strokePath();
      }
    }
    if (sp === 'cat' || sp === 'fox' || sp === 'calico') {
      g.lineStyle(2, INK, 0.6);
      for (const s of [-1, 1]) {
        g.lineBetween(s * 30, my - 4, s * 54, my - 8);
        g.lineBetween(s * 30, my + 2, s * 54, my + 4);
      }
    }
    if (sp === 'hamster' && m !== 'scared') {
      // buck teeth
      g.fillStyle(0xffffff, 1);
      g.fillRect(-4, my + 1, 8, 6);
    }

    this.drawMoodExtras(e, m);
  }

  private drawMoodExtras(e: Phaser.GameObjects.Graphics, m: Mood): void {
    if (m === 'scared') {
      e.fillStyle(0x8fd8ff, 1);
      e.fillCircle(40, -40, 7);
      e.fillTriangle(34, -42, 46, -42, 40, -56);
    }
    if (m === 'happy') {
      e.fillStyle(0xffffff, 0.9);
      sparkle(e, 46, -50, 7);
      sparkle(e, -50, -30, 5);
    }
  }
}

/** Face anchor per species (default -4) and half distance between the eyes (default 18). */
const FACE_Y: Partial<Record<Species, number>> = {
  robot: -8,
  frog: -34,
  penguin: -10,
  poop: 8,
  excavator: 2,
  pickle: -10,
  jellyfish: -32,
  owl: -10,
  hedgehog: -2,
};
const EYE_DX: Partial<Record<Species, number>> = {
  frog: 26,
  hamster: 20,
  poop: 20,
  pickle: 15,
  owl: 19,
};
/** Body color overriding the palette color (natural fur tones). */
const SPECIES_COLOR: Partial<Record<Species, number>> = {
  coyote: 0xcf9d64,
  redpanda: 0xd2552a,
  hedgehog: 0x9a6a44,
  phoenix: 0xff5a36,
};
const FEET_COLOR: Partial<Record<Species, number>> = {
  owl: 0xffa62a,
  phoenix: 0xffc23a,
  redpanda: 0x3b1a10,
  coyote: 0x8a6440,
};
const FIRE = [0xff3d2e, 0xff8a1f, 0xffd23f];

/**
 * Layered flame tongue from (x, y) toward `angle` (0 = up, clockwise), bending
 * to the `curl` side. Each color is a smaller flame inside the previous one.
 */
function flame(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  len: number,
  angle: number,
  curl: number,
  colors: readonly number[],
): void {
  colors.forEach((col, i) => {
    const k = 1 - i * 0.3;
    const dx = Math.sin(angle);
    const dy = -Math.cos(angle);
    const L = len * k;
    const W = w * k;
    const left: Phaser.Types.Math.Vector2Like[] = [];
    const right: Phaser.Types.Math.Vector2Like[] = [];
    for (let s = 0; s <= 10; s++) {
      const t = s / 10;
      const bend = Math.sin(t * Math.PI * 0.9) * 0.22 * L * t * curl;
      const cx = x + dx * L * t - dy * bend;
      const cy = y + dy * L * t + dx * bend;
      const hw = (W / 2) * Math.pow(1 - t, 0.8) * (0.75 + 0.25 * Math.sin(t * Math.PI));
      left.push({ x: cx - dy * hw, y: cy + dx * hw });
      right.push({ x: cx + dy * hw, y: cy - dx * hw });
    }
    g.fillStyle(col, 1);
    g.fillPoints([...left, ...right.reverse()], true);
    g.fillCircle(x, y, W / 2);
  });
}

/** Pickle mouths: cheeky tongue-out grin, big open laugh, wobbly frown, gasp. */
function pickleMouth(g: Phaser.GameObjects.Graphics, m: Mood, my: number): void {
  const y = my - 2;
  if (m === 'happy') {
    g.fillStyle(INK, 1);
    g.beginPath();
    g.moveTo(-15, y - 6);
    g.lineTo(15, y - 8);
    g.arc(0, y - 7, 15, 0, Math.PI);
    g.closePath();
    g.fillPath();
    g.fillStyle(0xffffff, 1);
    g.fillRect(-10, y - 7, 20, 4);
    g.fillStyle(0xff6b8a, 1);
    g.fillEllipse(1, y + 3, 16, 9);
    g.lineStyle(1.5, 0xd8456a, 1);
    g.lineBetween(1, y, 1, y + 5);
    return;
  }
  if (m === 'sad') {
    g.lineStyle(4, INK, 1);
    g.beginPath();
    g.moveTo(-10, y + 6);
    g.lineTo(-5, y + 1);
    g.lineTo(0, y + 4);
    g.lineTo(5, y + 1);
    g.lineTo(10, y + 6);
    g.strokePath();
    return;
  }
  if (m === 'scared') {
    g.fillStyle(INK, 1);
    g.fillEllipse(0, y + 3, 14, 17);
    g.fillStyle(0xffffff, 1);
    g.fillRect(-4, y - 5, 8, 4);
    return;
  }
  // cheeky lopsided grin, tongue poking out of the right corner
  g.fillStyle(0xff6b8a, 1);
  g.fillEllipse(8, y + 4, 10, 12);
  g.lineStyle(1.5, 0xd8456a, 1);
  g.lineBetween(8, y + 1, 8, y + 7);
  g.lineStyle(4, INK, 1);
  g.beginPath();
  g.arc(-1, y - 9, 13, 0.25, Math.PI - 0.55);
  g.strokePath();
  g.lineBetween(11, y - 5, 14, y - 9);
}

/** Realistic-ish turtle: domed scuted shell, scaly legs with claws, beaked head. */
function drawTurtle(
  g: Phaser.GameObjects.Graphics,
  L: boolean,
  tint: (col: number) => number,
): void {
  const skin = tint(0x8a9b55);
  const skinDk = tint(0x5a6a2e);
  const skinLt = 0xdcd69c;
  // hind legs peeking out
  g.fillStyle(skinDk, 1);
  g.fillEllipse(-52, 36, 26, 16);
  g.fillEllipse(52, 36, 26, 16);
  // shell thickness + seam background
  g.fillStyle(tint(0x34240f), 1);
  g.fillEllipse(0, -1, 128, 92);
  g.fillStyle(tint(0x2a1c0c), 1);
  g.fillEllipse(0, -8, 126, 88);
  const lightAt = (x: number, y: number) => {
    const nx = x / 60;
    const ny = (y + 10) / 42;
    return Math.max(-1, Math.min(1, -nx * 0.55 - ny * 0.83));
  };
  const shade = (base: number, hi: number, lo: number, l: number) =>
    L ? base : l > 0 ? mix(base, hi, l * 0.55) : mix(base, lo, -l * 0.5);
  // marginal scutes (ring)
  const NM = 24;
  for (let i = 0; i < NM; i++) {
    const a0 = (i / NM) * Math.PI * 2 + 0.03;
    const a1 = ((i + 1) / NM) * Math.PI * 2 - 0.03;
    const am = (a0 + a1) / 2;
    const out = (a: number) => ({ x: Math.cos(a) * 61, y: -8 + Math.sin(a) * 42.5 });
    const inn = (a: number) => ({ x: Math.cos(a) * 50.5, y: -11 + Math.sin(a) * 33.5 });
    const pts = [inn(a0), out(a0), out(am), out(a1), inn(a1)];
    const p = out(am);
    g.fillStyle(shade(tint(0x8a6a32), 0xd0ad62, 0x3e2c14, lightAt(p.x, p.y)), 1);
    g.fillPoints(pts, true);
  }
  // vertebral (center column) + costal (sides) scutes, in shell (u, v) space
  const map = (u: number, v: number) => ({ x: u * 49.5, y: -11 + v * 33 - (1 - u * u) * 2 });
  const rows: Array<[number, number]> = [
    [-0.99, -0.36],
    [-0.36, 0.28],
    [0.28, 0.99],
  ];
  const vHalf = (v: number) => {
    const [a, b] = rows.find(([lo, hi]) => v >= lo && v <= hi) ?? rows[2];
    const mm = (a + b) / 2;
    const h = (b - a) / 2;
    return 0.2 + 0.13 * (1 - Math.abs(v - mm) / h);
  };
  const edge = (v: number) => Math.sqrt(Math.max(0, 1 - v * v)) * 0.995;
  const scute = (poly: Array<{ x: number; y: number }>, base: number) => {
    const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
    const cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
    const inset = (d: number) =>
      poly.map((p) => {
        const dist = Math.hypot(p.x - cx, p.y - cy) || 1;
        const k = Math.max(0.2, 1 - d / dist);
        return { x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k };
      });
    const l = lightAt(cx, cy);
    const col = shade(base, 0xd6b968, 0x3a2a12, l * 0.9 + 0.12);
    g.fillStyle(col, 1);
    g.fillPoints(inset(1.4), true);
    if (L) return;
    // growth rings + lighter areola
    g.lineStyle(1, mix(col, 0x000000, 0.45), 0.45);
    g.strokePoints(inset(4.5), true, true);
    g.fillStyle(mix(col, 0xe8cf86, 0.32), 1);
    g.fillPoints(
      inset(8).map((p) => ({ x: p.x - 0.8, y: p.y - 1.2 })),
      true,
    );
  };
  const S = 7;
  for (const [a, b] of rows) {
    const mm = (a + b) / 2;
    scute(
      [map(-0.2, a), map(0.2, a), map(0.33, mm), map(0.2, b), map(-0.2, b), map(-0.33, mm)],
      tint(0x8a7436),
    );
  }
  const costRows: Array<[number, number]> = [
    [-0.99, -0.05],
    [-0.05, 0.58],
    [0.58, 0.99],
  ];
  for (const sgn of [-1, 1]) {
    for (const [a, b] of costRows) {
      const poly: Array<{ x: number; y: number }> = [];
      for (let k = 0; k <= S; k++) {
        const v = a + ((b - a) * k) / S;
        poly.push(map(sgn * Math.min(vHalf(v), edge(v)), v));
      }
      for (let k = S; k >= 0; k--) {
        const v = a + ((b - a) * k) / S;
        poly.push(map(sgn * edge(v), v));
      }
      scute(poly, tint(0x77652e));
    }
  }
  if (!L) {
    g.fillStyle(0xffffff, 0.14);
    g.fillEllipse(-20, -30, 44, 16);
    g.fillStyle(0xffffff, 0.3);
    g.fillEllipse(-26, -32, 12, 5);
  }
  // front legs: scaly, with pale claws
  for (const s of [-1, 1]) {
    g.fillStyle(skin, 1);
    beam(g, s * 34, 20, s * 48, 38, 20);
    g.fillEllipse(s * 52, 44, 28, 14);
    if (L) continue;
    g.fillStyle(0xeee4c2, 1);
    for (let k = 0; k < 4; k++) {
      const x = s * (43 + k * 6);
      g.fillTriangle(x - 2.4, 48, x + 2.4, 48, x + s * 1.2, 54.5);
    }
    for (const [x, y] of [
      [37, 24],
      [42, 30],
      [47, 37],
      [40, 35],
      [53, 42],
      [59, 44],
    ] as const) {
      g.fillStyle(skinDk, 0.55);
      g.fillEllipse(s * x, y + 1, 8, 6);
      g.fillStyle(mix(skin, 0xffffff, 0.2), 1);
      g.fillEllipse(s * x - s * 0.5, y, 6, 4.4);
    }
  }
  // neck (wrinkled) + head
  g.fillStyle(skin, 1);
  g.fillEllipse(0, 16, 40, 28);
  g.fillEllipse(0, 26, 56, 42);
  g.fillEllipse(0, 37, 38, 22);
  if (L) return;
  g.lineStyle(1.6, skinDk, 0.7);
  for (const y of [5, 9]) {
    g.beginPath();
    g.arc(0, y - 12, 20, Math.PI * 0.32, Math.PI * 0.68);
    g.strokePath();
  }
  // throat + jaw
  g.fillStyle(skinLt, 0.9);
  g.fillEllipse(0, 43, 26, 9);
  // head plates (large scales on the crown)
  const plate = mix(0x8a9b55, 0x5a6a2e, 0.35);
  g.fillStyle(plate, 1);
  g.lineStyle(1.3, 0x46551f, 0.8);
  const plates: Array<Array<[number, number]>> = [
    [
      [-6, 8],
      [6, 8],
      [8, 15],
      [0, 19],
      [-8, 15],
    ],
    [
      [-8, 15],
      [0, 19],
      [-3, 26],
      [-10, 24],
    ],
    [
      [8, 15],
      [0, 19],
      [3, 26],
      [10, 24],
    ],
    [
      [-6, 8],
      [-16, 10],
      [-18, 16],
      [-8, 15],
    ],
    [
      [6, 8],
      [16, 10],
      [18, 16],
      [8, 15],
    ],
  ];
  for (const pl of plates) {
    const pts = pl.map(([x, y]) => ({ x, y }));
    g.fillPoints(pts, true);
    g.strokePoints(pts, true, true);
  }
  // yellow head stripes + cheek scales
  g.fillStyle(0xe8df8a, 0.85);
  beam(g, -22, 16, -26, 28, 2.6);
  beam(g, 22, 16, 26, 28, 2.6);
  g.fillStyle(0x46551f, 0.45);
  for (const [x, y] of [
    [-20, 34],
    [20, 34],
    [-15, 38],
    [15, 38],
    [-23, 26],
    [23, 26],
  ] as const)
    g.fillCircle(x, y, 1.8);
  // nostrils
  g.fillStyle(0x2c3014, 1);
  g.fillCircle(-3, 32, 1.3);
  g.fillCircle(3, 32, 1.3);
  // soft highlight
  g.fillStyle(0xffffff, 0.16);
  g.fillEllipse(-10, 12, 22, 8);
}

/** Turtle eyes (amber iris, lids) and horny beak, per mood. */
function turtleFace(g: Phaser.GameObjects.Graphics, m: Mood, blink: boolean): void {
  const skin = 0x8a9b55;
  const lid = 0x6f8040;
  const ey = 22;
  for (const s of [-1, 1]) {
    const x = s * 15;
    // socket
    g.fillStyle(0x4f5e26, 1);
    g.fillEllipse(x, ey, 17, 15);
    if (blink) {
      g.fillStyle(lid, 1);
      g.fillEllipse(x, ey, 15, 13);
      g.lineStyle(2, 0x2c3014, 1);
      g.lineBetween(x - 6, ey + 1, x + 6, ey + 1);
      continue;
    }
    const scared = m === 'scared';
    g.fillStyle(scared ? 0xfdfbe8 : 0x3a2408, 1);
    g.fillCircle(x, ey, 7);
    g.fillStyle(0xb8741c, 1);
    g.fillCircle(x + s * 0.5, ey, scared ? 4.4 : 6);
    g.fillStyle(0xe0a040, 1);
    g.fillCircle(x + s * 0.5 - 1, ey - 1.2, scared ? 2.6 : 3.6);
    g.fillStyle(0x0d0a06, 1);
    g.fillCircle(x + s * 0.5, ey + 0.3, scared ? 2 : 3.2);
    g.fillStyle(0xffffff, 0.95);
    g.fillCircle(x - 2, ey - 2.6, 1.8);
    g.fillCircle(x + 2, ey + 2.4, 0.8);
    if (m === 'happy') {
      // lower lid pushed up = smiling eyes
      g.fillStyle(skin, 1);
      g.beginPath();
      g.arc(x, ey + 10, 9, Math.PI + 0.35, -0.35);
      g.lineTo(x + 9, ey + 9);
      g.lineTo(x - 9, ey + 9);
      g.closePath();
      g.fillPath();
      g.lineStyle(1.6, 0x2c3014, 0.9);
      g.beginPath();
      g.arc(x, ey + 10, 9, Math.PI + 0.45, -0.45);
      g.strokePath();
    } else if (m === 'sad') {
      // heavy, slanted upper lid
      g.fillStyle(lid, 1);
      g.fillTriangle(x + s * 9, ey - 8, x - s * 9, ey - 8, x + s * 9, ey + 1);
      g.fillTriangle(x - s * 9, ey - 8, x + s * 9, ey + 1, x - s * 9, ey - 3);
      g.lineStyle(1.6, 0x2c3014, 0.9);
      g.lineBetween(x + s * 8, ey + 0.5, x - s * 8, ey - 3.5);
    } else if (!scared) {
      g.lineStyle(1.6, 0x2c3014, 0.85);
      g.beginPath();
      g.arc(x, ey + 1, 7.6, Math.PI + 0.35, -0.35);
      g.strokePath();
    }
  }
  // cheeks
  g.fillStyle(0xff8a7a, 0.3);
  g.fillEllipse(-22, 34, 10, 6);
  g.fillEllipse(22, 34, 10, 6);
  // horny beak: hooked tip of the upper jaw + mouth line
  const my = 39;
  g.fillStyle(0x5d5a30, 1);
  if (m === 'scared') {
    g.fillStyle(0x2c1a14, 1);
    g.fillEllipse(0, my + 3, 16, 10);
    g.fillStyle(0xd86a6a, 1);
    g.fillEllipse(0, my + 6, 9, 4);
    g.fillStyle(0x5d5a30, 1);
    g.fillTriangle(-5, my - 2, 5, my - 2, 0, my + 3);
    return;
  }
  const curve = m === 'happy' ? 6 : m === 'sad' ? -4 : 2.5;
  if (m === 'happy') {
    g.fillStyle(0x2c1a14, 1);
    g.beginPath();
    g.moveTo(-13, my - 1);
    g.lineTo(13, my - 1);
    g.arc(0, my - 1, 13, 0, Math.PI);
    g.closePath();
    g.fillPath();
    g.fillStyle(0xd86a6a, 1);
    g.fillEllipse(0, my + 7, 12, 6);
  } else {
    g.lineStyle(2.4, 0x2c3014, 1);
    g.beginPath();
    g.moveTo(-14, my - curve * 0.6);
    for (let k = 1; k <= 8; k++) {
      const t = k / 8;
      const x = -14 + 28 * t;
      g.lineTo(x, my - curve * 0.6 + Math.sin(t * Math.PI) * curve);
    }
    g.strokePath();
  }
  g.fillStyle(0x5d5a30, 1);
  g.fillTriangle(-5, my - 3, 5, my - 3, 0, my + 3);
  g.fillStyle(0xffffff, 0.3);
  g.fillCircle(-1.5, my - 1.5, 1);
}

/** Thick segment with rounded ends. */
function beam(
  g: Phaser.GameObjects.Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
): void {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const nx = (-Math.sin(a) * w) / 2;
  const ny = (Math.cos(a) * w) / 2;
  g.fillPoints(
    [
      { x: x1 + nx, y: y1 + ny },
      { x: x2 + nx, y: y2 + ny },
      { x: x2 - nx, y: y2 - ny },
      { x: x1 - nx, y: y1 - ny },
    ],
    true,
  );
  g.fillCircle(x1, y1, w / 2);
  g.fillCircle(x2, y2, w / 2);
}

/** Golden crown with gems, centered on (x, y) = middle of its band. */
function crown(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
  const gold = 0xffd23f;
  const deep = 0xd99a1e;
  g.fillStyle(deep, 1);
  g.fillRoundedRect(x - 28, y - 4, 56, 14, 5);
  for (const [px, h] of [
    [-22, 26],
    [-11, 30],
    [0, 36],
    [11, 30],
    [22, 26],
  ] as const) {
    g.fillStyle(deep, 1);
    g.fillTriangle(x + px - 8, y, x + px + 8, y, x + px, y - h);
    g.fillStyle(gold, 1);
    g.fillTriangle(x + px - 6, y - 1, x + px + 6, y - 1, x + px, y - h + 4);
    g.fillCircle(x + px, y - h + 3, 3.5);
  }
  g.fillStyle(gold, 1);
  g.fillRoundedRect(x - 26, y - 4, 52, 11, 4);
  g.fillStyle(0xffffff, 0.5);
  g.fillRoundedRect(x - 22, y - 3, 44, 3, 1.5);
  for (const [gx, col] of [
    [-15, 0x4f8cff],
    [0, 0xff3d6b],
    [15, 0x3ddc97],
  ] as const) {
    g.fillStyle(col, 1);
    g.fillCircle(x + gx, y + 2, gx === 0 ? 4.5 : 3.5);
    g.fillStyle(0xffffff, 0.8);
    g.fillCircle(x + gx - 1, y + 1, 1.3);
  }
}

function sparkle(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number): void {
  g.fillTriangle(x - r, y, x + r, y, x, y - r * 2.2);
  g.fillTriangle(x - r, y, x + r, y, x, y + r * 2.2);
  g.fillTriangle(x, y - r, x, y + r, x - r * 2.2, y);
  g.fillTriangle(x, y - r, x, y + r, x + r * 2.2, y);
}
