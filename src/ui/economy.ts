import Phaser from 'phaser';
import { perksFor, type CharacterDef, type ChestDef, type Rarity } from '../core/characters';
import { t } from '../core/i18n';
import { mix } from '../minigames/sdk/palette';
import { services } from '../services';
import { paletteColor, RARITY_COLORS, rainbow, rarityAccent } from './CharacterView';
import { COLORS, css } from './theme';
import { label } from './widgets';

/** Human-readable powers of a character. */
export function powerLines(def: CharacterDef, level = 1): string[] {
  const p = perksFor(def, level);
  const out: string[] = [];
  if (p.revives)
    out.push(
      p.revives > 1
        ? t('heroes.revives', { k: p.revives, n: p.reviveSeconds ?? 0 })
        : t('power.revive', { n: p.reviveSeconds ?? 0 }),
    );
  if (p.startBonus) out.push(t('power.startBonus', { n: p.startBonus }));
  if (p.gainMultiplier && p.gainMultiplier !== 1)
    out.push(t('power.gainMultiplier', { n: Math.round((p.gainMultiplier - 1) * 100) }));
  if (p.penaltyMultiplier && p.penaltyMultiplier !== 1)
    out.push(t('power.penaltyMultiplier', { n: Math.round((1 - p.penaltyMultiplier) * 100) }));
  if (p.freeSkips) out.push(t('power.freeSkips', { n: p.freeSkips }));
  if (p.shields) out.push(t('power.shields', { n: p.shields }));
  return out.length ? out : [t('heroes.noPower')];
}

export interface StatRow {
  key: string;
  /** Short stat name ("Gain de temps"). */
  label: string;
  /** Formatted value ("+8 %"). */
  value: string;
}

/** Compact stat table of a character at a level (upgrade screen: old -> new). */
export function statRows(def: CharacterDef, level = 1): StatRow[] {
  const p = perksFor(def, level);
  const rows: StatRow[] = [];
  const add = (key: string, value: string) =>
    rows.push({ key, label: t(`heroes.stat.${key}`), value });
  if (p.revives) add('revive', `+${p.reviveSeconds ?? 0} s`);
  if (p.startBonus) add('startBonus', `+${p.startBonus} s`);
  if (p.gainMultiplier && p.gainMultiplier !== 1)
    add('gain', `+${Math.round((p.gainMultiplier - 1) * 100)} %`);
  if (p.penaltyMultiplier && p.penaltyMultiplier !== 1)
    add('penalty', `−${Math.round((1 - p.penaltyMultiplier) * 100)} %`);
  if (p.freeSkips) add('skips', String(p.freeSkips));
  if (p.shields) add('shields', String(p.shields));
  return rows;
}

/**
 * What the next upgrade changes: one line per stat, "Temps gagné +4 % → +5 %"
 * (`changed` = the stat improves at `level + 1`).
 */
export function upgradePreview(
  def: CharacterDef,
  level: number,
): Array<{ text: string; changed: boolean }> {
  const now = new Map(statRows(def, level).map((r) => [r.key, r.value]));
  return statRows(def, level + 1).map((r) => {
    const old = now.get(r.key);
    const changed = old !== r.value;
    return {
      text: changed ? `${r.label} ${old ?? '0'} → ${r.value}` : `${r.label} ${r.value}`,
      changed,
    };
  });
}

/** "12 %", "2,5 %", "0,5 %": chest odds with a decimal only when needed. */
export function percent(x: number, lang: 'fr' | 'en' = 'fr'): string {
  const v = x * 100;
  const s =
    v >= 10 || Number.isInteger(Math.round(v * 10) / 10) ? String(Math.round(v)) : v.toFixed(1);
  return `${lang === 'fr' ? s.replace('.', ',') : s}%`;
}

/** Vector gold coin. */
export function coinIcon(scene: Phaser.Scene, x: number, y: number, r = 18) {
  const g = scene.add.graphics();
  g.fillStyle(0x000000, 0.25);
  g.fillCircle(0, r * 0.18, r);
  g.fillStyle(0xd99a1e, 1);
  g.fillCircle(0, 0, r);
  g.fillStyle(COLORS.yellow, 1);
  g.fillCircle(0, -r * 0.08, r * 0.86);
  g.fillStyle(0xd99a1e, 1);
  g.fillRoundedRect(-r * 0.14, -r * 0.5, r * 0.28, r * 0.86, r * 0.1);
  g.fillStyle(0xffffff, 0.45);
  g.fillEllipse(-r * 0.35, -r * 0.4, r * 0.6, r * 0.34);
  g.setPosition(x, y);
  return g;
}

/** Coin balance pill that updates itself. */
export function coinChip(scene: Phaser.Scene, x: number, y: number) {
  const c = scene.add.container(x, y);
  const bg = scene.add.graphics();
  bg.fillStyle(0x000000, 0.3);
  bg.fillRoundedRect(-90, -28, 180, 56, 28);
  const txt = label(scene, 16, 0, '', 32, COLORS.yellow).setOrigin(0.5);
  c.add([bg, coinIcon(scene, -56, 0, 20), txt]);
  const set = () => txt.setText(String(services.profile.current.coins));
  set();
  const off = services.profile.onChange(() => {
    if (c.active) {
      set();
      scene.tweens.add({ targets: c, scale: 1.12, duration: 90, yoyo: true });
    }
  });
  scene.events.once('shutdown', off);
  return c;
}

