import { Capacitor } from '@capacitor/core';
import {
  PRODUCTS,
  type AdPlacement,
  type AdResult,
  type MonetizationService,
  type Product,
  type ProductId,
  type PurchaseResult,
} from './MonetizationService';

/**
 * Real monetization: AdMob rewarded ads + RevenueCat in-app purchases.
 * Ready to plug in (see README § Monétisation): fill the ids in .env and set
 * VITE_MONETIZATION=live. Plugins are imported lazily so web/dev builds never
 * touch the native SDKs.
 */
export interface LiveMonetizationConfig {
  admob: {
    rewardedAndroid: string;
    rewardedIos: string;
    /** Use Google test ads (always true until the store release). */
    testing: boolean;
  };
  revenueCat: { appleApiKey: string; googleApiKey: string };
}

/** Google's public test ad units: safe to ship in debug builds. */
export const ADMOB_TEST_IDS = {
  rewardedAndroid: 'ca-app-pub-3940256099942544/5224354917',
  rewardedIos: 'ca-app-pub-3940256099942544/1712485313',
};

export function liveConfigFromEnv(): LiveMonetizationConfig {
  const env = import.meta.env;
  return {
    admob: {
      rewardedAndroid: env.VITE_ADMOB_REWARDED_ANDROID || ADMOB_TEST_IDS.rewardedAndroid,
      rewardedIos: env.VITE_ADMOB_REWARDED_IOS || ADMOB_TEST_IDS.rewardedIos,
      testing: env.VITE_ADMOB_TESTING !== 'false',
    },
    revenueCat: {
      appleApiKey: env.VITE_REVENUECAT_APPLE_KEY || '',
      googleApiKey: env.VITE_REVENUECAT_GOOGLE_KEY || '',
    },
  };
}

type AdMobModule = typeof import('@capacitor-community/admob');
type PurchasesModule = typeof import('@revenuecat/purchases-capacitor');

export class AdMobRevenueCatMonetization implements MonetizationService {
  private admob?: AdMobModule;
  private rc?: PurchasesModule;
  private adLoaded = false;
  private loading?: Promise<void>;
  private readonly products = new Map<ProductId, Product & { raw: unknown }>();

  constructor(private readonly cfg: LiveMonetizationConfig) {}

  private get platform(): 'ios' | 'android' | 'web' {
    return Capacitor.getPlatform() as 'ios' | 'android' | 'web';
  }

  async init(): Promise<void> {
    if (this.platform === 'web') return;
    // --- Ads: consent (GDPR / UMP), App Tracking Transparency, SDK init.
    try {
      this.admob = await import('@capacitor-community/admob');
      const { AdMob } = this.admob;
      const consent = await AdMob.requestConsentInfo();
      if (
        consent.isConsentFormAvailable &&
        consent.status === this.admob.AdmobConsentStatus.REQUIRED
      ) {
        await AdMob.showConsentForm();
      }
      if (this.platform === 'ios') await AdMob.requestTrackingAuthorization();
      await AdMob.initialize({ initializeForTesting: this.cfg.admob.testing });
      void this.preload();
    } catch (e) {
      console.warn('[monetization] AdMob unavailable', e);
    }
    // --- Purchases.
    try {
      const apiKey =
        this.platform === 'ios'
          ? this.cfg.revenueCat.appleApiKey
          : this.cfg.revenueCat.googleApiKey;
      if (!apiKey) return;
      this.rc = await import('@revenuecat/purchases-capacitor');
      await this.rc.Purchases.configure({ apiKey });
      const { products } = await this.rc.Purchases.getProducts({
        productIdentifiers: Object.values(PRODUCTS),
        type: this.rc.PRODUCT_CATEGORY.NON_SUBSCRIPTION,
      });
      for (const p of products) {
        this.products.set(p.identifier as ProductId, {
          id: p.identifier as ProductId,
          price: p.priceString,
          title: p.title,
          raw: p,
        });
      }
    } catch (e) {
      console.warn('[monetization] RevenueCat unavailable', e);
    }
  }

  private preload(): Promise<void> {
    if (!this.admob || this.adLoaded) return Promise.resolve();
    this.loading ??= this.admob.AdMob.prepareRewardVideoAd({
      adId: this.platform === 'ios' ? this.cfg.admob.rewardedIos : this.cfg.admob.rewardedAndroid,
      isTesting: this.cfg.admob.testing,
    })
      .then(() => {
        this.adLoaded = true;
      })
      .catch(() => {
        this.adLoaded = false;
      })
      .finally(() => {
        this.loading = undefined;
      });
    return this.loading;
  }

  async isRewardedAdReady(_placement: AdPlacement): Promise<boolean> {
    return this.adLoaded;
  }

  async showRewardedAd(_placement: AdPlacement): Promise<AdResult> {
    if (!this.admob) return 'failed';
    if (!this.adLoaded) await this.preload();
    if (!this.adLoaded) return 'failed';
    this.adLoaded = false;
    try {
      // Resolves only when the reward is earned; closing early rejects.
      await this.admob.AdMob.showRewardVideoAd();
      return 'rewarded';
    } catch {
      return 'dismissed';
    } finally {
      void this.preload();
    }
  }

  async getProduct(id: ProductId): Promise<Product | null> {
    const p = this.products.get(id);
    return p ? { id: p.id, price: p.price, title: p.title } : null;
  }

  async purchase(id: ProductId): Promise<PurchaseResult> {
    const p = this.products.get(id);
    if (!this.rc || !p) return 'failed';
    try {
      await this.rc.Purchases.purchaseStoreProduct({ product: p.raw as never });
      return 'purchased';
    } catch (e) {
      return (e as { userCancelled?: boolean }).userCancelled ? 'cancelled' : 'failed';
    }
  }

  async hasEntitlement(id: ProductId): Promise<boolean> {
    if (!this.rc) return false;
    try {
      const { customerInfo } = await this.rc.Purchases.getCustomerInfo();
      return customerInfo.allPurchasedProductIdentifiers.includes(id);
    } catch {
      return false;
    }
  }
}
