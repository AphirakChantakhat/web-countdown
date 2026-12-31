import { ActiveYearInfo, getActiveYearInfo, TimezoneMode } from './YearHelper';

export class TimeSync {
  private timezoneMode: TimezoneMode = 'thailand';
  private yearInfo: ActiveYearInfo;
  private networkOffsetMs = 0;
  private syncedFromNetwork = false;

  // Virtual preview/replay clock override (null = real live wall-clock sync)
  private virtualAnchorPerfMs: number | null = null;
  private virtualAnchorRelativeSec = 0;

  constructor() {
    this.yearInfo = getActiveYearInfo(this.timezoneMode, Date.now());
  }

  public getTimezoneMode(): TimezoneMode {
    return this.timezoneMode;
  }

  public setTimezoneMode(mode: TimezoneMode): ActiveYearInfo {
    this.timezoneMode = mode;
    this.yearInfo = getActiveYearInfo(this.timezoneMode, Date.now() + this.networkOffsetMs);
    return this.yearInfo;
  }

  public getYearInfo(): ActiveYearInfo {
    return this.yearInfo;
  }

  public async calibrate(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 2400);
      const t0 = performance.now();
      const res = await fetch('https://worldtimeapi.org/api/timezone/Asia/Bangkok', {
        signal: controller.signal,
        cache: 'no-store',
      });
      window.clearTimeout(timeout);
      if (!res.ok) return false;

      const data = (await res.json()) as { unixtime?: number; datetime?: string };
      const rtt = performance.now() - t0;
      const serverMs = data.datetime ? Date.parse(data.datetime) : (data.unixtime ?? 0) * 1000;
      if (Number.isFinite(serverMs) && serverMs > 0) {
        this.networkOffsetMs = serverMs + rtt * 0.5 - Date.now();
        this.syncedFromNetwork = true;
        this.yearInfo = getActiveYearInfo(this.timezoneMode, Date.now() + this.networkOffsetMs);
        return true;
      }
    } catch {
      // Gracefully fall back to system clock
    }
    return false;
  }

  public isNetworkSynced(): boolean {
    return this.syncedFromNetwork;
  }

  public isPreviewTimeActive(): boolean {
    return this.virtualAnchorPerfMs !== null;
  }

  public setVirtualRelativeSeconds(relativeSeconds: number): void {
    this.virtualAnchorPerfMs = performance.now();
    this.virtualAnchorRelativeSec = relativeSeconds;
  }

  public returnToLiveTime(): void {
    this.virtualAnchorPerfMs = null;
    this.yearInfo = getActiveYearInfo(this.timezoneMode, Date.now() + this.networkOffsetMs);
  }

  /**
   * Returns seconds relative to New Year Midnight (00:00:00 Jan 1 of the active target year).
   * Negative = counting down before midnight; 0+ = seconds elapsed since midnight.
   */
  public getRelativeSeconds(): number {
    if (this.virtualAnchorPerfMs !== null) {
      const elapsedSec = (performance.now() - this.virtualAnchorPerfMs) / 1000;
      return this.virtualAnchorRelativeSec + elapsedSec;
    }
    const nowMs = Date.now() + this.networkOffsetMs;
    return (nowMs - this.yearInfo.targetTimestampMs) / 1000;
  }
}
