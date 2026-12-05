import Phaser from 'phaser';
import type { RankDef } from '../core/ranks';
import { computeLayout } from './layout';
import { glow } from './widgets';

/**
 * Rank badges: metallic shields drawn in code with the 2D canvas API (real
 * gradients, shine, gems, laurels, crown, flames), cached as textures per
 * rank and on-screen resolution. No image asset.
 */

/** Design units of a badge drawing (the texture is scaled from this). */
const D = 384;

const rgba = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

function shade(c: number, k: number): number {
  // k < 0 darkens, k > 0 lightens.
  const f = (v: number) => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
}

function shieldPath(ctx: CanvasRenderingContext2D, cx: number, top: number, w: number, h: number) {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const bottom = top + h;
  ctx.beginPath();
  ctx.moveTo(cx, top);
  ctx.quadraticCurveTo(cx + w * 0.22, top + h * 0.1, x1, top + h * 0.07);
  ctx.lineTo(x1, top + h * 0.46);
  ctx.bezierCurveTo(x1, top + h * 0.74, cx + w * 0.22, top + h * 0.9, cx, bottom);
  ctx.bezierCurveTo(cx - w * 0.22, top + h * 0.9, x0, top + h * 0.74, x0, top + h * 0.46);
  ctx.lineTo(x0, top + h * 0.07);
  ctx.quadraticCurveTo(cx - w * 0.22, top + h * 0.1, cx, top);
  ctx.closePath();
}

function star4(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number) {
  ctx.save();
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
  ctx.restore();
}

