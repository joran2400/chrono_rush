import Phaser from 'phaser';
import type { CharacterDef, PaletteName, Rarity, Species } from '../core/characters';
import { mix } from '../minigames/sdk/palette';
import { COLORS } from './theme';

export type Mood = 'idle' | 'happy' | 'sad' | 'scared';

export const RARITY_COLORS: Record<Rarity, number> = {
  common: 0x9aa6c8,
  rare: COLORS.blue,
  epic: COLORS.purple,
  legendary: COLORS.yellow,
};

export function paletteColor(name: PaletteName): number {
  if (name === 'white') return 0xf3f1ff;
  if (name === 'gray') return 0xb9bfd8;
  if (name === 'pink') return 0xffa8cc;
  return COLORS[name];
}

const INK = 0x1b1d33;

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
    opts: { locked?: boolean; animate?: boolean } = {},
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
    if (opts.animate !== false && !this.locked) this.animate();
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

    // --- behind-body parts ---
    g.fillStyle(c, 1);
    switch (sp) {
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
    const faceY = sp === 'robot' ? -8 : sp === 'frog' ? -34 : sp === 'penguin' ? -10 : -4;
    const eyeDx = sp === 'frog' ? 26 : sp === 'hamster' ? 20 : 18;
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
          g.fillCircle(s * eyeDx - 3, faceY - 4, 4.5);
          g.fillCircle(s * eyeDx + 4, faceY + 5, 2.2);
          g.fillStyle(0x6f7bff, 0.35);
          g.fillEllipse(s * eyeDx + look, faceY + 7, r * 1.3, r * 0.6);
        } else {
          g.fillStyle(0xffffff, 1);
          g.fillCircle(s * eyeDx - 2, faceY - 2, 2.5);
        }
      }
      if (sp === 'axolotl' || sp === 'unicorn' || sp === 'calico') {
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
    if (['puppy', 'koala', 'panda', 'bear', 'lion', 'calico', 'cat', 'hamster'].includes(sp)) {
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

function sparkle(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number): void {
  g.fillTriangle(x - r, y, x + r, y, x, y - r * 2.2);
  g.fillTriangle(x - r, y, x + r, y, x, y + r * 2.2);
  g.fillTriangle(x, y - r, x, y + r, x - r * 2.2, y);
  g.fillTriangle(x, y - r, x, y + r, x + r * 2.2, y);
}
