/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'live' = AdMob + RevenueCat on native builds, anything else = mock. */
  readonly VITE_MONETIZATION?: string;
  readonly VITE_ADMOB_REWARDED_ANDROID?: string;
  readonly VITE_ADMOB_REWARDED_IOS?: string;
  readonly VITE_ADMOB_TESTING?: string;
  readonly VITE_REVENUECAT_APPLE_KEY?: string;
  readonly VITE_REVENUECAT_GOOGLE_KEY?: string;
}
