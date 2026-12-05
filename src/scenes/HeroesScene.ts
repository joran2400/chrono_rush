import Phaser from 'phaser';
import { CHARACTERS, characterById, type CharacterDef } from '../core/characters';
import { getLang, t } from '../core/i18n';
import { mix } from '../minigames/sdk/palette';
import { services } from '../services';
import { CharacterView, RARITY_COLORS } from '../ui/CharacterView';
import { coinChip, powerLines } from '../ui/economy';
import { makeScreen } from '../ui/screen';
import { COLORS, css } from '../ui/theme';
import { Button, label } from '../ui/widgets';

/**
 * Character selection, shown before every run. Locked characters appear as
 * silhouettes; the selected one is saved and plays the run.
 */
export class HeroesScene extends Phaser.Scene {
  constructor() {
    super('Heroes');
  }

  create(): void {
    const { root, layout, top } = makeScreen(this, t('heroes.title'));
    const { vw, vh, safeBottom, safeTop } = layout;
    const profile = services.profile.current;
    root.add(coinChip(this, vw - 120, safeTop + 175));

    let focused = characterById(profile.selected);

    // --- preview -------------------------------------------------------------
    const previewY = top + 150;
    const glow = this.add.graphics();
    root.add(glow);
    let preview: CharacterView | null = null;
    const name = label(this, vw / 2, previewY + 120, '', 44, COLORS.white);
    const rarity = label(this, vw / 2, previewY + 166, '', 26, COLORS.dim);
    const power = label(this, vw / 2, previewY + 214, '', 28, COLORS.white, false);
    power.setWordWrapWidth(vw - 120).setLineSpacing(6);
    root.add([name, rarity, power]);

    // --- grid ------------------------------------------------------------------
    const cols = 4;
    const cellW = (vw - 60) / cols;
    const cellH = 150;
    const gridTop = previewY + 340;
    const cards: Array<{ def: CharacterDef; frame: Phaser.GameObjects.Graphics }> = [];
    const drawFrame = (g: Phaser.GameObjects.Graphics, def: CharacterDef, on: boolean) => {
      const owned = services.profile.current.owned.includes(def.id);
      const rc = RARITY_COLORS[def.rarity];
      g.clear();
      g.fillStyle(0x000000, 0.25);
      g.fillRoundedRect(-cellW / 2 + 8, -cellH / 2 + 12, cellW - 16, cellH - 12, 22);
      g.fillStyle(owned ? mix(rc, COLORS.panel, 0.78) : COLORS.panel, 1);
      g.fillRoundedRect(-cellW / 2 + 8, -cellH / 2 + 6, cellW - 16, cellH - 12, 22);
      g.lineStyle(on ? 6 : 3, on ? COLORS.white : rc, on ? 1 : owned ? 0.7 : 0.25);
      g.strokeRoundedRect(-cellW / 2 + 8, -cellH / 2 + 6, cellW - 16, cellH - 12, 22);
    };

    const play = new Button(this, vw / 2, vh - safeBottom - 90, 520, 120, '', () => start(), {
      fontSize: 52,
      stroke: COLORS.green,
    });

    const refresh = () => {
      const owned = services.profile.current.owned.includes(focused.id);
      preview?.destroy();
      preview = new CharacterView(this, vw / 2, previewY, focused, 88, { locked: !owned });
      root.add(preview);
      const rc = RARITY_COLORS[focused.rarity];
      glow.clear();
      for (let k = 5; k >= 1; k--) {
        glow.fillStyle(rc, 0.05);
        glow.fillCircle(vw / 2, previewY, 60 + k * 22);
      }
      name.setText(owned ? focused.name[getLang()] : '???');
      rarity.setText(t(`rarity.${focused.rarity}`).toUpperCase()).setColor(css(rc));
      power.setText(owned ? powerLines(focused).join('\n') : t('heroes.locked'));
      power.setColor(css(owned ? COLORS.white : COLORS.dim));
      play.setLabel(t('heroes.play'));
      play.setEnabled(owned);
      for (const c of cards) drawFrame(c.frame, c.def, c.def.id === focused.id);
    };

    CHARACTERS.forEach((def, i) => {
      const x = 30 + cellW / 2 + (i % cols) * cellW;
      const y = gridTop + Math.floor(i / cols) * cellH;
      const owned = profile.owned.includes(def.id);
      const frame = this.add.graphics().setPosition(x, y);
      const view = new CharacterView(this, x, y - 4, def, 38, { locked: !owned, animate: false });
      const zone = this.add.zone(x, y, cellW - 10, cellH - 10).setInteractive();
      zone.on('pointerdown', () => {
        focused = def;
        services.audio.play('tap');
        refresh();
      });
      root.add([frame, view, zone]);
      cards.push({ def, frame });
    });
    const ownedCount = profile.owned.length;
    root.add(
      label(
        this,
        vw / 2,
        gridTop + Math.ceil(CHARACTERS.length / cols) * cellH - 30,
        t('heroes.owned', { n: ownedCount, total: CHARACTERS.length }),
        26,
        COLORS.dim,
        false,
      ),
    );
    root.add(play);

    const start = () => {
      if (!services.profile.current.owned.includes(focused.id)) return;
      void services.profile.select(focused.id).then(() => this.scene.start('Game'));
    };
    refresh();
  }
}
