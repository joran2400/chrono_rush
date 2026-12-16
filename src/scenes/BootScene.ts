import Phaser from 'phaser';
import { initServices, services } from '../services';
import { computeLayout, createRoot } from '../ui/layout';
import { COLORS } from '../ui/theme';
import { backdrop, label } from '../ui/widgets';

/** Loads settings & services, then shows the menu. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    const layout = computeLayout(this);
    const root = createRoot(this, layout);
    backdrop(this, root, layout.vw, layout.vh);
    root.add(label(this, layout.vw / 2, layout.vh / 2, 'CHRONO RUSH', 80, COLORS.cyan));
    initServices()
      .catch((e) => console.error('Service init failed', e))
      .then(() => services.runSave.load())
      .catch(() => null)
      .then((saved) => {
        // A run left paused (even days ago): straight back into it, paused.
        if (saved) this.scene.start('Game', { resume: saved });
        else this.scene.start('Menu');
      });
  }
}
