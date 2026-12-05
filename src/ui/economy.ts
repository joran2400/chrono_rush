import Phaser from 'phaser';
import { perksFor, type CharacterDef, type ChestDef } from '../core/characters';
import { t } from '../core/i18n';
import { mix } from '../minigames/sdk/palette';
import { services } from '../services';
import { paletteColor } from './CharacterView';
import { COLORS } from './theme';
import { label } from './widgets';

/** Human-readable powers of a character. */
export function powerLines(def: CharacterDef, level = 1): string[] {
  const p = perksFor(def, level);
  const out: string[] = [];
  if (p.revives) out.push(t('power.revive', { n: p.reviveSeconds ?? 0 }));
  if (p.startBonus) out.push(t('power.startBonus', { n: p.startBonus }));
  if (p.gainMultiplier && p.gainMultiplier !== 1)
    out.push(t('power.gainMultiplier', { n: Math.round((p.gainMultiplier - 1) * 100) }));
  if (p.penaltyMultiplier && p.penaltyMultiplier !== 1)
    out.push(t('power.penaltyMultiplier', { n: Math.round((1 - p.penaltyMultiplier) * 100) }));
  if (p.freeSkips) out.push(t('power.freeSkips', { n: p.freeSkips }));
  if (p.shields) out.push(t('power.shields', { n: p.shields }));
  return out.length ? out : [t('heroes.noPower')];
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
