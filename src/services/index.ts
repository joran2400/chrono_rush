import { detectLang, setLang } from '../core/i18n';
import { Capacitor } from '@capacitor/core';
import { AdMobRevenueCatMonetization, liveConfigFromEnv } from './AdMobRevenueCatMonetization';
import { LocalAnalytics, type AnalyticsService } from './AnalyticsService';
import { AudioService } from './AudioService';
import { fx } from './fx';
import { HapticsService } from './HapticsService';
import { LocalLeaderboard, type LeaderboardService } from './LeaderboardService';
import { MockMonetization, type MonetizationService } from './MonetizationService';
import { ProfileService } from './ProfileService';
import { RunSaveService } from './RunSaveService';
import { SettingsService } from './SettingsService';
import { StatsService } from './StatsService';
import { PreferencesStorage, type StorageService } from './StorageService';

/**
 * Service locator. Swap implementations here (e.g. real AdMob/RevenueCat,
 * Game Center leaderboard) without touching the scenes.
 */
export interface Services {
  storage: StorageService;
  settings: SettingsService;
  leaderboard: LeaderboardService;
  analytics: AnalyticsService;
  monetization: MonetizationService;
  audio: AudioService;
  haptics: HapticsService;
  profile: ProfileService;
  stats: StatsService;
  runSave: RunSaveService;
}

const storage = new PreferencesStorage();

export const services: Services = {
  storage,
  settings: new SettingsService(storage, {
    sound: true,
    music: true,
    haptics: true,
    lang: detectLang(),
  }),
  leaderboard: new LocalLeaderboard(storage),
  analytics: new LocalAnalytics(import.meta.env.DEV),
  monetization:
    import.meta.env.VITE_MONETIZATION === 'live' && Capacitor.isNativePlatform()
      ? new AdMobRevenueCatMonetization(liveConfigFromEnv())
      : new MockMonetization(),
  audio: new AudioService(),
  haptics: new HapticsService(),
  profile: new ProfileService(storage),
  stats: new StatsService(storage),
  runSave: new RunSaveService(storage),
};

// Mini-games get their feedback through these hooks.
fx.sfx = (name) => services.audio.play(name);
fx.haptic = (kind) => services.haptics.impact(kind);

export async function initServices(): Promise<void> {
  const s = await services.settings.load();
  const apply = (ns: typeof s) => {
    setLang(ns.lang);
    services.audio.setSound(ns.sound);
    services.audio.setMusic(ns.music);
    services.haptics.enabled = ns.haptics;
  };
  apply(s);
  await services.profile.load();
  await services.stats.load();
  services.settings.onChange(apply);
  services.audio.install();
  // Ads/IAP init must never block the game start.
  void services.monetization.init().catch((e) => console.warn('monetization init failed', e));
}
