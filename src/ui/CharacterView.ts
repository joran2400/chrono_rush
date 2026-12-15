import Phaser from 'phaser';
import type { CharacterDef, PaletteName, Rarity, Species } from '../core/characters';
import { hsl, mix } from '../minigames/sdk/palette';
import { bakeResolution, bakeTexture, type BakeBounds } from './bake';
import { COLORS, textResolution } from './theme';

/** Local-unit box (body radius 50) holding every body / face drawing. */
const HERO_BOUNDS: BakeBounds = { x: -140, y: -160, w: 280, h: 300 };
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
  /** Texels per local unit of the baked body / face textures. */
  private readonly bakeRes: number;
  private faceImg: Phaser.GameObjects.Image | null = null;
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
    if (def.species === 'bottle' && !this.locked) {
      // the pink label of the water bottle
      const label = scene.add
        .text(0, 31, 'Plouf', {
          fontFamily: 'Arial Black, Arial, sans-serif',
          fontSize: '17px',
          fontStyle: 'bold',
          color: '#ffffff',
        })
        .setOrigin(0.5)
        .setResolution(textResolution());
      this.add(label);
    }
    this.setScale(size / 50);
    this.bakeRes = bakeResolution(size / 50);
    this.drawBody();
    this.bakeBody();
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
        // grizzled gray-brown tail, darker than the face so they never blend
        const tail = tint(0x7d6a58);
        if (!L) {
          g.fillStyle(0x2e2219, 1);
          for (const [x, y, r] of tailPts) g.fillCircle(x, y, r + 2.5);
        }
        tailPts.forEach(([x, y, r], k) => {
          g.fillStyle(
            k >= 11 ? tint(0x241a14) : k >= 9 ? tint(mix(0x7d6a58, 0x241a14, 0.6)) : tail,
            1,
          );
          g.fillCircle(x, y, r);
        });
        if (!L) {
          // pale underside + fur strokes
          g.fillStyle(0xe8d8c0, 1);
          for (const [x, y, r] of tailPts.slice(2, 9))
            g.fillCircle(x + r * 0.2, y + r * 0.5, r * 0.45);
          g.lineStyle(2, 0x4e3e30, 0.8);
          for (const [x, y, r] of tailPts.slice(2, 10)) {
            g.lineBetween(x - r * 0.4, y - r * 0.5, x + r * 0.1, y - r * 0.1);
          }
        }
        // soft cheek ruffs (rounded fur tufts instead of sharp spikes)
        g.fillStyle(c, 1);
        for (const s of [-1, 1]) {
          g.fillCircle(s * 50, 6, 13);
          g.fillCircle(s * 56, 16, 10);
          g.fillCircle(s * 50, 24, 10);
        }
        // big ears with rounded tips
        const ear = tint(mix(c, 0x5a4330, 0.35));
        for (const s of [-1, 1]) {
          g.fillStyle(ear, 1);
          g.fillPoints(
            [
              { x: s * 50, y: -16 },
              { x: s * 46, y: -76 },
              { x: s * 38, y: -86 },
              { x: s * 30, y: -80 },
              { x: s * 4, y: -40 },
            ],
            true,
          );
          g.fillCircle(s * 40, -80, 8);
          if (L) continue;
          g.fillStyle(0x3a2a20, 1);
          g.fillCircle(s * 40, -82, 6);
          g.fillStyle(0xf6e4cc, 1);
          g.fillTriangle(s * 40, -26, s * 38, -70, s * 16, -42);
          g.fillStyle(0xffc2b0, 0.7);
          g.fillTriangle(s * 37, -34, s * 36, -62, s * 22, -44);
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
      case 'duck':
        // little head tuft + wings
        g.fillCircle(-2, -52, 8);
        g.fillCircle(6, -58, 7);
        g.fillCircle(12, -54, 5);
        g.fillStyle(tint(mix(c, 0xb8c4dc, 0.35)), 1);
        g.fillEllipse(-52, 12, 24, 42);
        g.fillEllipse(52, 12, 24, 42);
        g.fillStyle(c, 1);
        break;
      case 'hamster': {
        // gray exercise wheel behind the hamster
        const steel = tint(0x8d93a3);
        g.lineStyle(7, tint(0x6b7180), 1);
        g.lineBetween(-30, 30, -48, 64);
        g.lineBetween(30, 30, 48, 64);
        g.fillStyle(tint(0x6b7180), 1);
        g.fillRoundedRect(-58, 60, 116, 8, 4);
        g.lineStyle(4, steel, 1);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          g.lineBetween(0, -6, Math.cos(a) * 66, -6 + Math.sin(a) * 66);
        }
        g.lineStyle(10, steel, 1);
        g.strokeCircle(0, -6, 68);
        if (!L) {
          g.lineStyle(3, 0xc4c9d4, 1);
          g.strokeCircle(0, -6, 72);
          g.lineStyle(2, 0x5b6170, 1);
          for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2;
            g.lineBetween(
              Math.cos(a) * 63,
              -6 + Math.sin(a) * 63,
              Math.cos(a) * 73,
              -6 + Math.sin(a) * 73,
            );
          }
        }
        g.fillStyle(tint(0x6b7180), 1);
        g.fillCircle(0, -6, 9);
        g.fillStyle(c, 1);
        g.fillCircle(-32, -38, 12);
        g.fillCircle(32, -38, 12);
        if (!L) {
          g.fillStyle(0xffb3cf, 1);
          g.fillCircle(-32, -38, 6);
          g.fillCircle(32, -38, 6);
        }
        g.fillStyle(c, 1);
        break;
      }
      case 'squirrel': {
        // dark bushy tail rising behind, its tip curling up between the ears
        const tl = tint(0x4a2614);
        const pts: Array<[number, number, number]> = [];
        for (let k = 0; k <= 16; k++) {
          const t = k / 16;
          pts.push([
            22 - t * 30 + Math.sin(t * Math.PI) * 18,
            30 - t * 96,
            13 + Math.sin(t * Math.PI * 0.9) * 7,
          ]);
        }
        pts.push([-14, -70, 13], [-22, -64, 9]);
        g.fillStyle(tl, 1);
        for (const [x, y, r] of pts) g.fillCircle(x, y, r);
        if (!L) {
          g.fillStyle(0x6e3a1e, 1);
          for (const [x, y, r] of pts.slice(6)) g.fillCircle(x - r * 0.3, y - r * 0.2, r * 0.45);
        }
        // pointed tufted ears
        for (const s of [-1, 1]) {
          g.fillStyle(c, 1);
          g.fillTriangle(s * 44, -22, s * 36, -66, s * 12, -40);
          g.fillStyle(tint(0x4a2614), 1);
          g.fillTriangle(s * 37, -58, s * 34, -74, s * 31, -60);
          if (!L) {
            g.fillStyle(0xffb3a0, 1);
            g.fillTriangle(s * 36, -32, s * 34, -56, s * 20, -40);
          }
        }
        g.fillStyle(c, 1);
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
      case 'panda':
        g.fillStyle(tint(0x2b2d42), 1);
        g.fillCircle(-34, -38, 16);
        g.fillCircle(34, -38, 16);
        break;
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
        if (!L) {
          // pink inner ears
          g.fillStyle(0xffa8cc, 1);
          g.fillTriangle(-35, -32, -31, -54, -20, -40);
          g.fillTriangle(35, -32, 31, -54, 20, -40);
        }
        g.fillStyle(tint(0xffd35a), 1);
        g.fillTriangle(-8, -44, 8, -44, 0, -96);
        if (!L) {
          g.lineStyle(3, 0xffb020, 1);
          g.lineBetween(-5, -56, 5, -60);
          g.lineBetween(-4, -68, 4, -72);
          g.lineBetween(-2, -80, 3, -83);
          // magic puffing out of the horn tip: pastel star-smoke + sparkles
          for (const [x, y, r, col, a] of [
            [2, -102, 9, 0xffd6f0, 0.75],
            [12, -110, 8, 0xe2c8ff, 0.65],
            [-8, -112, 7, 0xc8f0ff, 0.6],
            [6, -122, 6, 0xffd6f0, 0.5],
            [18, -124, 5, 0xe2c8ff, 0.4],
            [-4, -128, 4, 0xc8f0ff, 0.35],
          ] as const) {
            g.fillStyle(col, a);
            g.fillCircle(x, y, r);
          }
          g.fillStyle(0xffffff, 1);
          sparkle(g, 0, -100, 4);
          g.fillStyle(0xfff3a8, 1);
          sparkle(g, 20, -114, 3);
          g.fillStyle(0xffb8e8, 1);
          sparkle(g, -14, -122, 2.6);
          g.fillStyle(0xd8b8ff, 1);
          sparkle(g, 14, -134, 2.2);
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
      case 'dragon': {
        const spike = tint(0xe0302a);
        // big bat wings with membranes
        for (const s of [-1, 1]) {
          g.fillStyle(dark, 1);
          g.fillPoints(
            [
              { x: s * 40, y: -18 },
              { x: s * 72, y: -62 },
              { x: s * 104, y: -44 },
              { x: s * 96, y: -20 },
              { x: s * 86, y: -4 },
              { x: s * 74, y: 4 },
              { x: s * 48, y: 18 },
            ],
            true,
          );
          if (!L) {
            g.fillStyle(0x9ad66a, 0.55);
            g.fillTriangle(s * 52, -14, s * 72, -56, s * 96, -22);
            g.fillTriangle(s * 52, -6, s * 96, -22, s * 74, 0);
            g.lineStyle(3, mix(c, 0x000000, 0.45), 1);
            g.lineBetween(s * 44, -16, s * 72, -60);
            g.lineBetween(s * 72, -60, s * 96, -20);
            g.lineBetween(s * 72, -60, s * 76, 2);
          }
        }
        // long tail sweeping right, red spikes on its ridge, arrow-head tip
        const tail: Array<[number, number, number]> = [];
        for (let k = 0; k <= 14; k++) {
          const t = k / 14;
          tail.push([30 + t * 70, 46 - t * t * 40, 15 - t * 9]);
        }
        tail.forEach(([x, y, r], k) => {
          if (k % 2 === 0 && k > 0 && k < 14) {
            g.fillStyle(spike, 1);
            g.fillTriangle(x - 6, y - r + 3, x + 6, y - r + 3, x - 2, y - r - 11);
          }
        });
        g.fillStyle(dark, 1);
        for (const [x, y, r] of tail) g.fillCircle(x, y, r);
        const [tx, ty] = tail[14];
        g.fillStyle(spike, 1);
        g.fillTriangle(tx - 6, ty + 8, tx + 6, ty - 10, tx + 20, ty - 6);
        g.fillTriangle(tx + 6, ty - 10, tx + 20, ty - 6, tx + 12, ty - 22);
        g.fillTriangle(tx - 4, ty - 2, tx + 12, ty - 22, tx + 8, ty - 2);
        // curved ivory horns
        g.fillStyle(tint(0xf1e4c3), 1);
        for (const s of [-1, 1]) {
          g.fillTriangle(s * 18, -46, s * 34, -40, s * 40, -82);
          g.fillTriangle(s * 34, -40, s * 40, -82, s * 44, -58);
        }
        g.fillStyle(c, 1);
        break;
      }
      case 'robot':
        // neck + little arms (the head with the binocular eyes is drawn on top)
        g.fillStyle(tint(0x6c7282), 1);
        g.fillRoundedRect(-6, -40, 12, 20, 4);
        for (const s of [-1, 1]) {
          beam(g, s * 40, 4, s * 58, 20, 9);
          g.fillStyle(tint(0x545a69), 1);
          g.fillCircle(s * 60, 22, 7);
          g.fillStyle(tint(0x6c7282), 1);
        }
        break;
      case 'chick':
        if (!L) {
          // three little hairs
          g.lineStyle(3.2, mix(c, 0x7a4a00, 0.55), 1);
          for (const [x0, x1, cx] of [
            [-4, -12, -12],
            [0, 2, 8],
            [4, 14, 14],
          ] as const) {
            g.beginPath();
            g.moveTo(x0, -46);
            g.lineTo(cx * 0.6, -58);
            g.lineTo(x1, -66);
            g.strokePath();
          }
        }
        break;
      default:
        break;
    }

    // --- body ---
    g.fillStyle(c, sp === 'ghost' && !L ? 0.92 : 1);
    if (sp === 'robot') {
      // tracks, boxy body, binocular head
      g.fillStyle(tint(0x3d424f), 1);
      g.fillRoundedRect(-54, 28, 34, 24, 10);
      g.fillRoundedRect(20, 28, 34, 24, 10);
      g.fillStyle(c, 1);
      g.fillRoundedRect(-42, -22, 84, 62, 12);
      g.fillStyle(L ? c : dark, 1);
      g.fillRoundedRect(-40, -62, 36, 32, 12);
      g.fillRoundedRect(4, -62, 36, 32, 12);
      g.fillStyle(c, 1);
      g.fillRoundedRect(-38, -64, 34, 30, 11);
      g.fillRoundedRect(4, -64, 34, 30, 11);
      g.fillRect(-6, -54, 12, 8);
    } else if (sp === 'dragon') {
      g.fillRoundedRect(-54, -52, 108, 102, 44);
    } else if (sp === 'ghost') {
      g.fillCircle(0, -6, 48);
      g.fillRect(-48, -6, 96, 36);
      const bumps = 4;
      const w = 96 / bumps;
      for (let i = 0; i < bumps; i++) g.fillCircle(-48 + w / 2 + i * w, 30, w / 2);
    } else if (sp === 'frog') {
      g.fillEllipse(0, 6, 108, 88);
      g.fillCircle(-26, -36, 18);
      g.fillCircle(26, -36, 18);
    } else if (sp === 'penguin') {
      g.fillEllipse(0, 0, 100, 104);
    } else if (sp === 'hamster' || sp === 'squirrel') {
      g.fillEllipse(0, 2, 112, 96);
    } else if (sp === 'duck') {
      g.fillEllipse(0, 2, 104, 100);
    } else if (sp === 'owl') {
      g.fillEllipse(0, 2, 102, 108);
    } else if (sp === 'hedgehog') {
      g.fillEllipse(0, 4, 104, 94);
    } else {
      g.fillRoundedRect(-50, -46, 100, 96, 42);
    }
    // little feet
    if (sp !== 'ghost' && sp !== 'robot') {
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
      case 'chick':
      case 'koala':
        g.fillStyle(light, 0.9);
        g.fillEllipse(0, 28, 56, 34);
        break;
      case 'duck':
        g.fillStyle(0xffffff, 1);
        g.fillEllipse(0, 26, 60, 38);
        g.lineStyle(2, 0xd6deee, 1);
        for (const [x, y] of [
          [-12, 22],
          [12, 22],
          [0, 32],
        ] as const) {
          g.beginPath();
          g.arc(x, y - 4, 5, 0.6, Math.PI - 0.6);
          g.strokePath();
        }
        break;
      case 'dragon': {
        // ridged belly plates + red spikes running down the forehead toward the nose
        g.fillStyle(0xd7e98a, 1);
        g.fillEllipse(0, 30, 60, 38);
        g.lineStyle(2.5, 0xa9bf55, 1);
        for (const y of [20, 29, 38])
          g.lineBetween(-22 + (y - 20) * 0.4, y, 22 - (y - 20) * 0.4, y);
        g.fillStyle(0xe0302a, 1);
        for (const [y, h] of [
          [-50, 14],
          [-40, 11],
          [-31, 8],
        ] as const) {
          g.fillTriangle(-5, y + 4, 5, y + 4, 0, y - h + 4);
        }
        g.fillStyle(0xff6a5a, 1);
        g.fillTriangle(-2, -46, 2, -46, 0, -58);
        break;
      }
      case 'cat':
        // crescent moon patch, low on the left side, horns pointing right
        g.fillStyle(0xdfe6ff, 1);
        g.fillCircle(-26, 24, 13);
        g.fillStyle(c, 1);
        g.fillCircle(-20, 21, 11);
        g.fillStyle(0xffffff, 0.9);
        sparkle(g, -12, 34, 2);
        break;
      case 'fox':
        g.fillStyle(0xffffff, 0.95);
        g.fillEllipse(0, 28, 56, 34);
        break;
      case 'hamster':
        // gray and white: white belly, muzzle and cheek puffs
        g.fillStyle(0xffffff, 1);
        g.fillEllipse(0, 22, 70, 50);
        g.fillEllipse(-36, 8, 30, 26);
        g.fillEllipse(36, 8, 30, 26);
        g.fillStyle(mix(c, 0x000000, 0.12), 1);
        g.fillEllipse(0, -36, 30, 14);
        break;
      case 'squirrel':
        g.fillStyle(0xfbe6c8, 1);
        g.fillEllipse(0, 22, 64, 48);
        g.fillEllipse(-34, 8, 28, 24);
        g.fillEllipse(34, 8, 28, 24);
        g.fillStyle(0x7a3e1c, 1);
        g.fillEllipse(-40, 30, 14, 20);
        g.fillEllipse(40, 30, 14, 20);
        break;
      case 'penguin': {
        g.fillStyle(0xffffff, 1);
        g.fillEllipse(0, 14, 70, 74);
        g.fillEllipse(-16, -14, 40, 40);
        g.fillEllipse(16, -14, 40, 40);
        // heart-print briefs worn as a hat
        const cloth = 0xfdf6f8;
        g.fillStyle(0xd9cfe0, 1);
        g.fillPoints(
          [
            { x: -40, y: -36 },
            { x: 40, y: -36 },
            { x: 34, y: -62 },
            { x: 12, y: -80 },
            { x: -12, y: -80 },
            { x: -34, y: -62 },
          ],
          true,
        );
        g.fillStyle(cloth, 1);
        g.fillPoints(
          [
            { x: -38, y: -38 },
            { x: 38, y: -38 },
            { x: 32, y: -62 },
            { x: 11, y: -78 },
            { x: -11, y: -78 },
            { x: -32, y: -62 },
          ],
          true,
        );
        // leg holes
        g.fillStyle(0xe6d6e2, 1);
        g.fillEllipse(-26, -68, 20, 9);
        g.fillEllipse(26, -68, 20, 9);
        g.lineStyle(3, 0xff6f9f, 1);
        g.beginPath();
        g.arc(-26, -70, 11, 0.15, Math.PI - 0.15);
        g.strokePath();
        g.beginPath();
        g.arc(26, -70, 11, 0.15, Math.PI - 0.15);
        g.strokePath();
        g.fillStyle(0xff6f9f, 1);
        g.fillRoundedRect(-42, -44, 84, 10, 5);
        g.fillStyle(0xffffff, 0.45);
        g.fillRoundedRect(-38, -43, 76, 3, 1.5);
        g.fillStyle(0xff3d6b, 1);
        for (const [x, y, r] of [
          [-16, -54, 4.5],
          [8, -60, 5],
          [24, -50, 4],
          [-4, -70, 3.6],
          [-28, -48, 3.4],
        ] as const)
          heart(g, x, y, r);
        break;
      }
      case 'panda':
        // bamboo stalk held in the right arm
        g.fillStyle(0x6fbf3a, 1);
        beam(g, 42, 50, 58, -66, 11);
        g.fillStyle(0x4f9a28, 1);
        for (const t of [0.28, 0.55, 0.82]) {
          const x = 42 + 16 * t;
          const y = 50 - 116 * t;
          g.fillRoundedRect(x - 7, y - 2, 14, 4, 2);
        }
        g.fillStyle(0xaee37a, 0.6);
        beam(g, 40, 44, 55, -60, 3);
        for (const [x, y, a] of [
          [58, -66, -0.5],
          [62, -40, 0.4],
          [50, -18, -0.8],
        ] as const) {
          g.fillStyle(0x58b33a, 1);
          const dx = Math.cos(a) * 26;
          const dy = Math.sin(a) * 26;
          g.fillTriangle(x, y - 3, x, y + 3, x + dx, y + dy);
          g.fillEllipse(x + dx * 0.5, y + dy * 0.5, 22, 8);
        }
        g.fillStyle(0x2b2d42, 1);
        g.fillEllipse(-19, -4, 26, 32);
        g.fillEllipse(19, -4, 26, 32);
        g.fillEllipse(-40, 28, 18, 26);
        g.fillEllipse(44, 20, 22, 22);
        break;
      case 'calico':
        // soft orange and gray patches, a fluffy chest ruff and cheek tufts
        g.fillStyle(0xffa64d, 1);
        g.fillEllipse(-28, -32, 42, 28);
        g.fillEllipse(34, 30, 28, 22);
        g.fillStyle(0x6a5a70, 1);
        g.fillEllipse(32, -34, 34, 22);
        g.fillEllipse(-38, 30, 20, 16);
        g.fillStyle(0xffffff, 1);
        for (const s of [-1, 1]) {
          g.fillTriangle(s * 44, 0, s * 58, 6, s * 46, 12);
          g.fillTriangle(s * 44, 10, s * 56, 18, s * 44, 20);
        }
        g.fillCircle(-10, 30, 10);
        g.fillCircle(0, 34, 11);
        g.fillCircle(10, 30, 10);
        g.fillStyle(0xffa64d, 1);
        g.fillTriangle(-4, -44, 4, -44, 0, -34);
        break;
      case 'puppy': {
        // poop-brown pup, darker floppy ears, beige patch around the left eye
        const ears = mix(c, 0x2a1808, 0.45);
        g.fillStyle(ears, 1);
        g.fillEllipse(-48, -6, 26, 56);
        g.fillEllipse(48, -6, 26, 56);
        g.fillStyle(0xe8cf9c, 1);
        g.fillEllipse(-19, -5, 34, 30);
        g.fillStyle(0xead2a6, 1);
        g.fillEllipse(0, 18, 50, 34);
        break;
      }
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
      // chest panel: dark screen with a battery gauge, rivets, side vents
      g.fillStyle(mix(c, 0x000000, 0.18), 1);
      g.fillRoundedRect(-32, -14, 64, 44, 8);
      g.fillStyle(0x2b3040, 1);
      g.fillRoundedRect(-26, -8, 34, 16, 4);
      g.fillStyle(COLORS.green, 1);
      for (let i = 0; i < 3; i++) g.fillRoundedRect(-23 + i * 10, -5, 8, 10, 2);
      g.fillStyle(0xffd23f, 1);
      g.fillCircle(20, 0, 5);
      g.fillStyle(0xff6b6b, 1);
      g.fillCircle(20, 16, 4);
      g.fillStyle(mix(c, 0x000000, 0.35), 1);
      for (const y of [14, 20, 26]) g.fillRoundedRect(-24, y, 30, 3, 1.5);
      g.fillStyle(0xd6dae3, 1);
      for (const [x, y] of [
        [-38, -18],
        [38, -18],
        [-38, 36],
        [38, 36],
      ] as const)
        g.fillCircle(x, y, 2.4);
      // track treads
      g.fillStyle(0x6c7282, 1);
      for (const x of [-46, -37, -28, 28, 37, 46]) g.fillRoundedRect(x - 2.5, 32, 5, 16, 2);
      g.fillStyle(0xffffff, 0.22);
      g.fillEllipse(-22, -56, 18, 8);
      g.fillEllipse(14, -56, 18, 8);
      g.fillEllipse(-24, -12, 30, 6);
      return;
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
        // soft lengthwise ridges
        for (const f of [-0.55, 0.05, 0.6]) {
          g.lineStyle(2.2, dark, 0.28);
          g.strokePoints(
            spine
              .slice(2, N - 1)
              .map((p) => ({ x: p.x + p.nx * p.w * f, y: p.y + p.ny * p.w * f })),
          );
        }
        // curly vine + little yellow cucumber blossom on the stem
        g.lineStyle(2.4, 0x4f7a2b, 1);
        g.beginPath();
        g.arc(P0.x + 16, P0.y - 14, 6, Math.PI, Math.PI * 2.6);
        g.strokePath();
        g.fillStyle(0x5f9a2e, 1);
        g.fillEllipse(P0.x - 4, P0.y - 16, 16, 8);
        g.fillStyle(0xffd23f, 1);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          g.fillCircle(P0.x + 10 + Math.cos(a) * 5, P0.y - 22 + Math.sin(a) * 5, 4);
        }
        g.fillStyle(0xff9f1c, 1);
        g.fillCircle(P0.x + 10, P0.y - 22, 2.6);
        g.fillStyle(0xffffff, 0.3);
        const hl = spine
          .slice(3, 10)
          .map((p) => ({ x: p.x + p.nx * p.w * 0.62, y: p.y + p.ny * p.w * 0.62 }));
        for (const p of hl) g.fillCircle(p.x, p.y, 4.2);
        g.fillStyle(0xffffff, 0.5);
        g.fillCircle(hl[0].x + 1, hl[0].y - 2, 3);
        return true;
      }
      case 'rock': {
        // basalt pebble: irregular rounded outline, facets, small gas holes
        const radii = [1, 0.95, 0.99, 1.04, 0.98, 0.93, 1, 1.05, 0.99, 0.94, 0.97, 1.02];
        const pts = radii.map((r, k) => {
          const a = (k / radii.length) * Math.PI * 2 - Math.PI / 2 + 0.12;
          return { x: Math.cos(a) * 56 * r, y: 4 + Math.sin(a) * 48 * r };
        });
        g.fillStyle(L ? c : mix(c, 0x000000, 0.35), 1);
        g.fillPoints(
          pts.map((p) => ({ x: p.x, y: p.y + 5 })),
          true,
        );
        g.fillStyle(c, 1);
        g.fillPoints(pts, true);
        for (const p of pts) g.fillCircle(p.x * 0.9, p.y * 0.9 + 0.4, 8);
        if (L) return true;
        const mid = { x: -4, y: -4 };
        g.fillStyle(light, 0.28);
        g.fillPoints([mid, pts[9], pts[10], pts[11], pts[0]], true);
        g.fillStyle(light, 0.14);
        g.fillPoints([mid, pts[0], pts[1], pts[2]], true);
        g.fillStyle(dark, 0.35);
        g.fillPoints([mid, pts[3], pts[4], pts[5], pts[6]], true);
        g.fillStyle(dark, 0.18);
        g.fillPoints([mid, pts[6], pts[7], pts[8]], true);
        for (const [x, y, r] of [
          [-34, -18, 2.6],
          [30, -26, 2.2],
          [38, 18, 3],
          [-22, 30, 2.4],
          [14, 36, 2],
          [-40, 12, 1.8],
          [4, -38, 2],
        ] as const) {
          g.fillStyle(mix(c, 0x000000, 0.45), 1);
          g.fillCircle(x, y, r);
          g.fillStyle(light, 0.5);
          g.fillCircle(x - r * 0.3, y + r * 0.5, r * 0.45);
        }
        g.fillStyle(0xbfc6d6, 0.5);
        for (const [x, y] of [
          [-14, -30],
          [24, 4],
          [-30, 26],
          [36, -8],
        ] as const)
          g.fillCircle(x, y, 1.4);
        gloss(-20, -24, 28, 12);
        return true;
      }
      case 'sushi': {
        // california roll seen from 3/4: rice side with sesame and tobiko,
        // top slice showing nori, crab, avocado and cucumber
        const rice = tint(0xfbf8f0);
        const riceSh = tint(0xe4ddcc);
        g.fillStyle(riceSh, 1);
        g.fillEllipse(0, 34, 104, 40);
        g.fillStyle(rice, 1);
        g.fillRect(-52, -30, 104, 62);
        g.fillEllipse(0, 30, 104, 40);
        if (!L) {
          g.fillStyle(riceSh, 0.6);
          g.fillRect(34, -28, 18, 58);
          g.fillEllipse(43, 30, 18, 38);
          // rice grains, sesame, tobiko
          for (let i = 0; i < 46; i++) {
            const x = -46 + ((i * 37) % 92);
            const yy =
              -22 + ((i * 53) % 60) + 10 * (1 - (x / 52) ** 2) * ((i * 53) % 60 > 50 ? 1 : 0);
            if (i % 3 === 0) {
              g.fillStyle(0xff8a3d, 1);
              g.fillCircle(x, yy, 2.4);
              g.fillStyle(0xffffff, 0.7);
              g.fillCircle(x - 0.7, yy - 0.7, 0.8);
            } else if (i % 3 === 1) {
              g.fillStyle(0xe9d3a3, 1);
              g.fillEllipse(x, yy, 4, 2.4);
            } else {
              g.fillStyle(0xffffff, 1);
              g.fillEllipse(x, yy, 6, 3.4);
            }
          }
        }
        // top slice
        g.fillStyle(L ? c : 0xf2ece0, 1);
        g.fillEllipse(0, -30, 104, 46);
        if (L) return true;
        g.fillStyle(0xffffff, 1);
        g.fillEllipse(0, -31, 98, 41);
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * Math.PI * 2;
          g.fillStyle(i % 2 ? 0xff8a3d : 0xe9d3a3, 1);
          g.fillCircle(Math.cos(a) * 44, -31 + Math.sin(a) * 18, i % 2 ? 2.4 : 1.8);
        }
        g.fillStyle(0x1e2b22, 1);
        g.fillEllipse(0, -31, 68, 28);
        g.fillStyle(0xfbf8f0, 1);
        g.fillEllipse(0, -31, 62, 24);
        // fillings
        g.fillStyle(0xff6b5a, 1);
        g.fillRoundedRect(-22, -38, 22, 10, 4);
        g.fillStyle(0xffffff, 1);
        g.fillRoundedRect(-22, -32, 22, 5, 2);
        g.fillStyle(0x7fbf3a, 1);
        g.fillEllipse(10, -35, 22, 9);
        g.fillStyle(0xd9f08a, 1);
        g.fillEllipse(10, -36, 15, 5);
        g.fillStyle(0x3f8f3a, 1);
        g.fillRoundedRect(-4, -28, 18, 7, 3);
        g.fillStyle(0xbfe6a0, 1);
        g.fillRoundedRect(-2, -27, 14, 4, 2);
        gloss(-28, -8, 22, 10);
        return true;
      }
      case 'bottle': {
        // water bottle: blue cap, plastic body with water, pink label
        const plastic = L ? c : 0xcfe9ff;
        g.fillStyle(tint(0x2f6fe0), 1);
        g.fillRoundedRect(-17, -78, 34, 18, 6);
        if (!L) {
          g.fillStyle(0x1f55b8, 1);
          for (let i = 0; i < 6; i++) g.fillRect(-14 + i * 5.4, -76, 2.2, 14);
          g.fillStyle(0xffffff, 0.35);
          g.fillRoundedRect(-14, -76, 8, 5, 2);
        }
        g.fillStyle(plastic, L ? 1 : 0.9);
        g.fillRoundedRect(-13, -62, 26, 16, 4);
        g.fillPoints(
          [
            { x: -13, y: -50 },
            { x: 13, y: -50 },
            { x: 38, y: -30 },
            { x: -38, y: -30 },
          ],
          true,
        );
        g.fillRoundedRect(-38, -36, 76, 88, 18);
        if (L) return true;
        // water
        g.fillStyle(0x7cc4ff, 0.8);
        g.fillRoundedRect(-36, -14, 72, 64, 16);
        g.fillStyle(0xa8dcff, 1);
        g.fillEllipse(0, -14, 72, 8);
        g.lineStyle(2, 0xffffff, 0.8);
        g.beginPath();
        g.moveTo(-30, -14);
        for (let k = 1; k <= 12; k++) g.lineTo(-30 + k * 5, -14 + Math.sin(k * 1.3) * 1.6);
        g.strokePath();
        // ribs
        g.lineStyle(2, 0x9fcdf0, 0.9);
        g.lineBetween(-36, -26, 36, -26);
        g.lineBetween(-36, 46, 36, 46);
        // pink label
        g.fillStyle(0xd94a8c, 1);
        g.fillRect(-38, 18, 76, 28);
        g.fillStyle(0xff7ab6, 1);
        g.fillRect(-38, 16, 76, 28);
        g.fillStyle(0xffb8d8, 1);
        g.fillRect(-38, 16, 76, 3);
        g.fillRect(-38, 41, 76, 3);
        // bubbles + shine
        g.lineStyle(1.6, 0xffffff, 0.8);
        g.strokeCircle(24, 2, 3);
        g.strokeCircle(-26, 8, 2);
        g.strokeCircle(18, -6, 1.6);
        g.fillStyle(0xffffff, 0.5);
        g.fillRoundedRect(-32, -30, 7, 44, 3.5);
        g.fillRoundedRect(-9, -58, 4, 10, 2);
        return true;
      }
      case 'elf': {
        // little elf: pointy hat with a bell, pointy ears, green tunic
        const skin = tint(0xffd9bd);
        const hat = c;
        const hatDk = L ? c : mix(c, 0x000000, 0.25);
        // pointy shoes
        g.fillStyle(tint(0x7a3e1c), 1);
        for (const s of [-1, 1]) {
          g.fillEllipse(s * 20, 48, 26, 12);
          g.fillTriangle(s * 26, 44, s * 26, 52, s * 42, 40);
        }
        // tunic with zigzag hem and a belt
        g.fillStyle(c, 1);
        g.fillRoundedRect(-36, 10, 72, 38, 14);
        g.fillStyle(hatDk, 1);
        for (let i = 0; i < 6; i++)
          g.fillTriangle(-36 + i * 12, 42, -24 + i * 12, 42, -30 + i * 12, 50);
        if (!L) {
          g.fillStyle(0x6b3a1f, 1);
          g.fillRect(-36, 30, 72, 7);
          g.fillStyle(0xffd23f, 1);
          g.fillRoundedRect(-7, 28, 14, 11, 3);
          g.fillStyle(0x6b3a1f, 1);
          g.fillRoundedRect(-3, 31, 6, 5, 1.5);
        }
        // pointy ears
        g.fillStyle(skin, 1);
        for (const s of [-1, 1]) g.fillTriangle(s * 30, -22, s * 30, -2, s * 70, -30);
        if (!L) {
          g.fillStyle(0xffb3a0, 1);
          for (const s of [-1, 1]) g.fillTriangle(s * 34, -18, s * 34, -7, s * 60, -26);
        }
        // head
        g.fillStyle(skin, 1);
        g.fillCircle(0, -10, 38);
        // hair: chestnut fringe and pigtails
        g.fillStyle(tint(0x8a4a24), 1);
        for (const s of [-1, 1]) {
          g.fillCircle(s * 36, 8, 11);
          g.fillCircle(s * 40, 22, 9);
          g.fillCircle(s * 36, -12, 12);
        }
        if (!L) {
          g.fillStyle(0xff4f9a, 1);
          g.fillCircle(-38, 2, 5);
          g.fillCircle(38, 2, 5);
        }
        g.fillStyle(tint(0x8a4a24), 1);
        g.fillEllipse(0, -36, 70, 18);
        // hat: cone curling to the right, rim, bell
        g.fillStyle(hat, 1);
        g.fillPoints(
          [
            { x: -40, y: -34 },
            { x: -20, y: -76 },
            { x: 10, y: -100 },
            { x: 40, y: -104 },
            { x: 26, y: -86 },
            { x: 24, y: -62 },
            { x: 40, y: -34 },
          ],
          true,
        );
        g.fillStyle(L ? c : 0xe0302a, 1);
        g.fillRoundedRect(-44, -42, 88, 12, 6);
        if (!L) {
          g.fillStyle(0xffffff, 0.3);
          g.fillRoundedRect(-40, -41, 80, 3, 1.5);
          g.fillStyle(hatDk, 1);
          g.fillTriangle(-10, -70, 4, -88, 0, -60);
          g.fillStyle(0xffd23f, 1);
          g.fillCircle(42, -104, 8);
          g.fillStyle(0xd99a1e, 1);
          g.fillCircle(42, -102, 2.5);
          g.fillStyle(0xffffff, 0.6);
          g.fillCircle(39, -107, 2);
        }
        gloss(-18, -26, 22, 9);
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

  /** The body never changes: rasterized once, shared by every view of this hero. */
  private bakeBody(): void {
    const key = `hero:${this.def.id}:${this.locked ? 'L' : 'U'}:body:${this.bakeRes}`;
    bakeTexture(this.scene, key, [this.bodyG], HERO_BOUNDS, this.bakeRes);
    this.imageFor(key, this.bodyG);
    this.bodyG.setVisible(false);
  }

  private imageFor(key: string, at: Phaser.GameObjects.Graphics): Phaser.GameObjects.Image {
    const img = this.scene.make.image({ x: HERO_BOUNDS.x, y: HERO_BOUNDS.y, key }, false);
    img.setOrigin(0).setScale(1 / this.bakeRes);
    this.addAt(img, this.getIndex(at) + 1);
    return img;
  }

  private drawFace(): void {
    this.drawFaceShapes();
    // One baked texture per (hero, mood, blink): blinking only swaps images.
    const key = `hero:${this.def.id}:${this.locked ? 'L' : 'U'}:${this.moodValue}:${this.blink ? 1 : 0}:${this.bakeRes}`;
    bakeTexture(this.scene, key, [this.face, this.extra], HERO_BOUNDS, this.bakeRes);
    if (this.faceImg) this.faceImg.setTexture(key);
    else this.faceImg = this.imageFor(key, this.extra);
    this.face.setVisible(false);
    this.extra.setVisible(false);
  }

  private drawFaceShapes(): void {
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
    // dark-furred faces get light lines
    const onDark = sp === 'panda' || sp === 'cat';
    const line = onDark ? 0xe8ecff : INK;
    const closed = this.blink || m === 'happy';

    // eyes
    if (sp === 'robot') {
      robotEyes(g, m, this.blink, faceY);
    } else if (closed) {
      g.lineStyle(5, line, 1);
      for (const s of [-1, 1]) {
        g.beginPath();
        if (m === 'happy') g.arc(s * eyeDx, faceY + 3, 8, Math.PI, 0);
        else g.arc(s * eyeDx, faceY - 2, 8, 0.15, Math.PI - 0.15);
        g.strokePath();
      }
    } else if (sp === 'cat' || sp === 'dragon') {
      // almond eyes with slit pupils (Luna: green, Drako: one red, one yellow)
      for (const s of [-1, 1]) {
        const x = s * eyeDx;
        const iris = sp === 'cat' ? 0x6fdc5a : s < 0 ? 0xff3b30 : 0xffd23f;
        almond(
          g,
          x,
          faceY,
          sp === 'dragon' ? 15 : 14,
          sp === 'dragon' ? 9 : 11,
          s,
          sp === 'dragon',
        );
        g.fillStyle(iris, 1);
        almond(
          g,
          x,
          faceY,
          sp === 'dragon' ? 12.5 : 11.5,
          sp === 'dragon' ? 7 : 9,
          s,
          sp === 'dragon',
        );
        g.fillStyle(0x0b0d16, 1);
        g.fillEllipse(x + s, faceY, m === 'scared' ? 6 : 4, sp === 'dragon' ? 13 : 16);
        g.fillStyle(0xffffff, 0.95);
        g.fillCircle(x - 4, faceY - 3, 2.4);
      }
      if (sp === 'dragon') {
        // heavy brow ridges = snake glare
        g.fillStyle(0x1f5a26, 1);
        for (const s of [-1, 1]) {
          g.fillTriangle(
            s * (eyeDx + 16),
            faceY - 12,
            s * (eyeDx - 14),
            faceY - 6,
            s * (eyeDx - 12),
            faceY - 12,
          );
        }
      }
    } else if (sp === 'calico') {
      // heterochromia (blue / green) and crossed eyes
      for (const s of [-1, 1]) {
        const x = s * eyeDx;
        g.fillStyle(0xffffff, 1);
        g.fillCircle(x, faceY + 1, 12);
        g.lineStyle(2, INK, 1);
        g.strokeCircle(x, faceY + 1, 12);
        const ix = x - s * 5.5;
        g.fillStyle(s < 0 ? 0x3fa8ff : 0x7ccf3a, 1);
        g.fillCircle(ix, faceY + 2, 8);
        g.fillStyle(INK, 1);
        g.fillCircle(ix - s * 3, faceY + 2, m === 'scared' ? 2.5 : 4.4);
        g.fillStyle(0xffffff, 1);
        g.fillCircle(ix - 2, faceY - 1.5, 2.4);
        g.fillCircle(ix + 2.5, faceY + 5, 1.1);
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
      if (sp === 'fox' && m !== 'scared') {
        // sly half-closed lids
        g.fillStyle(this.baseColor, 1);
        for (const s of [-1, 1]) {
          g.beginPath();
          g.arc(s * eyeDx + 1, faceY + 1, 13.5, Math.PI, 0);
          g.closePath();
          g.fillPath();
        }
        g.lineStyle(3.5, INK, 1);
        for (const s of [-1, 1])
          g.lineBetween(s * eyeDx - 12, faceY + 1, s * eyeDx + 13, faceY - 1 - s);
      }
    }
    if (!closed && sp !== 'robot' && m === 'sad') {
      g.lineStyle(4, line, 1);
      g.lineBetween(-eyeDx - 10, faceY - 15, -eyeDx + 6, faceY - 22);
      g.lineBetween(eyeDx + 10, faceY - 15, eyeDx - 6, faceY - 22);
    }
    // lashes (two per eye)
    if (LASHES.has(sp)) {
      g.lineStyle(3, INK, 1);
      for (const s of [-1, 1]) {
        const x = s * eyeDx;
        const y = closed ? faceY + (m === 'happy' ? 3 : -2) : faceY + 1;
        const r0 = closed ? 8 : 12;
        for (const a of [0.3, 0.85]) {
          // outer upper side of the eye, pointing outward
          const ang = s > 0 ? -a : Math.PI + a;
          const px = x + Math.cos(ang) * r0;
          const py = y + Math.sin(ang) * r0;
          g.lineBetween(px, py, px + Math.cos(ang) * 7, py + Math.sin(ang) * 7);
        }
      }
    }
    // eyeliner wings + eyebrows (Joran), flame brows (Pyro)
    if (sp === 'kinglion') {
      g.lineStyle(3.5, INK, 1);
      for (const s of [-1, 1]) {
        const x = s * eyeDx;
        if (!closed) {
          g.beginPath();
          g.arc(x, faceY + 1, 12.5, s < 0 ? Math.PI + 0.25 : Math.PI + 0.9, s < 0 ? -0.9 : -0.25);
          g.strokePath();
        }
        g.fillStyle(INK, 1);
        const wy = closed ? faceY + (m === 'happy' ? 2 : -1) : faceY - 1;
        g.fillTriangle(x + s * 9, wy - 3, x + s * 12, wy + 2, x + s * 22, wy - 8);
      }
      g.lineStyle(5, 0x9a4a12, 1);
      for (const s of [-1, 1]) {
        g.beginPath();
        g.arc(
          s * eyeDx,
          faceY + 2,
          20,
          s < 0 ? Math.PI + 0.55 : Math.PI + 1.25,
          s < 0 ? -1.25 : -0.55,
        );
        g.strokePath();
      }
    }
    if (sp === 'phoenix') {
      g.fillStyle(0x8a1a10, 1);
      for (const s of [-1, 1]) {
        const angry = m === 'sad' ? -1 : 1;
        g.fillTriangle(
          s * (eyeDx - 9),
          faceY - 16 + 3 * angry,
          s * (eyeDx + 15),
          faceY - 20 - 2 * angry,
          s * (eyeDx + 20),
          faceY - 26,
        );
        g.fillTriangle(
          s * (eyeDx - 9),
          faceY - 16 + 3 * angry,
          s * (eyeDx - 8),
          faceY - 21,
          s * (eyeDx + 15),
          faceY - 20 - 2 * angry,
        );
      }
    }

    // cheeks
    if (sp !== 'robot') {
      g.fillStyle(0xff6f9f, 0.5);
      g.fillEllipse(-eyeDx - 13, faceY + 17, 20, 11);
      g.fillEllipse(eyeDx + 13, faceY + 17, 20, 11);
    }

    // muzzle (Joran: cream whisker pads)
    const my = faceY + 22;
    if (sp === 'kinglion') {
      g.fillStyle(0xfff1c4, 1);
      g.fillEllipse(-8, my - 2, 20, 14);
      g.fillEllipse(8, my - 2, 20, 14);
      g.fillStyle(0xb06a2a, 0.8);
      for (const [x, y] of [
        [-12, -4],
        [-7, 0],
        [-13, 1],
        [12, -4],
        [7, 0],
        [13, 1],
      ] as const)
        g.fillCircle(x, my + y, 1.3);
    }

    // nose
    if (NOSES.has(sp)) {
      const big = sp === 'koala';
      const pinkNose = sp === 'calico' || sp === 'hamster' || sp === 'squirrel';
      g.fillStyle(pinkNose ? 0xff7aa8 : sp === 'cat' ? 0x07080e : INK, 1);
      g.fillEllipse(0, my - 9, big ? 20 : 12, big ? 15 : 8);
      g.fillStyle(0xffffff, 0.5);
      g.fillCircle(-2, my - 11, 2);
      if (sp === 'kinglion' || sp === 'cat') {
        // little line from the nose down to the mouth
        g.lineStyle(3, line, 1);
        g.lineBetween(0, my - 6, 0, my - 1);
      }
    }
    if (sp === 'dragon') {
      g.fillStyle(0x1f5a26, 1);
      g.fillEllipse(-7, my - 9, 6, 4);
      g.fillEllipse(7, my - 9, 6, 4);
      // smoke puffs from the nostrils
      for (const [x, y, r, a] of [
        [-16, my - 8, 4, 0.6],
        [-26, my - 14, 5.5, 0.5],
        [-38, my - 22, 7, 0.4],
        [-50, my - 34, 8, 0.28],
        [16, my - 8, 4, 0.6],
        [26, my - 14, 5.5, 0.5],
        [38, my - 22, 7, 0.4],
        [50, my - 34, 8, 0.28],
      ] as const) {
        e.fillStyle(0xd6dae3, a);
        e.fillCircle(x, y, r);
      }
    }

    // mouth / beak
    if (sp === 'chick' || sp === 'penguin' || sp === 'phoenix') {
      g.fillStyle(sp === 'phoenix' ? 0xff8f1f : COLORS.orange, 1);
      g.fillTriangle(-9, my - 7, 9, my - 7, 0, my + (m === 'sad' ? 1 : 5));
    } else if (sp === 'duck') {
      duckBill(g, m, my);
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
    } else if (sp === 'robot') {
      // no mouth: the binocular eyes do the talking
    } else if (sp === 'hamster' && m !== 'happy') {
      // round "o" mouth, running hard in the wheel
      g.fillStyle(INK, 1);
      g.fillEllipse(0, my, 11, 13);
      g.fillStyle(0xff6b8a, 1);
      g.fillEllipse(0, my + 3, 7, 5);
      e.fillStyle(0x8fd8ff, 0.9);
      e.fillCircle(44, -22, 4);
      e.fillTriangle(40.5, -23, 47.5, -23, 44, -31);
    } else {
      g.lineStyle(4, line, 1);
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
      } else if (sp === 'fox') {
        // sly lopsided smirk
        g.beginPath();
        g.arc(4, my - 10, 10, 0.4, Math.PI - 0.9);
        g.strokePath();
        g.lineBetween(13, my - 6, 16, my - 10);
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
    if (sp === 'cat' || sp === 'fox' || sp === 'calico' || sp === 'kinglion') {
      g.lineStyle(2, line, 0.6);
      for (const s of [-1, 1]) {
        g.lineBetween(s * 30, my - 4, s * 54, my - 8);
        g.lineBetween(s * 30, my + 2, s * 54, my + 4);
      }
    }
    if (m !== 'scared' && (sp === 'squirrel' || sp === 'bunny')) {
      // buck teeth
      g.fillStyle(0xffffff, 1);
      g.lineStyle(1.5, INK, 0.8);
      if (sp === 'squirrel') {
        g.fillRect(-4, my + 1, 8, 6);
      } else {
        g.fillRect(-5, my - 1, 4.6, 8);
        g.fillRect(0.4, my - 1, 4.6, 8);
        g.strokeRect(-5, my - 1, 4.6, 8);
        g.strokeRect(0.4, my - 1, 4.6, 8);
      }
    }
    if (sp === 'dragon' && m !== 'scared') {
      g.fillStyle(0xffffff, 1);
      g.fillTriangle(-9, my - 3, -4, my - 3, -6.5, my + 4);
      g.fillTriangle(9, my - 3, 4, my - 3, 6.5, my + 4);
    }
    if (sp === 'frog') {
      // darker chin arc, tongue sticking out with a mosquito on it
      g.lineStyle(3.5, 0x1f8a52, 1);
      g.beginPath();
      g.arc(0, my - 6, 22, 0.35, Math.PI - 0.35);
      g.strokePath();
      if (m !== 'scared' && m !== 'sad') frogTongue(g, my);
    }
    if (sp === 'fox') {
      // round glasses
      g.lineStyle(3.2, 0x3a2a20, 1);
      for (const s of [-1, 1]) g.strokeCircle(s * eyeDx, faceY + 1, 15);
      g.beginPath();
      g.arc(0, faceY + 2, 4, Math.PI + 0.3, -0.3);
      g.strokePath();
      g.lineBetween(-eyeDx - 15, faceY - 1, -46, faceY - 5);
      g.lineBetween(eyeDx + 15, faceY - 1, 46, faceY - 5);
      g.fillStyle(0xffffff, 0.28);
      for (const s of [-1, 1]) g.fillEllipse(s * eyeDx - 6, faceY - 6, 8, 4);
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
  robot: -48,
  frog: -34,
  penguin: -10,
  poop: 8,
  excavator: 2,
  pickle: -10,
  jellyfish: -32,
  owl: -10,
  hedgehog: -2,
  rock: 0,
  sushi: 8,
  bottle: -10,
  elf: -12,
  turtle: 8,
  dragon: -12,
  duck: -10,
};
const EYE_DX: Partial<Record<Species, number>> = {
  frog: 26,
  hamster: 20,
  squirrel: 20,
  poop: 20,
  pickle: 15,
  owl: 19,
  robot: 21,
  elf: 15,
  turtle: 15,
  dragon: 20,
  bottle: 16,
};
/** Body color overriding the palette color (natural fur tones). */
const SPECIES_COLOR: Partial<Record<Species, number>> = {
  coyote: 0xcf9d64,
  redpanda: 0xd2552a,
  hedgehog: 0x9a6a44,
  phoenix: 0xff5a36,
  rock: 0x4d525e,
  cat: 0x1d2236,
  puppy: 0x7a4b22,
  hamster: 0xa9afba,
  squirrel: 0xc0703a,
  robot: 0xa7adba,
  dragon: 0x3fae4a,
  elf: 0x3fbf6a,
  duck: 0xfbfbf6,
};
const FEET_COLOR: Partial<Record<Species, number>> = {
  owl: 0xffa62a,
  phoenix: 0x6b2a1a,
  redpanda: 0x3b1a10,
  coyote: 0x8a6440,
  duck: 0xff9a2a,
  hamster: 0xffc2d6,
  squirrel: 0x7a3e1c,
};
/** Species with two eyelashes per eye. */
const LASHES: ReadonlySet<Species> = new Set<Species>([
  'axolotl',
  'unicorn',
  'calico',
  'jellyfish',
  'redpanda',
  'elf',
]);
const NOSES: ReadonlySet<Species> = new Set<Species>([
  'puppy',
  'koala',
  'panda',
  'calico',
  'cat',
  'hamster',
  'squirrel',
  'coyote',
  'kinglion',
  'hedgehog',
  'redpanda',
]);
const FIRE = [0xff3d2e, 0xff8a1f, 0xffd23f];

/** Almond eye shape (pointed corners), optionally slanted (angry). Uses the current fill. */
function almond(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  hw: number,
  hh: number,
  side: number,
  slant: boolean,
): void {
  const pts: Phaser.Types.Math.Vector2Like[] = [];
  for (let k = 0; k <= 24; k++) {
    const t = (k / 24) * Math.PI * 2;
    const px = Math.cos(t) * hw;
    let py = Math.sin(t) * hh * (0.55 + 0.45 * Math.abs(Math.sin(t)));
    if (slant) py += (px / hw) * side * -3.5;
    pts.push({ x: x + px, y: y + py });
  }
  g.fillPoints(pts, true);
}

/** Zoop's binocular lenses inside the head pods. */
function robotEyes(g: Phaser.GameObjects.Graphics, m: Mood, blink: boolean, y: number): void {
  for (const s of [-1, 1]) {
    const x = s * 21;
    g.fillStyle(0x2b3040, 1);
    g.fillCircle(x, y, 12);
    if (blink) {
      g.fillStyle(0x6c7282, 1);
      g.fillCircle(x, y, 11);
      g.lineStyle(2.5, 0x2b3040, 1);
      g.lineBetween(x - 8, y + 1, x + 8, y + 1);
      continue;
    }
    g.fillStyle(0x0d1018, 1);
    g.fillCircle(x, y + (m === 'sad' ? 2 : 0), m === 'scared' ? 6 : 9);
    g.fillStyle(0x66e0ff, 0.9);
    g.fillCircle(x + s * 1.5, y + (m === 'sad' ? 3 : 1), m === 'scared' ? 2.5 : 4.5);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(x - 3, y - 4, 2.6);
    if (m === 'happy') {
      // pods squint upward
      g.fillStyle(0xa7adba, 1);
      g.fillRect(x - 13, y + 4, 26, 9);
    }
    if (m === 'sad') {
      g.fillStyle(0xa7adba, 1);
      g.fillTriangle(x - 13, y - 13, x + 13, y - 13, x - s * 13, y - 4);
    }
  }
}

/** Flat orange duck bill, open when happy or scared. */
function duckBill(g: Phaser.GameObjects.Graphics, m: Mood, my: number): void {
  const y = my - 6;
  if (m === 'happy' || m === 'scared') {
    g.fillStyle(0xe07a12, 1);
    g.fillEllipse(0, y + 8, 30, 14);
    g.fillStyle(0x7a2a1a, 1);
    g.fillEllipse(0, y + 5, 24, m === 'scared' ? 12 : 8);
  }
  g.fillStyle(0xff9a2a, 1);
  g.fillEllipse(0, y, 38, 16);
  g.fillStyle(0xffc070, 1);
  g.fillEllipse(-2, y - 3, 26, 6);
  g.fillStyle(0xb85a10, 1);
  g.fillCircle(-5, y - 2, 1.5);
  g.fillCircle(5, y - 2, 1.5);
  g.lineStyle(2, 0xc0600f, 1);
  if (m === 'sad') {
    g.beginPath();
    g.arc(0, y + 10, 14, Math.PI + 0.5, -0.5);
    g.strokePath();
  } else if (m === 'idle') {
    g.beginPath();
    g.arc(0, y - 6, 14, 0.45, Math.PI - 0.45);
    g.strokePath();
  }
}

/** Kroa's tongue hanging out of the mouth with a mosquito on the tip. */
function frogTongue(g: Phaser.GameObjects.Graphics, my: number): void {
  g.fillStyle(0xff6b8a, 1);
  beam(g, 4, my - 1, 12, my + 12, 9);
  g.fillCircle(14, my + 16, 7.5);
  g.lineStyle(1.5, 0xd8456a, 1);
  g.lineBetween(6, my + 1, 12, my + 12);
  // mosquito
  const x = 16;
  const y = my + 11;
  g.fillStyle(0xdff3ff, 0.75);
  g.fillEllipse(x - 4, y - 7, 9, 5);
  g.fillEllipse(x + 5, y - 7, 9, 5);
  g.lineStyle(1.2, 0x3a3f4f, 1);
  for (const s of [-1, 1]) {
    g.lineBetween(x + s * 2, y, x + s * 7, y + 5);
    g.lineBetween(x + s * 1, y + 1, x + s * 4, y + 7);
  }
  g.lineBetween(x - 4, y - 1, x - 11, y - 3);
  g.fillStyle(0x3a3f4f, 1);
  g.fillEllipse(x, y - 1, 9, 4.6);
  g.fillCircle(x - 4.5, y - 1.5, 2.4);
  g.fillStyle(0xff3b30, 1);
  g.fillCircle(x - 5.2, y - 2.1, 0.9);
}

/** Small heart centered on (x, y). Uses the current fill. */
function heart(g: Phaser.GameObjects.Graphics, x: number, y: number, r: number): void {
  g.fillCircle(x - r * 0.5, y - r * 0.25, r * 0.6);
  g.fillCircle(x + r * 0.5, y - r * 0.25, r * 0.6);
  g.fillTriangle(x - r * 1.08, y, x + r * 1.08, y, x, y + r * 1.1);
}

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

/** Cute turtle: round head poking out of a domed shell, stubby legs, a flower. */
function drawTurtle(
  g: Phaser.GameObjects.Graphics,
  L: boolean,
  tint: (col: number) => number,
): void {
  const skin = tint(0x9fdc7a);
  const skinDk = tint(0x6fb84e);
  // stubby legs
  g.fillStyle(skinDk, 1);
  for (const s of [-1, 1]) {
    g.fillEllipse(s * 50, 22, 30, 22);
    g.fillEllipse(s * 34, 46, 28, 16);
  }
  g.fillStyle(skin, 1);
  for (const s of [-1, 1]) {
    g.fillEllipse(s * 50, 20, 26, 18);
    g.fillEllipse(s * 34, 44, 24, 13);
  }
  // shell dome: dark rim, green shell, lighter hexagon plates
  g.fillStyle(tint(0x2b7a4b), 1);
  g.fillEllipse(0, -10, 128, 100);
  g.fillStyle(tint(0x4fb874), 1);
  g.fillEllipse(0, -13, 118, 90);
  if (!L) {
    const hex = (x: number, y: number, r: number) => {
      const pts = [];
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        pts.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * 0.85 });
      }
      g.fillPoints(pts, true);
    };
    g.fillStyle(0x86d99c, 1);
    hex(0, -38, 15);
    hex(-30, -24, 13);
    hex(30, -24, 13);
    hex(-46, 2, 9);
    hex(46, 2, 9);
    g.fillStyle(0xb6ecc2, 0.7);
    hex(-2, -41, 7);
    hex(-32, -27, 5.5);
    hex(28, -27, 5.5);
    // rim scallops
    g.fillStyle(0x3d9a62, 1);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (1.08 + (i / 8) * 0.84);
      g.fillCircle(Math.cos(a) * 58, -12 + Math.sin(a) * 44, 4);
    }
    g.fillStyle(0xffffff, 0.2);
    g.fillEllipse(-24, -44, 40, 14);
    // little flower on the shell
    g.fillStyle(0xff8fc0, 1);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      g.fillCircle(40 + Math.cos(a) * 6, -46 + Math.sin(a) * 6, 5);
    }
    g.fillStyle(0xffd23f, 1);
    g.fillCircle(40, -46, 4);
  }
  // round head in front
  g.fillStyle(skin, 1);
  g.fillCircle(0, 14, 36);
  if (L) return;
  g.fillStyle(0xd7f2b8, 1);
  g.fillEllipse(0, 34, 40, 20);
  g.fillStyle(skinDk, 0.6);
  g.fillCircle(-24, -4, 2.4);
  g.fillCircle(-28, 4, 1.8);
  g.fillCircle(25, -6, 2.2);
  g.fillStyle(0xffffff, 0.28);
  g.fillEllipse(-12, -8, 26, 10);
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
