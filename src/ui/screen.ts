import Phaser from 'phaser';
import { t } from '../core/i18n';
import { lifecycle } from '../services/lifecycle';
import { computeLayout, createRoot, type Layout } from './layout';
import { COLORS } from './theme';
import { backdrop, Button, label } from './widgets';

export interface Screen {
  root: Phaser.GameObjects.Container;
  layout: Layout;
  /** Y (virtual) where the content can start below the header. */
  top: number;
}

/**
 * Standard menu screen: backdrop, title, back button (also bound to the
 * Android back button). `back` defaults to the main menu.
 */
export function makeScreen(
  scene: Phaser.Scene,
  title: string,
  back: () => void = () => scene.scene.start('Menu'),
): Screen {
  const layout = computeLayout(scene);
  const root = createRoot(scene, layout);
  backdrop(scene, root, layout.vw, layout.vh);
  const y = layout.safeTop + 80;
  root.add(new Button(scene, 90, y, 130, 80, '←', back, { fontSize: 44, stroke: COLORS.purple }));
  root.add(label(scene, layout.vw / 2 + 40, y, title, 50, COLORS.white));
  const off = lifecycle.onBack(back);
  scene.events.once('shutdown', off);
  return { root, layout, top: y + 90 };
}

/** Back-compat helper for the "back" label. */
export const backLabel = () => t('common.back');
