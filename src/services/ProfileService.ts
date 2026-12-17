import {
  CHARACTERS_CONFIG,
  claimAdReward,
  creditRun,
  localDay,
  openChest,
  rememberGames,
  sanitizeProfile,
  upgradeCharacter,
  type ChestResult,
  type HeroSort,
  type Profile,
} from '../core/characters';
import { randomSeed, Rng } from '../core/rng';
import type { StorageService } from './StorageService';

const KEY = 'profile.v1';

/** Coins, character collection and selection, persisted locally. */
export class ProfileService {
  private profile: Profile = sanitizeProfile(null);
  private loaded = false;
  private readonly listeners: Array<(p: Profile) => void> = [];

  constructor(
    private readonly storage: StorageService,
    /** Every hero owned on load (test builds, see `testUnlockAll`). */
    private readonly unlockAll = CHARACTERS_CONFIG.testUnlockAll === true,
  ) {}

  async load(): Promise<Profile> {
    if (!this.loaded) {
      this.profile = sanitizeProfile(await this.storage.get<Partial<Profile>>(KEY));
      if (this.unlockAll)
        this.profile = { ...this.profile, owned: CHARACTERS_CONFIG.characters.map((c) => c.id) };
      this.loaded = true;
    }
    return this.profile;
  }

  get current(): Profile {
    return this.profile;
  }

  onChange(cb: (p: Profile) => void): () => void {
    this.listeners.push(cb);
    return () => {
      const i = this.listeners.indexOf(cb);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  async select(id: string): Promise<void> {
    await this.load();
    if (!this.profile.owned.includes(id)) return;
    await this.commit({ ...this.profile, selected: id });
  }

  /** Coins earned by a finished run (daily cap applied). */
  async creditRun(stats: {
    successes: number;
    survived: number;
  }): Promise<{ earned: number; capped: boolean }> {
    await this.load();
    const r = creditRun(this.profile, stats, localDay());
    await this.commit(r.profile);
    return { earned: r.earned, capped: r.capped };
  }

  async openChest(chestId: string): Promise<ChestResult | null> {
    await this.load();
    const r = openChest(this.profile, chestId, new Rng(randomSeed()));
    if (!r) return null;
    await this.commit(r.profile);
    return r.result;
  }

  /** Upgrades a character one level (cards + coins); false if not possible. */
  async upgrade(id: string): Promise<boolean> {
    await this.load();
    const p = upgradeCharacter(this.profile, id);
    if (!p) return false;
    await this.commit(p);
    return true;
  }

  /** Remembers the hero grid sort order. */
  async setHeroSort(mode: HeroSort): Promise<void> {
    await this.load();
    if (mode !== this.profile.heroSort) await this.commit({ ...this.profile, heroSort: mode });
  }

  /** Remembers the mini-games of a run (variety across runs, first-time intros). */
  async rememberGames(played: readonly string[]): Promise<void> {
    await this.load();
    if (played.length) await this.commit(rememberGames(this.profile, played));
  }

  /** A mini-game won at a high enough level: playable in the sandbox from now on. */
  async unlockSandbox(gameId: string): Promise<void> {
    await this.load();
    if (this.profile.sandbox.includes(gameId)) return;
    await this.commit({ ...this.profile, sandbox: [...this.profile.sandbox, gameId] });
  }

  /** Coins for a rewarded ad watched from the shop; 0 when the daily quota is used. */
  async claimAd(): Promise<number> {
    await this.load();
    const r = claimAdReward(this.profile, localDay());
    if (!r) return 0;
    await this.commit(r.profile);
    return r.earned;
  }

  /** Purchased coins: never capped. */
  async addCoins(n: number): Promise<void> {
    await this.load();
    await this.commit({ ...this.profile, coins: this.profile.coins + n });
  }

  /** Spends coins (e.g. a coin revive); false, and nothing spent, if too poor. */
  async spendCoins(n: number): Promise<boolean> {
    await this.load();
    if (!(n >= 0) || this.profile.coins < n) return false;
    await this.commit({ ...this.profile, coins: this.profile.coins - n });
    return true;
  }

  private async commit(p: Profile): Promise<void> {
    this.profile = p;
    await this.storage.set(KEY, p);
    for (const l of this.listeners.slice()) l(p);
  }
}
