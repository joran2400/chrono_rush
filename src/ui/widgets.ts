import Phaser from 'phaser';
import { fx } from '../services/fx';
import { mix } from '../minigames/sdk/palette';
import { COLORS, css, FONT, textResolution } from './theme';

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
      .setResolution(textResolution());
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
    .setResolution(textResolution());
}

/** Smooth gradient textures generated once with the 2D canvas API (no image asset). */
function ensureTextures(scene: Phaser.Scene): void {
  const tx = scene.textures;
  if (!tx.exists('cr-glow')) {
    const c = tx.createCanvas('cr-glow', 256, 256);
    if (c) {
      const ctx = c.getContext();
      const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.12)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      c.refresh();
    }
  }
  for (const [key, round] of [
    ['cr-bubble', true],
    ['cr-tile', false],
  ] as const) {
    if (tx.exists(key)) continue;
    const c = tx.createCanvas(key, 128, 128);
    if (!c) continue;
    const ctx = c.getContext();
    ctx.fillStyle = 'rgba(255,255,255,0.64)';
    ctx.beginPath();
    if (round) ctx.arc(64, 64, 62, 0, Math.PI * 2);
    else ctx.roundRect(2, 2, 124, 124, 28);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,1)';
    ctx.beginPath();
    ctx.arc(64 - 19, 64 - 22, 22, 0, Math.PI * 2);
    ctx.fill();
    c.refresh();
  }
  if (!tx.exists('cr-sky')) {
    const c = tx.createCanvas('cr-sky', 8, 512);
    if (c) {
      const ctx = c.getContext();
      const g = ctx.createLinearGradient(0, 0, 0, 512);
      g.addColorStop(0, css(0x2a1f6b));
      g.addColorStop(0.45, css(0x171a45));
      g.addColorStop(1, css(COLORS.bg));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 8, 512);
      c.refresh();
    }
  }
}

/** Soft colored light (smooth radial gradient), for halos and backgrounds. */
export function glow(
  scene: Phaser.Scene,
  x: number,
  y: number,
  radius: number,
  color: number,
  alpha = 0.5,
): Phaser.GameObjects.Image {
  ensureTextures(scene);
  return scene.add
    .image(x, y, 'cr-glow')
    .setTint(color)
    .setAlpha(alpha)
    .setDisplaySize(radius * 2, radius * 2)
    .setBlendMode(Phaser.BlendModes.ADD);
}

/** Modern backdrop: smooth deep gradient with soft colored light blobs. */
export function backdrop(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  vw: number,
  vh: number,
) {
  ensureTextures(scene);
  const sky = scene.add.image(0, 0, 'cr-sky').setOrigin(0).setDisplaySize(vw, vh);
  parent.add(sky);
  parent.add(glow(scene, vw * 0.1, vh * 0.1, 420, COLORS.purple, 0.35));
  parent.add(glow(scene, vw * 0.98, vh * 0.42, 380, COLORS.magenta, 0.22));
  parent.add(glow(scene, vw * 0.15, vh * 0.92, 420, COLORS.cyan, 0.2));
  return sky;
}