function flames(ctx: CanvasRenderingContext2D, cx: number, cy: number, rank: RankDef) {
  const { accent, base } = rank.colors;
  const orange = 0xff9a2e;
  // Tongues rooted on an ellipse around the shield, pointing outwards.
  const n = 13;
  for (const pass of [0, 1]) {
    for (let i = 0; i < n; i++) {
      const deg = -150 + (300 * i) / (n - 1);
      const a = (deg * Math.PI) / 180;
      const up = Math.cos(a); // 1 at the top, < 0 at the bottom
      const len0 = 70 + 60 * Math.max(0, up) + (i % 2 ? 0 : 18);
      const len = pass ? len0 * 0.6 : len0;
      const wid = pass ? 30 : 54;
      const bx = cx + Math.sin(a) * 78;
      const by = cy - up * 92;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(a);
      const grd = ctx.createLinearGradient(0, 0, 0, -len);
      if (pass) {
        grd.addColorStop(0, rgba(0xffffff, 1));
        grd.addColorStop(0.5, rgba(accent, 1));
        grd.addColorStop(1, rgba(orange, 0.7));
      } else {
        grd.addColorStop(0, rgba(accent, 1));
        grd.addColorStop(0.45, rgba(orange, 1));
        grd.addColorStop(0.8, rgba(base, 1));
        grd.addColorStop(1, rgba(base, 0.6));
      }
      ctx.fillStyle = grd;
      const lean = (i % 2 ? -1 : 1) * wid * 0.25;
      ctx.beginPath();
      ctx.moveTo(-wid / 2, 0);
      ctx.bezierCurveTo(-wid * 0.6, -len * 0.5, lean - wid * 0.1, -len * 0.65, lean, -len);
      ctx.bezierCurveTo(lean + wid * 0.35, -len * 0.6, wid * 0.65, -len * 0.35, wid / 2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}

function laurel(ctx: CanvasRenderingContext2D, cx: number, cy: number, rank: RankDef) {
  const leafA = rank.crown ? rank.colors.accent : rank.colors.light;
  const leafB = shade(rank.crown ? rank.colors.accent : rank.colors.base, -0.35);
  for (const side of [-1, 1]) {
    // Arc around the shield, from the bottom tip up to the shoulder.
    const R = 150;
    const start = Math.PI / 2 - 0.25;
    const end = Math.PI / 2 - 2.35;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(side, 1);
    ctx.strokeStyle = rgba(leafB, 1);
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, R, start, end, true);
    ctx.stroke();
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t = start + ((end - start) * (i + 0.6)) / n;
      const px = Math.cos(t) * R;
      const py = Math.sin(t) * R;
      const size = 30 - i * 1.6;
      for (const out of [1, -1]) {
        ctx.save();
        ctx.translate(px, py);
        // Leaves point along the branch (towards its tip), tilted out or in.
        ctx.rotate(t - Math.PI / 2 + out * 0.55 - Math.PI);
        const g = ctx.createLinearGradient(-size * 0.3, 0, size * 0.3, 0);
        g.addColorStop(0, rgba(leafA, 1));
        g.addColorStop(1, rgba(leafB, 1));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(0, -size * 0.55, size * 0.28, size * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }
}

function crown(ctx: CanvasRenderingContext2D, cx: number, y: number, rank: RankDef) {
  const gold = rank.colors.accent;
  const w = 128;
  const h = 70;
  const x0 = cx - w / 2;
  const g = ctx.createLinearGradient(0, y - h, 0, y);
  g.addColorStop(0, rgba(shade(gold, 0.6)));
  g.addColorStop(0.5, rgba(gold));
  g.addColorStop(1, rgba(shade(gold, -0.45)));
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x0 - 6, y - h * 0.82);
  ctx.lineTo(x0 + w * 0.27, y - h * 0.45);
  ctx.lineTo(cx, y - h);
  ctx.lineTo(x0 + w * 0.73, y - h * 0.45);
  ctx.lineTo(x0 + w + 6, y - h * 0.82);
  ctx.lineTo(x0 + w, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = rgba(shade(gold, -0.6), 0.9);
  ctx.lineWidth = 3;
  ctx.stroke();
  // band
  ctx.fillStyle = rgba(shade(gold, -0.25));
  ctx.fillRect(x0 + 2, y - 16, w - 4, 14);
  // jewels on the tips and the band
  const jewel = (x: number, yy: number, r: number) => {
    const jg = ctx.createRadialGradient(x - r * 0.3, yy - r * 0.3, 1, x, yy, r);
    jg.addColorStop(0, '#ffffff');
    jg.addColorStop(0.35, rgba(rank.colors.gem));
    jg.addColorStop(1, rgba(shade(rank.colors.gem, -0.55)));
    ctx.fillStyle = jg;
    ctx.beginPath();
    ctx.arc(x, yy, r, 0, Math.PI * 2);
    ctx.fill();
  };
  jewel(x0 - 6, y - h * 0.82, 9);
  jewel(cx, y - h, 11);
  jewel(x0 + w + 6, y - h * 0.82, 9);
  jewel(cx, y - 9, 7);
  jewel(cx - 38, y - 9, 5);
  jewel(cx + 38, y - 9, 5);
}

function chronoEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, rank: RankDef) {
  const { light, base, dark } = rank.colors;
  const r = 46;
  // button + ears
  ctx.fillStyle = rgba(light);
  ctx.fillRect(cx - 9, cy - r - 20, 18, 16);
  ctx.fillRect(cx - 18, cy - r - 26, 36, 9);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.75);
  ctx.fillRect(-6, -r - 12, 12, 12);
  ctx.restore();
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, 4, cx, cy, r);
  g.addColorStop(0, rgba(0xffffff));
  g.addColorStop(0.45, rgba(light));
  g.addColorStop(1, rgba(base));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = rgba(dark);
  ctx.stroke();
  ctx.fillStyle = rgba(dark);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rr = i % 3 === 0 ? 5 : 2.6;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12), rr, 0, Math.PI * 2);
    ctx.fill();
  }
  // sweep (a quarter of the dial) + hands
  ctx.fillStyle = rgba(dark, 0.25);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, r - 18, -Math.PI / 2, -Math.PI / 2 + 1.9);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = rgba(dark);
  ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, cy - r + 16);
  ctx.moveTo(cx, cy);
  ctx.lineTo(
    cx + Math.cos(-Math.PI / 2 + 1.9) * (r - 18),
    cy + Math.sin(-Math.PI / 2 + 1.9) * (r - 18),
  );
  ctx.stroke();
  ctx.fillStyle = rgba(dark);
  ctx.beginPath();
  ctx.arc(cx, cy, 7, 0, Math.PI * 2);
  ctx.fill();
}

function gemEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, rank: RankDef) {
  const gem = rank.colors.gem;
  const w = 104;
  const crownH = 30;
  const pavH = 62;
  const top = cy - 26;
  const xs = [cx - w / 2, cx - w * 0.25, cx, cx + w * 0.25, cx + w / 2];
  const tableL = cx - w * 0.3;
  const tableR = cx + w * 0.3;
  const girdle = top + crownH;
  const tip = girdle + pavH;
  ctx.save();
  ctx.shadowColor = rgba(gem, 0.9);
  ctx.shadowBlur = 24;
  ctx.fillStyle = rgba(gem);
  ctx.beginPath();
  ctx.moveTo(tableL, top);
  ctx.lineTo(tableR, top);
  ctx.lineTo(xs[4], girdle);
  ctx.lineTo(cx, tip);
  ctx.lineTo(xs[0], girdle);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  const facet = (pts: number[], c: number) => {
    ctx.fillStyle = rgba(c);
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.closePath();
    ctx.fill();
  };
  // crown facets
  facet([tableL, top, tableR, top, xs[3], girdle, xs[1], girdle], shade(gem, 0.55));
  facet([tableL, top, xs[1], girdle, xs[0], girdle], shade(gem, 0.25));
  facet([tableR, top, xs[4], girdle, xs[3], girdle], shade(gem, -0.1));
  // pavilion facets
  facet([xs[0], girdle, xs[1], girdle, cx, tip], shade(gem, -0.15));
  facet([xs[1], girdle, cx, girdle, cx, tip], shade(gem, 0.15));
  facet([cx, girdle, xs[3], girdle, cx, tip], shade(gem, -0.3));
  facet([xs[3], girdle, xs[4], girdle, cx, tip], shade(gem, -0.5));
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(xs[0], girdle);
  ctx.lineTo(xs[4], girdle);
  ctx.stroke();
  star4(ctx, tableL + 10, top + 8, 13, 0.95);
}

function ringEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number, rank: RankDef) {
  ctx.lineWidth = 14;
  ctx.strokeStyle = rgba(rank.colors.dark, 0.8);
  ctx.beginPath();
  ctx.arc(cx, cy + 3, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = rgba(rank.colors.light);
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = rgba(rank.colors.light);
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();
}

/** Draws the badge of `rank` in a D x D design box. */
function drawBadge(ctx: CanvasRenderingContext2D, rank: RankDef): void {
  const { light, base, dark, accent } = rank.colors;
  const cx = D / 2;
  const w = 206;
  const h = 236;
  const top = rank.crown ? 104 : 80;
  const cy = top + h * 0.45;

  if (rank.sparkles >= 3) {
    const halo = ctx.createRadialGradient(cx, cy, 20, cx, cy, D / 2);
    halo.addColorStop(0, rgba(base, 0.55));
    halo.addColorStop(1, rgba(base, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, D, D);
  }
  if (rank.flames) flames(ctx, cx, cy + 10, rank);
  if (rank.laurel) laurel(ctx, cx, cy + 8, rank);

  // --- rim (outer metal) ---------------------------------------------------
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 8;
  shieldPath(ctx, cx, top, w, h);
  const rim = ctx.createLinearGradient(cx - w / 2, top, cx + w / 2, top + h);
  rim.addColorStop(0, rgba(light));
  rim.addColorStop(0.3, rgba(base));
  rim.addColorStop(0.5, rgba(shade(light, -0.05)));
  rim.addColorStop(0.68, rgba(base));
  rim.addColorStop(1, rgba(dark));
  ctx.fillStyle = rim;
  ctx.fill();
  ctx.restore();
  shieldPath(ctx, cx, top, w, h);
  ctx.lineWidth = 4;
  ctx.strokeStyle = rgba(shade(dark, -0.3));
  ctx.stroke();

  // --- inner face ----------------------------------------------------------
  const iw = w * 0.78;
  const ih = h * 0.8;
  const itop = top + h * 0.09;
  shieldPath(ctx, cx, itop, iw, ih);
  const face = ctx.createRadialGradient(cx, itop + ih * 0.3, 6, cx, itop + ih * 0.45, ih * 0.75);
  face.addColorStop(0, rgba(shade(base, 0.12)));
  face.addColorStop(0.6, rgba(shade(base, -0.3)));
  face.addColorStop(1, rgba(dark));
  ctx.fillStyle = face;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = rgba(accent, 0.75);
  ctx.stroke();
  // engraved inner line
  shieldPath(ctx, cx, itop + 10, iw - 22, ih - 22);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = rgba(light, 0.35);
  ctx.stroke();

  if (rank.id === 'wood') {
    // wood grain
    ctx.save();
    shieldPath(ctx, cx, itop, iw, ih);
    ctx.clip();
    ctx.strokeStyle = rgba(dark, 0.35);
    ctx.lineWidth = 3;
    for (let i = 0; i < 7; i++) {
      const x = cx - iw / 2 + 12 + i * (iw / 7);
      ctx.beginPath();
      ctx.moveTo(x, itop);
      ctx.bezierCurveTo(x + 14, itop + ih * 0.3, x - 14, itop + ih * 0.6, x + 6, itop + ih);
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- emblem --------------------------------------------------------------
  const ey = itop + ih * 0.43;
  if (rank.emblem === 'gem') gemEmblem(ctx, cx, ey, rank);
  else if (rank.emblem === 'chrono') chronoEmblem(ctx, cx, ey + 6, rank);
  else ringEmblem(ctx, cx, ey, rank);

  // --- shine ---------------------------------------------------------------
  ctx.save();
  shieldPath(ctx, cx, top, w, h);
  ctx.clip();
  const band = ctx.createLinearGradient(cx - w * 0.6, top, cx + w * 0.2, top + h * 0.6);
  band.addColorStop(0, 'rgba(255,255,255,0)');
  band.addColorStop(0.42, 'rgba(255,255,255,0)');
  band.addColorStop(0.5, 'rgba(255,255,255,0.42)');
  band.addColorStop(0.6, 'rgba(255,255,255,0.1)');
  band.addColorStop(0.66, 'rgba(255,255,255,0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, D, D);
  const gloss = ctx.createLinearGradient(0, top, 0, top + h * 0.35);
  gloss.addColorStop(0, 'rgba(255,255,255,0.35)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gloss;
  ctx.beginPath();
  ctx.ellipse(cx, top + h * 0.06, w * 0.48, h * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (rank.crown) crown(ctx, cx, top + 18, rank);

  // --- sparkles ------------------------------------------------------------
  const spots: Array<[number, number, number]> = [
    [cx + w * 0.42, top + h * 0.12, 20],
    [cx - w * 0.36, top + h * 0.7, 14],
    [cx + w * 0.3, top + h * 0.82, 12],
    [cx - w * 0.55, top + h * 0.05, 16],
    [cx + w * 0.62, top + h * 0.5, 14],
    [cx - w * 0.62, top + h * 0.42, 12],
  ];
  for (let i = 0; i < Math.min(rank.sparkles, spots.length); i++) {
    const [x, y, r] = spots[i];
    star4(ctx, x, y, r, 0.95);
  }
}

/** Texture key of a rank badge rendered at `px` device pixels (created on demand). */
export function rankBadgeTexture(scene: Phaser.Scene, rank: RankDef, px: number): string {
  const size = Math.min(768, Math.max(64, Math.ceil(px / 64) * 64));
  const key = `cr-rank-${rank.id}-${size}`;
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, size, size);
  if (!tex) return key;
  const ctx = tex.getContext();
  ctx.save();
  ctx.scale(size / D, size / D);
  drawBadge(ctx, rank);
  ctx.restore();
  tex.refresh();
  return key;
}

export interface RankBadgeOptions {
  /** Glow + gentle float for the higher ranks. */
  animate?: boolean;
}

/**
 * Badge of `rank`, `size` virtual units wide (the shield itself is ~55 % of
 * it, the rest is room for laurels, crown and flames).
 */
export function rankBadge(
  scene: Phaser.Scene,
  x: number,
  y: number,
  size: number,
  rank: RankDef,
  opts: RankBadgeOptions = {},
): Phaser.GameObjects.Container {
  const c = scene.add.container(x, y);
  const s = computeLayout(scene).s;
  const key = rankBadgeTexture(scene, rank, size * s * 1.15);
  if (opts.animate && rank.sparkles >= 2) {
    const halo = glow(scene, 0, 0, size * 0.55, rank.colors.base, 0.45);
    c.add(halo);
    scene.tweens.add({
      targets: halo,
      alpha: 0.2,
      duration: 1200,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
  const img = scene.add.image(0, 0, key).setDisplaySize(size, size);
  c.add(img);
  if (opts.animate) {
    scene.tweens.add({
      targets: img,
      y: -size * 0.03,
      duration: 1400,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
  return c;
}
