/**
 * Monetization abstraction. The game only talks to this interface:
 *  - rewarded ad  -> "continue" (+adSeconds), later: free skip;
 *  - in-app purchase -> "continue" (+purchaseSeconds), later: remove ads,
 *    cosmetics, season pass, premium mini-games, extra skips.
 * v1 ships the mock; AdMob / RevenueCat implementations are ready to plug in
 * (see AdMobRevenueCatMonetization.ts and README § Monétisation).
 */
export type AdPlacement = 'continue' | 'freeSkip' | 'coins';
export type AdResult = 'rewarded' | 'dismissed' | 'failed';
export type PurchaseResult = 'purchased' | 'cancelled' | 'failed';

/** Product ids, identical in App Store Connect, Google Play and RevenueCat. */
export const PRODUCTS = {
  continue: 'chrono_continue',
  removeAds: 'chrono_remove_ads',
  coinsSmall: 'coins_small',
  coinsMedium: 'coins_medium',
  coinsLarge: 'coins_large',
} as const;
export type ProductId = (typeof PRODUCTS)[keyof typeof PRODUCTS];

export interface Product {
  id: ProductId;
  /** Localized price string from the store, e.g. "0,99 €". */
  price: string;
  title: string;
}

export interface MonetizationService {
  init(): Promise<void>;
  isRewardedAdReady(placement: AdPlacement): Promise<boolean>;
  showRewardedAd(placement: AdPlacement): Promise<AdResult>;
  getProduct(id: ProductId): Promise<Product | null>;
  purchase(id: ProductId): Promise<PurchaseResult>;
  /** Non-consumable entitlements (e.g. remove ads). */
  hasEntitlement(id: ProductId): Promise<boolean>;
}

/** Local mock: ads "play" for a short delay, purchases always succeed. */
export class MockMonetization implements MonetizationService {
  private readonly owned = new Set<ProductId>();

  constructor(
    private readonly adDelayMs = 900,
    private readonly outcome: { ad: AdResult; purchase: PurchaseResult } = {
      ad: 'rewarded',
      purchase: 'purchased',
    },
  ) {}

  async init(): Promise<void> {}

  async isRewardedAdReady(_placement: AdPlacement): Promise<boolean> {
    return this.outcome.ad !== 'failed';
  }

  async showRewardedAd(_placement: AdPlacement): Promise<AdResult> {
    await new Promise((r) => setTimeout(r, this.adDelayMs));
    return this.outcome.ad;
  }

  async getProduct(id: ProductId): Promise<Product | null> {
    const prices: Record<ProductId, string> = {
      chrono_continue: '0,99 €',
      chrono_remove_ads: '2,99 €',
      coins_small: '0,99 €',
      coins_medium: '2,99 €',
      coins_large: '6,99 €',
    };
    return { id, price: prices[id], title: id };
  }

  async purchase(id: ProductId): Promise<PurchaseResult> {
    await new Promise((r) => setTimeout(r, this.adDelayMs / 2));
    if (this.outcome.purchase === 'purchased' && id === PRODUCTS.removeAds) this.owned.add(id);
    return this.outcome.purchase;
  }

  async hasEntitlement(id: ProductId): Promise<boolean> {
    return this.owned.has(id);
  }
}
