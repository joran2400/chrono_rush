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
  return name === 'white' ? 0xe9ecff : COLORS[name];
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
    const dark = mix(c, 0x000000, 0.28);
    const light = mix(c, 0xffffff, 0.45);
    const sp: Species = this.def.species;
    g.clear();
    // ground shadow
    g.fillStyle(0x000000, 0.25);
    g.fillEllipse(0, 52, 80, 16);

    // behind-body parts
    g.fillStyle(c, 1);
    if (sp === 'bunny') {
      g.fillRoundedRect(-30, -98, 22, 62, 11);
      g.fillRoundedRect(8, -98, 22, 62, 11);
      if (!this.locked) {
        g.fillStyle(0xffc2dc, 1);
        g.fillRoundedRect(-25, -90, 12, 46, 6);
        g.fillRoundedRect(13, -90, 12, 46, 6);
      }
    } else if (sp === 'cat' || sp === 'fox') {
      g.fillTriangle(-46, -20, -36, -66, -10, -40);
      g.fillTriangle(46, -20, 36, -66, 10, -40);
      if (!this.locked) {
        g.fillStyle(sp === 'fox' ? 0xffffff : light, 1);
        g.fillTriangle(-38, -30, -34, -54, -20, -40);
        g.fillTriangle(38, -30, 34, -54, 20, -40);
      }
    } else if (sp === 'bear') {
      g.fillCircle(-34, -38, 16);
      g.fillCircle(34, -38, 16);
      if (!this.locked) {
        g.fillStyle(light, 1);
        g.fillCircle(-34, -38, 8);
        g.fillCircle(34, -38, 8);
      }
    } else if (sp === 'dragon') {
      g.fillStyle(this.locked ? c : COLORS.yellow, 1);
      g.fillTriangle(-30, -38, -22, -74, -10, -44);
      g.fillTriangle(30, -38, 22, -74, 10, -44);
      g.fillStyle(this.locked ? c : mix(c, 0xffffff, 0.2), 1);
      g.fillTriangle(-58, -10, -86, -40, -50, 14);
      g.fillTriangle(58, -10, 86, -40, 50, 14);
    } else if (sp === 'alien' || sp === 'blob' || sp === 'robot') {
      g.lineStyle(5, dark, 1);
      if (sp === 'alien') {
        g.lineBetween(-18, -44, -30, -76);
        g.lineBetween(18, -44, 30, -76);
        g.fillStyle(this.locked ? c : light, 1);
        g.fillCircle(-30, -78, 9);
        g.fillCircle(30, -78, 9);
      } else if (sp === 'robot') {
        g.lineBetween(0, -46, 0, -72);
        g.fillStyle(this.locked ? c : COLORS.red, 1);
        g.fillCircle(0, -76, 9);
      } else {
        g.lineBetween(0, -48, 6, -66);
        g.fillStyle(this.locked ? c : COLORS.green, 1);
        g.fillEllipse(14, -68, 22, 12);
      }
    } else if (sp === 'chick') {
      g.fillCircle(-8, -54, 9);
      g.fillCircle(4, -58, 10);
      g.fillCircle(14, -52, 8);
    }

    // body
    g.fillStyle(c, sp === 'ghost' && !this.locked ? 0.92 : 1);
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
    } else {
      g.fillRoundedRect(-50, -46, 100, 96, 42);
    }

    if (this.locked) {
      g.fillStyle(0xffffff, 0.06);
      g.fillEllipse(-14, -22, 46, 26);
      return;
    }
    // belly / details
    if (sp === 'bear' || sp === 'dragon' || sp === 'chick' || sp === 'fox') {
      g.fillStyle(sp === 'fox' ? 0xffffff : light, 0.9);
      g.fillEllipse(0, 28, 56, 34);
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
    // glossy highlight
    g.fillStyle(0xffffff, 0.22);
    g.fillEllipse(-18, -26, 36, 20);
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
    const faceY = sp === 'robot' ? -8 : sp === 'frog' ? -34 : -6;
    const eyeDx = sp === 'frog' ? 26 : 17;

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
      g.lineStyle(5, INK, 1);
      for (const s of [-1, 1]) {
        g.beginPath();
        if (m === 'happy') g.arc(s * eyeDx, faceY + 3, 8, Math.PI, 0);
        else g.arc(s * eyeDx, faceY - 2, 8, 0.15, Math.PI - 0.15);
        g.strokePath();
      }
    } else {
      const r = sp === 'frog' ? 12 : 10;
      for (const s of [-1, 1]) {
        g.fillStyle(0xffffff, 1);
        g.fillCircle(s * eyeDx, faceY, r + 3);
        g.fillStyle(INK, 1);
        const look = m === 'scared' ? -2 : 1;
        g.fillCircle(s * eyeDx + look, faceY + 1, m === 'scared' ? r - 4 : r - 1);
        g.fillStyle(0xffffff, 1);
        g.fillCircle(s * eyeDx - 3, faceY - 4, 3.5);
      }
      if (m === 'sad') {
        g.lineStyle(4, INK, 1);
        g.lineBetween(-eyeDx - 10, faceY - 13, -eyeDx + 6, faceY - 20);
        g.lineBetween(eyeDx + 10, faceY - 13, eyeDx - 6, faceY - 20);
      }
    }

    // cheeks
    if (sp !== 'robot') {
      g.fillStyle(0xff7aa8, 0.45);
      g.fillEllipse(-eyeDx - 12, faceY + 16, 18, 10);
      g.fillEllipse(eyeDx + 12, faceY + 16, 18, 10);
    }

    // mouth / beak
    const my = faceY + 20;
    if (sp === 'chick') {
      g.fillStyle(COLORS.orange, 1);
      g.fillTriangle(-9, my - 6, 9, my - 6, 0, my + (m === 'sad' ? 2 : 6));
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
      } else {
        g.beginPath();
        g.arc(0, my - 3, 7, 0.3, Math.PI - 0.3);
        g.strokePath();
      }
    }
    if (sp === 'cat' || sp === 'fox') {
      g.lineStyle(2, INK, 0.6);
      for (const s of [-1, 1]) {
        g.lineBetween(s * 30, my - 4, s * 54, my - 8);
        g.lineBetween(s * 30, my + 2, s * 54, my + 4);
      }
    }

    // mood extras
    if (m === 'scared') {
      e.fillStyle(0x8fd8ff, 1);
      e.fillCircle(40, -40, 7);
      e.fillTriangle(34, -42, 46, -42, 40, -56);
    }
  }
}
