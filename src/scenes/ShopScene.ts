import Phaser from 'phaser';
import { t } from '../core/i18n';
import { makeScreen } from '../ui/screen';
import { COLORS } from '../ui/theme';
import { label } from '../ui/widgets';

/**
 * Empty in v1. Planned (architecture ready through MonetizationService):
 * cosmetics, remove ads, season pass, premium mini-games, extra free skips.
 */
export class ShopScene extends Phaser.Scene {
  constructor() {
    super('Shop');
  }

  create(): void {
    const { root, layout, top } = makeScreen(this, t('shop.title'));
    const { vw } = layout;
    // Vector "gem" icon (no emoji: rendering differs between devices).
    const gem = this.add.graphics();
    gem.fillStyle(COLORS.magenta, 1);
    gem.fillPoints(
      [
        { x: 0, y: -90 },
        { x: 80, y: -20 },
        { x: 0, y: 100 },
        { x: -80, y: -20 },
      ],
      true,
    );
    gem.fillStyle(COLORS.white, 0.35);
    gem.fillPoints(
      [
        { x: 0, y: -90 },
        { x: 80, y: -20 },
        { x: 0, y: -10 },
        { x: -80, y: -20 },
      ],
      true,
    );
    gem.setPosition(vw / 2, top + 260);
    root.add(gem);
    this.tweens.add({
      targets: gem,
      y: gem.y - 16,
      duration: 1000,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    const txt = label(this, vw / 2, top + 460, t('shop.soon'), 34, COLORS.dim, false);
    txt.setWordWrapWidth(vw - 140);
    root.add(txt);
  }
}
