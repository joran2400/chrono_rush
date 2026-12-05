import Phaser from 'phaser';
import {
  canUpgrade,
  CHARACTERS,
  characterById,
  levelOf,
  upgradeCost,
  type CharacterDef,
} from '../core/characters';
import { getLang, t } from '../core/i18n';
import { mix } from '../minigames/sdk/palette';
import { services } from '../services';
import { CharacterView, RARITY_COLORS } from '../ui/CharacterView';
import { coinChip, coinIcon, powerLines } from '../ui/economy';
import { makeScreen } from '../ui/screen';
import { COLORS, css } from '../ui/theme';
import { Button, confetti, glow, label } from '../ui/widgets';

/**
 * Character selection, shown before every run. Locked characters appear as
 * silhouettes; owned ones show their level and can be upgraded with the cards
 * from duplicates + coins.
 */
export class HeroesScene extends Phaser.Scene {
  constructor() {
    super('Heroes');
  }

  create(): void {
    const { root, layout, top } = makeScreen(this, t('heroes.title'));
    const { vw, vh, safeBottom, safeTop } = layout;
    root.add(coinChip(this, vw - 120, safeTop + 175));

    let focused = characterById(services.profile.current.selected);
    const owns = (id: string) => services.profile.current.owned.includes(id);

    // --- preview -------------------------------------------------------------
    const previewY = top + 125;
    const halo = glow(this, vw / 2, previewY, 190, RARITY_COLORS[focused.rarity], 0.45);
    root.add(halo);
    const podium = this.add.graphics();
    podium.fillStyle(0x000000, 0.25);
    podium.fillEllipse(vw / 2, previewY + 78, 220, 44);
    podium.fillStyle(0xffffff, 0.07);
    podium.fillEllipse(vw / 2, previewY + 72, 200, 36);
    root.add(podium);
    let preview: CharacterView | null = null;
    const name = label(this, vw / 2, previewY + 120, '', 42, COLORS.white);
    const rarity = label(this, vw / 2, previewY + 162, '', 24, COLORS.dim);
    const power = label(this, vw / 2, previewY + 208, '', 26, COLORS.white, false);
    power
      .setWordWrapWidth(vw - 120)
      .setLineSpacing(4)
      .setAlign('center');
    root.add([name, rarity, power]);

    // --- upgrade row -----------------------------------------------------------
    const upY = previewY + 300;
    const cardsBar = this.add.graphics();
    const cardsTxt = label(this, 200, upY, '', 24, COLORS.white);
    root.add([cardsBar, cardsTxt]);
    const upgrade = new Button(this, vw - 175, upY, 270, 78, '', () => void doUpgrade(), {
      fontSize: 28,
      stroke: COLORS.green,
    });
    upgrade.label.setX(20);
    const upCoin = coinIcon(this, -100, -2, 16);
    upgrade.add(upCoin);
    root.add(upgrade);

    // --- grid ------------------------------------------------------------------
    const cols = 5;
    const gridTop = upY + 90;
    const rows = Math.ceil(CHARACTERS.length / cols);
    const gridBottom = vh - safeBottom - 175;
    const cellW = (vw - 40) / cols;
    const cellH = Math.max(96, Math.min(136, (gridBottom - gridTop) / rows));
    const cards: Array<{ def: CharacterDef; frame: Phaser.GameObjects.Graphics }> = [];
    const drawFrame = (g: Phaser.GameObjects.Graphics, def: CharacterDef, on: boolean) => {
      const owned = owns(def.id);
      const rc = RARITY_COLORS[def.rarity];
      const w = cellW - 12;
      const h = cellH - 12;
      g.clear();
      g.fillStyle(0x000000, 0.25);
      g.fillRoundedRect(-w / 2, -h / 2 + 5, w, h, 20);
      g.fillStyle(owned ? mix(rc, COLORS.panel, 0.75) : COLORS.panel, 1);
      g.fillRoundedRect(-w / 2, -h / 2, w, h, 20);
      g.fillStyle(0xffffff, owned ? 0.07 : 0.03);
      g.fillRoundedRect(-w / 2 + 6, -h / 2 + 5, w - 12, h * 0.36, 14);
      g.lineStyle(on ? 5 : 3, on ? COLORS.white : rc, on ? 1 : owned ? 0.75 : 0.22);
      g.strokeRoundedRect(-w / 2, -h / 2, w, h, 20);
      if (owned && canUpgrade(services.profile.current, def)) {
        g.fillStyle(COLORS.green, 1);
        g.fillCircle(w / 2 - 10, -h / 2 + 10, 11);
        g.fillStyle(0xffffff, 1);
        g.fillTriangle(w / 2 - 16, -h / 2 + 13, w / 2 - 4, -h / 2 + 13, w / 2 - 10, -h / 2 + 4);
      }
    };
    const levelTags = new Map<string, Phaser.GameObjects.Text>();

    const play = new Button(this, vw / 2, vh - safeBottom - 90, 520, 120, '', () => start(), {
      fontSize: 52,
      stroke: COLORS.green,
    });

    const refresh = () => {
      const p = services.profile.current;
      const owned = owns(focused.id);
      const level = levelOf(p, focused.id);
      preview?.destroy();
      preview = new CharacterView(this, vw / 2, previewY, focused, 80, { locked: !owned });
      root.add(preview);
      const rc = RARITY_COLORS[focused.rarity];
      halo.setTint(rc);
      name.setText(owned ? focused.name[getLang()] : '???');
      rarity
        .setText(
          t(`rarity.${focused.rarity}`).toUpperCase() +
            (owned ? `  ·  ${t('heroes.level', { n: level })}` : ''),
        )
        .setColor(css(rc));
      power.setText(owned ? powerLines(focused, level).join('\n') : t('heroes.locked'));
      power.setColor(css(owned ? COLORS.white : COLORS.dim));

      // cards progress + upgrade button
      const cost = upgradeCost(focused, level);
      const have = p.cards[focused.id] ?? 0;
      const bx = 50;
      const bw = 300;
      cardsBar.clear();
      cardsBar.fillStyle(0x000000, 0.35);
      cardsBar.fillRoundedRect(bx, upY - 22, bw, 44, 22);
      if (owned && cost) {
        const k = Math.min(1, have / cost.cards);
        cardsBar.fillStyle(k >= 1 ? COLORS.green : COLORS.blue, 1);
        if (k > 0) cardsBar.fillRoundedRect(bx, upY - 22, Math.max(44, bw * k), 44, 22);
        cardsBar.fillStyle(0xffffff, 0.2);
        if (k > 0) cardsBar.fillRoundedRect(bx + 8, upY - 17, Math.max(28, bw * k - 16), 10, 5);
        cardsTxt.setText(t('heroes.cards', { n: have, need: cost.cards }));
      } else if (owned) {
        cardsBar.fillStyle(COLORS.yellow, 1);
        cardsBar.fillRoundedRect(bx, upY - 22, bw, 44, 22);
        cardsTxt.setText(t('heroes.max'));
      } else {
        cardsTxt.setText('');
      }
      cardsTxt.setX(bx + bw / 2).setColor(css(owned && !cost ? COLORS.bg : COLORS.white));
      cardsBar.setVisible(owned);
      cardsTxt.setVisible(owned);
      upgrade.setVisible(owned && !!cost);
      if (cost) {
        upgrade.setLabel(String(cost.coins));
        upgrade.setEnabled(canUpgrade(p, focused));
      }

      play.setLabel(t('heroes.play'));
      play.setEnabled(owned);
      for (const c of cards) drawFrame(c.frame, c.def, c.def.id === focused.id);
      for (const [id, tag] of levelTags) tag.setText(owns(id) ? String(levelOf(p, id)) : '');
    };

    CHARACTERS.forEach((def, i) => {
      const x = 20 + cellW / 2 + (i % cols) * cellW;
      const y = gridTop + cellH / 2 + Math.floor(i / cols) * cellH;
      const owned = owns(def.id);
      const frame = this.add.graphics().setPosition(x, y);
      const view = new CharacterView(this, x, y - 2, def, Math.min(36, cellH * 0.28), {
        locked: !owned,
        animate: false,
      });
      const tag = label(this, x - cellW / 2 + 24, y + cellH / 2 - 28, '', 20, COLORS.white);
      tag.setShadow(0, 2, 'rgba(0,0,0,0.6)', 3, false, true);
      levelTags.set(def.id, tag);
      const zone = this.add.zone(x, y, cellW - 8, cellH - 8).setInteractive();
      zone.on('pointerdown', () => {
        focused = def;
        services.audio.play('tap');
        refresh();
      });
      root.add([frame, view, tag, zone]);
      cards.push({ def, frame });
    });
    root.add(
      label(
        this,
        vw / 2,
        gridTop + rows * cellH + 18,
        t('heroes.owned', { n: services.profile.current.owned.length, total: CHARACTERS.length }),
        24,
        COLORS.dim,
        false,
      ),
    );
    root.add(play);

    const doUpgrade = async () => {
      const ok = await services.profile.upgrade(focused.id);
      if (!ok || !this.sys.isActive()) return;
      services.audio.play('continue');
      services.haptics.impact('heavy');
      const level = levelOf(services.profile.current, focused.id);
      refresh();
      preview?.cheer();
      confetti(this, root, vw, vh);
      const msg = label(
        this,
        vw / 2,
        previewY - 120,
        t('heroes.upgraded', { n: level }),
        54,
        COLORS.yellow,
      );
      msg.setShadow(0, 4, 'rgba(0,0,0,0.5)', 6, false, true);
      msg.setScale(0.3);
      root.add(msg);
      this.tweens.add({ targets: msg, scale: 1, duration: 300, ease: 'Back.easeOut' });
      this.tweens.add({
        targets: msg,
        alpha: 0,
        y: msg.y - 50,
        delay: 1100,
        duration: 400,
        onComplete: () => msg.destroy(),
      });
    };

    const start = () => {
      if (!owns(focused.id)) return;
      void services.profile.select(focused.id).then(() => this.scene.start('Game'));
    };
    refresh();
  }
}
