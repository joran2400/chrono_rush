import type { Fx } from '../ui/MiniGameHost';

/**
 * Global feedback hooks (sound + haptics) given to mini-games. Real
 * implementations are plugged in by AudioService / HapticsService.
 */
export const fx: Fx = {
  sfx: () => {},
  haptic: () => {},
};