/** Vector treasure chest; `lid` is exposed for the opening animation. */
export function chestView(scene: Phaser.Scene, x: number, y: number, chest: ChestDef, size = 1) {
  const color = paletteColor(chest.color);
  const dark = mix(color, 0x000000, 0.4);
  const c = scene.add.container(x, y);
  const body = scene.add.graphics();
  body.fillStyle(0x000000, 0.28);
  body.fillEllipse(0, 70, 190, 30);
  body.fillStyle(dark, 1);
  body.fillRoundedRect(-90, -10, 180, 80, 14);
  body.fillStyle(color, 1);
  body.fillRoundedRect(-82, -4, 164, 66, 10);
  body.fillStyle(dark, 1);
  body.fillRect(-90, 18, 180, 10);
  body.fillStyle(0xffffff, 0.18);
  body.fillRoundedRect(-74, 0, 148, 14, 6);
  const lid = scene.add.graphics();
  lid.fillStyle(dark, 1);
  lid.fillRoundedRect(-94, -62, 188, 60, { tl: 40, tr: 40, bl: 8, br: 8 });
  lid.fillStyle(color, 1);
  lid.fillRoundedRect(-86, -56, 172, 48, { tl: 34, tr: 34, bl: 6, br: 6 });
  lid.fillStyle(0xffffff, 0.22);
  lid.fillRoundedRect(-70, -50, 140, 14, 7);
  const lock = scene.add.graphics();
  lock.fillStyle(COLORS.yellow, 1);
  lock.fillRoundedRect(-16, -22, 32, 36, 8);
  lock.fillStyle(dark, 1);
  lock.fillCircle(0, -8, 6);
  lock.fillRect(-3, -6, 6, 12);
  c.add([body, lid, lock]);
  c.setScale(size);
  return { container: c, lid, lock };
}

/**
 * Rounded card with a real gradient (rarity-tinted), drop shadow and a
 * rarity-colored border (rainbow for "ultimate"), generated once per size with
 * the 2D canvas API. Display it with `setDisplaySize(w + 2 * CARD_PAD, h + 2 * CARD_PAD)`.
 */
export const CARD_PAD = 14;
export function rarityCardTexture(
  scene: Phaser.Scene,
  rarity: Rarity,
  w: number,
  h: number,
  radius: number,
  locked = false,
): string {
  const key = `cr-card-${rarity}-${locked ? 1 : 0}-${Math.round(w)}x${Math.round(h)}-${radius}`;
  if (scene.textures.exists(key)) return key;
  const k = 2;
  const pad = CARD_PAD;
  const tex = scene.textures.createCanvas(
    key,
    Math.ceil((w + pad * 2) * k),
    Math.ceil((h + pad * 2) * k),
  );
  if (!tex) return key;
  const ctx = tex.getContext();
  ctx.scale(k, k);
  const rc = RARITY_COLORS[rarity];
  const acc = rarityAccent(rarity);
  const path = (inset: number) => {
    ctx.beginPath();
    roundRectPath(
      ctx,
      pad + inset,
      pad + inset,
      w - inset * 2,
      h - inset * 2,
      Math.max(2, radius - inset),
    );
  };
  // body + shadow
  const body = ctx.createLinearGradient(0, pad, 0, pad + h);
  if (locked) {
    body.addColorStop(0, css(mix(rc, COLORS.panel, 0.86)));
    body.addColorStop(1, css(mix(COLORS.bg, 0x000000, 0.15)));
  } else {
    body.addColorStop(0, css(mix(rc, COLORS.panel, 0.42)));
    body.addColorStop(0.55, css(mix(acc, COLORS.panel, 0.66)));
    body.addColorStop(1, css(mix(acc, COLORS.bg, 0.8)));
  }
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 6;
  path(0);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.restore();
  // soft light from the top
  const shine = ctx.createRadialGradient(pad + w * 0.3, pad, 0, pad + w * 0.3, pad, h * 0.9);
  shine.addColorStop(0, `rgba(255,255,255,${locked ? 0.06 : 0.22})`);
  shine.addColorStop(1, 'rgba(255,255,255,0)');
  path(0);
  ctx.fillStyle = shine;
  ctx.fill();
  // border
  const bw = Math.max(3, Math.min(6, w / 34));
  let stroke: CanvasGradient | string;
  if (rarity === 'ultimate' && !locked) {
    const g = ctx.createLinearGradient(pad, pad, pad + w, pad + h);
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, css(rainbow(i / 6)));
    stroke = g;
  } else {
    const g = ctx.createLinearGradient(0, pad, 0, pad + h);
    g.addColorStop(0, css(mix(rc, 0xffffff, 0.25)));
    g.addColorStop(1, css(acc));
    stroke = locked ? `rgba(${(rc >> 16) & 255},${(rc >> 8) & 255},${rc & 255},0.3)` : g;
  }
  path(bw / 2);
  ctx.lineWidth = bw;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  path(bw + 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = `rgba(255,255,255,${locked ? 0.05 : 0.18})`;
  ctx.stroke();
  tex.refresh();
  return key;
}

/** Rounded rectangle path (no CanvasRenderingContext2D.roundRect: older WebViews). */
function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
