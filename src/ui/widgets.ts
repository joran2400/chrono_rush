import Phaser from 'phaser';
import { fx } from '../services/fx';
import { mix } from '../minigames/sdk/palette';
import { COLORS, css, FONT } from './theme';

export interface ButtonOptions {
  fill?: number;
  stroke?: number;
  textColor?: number;
  fontSize?: number;
  radius?: number;
}

/** Relative luminance (0..1) of a 0xRRGGBB color. */
export function luminance(c: number): number {
  return (0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255)) / 255;
}

/**
 * Modern "candy" button: filled accent color with a darker bottom lip, soft
 * shadow and glossy highlight. `stroke` (historical name) is the accent color.
 */
export class Button extends Phaser.GameObjects.Container {
  private readonly bg: Phaser.GameObjects.Graphics;
  readonly label: Phaser.GameObjects.Text;
  private enabledFlag = true;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    readonly bw: number,
    readonly bh: number,
    text: string,
    private readonly onClick: () => void,
    private readonly opts: ButtonOptions = {},
  ) {
    super(scene, x, y);
    this.bg = scene.add.graphics();
    const accent = opts.fill ?? opts.stroke ?? COLORS.panelLight;
    const dark = luminance(accent) > 0.62;
    this.label = scene.add
      .text(0, -3, text, {
        fontFamily: FONT,
        fontSize: `${opts.fontSize ?? 40}px`,
        fontStyle: 'bold',
        color: css(opts.textColor ?? (dark ? 0x1a1c35 : COLORS.white)),
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(2);
    if (!dark) this.label.setShadow(0, 2, 'rgba(0,0,0,0.35)', 0, false, true);
    this.add([this.bg, this.label]);
    this.draw();
    this.setSize(bw, bh);
    this.setInteractive({ useHandCursor: true });
    this.on('pointerdown', () => {
      if (!this.enabledFlag) return;
      scene.tweens.add({ targets: this, scale: 0.94, duration: 60, yoyo: true });
      fx.sfx('tap');
      this.onClick();
    });
    scene.add.existing(this);
  }

  private draw(): void {
    const w = this.bw;
    const h = this.bh;
    const r = this.opts.radius ?? Math.min(26, h / 2);
    const lip = Math.max(5, Math.round(h * 0.08));
    const base = this.enabledFlag
      ? (this.opts.fill ?? this.opts.stroke ?? COLORS.panelLight)
      : COLORS.panel;
    const g = this.bg;
    g.clear();
    // soft shadow
    g.fillStyle(0x000000, 0.28);
    g.fillRoundedRect(-w / 2, -h / 2 + lip + 4, w, h, r);
    // darker lip
    g.fillStyle(mix(base, 0x000000, 0.32), 1);
    g.fillRoundedRect(-w / 2, -h / 2 + lip, w, h - lip, r);
    // face
    g.fillStyle(base, 1);
    g.fillRoundedRect(-w / 2, -h / 2, w, h - lip, r);
    // glossy highlight
    g.fillStyle(0xffffff, this.enabledFlag ? 0.16 : 0.05);
    const inset = Math.min(10, h * 0.12);
    g.fillRoundedRect(
      -w / 2 + inset,
      -h / 2 + inset * 0.6,
      w - inset * 2,
      (h - lip) * 0.42,
      Math.max(2, Math.min(r - inset, ((h - lip) * 0.42) / 2)),
    );
  }

  setLabel(text: string): this {
    if (this.label.text !== text) this.label.setText(text);
    return this;
  }

  setEnabled(on: boolean): this {
    if (on !== this.enabledFlag) {
      this.enabledFlag = on;
      this.label.setAlpha(on ? 1 : 0.45);
      this.draw();
    }
    return this;
  }

  get enabled(): boolean {
    return this.enabledFlag;
  }
}

export function label(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  size = 36,
  color: number = COLORS.white,
  bold = true,
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text, {
      fontFamily: FONT,
      fontSize: `${size}px`,
      fontStyle: bold ? 'bold' : 'normal',
      color: css(color),
      align: 'center',
    })
    .setOrigin(0.5)
    .setResolution(2);
}

/** Modern backdrop: deep vertical gradient with soft colored light blobs. */
export function backdrop(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  vw: number,
  vh: number,
) {
  const g = scene.add.graphics();
  const top = 0x1d1850;
  const bottom = COLORS.bg;
  const bands = 24;
  for (let i = 0; i < bands; i++) {
    g.fillStyle(mix(top, bottom, i / (bands - 1)), 1);
    g.fillRect(0, (vh * i) / bands, vw, vh / bands + 1);
  }
  // Soft light blobs (stacked translucent circles fake a blur).
  const blob = (x: number, y: number, r: number, color: number) => {
    for (let k = 6; k >= 1; k--) {
      g.fillStyle(color, 0.035);
      g.fillCircle(x, y, (r * k) / 6);
    }
  };
  blob(vw * 0.1, vh * 0.12, 360, COLORS.purple);
  blob(vw * 0.95, vh * 0.45, 320, COLORS.magenta);
  blob(vw * 0.2, vh * 0.9, 340, COLORS.cyan);
  parent.add(g);
  return g;
}

/** Slowly floating soft bubbles and rounded tiles (pure decoration). */
export function ambientShapes(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  vw: number,
  vh: number,
) {
  const colors = [COLORS.cyan, COLORS.magenta, COLORS.purple, COLORS.yellow, COLORS.green];
  for (let i = 0; i < 12; i++) {
    const g = scene.add.graphics();
    const r = Phaser.Math.Between(14, 40);
    const color = Phaser.Math.RND.pick(colors);
    g.fillStyle(color, 0.14);
    if (i % 2 === 0) g.fillCircle(0, 0, r);
    else g.fillRoundedRect(-r, -r, r * 2, r * 2, r * 0.45);
    g.fillStyle(0xffffff, 0.08);
    g.fillCircle(-r * 0.3, -r * 0.35, r * 0.35);
    g.setPosition(Phaser.Math.Between(0, vw), Phaser.Math.Between(0, vh));
    parent.add(g);
    scene.tweens.add({
      targets: g,
      y: g.y - Phaser.Math.Between(80, 220),
      x: g.x + Phaser.Math.Between(-60, 60),
      angle: Phaser.Math.Between(-90, 90),
      duration: Phaser.Math.Between(6000, 12000),
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}

/** One-shot confetti burst (new record). */
export function confetti(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  vw: number,
  vh: number,
) {
  const colors = [COLORS.cyan, COLORS.magenta, COLORS.yellow, COLORS.green, COLORS.orange];
  for (let i = 0; i < 70; i++) {
    const c = scene.add.rectangle(
      Phaser.Math.Between(0, vw),
      -20,
      14,
      24,
      Phaser.Math.RND.pick(colors),
    );
    parent.add(c);
    scene.tweens.add({
      targets: c,
      y: vh + 40,
      x: c.x + Phaser.Math.Between(-120, 120),
      angle: Phaser.Math.Between(-720, 720),
      duration: Phaser.Math.Between(1400, 2600),
      delay: Phaser.Math.Between(0, 500),
      ease: 'Quad.easeIn',
      onComplete: () => c.destroy(),
    });
  }
}
