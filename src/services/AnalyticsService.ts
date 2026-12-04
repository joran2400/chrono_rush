/** Analytics abstraction (Firebase, GameAnalytics... can be plugged later). */
export interface AnalyticsService {
  track(event: string, props?: Record<string, string | number | boolean>): void;
}

/** Keeps the last events in memory and logs them in dev builds. */
export class LocalAnalytics implements AnalyticsService {
  readonly events: Array<{
    event: string;
    props?: Record<string, string | number | boolean>;
    t: number;
  }> = [];

  constructor(private readonly verbose = false) {}

  track(event: string, props?: Record<string, string | number | boolean>): void {
    this.events.push({ event, props, t: Date.now() });
    if (this.events.length > 500) this.events.shift();
    if (this.verbose) console.debug('[analytics]', event, props ?? '');
  }
}
