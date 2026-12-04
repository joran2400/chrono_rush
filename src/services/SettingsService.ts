import type { Lang } from '../minigames/sdk/types';
import type { StorageService } from './StorageService';

export interface Settings {
  sound: boolean;
  music: boolean;
  haptics: boolean;
  lang: Lang;
}

const KEY = 'settings.v1';

export class SettingsService {
  private value: Settings;
  private readonly listeners: Array<(s: Settings) => void> = [];

  constructor(
    private readonly storage: StorageService,
    defaults: Settings,
  ) {
    this.value = { ...defaults };
  }

  async load(): Promise<Settings> {
    const saved = await this.storage.get<Partial<Settings>>(KEY);
    if (saved) this.value = { ...this.value, ...saved };
    return this.value;
  }

  get(): Settings {
    return { ...this.value };
  }

  async update(patch: Partial<Settings>): Promise<Settings> {
    this.value = { ...this.value, ...patch };
    await this.storage.set(KEY, this.value);
    for (const l of this.listeners) l(this.get());
    return this.get();
  }

  onChange(cb: (s: Settings) => void): void {
    this.listeners.push(cb);
  }
}