/** Slowly floating soft bubbles and rounded tiles (pure decoration). */
export function ambientShapes(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  vw: number,
  vh: number,
) {
  ensureTextures(scene);
  const colors = [COLORS.cyan, COLORS.magenta, COLORS.purple, COLORS.yellow, COLORS.green];
  for (let i = 0; i < 12; i++) {
    // Plain tinted images (textures drawn once): no per-frame vector work.
    const r = Phaser.Math.Between(14, 40);
    const g = scene.add
      .image(
        Phaser.Math.Between(0, vw),
        Phaser.Math.Between(0, vh),
        i % 2 === 0 ? 'cr-bubble' : 'cr-tile',
      )
      .setTint(Phaser.Math.RND.pick(colors))
      .setAlpha(0.22)
      .setDisplaySize(r * 2, r * 2);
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

export interface PillButtonOptions {
  /** Face color when enabled. */
  color?: number;
  fontSize?: number;
  /** Draws the icon centered on (0, 0), `size` wide, in `color`. */
  icon?: (g: Phaser.GameObjects.Graphics, size: number, color: number) => void;
}

/**
 * Rounded "pill" action button: icon disc, label and a value chip (e.g. a
 * cost), with a real pressed state (the face sinks onto its lip) and a muted
 * disabled look.
 */
export class PillButton extends Phaser.GameObjects.Container {
  private readonly bg: Phaser.GameObjects.Graphics;
  private readonly iconG: Phaser.GameObjects.Graphics;
  private readonly chipG: Phaser.GameObjects.Graphics;
  private readonly content: Phaser.GameObjects.Container;
  readonly label: Phaser.GameObjects.Text;
  readonly chip: Phaser.GameObjects.Text;
  private enabledFlag = true;
  private pressed = false;
  private chipColor: number = 0x1a1c35;
  private readonly color: number;
  private readonly lip: number;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    readonly bw: number,
    readonly bh: number,
    text: string,
    private readonly onClick: () => void,
    private readonly opts: PillButtonOptions = {},
  ) {
    super(scene, x, y);
    this.color = opts.color ?? COLORS.orange;
    this.lip = Math.max(5, Math.round(bh * 0.09));
    this.bg = scene.add.graphics();
    this.iconG = scene.add.graphics();
    this.chipG = scene.add.graphics();
    const size = opts.fontSize ?? Math.round(bh * 0.4);
    this.label = scene.add
      .text(0, 0, text, { fontFamily: FONT, fontSize: `${size}px`, fontStyle: 'bold' })
      .setOrigin(0, 0.5)
      .setResolution(textResolution());
    this.chip = scene.add
      .text(0, 0, '', {
        fontFamily: FONT,
        fontSize: `${Math.round(size * 0.82)}px`,
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setResolution(textResolution());
    this.content = scene.add.container(0, 0, [this.iconG, this.label, this.chipG, this.chip]);
    this.add([this.bg, this.content]);
    this.setSize(bw, bh);
    this.setInteractive({ useHandCursor: true });
    this.on('pointerdown', () => {
      if (!this.enabledFlag) return;
      this.setPressed(true);
      fx.sfx('tap');
      this.onClick();
    });
    this.on('pointerup', () => this.setPressed(false));
    this.on('pointerout', () => this.setPressed(false));
    this.redraw();
    scene.add.existing(this);
  }

  private get dark(): boolean {
    return luminance(this.enabledFlag ? this.color : COLORS.panelLight) > 0.62;
  }

  private setPressed(on: boolean): void {
    if (on === this.pressed) return;
    this.pressed = on;
    this.redraw();
    if (on) this.scene.tweens.add({ targets: this, scale: 0.96, duration: 70, yoyo: true });
  }

  private redraw(): void {
    const w = this.bw;
    const h = this.bh;
    const r = h / 2;
    const lip = this.lip;
    const on = this.enabledFlag;
    const base = on ? this.color : COLORS.panelLight;
    const sink = this.pressed ? lip - 2 : 0;
    const g = this.bg;
    g.clear();
    g.fillStyle(0x000000, on ? 0.3 : 0.18);
    g.fillRoundedRect(-w / 2, -h / 2 + lip + 4, w, h - lip, r - lip / 2);
    g.fillStyle(mix(base, 0x000000, 0.35), 1);
    g.fillRoundedRect(-w / 2, -h / 2 + lip, w, h - lip, r - lip / 2);
    const fy = -h / 2 + sink;
    const fh = h - lip;
    g.fillStyle(base, 1);
    g.fillRoundedRect(-w / 2, fy, w, fh, fh / 2);
    // soft top-light band
    g.fillStyle(0xffffff, on ? 0.18 : 0.05);
    g.fillRoundedRect(-w / 2 + 14, fy + 6, w - 28, fh * 0.4, fh * 0.2);
    if (on) {
      g.lineStyle(2, 0xffffff, 0.25);
      g.strokeRoundedRect(-w / 2 + 1, fy + 1, w - 2, fh - 2, fh / 2 - 1);
    }
    this.content.setY(fy + fh / 2);
    this.layoutContent();
  }

  /** Centers [icon] [label] [chip] in the pill. */
  private layoutContent(): void {
    const on = this.enabledFlag;
    const fh = this.bh - this.lip;
    const ink = this.dark ? 0x1a1c35 : COLORS.white;
    this.label.setColor(css(on ? ink : COLORS.dim));
    const disc = this.opts.icon ? Math.round(fh * 0.7) : 0;
    const gap = 14;
    const hasChip = this.chip.text.length > 0;
    const chipW = hasChip ? this.chip.width + 26 : 0;
    const chipH = Math.round(fh * 0.62);
    const total = (disc ? disc + gap : 0) + this.label.width + (hasChip ? gap + 4 + chipW : 0);
    let x = -total / 2;
    const ig = this.iconG;
    ig.clear();
    if (disc && this.opts.icon) {
      ig.fillStyle(on ? 0x1a1c35 : 0x000000, on ? 0.85 : 0.25);
      ig.fillCircle(0, 0, disc / 2);
      this.opts.icon(ig, disc * 0.5, on ? this.color : COLORS.dim);
      ig.setPosition(x + disc / 2, 0);
      x += disc + gap;
    }
    this.label.setPosition(x, -2);
    x += this.label.width + gap + 4;
    const cg = this.chipG;
    cg.clear();
    if (hasChip) {
      cg.fillStyle(on ? this.chipColor : 0x000000, on ? 0.9 : 0.25);
      cg.fillRoundedRect(x, -chipH / 2, chipW, chipH, chipH / 2);
      this.chip.setPosition(x + chipW / 2, -1);
      this.chip.setColor(css(on ? COLORS.white : COLORS.dim));
    }
    this.content.setAlpha(on ? 1 : 0.8);
  }

  setLabel(text: string): this {
    if (this.label.text !== text) {
      this.label.setText(text);
      this.layoutContent();
    }
    return this;
  }

  /** Text of the value chip ('' hides it) and its background color. */
  setChip(text: string, color = 0x1a1c35): this {
    if (this.chip.text !== text || this.chipColor !== color) {
      this.chip.setText(text);
      this.chipColor = color;
      this.layoutContent();
    }
    return this;
  }

  setEnabled(on: boolean): this {
    if (on !== this.enabledFlag) {
      this.enabledFlag = on;
      if (!on) this.pressed = false;
      this.redraw();
    }
    return this;
  }

  get enabled(): boolean {
    return this.enabledFlag;
  }
}

/** "Skip" icon (two chevrons and a bar), centered on (0, 0). */
export function drawSkipIcon(g: Phaser.GameObjects.Graphics, size: number, color: number): void {
  const h = size * 0.62;
  const w = size * 0.34;
  const x0 = -size * 0.44;
  g.fillStyle(color, 1);
  g.fillTriangle(x0, -h / 2, x0, h / 2, x0 + w, 0);
  g.fillTriangle(x0 + w * 0.95, -h / 2, x0 + w * 0.95, h / 2, x0 + w * 1.95, 0);
  g.fillRoundedRect(x0 + w * 2, -h / 2, size * 0.13, h, size * 0.05);
}
