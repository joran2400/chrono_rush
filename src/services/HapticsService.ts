import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import type { HapticKind } from '../minigames/sdk/types';

/** Haptic feedback (Capacitor Haptics; navigator.vibrate on the web). */
export class HapticsService {
  enabled = true;

  impact(kind: HapticKind): void {
    if (!this.enabled) return;
    const style =
      kind === 'light'
        ? ImpactStyle.Light
        : kind === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Heavy;
    Haptics.impact({ style }).catch(() => {});
  }

  warning(): void {
    if (!this.enabled) return;
    Haptics.notification({ type: NotificationType.Warning }).catch(() => {});
  }
}
