import Phaser from 'phaser';
import { COLORS, css, FONT } from './theme';

export interface ButtonOptions {
  fill?: number;
  stroke?: number;
  textColor?: number;
  fontSize?: number;
  radius?: number;
}

/** Neon rounded button. Returns a container with `setLabel` / `setEnabled`. */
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
    this.label = scene.add
      .text(0, 0, text, {
        fontFamily: FONT,
        fontSize: `${opts.fontSize ?? 40}px`,
        fontStyle: 'bold',
        color: css(opts.textColor ?? COLORS.white),
        align: 'center',
      })
      .setOrigin(0.5)
      .setResolution(2);
    this.add([this.bg, this.label]);
    this.draw();
    this.setSize(bw, bh);
    this.setInteractive({ useHandCursor: true });
    this.on('pointerdown', () => {
      if (!this.enabledFlag) return;
      scene.tweens.add({ targets: this, scale: 0.94, duration: 60, yoyo: true });
      this.onClick();
    });
    scene.add.existing(this);
  }

  private draw(): void {
    const w = this.bw;
    const h = this.bh;
    const r = this.opts.radius ?? Math.min(28, h / 2);
    this.bg.clear();
    this.bg.fillStyle(this.opts.fill ?? COLORS.panel, this.enabledFlag ? 1 : 0.5);
    this.bg.fillRoundedRect(-w / 2, -h / 2, w, h, r);
    this.bg.lineStyle(4, this.enabledFlag ? (this.opts.stroke ?? COLORS.cyan) : COLORS.dim, 1);
    this.bg.strokeRoundedRect(-w / 2, -h / 2, w, h, r);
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

/** Dark neon backdrop with a subtle grid, drawn in virtual units. */
export function backdrop(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  vw: number,
  vh: number,
) {
  const g = scene.add.graphics();
  g.fillStyle(COLORS.bg, 1);
  g.fillRect(0, 0, vw, vh);
  g.lineStyle(2, 0x1a1a3a, 1);
  for (let x = 0; x <= vw; x += 60) g.lineBetween(x, 0, x, vh);
  for (let y = 0; y <= vh; y += 60) g.lineBetween(0, y, vw, y);
  parent.add(g);
  return g;
}
