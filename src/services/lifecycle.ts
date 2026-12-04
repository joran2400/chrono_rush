import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

type Handler = () => void;

/**
 * App lifecycle bridge: background/foreground (native + browser tab) and the
 * Android back button. Scenes subscribe and unsubscribe on shutdown.
 */
class Lifecycle {
  private pauseHandlers = new Set<Handler>();
  private backHandlers: Handler[] = [];

  install(): void {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.emitPause();
    });
    window.addEventListener('blur', () => this.emitPause());
    if (Capacitor.isNativePlatform()) {
      void App.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) this.emitPause();
      });
      void App.addListener('backButton', () => this.emitBack());
    }
  }

  onPause(h: Handler): () => void {
    this.pauseHandlers.add(h);
    return () => this.pauseHandlers.delete(h);
  }

  /** The most recent subscriber handles the back button (stack). */
  onBack(h: Handler): () => void {
    this.backHandlers.push(h);
    return () => {
      const i = this.backHandlers.lastIndexOf(h);
      if (i >= 0) this.backHandlers.splice(i, 1);
    };
  }

  emitPause(): void {
    for (const h of this.pauseHandlers) h();
  }

  emitBack(): void {
    const h = this.backHandlers[this.backHandlers.length - 1];
    if (h) h();
    else void App.exitApp();
  }
}

export const lifecycle = new Lifecycle();
