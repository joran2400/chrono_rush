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
    this.baseColor = this.locked ? 0x2a2f55 : paletteColor(def.color);
    this.bodyG = scene.add.graphics();
    this.face = scene.add.graphics();
    this.extra = scene.add.graphics();
    this.add([this.bodyG, this.face, this.extra]);
    this.setScale(size / 50);
    this.drawBody();
    this.drawFace();
    scene.add.existing(this);
    const animate = opts.animate !== false && !this.locked;
    if (animate && HIGH_RARITY.has(def.rarity) && (opts.aura ?? size >= 56)) this.addAura();
    if (animate) this.animate();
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
    // ground shadow
    g.fillStyle(0x000000, 0.22);
    g.fillEllipse(0, 54, 84, 16);
    if (this.drawCustomBody(g, sp, c, dark, light, tint)) return;

    // --- behind-body parts ---
    g.fillStyle(c, 1);
    switch (sp) {
      case 'wolf':
        // fluffy tail, cheek tufts and tall pointy ears
        g.fillEllipse(52, 18, 30, 58);
        if (!L) {
          g.fillStyle(0xffffff, 1);
          g.fillEllipse(58, -4, 16, 20);
        }
        g.fillStyle(c, 1);
        g.fillTriangle(-48, -8, -68, 10, -46, 24);
        g.fillTriangle(48, -8, 68, 10, 46, 24);
        g.fillStyle(tint(mix(c, 0x8d96c4, 0.5)), 1);
        g.fillTriangle(-46, -16, -36, -86, -4, -42);
        g.fillTriangle(46, -16, 36, -86, 4, -42);
        if (!L) {
          g.fillStyle(0xffc9dc, 1);
          g.fillTriangle(-38, -30, -34, -70, -16, -42);
          g.fillTriangle(38, -30, 34, -70, 16, -42);
        }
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
    } else {
      g.fillRoundedRect(-50, -46, 100, 96, 42);
    }
    // little feet
    if (sp !== 'ghost' && sp !== 'octo' && sp !== 'robot' && sp !== 'blob') {
      g.fillStyle(L ? c : dark, 1);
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
      case 'wolf': {
        // husky-like mask, white muzzle and an icy crescent moon
        const mask = mix(c, 0x8d96c4, 0.5);
        g.fillStyle(mask, 1);
        g.fillPoints(
          [
            { x: -40, y: -36 },
            { x: -18, y: -46 },
            { x: 18, y: -46 },
            { x: 40, y: -36 },
            { x: 20, y: -20 },
            { x: 0, y: -12 },
            { x: -20, y: -20 },
          ],
          true,
        );
        g.fillStyle(0x8fd8ff, 1);
        g.fillCircle(0, -32, 7);
        g.fillStyle(mask, 1);
        g.fillCircle(3, -34, 6);
        g.fillStyle(0xffffff, 1);
        g.fillEllipse(0, 18, 52, 32);
        g.fillTriangle(-16, 34, 0, 50, 16, 34);
        break;
      }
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
        g.fillStyle(tint(0x4f8a2b), 1);
        g.fillRoundedRect(-6, -72, 12, 14, 5);
        g.fillStyle(c, 1);
        g.fillRoundedRect(-40, -62, 80, 116, 40);
        g.fillStyle(L ? c : dark, 1);
        g.fillEllipse(-18, 54, 22, 11);
        g.fillEllipse(18, 54, 22, 11);
        if (L) return true;
        g.fillStyle(0x6db33a, 1);
        g.fillEllipse(13, -73, 20, 9);
        g.fillStyle(dark, 0.3);
        g.fillEllipse(26, 4, 22, 92);
        for (const [x, y] of [
          [-28, -36],
          [24, -46],
          [-30, 26],
          [28, 30],
          [-8, 44],
          [12, -58],
          [-20, -54],
          [32, -14],
        ] as const) {
          g.fillStyle(dark, 0.55);
          g.fillEllipse(x, y, 7, 6);
          g.fillStyle(light, 0.8);
          g.fillCircle(x - 1, y - 1.5, 1.8);
        }
        g.fillStyle(0xffffff, 0.28);
        g.fillEllipse(-22, -30, 14, 40);
        g.fillStyle(0xffffff, 0.45);
        g.fillCircle(-24, -54, 3.5);
        return true;
      }
      case 'turtle': {
        g.fillStyle(c, 1);
        for (const [x, y, w, h] of [
          [-52, 30, 28, 22],
          [52, 30, 28, 22],
          [-26, 52, 26, 16],
          [26, 52, 26, 16],
        ] as const)
          g.fillEllipse(x, y, w, h);
        // shell
        g.fillStyle(tint(0xc0742a), 1);
        g.fillEllipse(0, 22, 128, 86);
        g.fillStyle(tint(0xf2a948), 1);
        g.fillEllipse(0, 18, 118, 74);
        if (!L) {
          for (const [x, y, r] of [
            [0, 36, 16],
            [-38, 24, 12],
            [38, 24, 12],
          ] as const) {
            g.fillStyle(0xd98b34, 1);
            hexagon(g, x, y, r);
            g.fillStyle(0xffc46b, 1);
            hexagon(g, x, y - 1.5, r * 0.6);
          }
          g.fillStyle(0xffffff, 0.25);
          g.fillEllipse(-36, 6, 30, 9);
        }
        // head
        g.fillStyle(c, 1);
        g.fillCircle(0, -22, 40);
        if (L) return true;
        g.fillStyle(light, 0.5);
        g.fillEllipse(0, -2, 44, 18);
        gloss(-16, -46, 26, 11);
        // flower
        g.fillStyle(0xff8fc2, 1);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          g.fillCircle(26 + Math.cos(a) * 8, -56 + Math.sin(a) * 8, 7);
        }
        g.fillStyle(COLORS.yellow, 1);
        g.fillCircle(26, -56, 5);
        return true;
      }
      case 'octopus': {
        // six curly tentacles
        for (const bx of [-40, -24, -8, 8, 24, 40]) {
          const s = bx < 0 ? -1 : 1;
          const outer = Math.abs(bx) > 30;
          const ex = bx * 1.45 + s * 6;
          const ey = outer ? 40 : 52;
          const cx = bx * 1.05;
          const cy = 52;
          const pts: Array<[number, number]> = [];
          for (let k = 0; k <= 12; k++) {
            const t = k / 12;
            const x = (1 - t) * (1 - t) * bx + 2 * (1 - t) * t * cx + t * t * ex;
            const y = (1 - t) * (1 - t) * 14 + 2 * (1 - t) * t * cy + t * t * ey;
            pts.push([x, y]);
            g.fillStyle(c, 1);
            g.fillCircle(x, y, 11 - 5 * t);
          }
          // curl
          for (let k = 1; k <= 4; k++) {
            const a = Math.PI / 2 - s * k * 0.55;
            g.fillCircle(ex + Math.cos(a) * 6, ey - 6 + Math.sin(a) * 6, 6 - k * 0.6);
          }
          if (!L) {
            g.fillStyle(light, 0.75);
            for (const k of [5, 9]) g.fillCircle(pts[k][0], pts[k][1] + 3, 2.6);
          }
        }
        g.fillStyle(c, 1);
        g.fillEllipse(0, -12, 108, 100);
        if (L) return true;
        g.fillStyle(light, 0.55);
        g.fillCircle(-34, -38, 6);
        g.fillCircle(36, -26, 5);
        g.fillCircle(-40, -16, 3.5);
        gloss(-18, -44, 30, 13);
        // bow + bubbles
        g.fillStyle(0xff7ab6, 1);
        g.fillTriangle(26, -56, 10, -68, 10, -44);
        g.fillTriangle(26, -56, 42, -68, 42, -44);
        g.fillStyle(0xff4f9a, 1);
        g.fillCircle(26, -56, 6);
        g.lineStyle(2.5, 0xcfefff, 0.7);
        g.strokeCircle(-60, -54, 6);
        g.strokeCircle(-68, -72, 4);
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
      if (['axolotl', 'unicorn', 'calico', 'octopus', 'turtle'].includes(sp)) {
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
    if ([...noses, 'wolf', 'kinglion'].includes(sp)) {
      const big = sp === 'koala';
      g.fillStyle(sp === 'calico' || sp === 'cat' || sp === 'hamster' ? 0xff7aa8 : INK, 1);
      g.fillEllipse(0, my - 9, big ? 20 : 12, big ? 15 : 8);
      g.fillStyle(0xffffff, 0.5);
      g.fillCircle(-2, my - 11, 2);
    }

    // mouth / beak
    if (sp === 'chick' || sp === 'penguin') {
      g.fillStyle(COLORS.orange, 1);
      g.fillTriangle(-9, my - 7, 9, my - 7, 0, my + (m === 'sad' ? 1 : 5));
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

    // mood extras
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
  pickle: -8,
  turtle: -22,
  octopus: -12,
};
const EYE_DX: Partial<Record<Species, number>> = {
  frog: 26,
  hamster: 20,
  poop: 20,
  pickle: 16,
  turtle: 15,
};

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

function hexagon(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number): void {
  const pts: Phaser.Types.Math.Vector2Like[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pts.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * 0.85 });
  }
  g.fillPoints(pts, true);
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
