import { detectLang, setLang } from '../core/i18n';
import { LocalAnalytics, type AnalyticsService } from './AnalyticsService';
import { LocalLeaderboard, type LeaderboardService } from './LeaderboardService';
import { MockMonetization, type MonetizationService } from './MonetizationService';
import { SettingsService } from './SettingsService';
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
  monetization: new MockMonetization(),
};

export async function initServices(): Promise<void> {
  const s = await services.settings.load();
  setLang(s.lang);
  services.settings.onChange((ns) => setLang(ns.lang));
  await services.monetization.init();
}
