import { ActiveYearInfo } from '../core/YearHelper';

export interface HudCallbacks {
  onEnter: () => void;
  onOpenCustomize: () => void;
  onOpenCharity: () => void;
  onExit: () => void;
  onToggleBgm: () => boolean;
  onToggleBgmPlayPause: () => boolean;
  onRestartBgm: () => void;
  onLiveBgmVolumeChange: (volume: number) => void;
  onToggleMute: () => boolean;
  onReplayCountdown10: () => void;
  onReplayFireworks: () => void;
  onReplayMedia: () => void;
  onReplayText: () => void;
  onReturnLiveTime: () => void;
  onClarityChange: (value: number) => void;
  onLanternScaleChange: (value: number) => void;
  onQuickUploadMedia: (files: File[]) => void;
}

export class HudController {
  private readonly enterOverlay: HTMLElement;
  private readonly enterEyebrow: HTMLElement;
  private readonly countdownHud: HTMLElement;
  private readonly hudTag: HTMLElement;
  private readonly clockCaption: HTMLElement;
  private readonly clockDateNote: HTMLElement;
  private readonly siteCredit: HTMLElement;
  private readonly clockBlock: HTMLElement;
  private readonly cdDaysUnit: HTMLElement;
  private readonly cdDays: HTMLElement;
  private readonly cdDaysSep: HTMLElement;
  private readonly cdHours: HTMLElement;
  private readonly cdMinutes: HTMLElement;
  private readonly cdSeconds: HTMLElement;
  private readonly finalTen: HTMLElement;
  private readonly finalTenNumber: HTMLElement;
  private readonly actCaption: HTMLElement;
  private readonly actCaptionText: HTMLElement;
  private readonly syncStatus: HTMLElement;
  private readonly utilityBar: HTMLElement;
  private readonly btnBgm: HTMLButtonElement;
  private readonly btnBgmPlay: HTMLButtonElement;
  private readonly liveBgmSlider: HTMLInputElement;
  private readonly btnMute: HTMLButtonElement;
  private readonly btnFullscreen: HTMLButtonElement;
  private readonly btnReplay: HTMLButtonElement;
  private readonly replayMenu: HTMLElement;
  private readonly previewBar: HTMLElement;
  private readonly clarityInput: HTMLInputElement;
  private readonly lanternsInput: HTMLInputElement;
  private readonly clipStatus: HTMLElement;

  private captionTimeout: number | null = null;
  private lastTenDisplay = -1;

  constructor(callbacks: HudCallbacks) {
    const byId = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`Missing DOM element #${id}`);
      return el as T;
    };

    this.enterOverlay = byId('enter-overlay');
    this.enterEyebrow = byId('enter-eyebrow');
    this.countdownHud = byId('countdown-hud');
    this.hudTag = byId('hud-tag');
    this.clockCaption = byId('clock-caption');
    this.clockDateNote = byId('clock-date-note');
    this.siteCredit = byId('site-credit');
    this.clockBlock = byId('clock-block');
    this.cdDaysUnit = byId('cd-days-unit');
    this.cdDays = byId('cd-days');
    this.cdDaysSep = byId('cd-days-sep');
    this.cdHours = byId('cd-hours');
    this.cdMinutes = byId('cd-minutes');
    this.cdSeconds = byId('cd-seconds');
    this.finalTen = byId('final-ten');
    this.finalTenNumber = byId('final-ten-number');
    this.actCaption = byId('act-caption');
    this.actCaptionText = byId('act-caption-text');
    this.syncStatus = byId('sync-status');
    this.utilityBar = byId('utility-bar');
    this.btnBgm = byId<HTMLButtonElement>('btn-bgm');
    this.btnBgmPlay = byId<HTMLButtonElement>('btn-bgm-play');
    this.liveBgmSlider = byId<HTMLInputElement>('live-bgm-vol');
    this.btnMute = byId<HTMLButtonElement>('btn-mute');
    this.btnFullscreen = byId<HTMLButtonElement>('btn-fullscreen');
    this.btnReplay = byId<HTMLButtonElement>('btn-replay');
    this.replayMenu = byId('replay-menu');
    this.previewBar = byId('preview-bar');
    this.clarityInput = byId<HTMLInputElement>('pv-clarity');
    this.lanternsInput = byId<HTMLInputElement>('pv-lanterns');
    this.clipStatus = byId('pv-clip-status');

    // Welcome overlay buttons
    byId<HTMLButtonElement>('enter-btn').addEventListener('click', () => callbacks.onEnter());
    byId<HTMLButtonElement>('enter-customize-btn').addEventListener('click', () => callbacks.onOpenCustomize());
    byId<HTMLButtonElement>('enter-charity-btn').addEventListener('click', () => callbacks.onOpenCharity());

    // Top-right utility buttons
    byId<HTMLButtonElement>('btn-customize').addEventListener('click', () => {
      this.closeReplayMenu();
      callbacks.onOpenCustomize();
    });
    byId<HTMLButtonElement>('btn-charity').addEventListener('click', () => {
      this.closeReplayMenu();
      callbacks.onOpenCharity();
    });
    byId<HTMLButtonElement>('btn-exit').addEventListener('click', () => {
      this.closeReplayMenu();
      callbacks.onExit();
    });

    this.btnBgm.addEventListener('click', () => {
      const enabled = callbacks.onToggleBgm();
      this.setBgmLabel(enabled);
    });

    this.btnBgmPlay.addEventListener('click', () => {
      const paused = callbacks.onToggleBgmPlayPause();
      this.setBgmPlayState(paused);
    });

    byId<HTMLButtonElement>('btn-bgm-restart').addEventListener('click', () => {
      callbacks.onRestartBgm();
      this.setBgmPlayState(false);
      this.setBgmLabel(true);
    });

    this.liveBgmSlider.addEventListener('input', () => {
      const v = parseFloat(this.liveBgmSlider.value);
      callbacks.onLiveBgmVolumeChange(v);
      this.setBgmLabel(v > 0);
    });

    this.btnMute.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.btnMute.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
    });

    this.btnFullscreen.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => undefined);
      } else {
        document.exitFullscreen?.().catch(() => undefined);
      }
    });

    document.addEventListener('fullscreenchange', () => {
      this.btnFullscreen.textContent = document.fullscreenElement ? 'EXIT FULL' : 'FULLSCREEN';
    });

    // Replay dropdown menu (lets anyone re-capture missed moments easily)
    this.btnReplay.addEventListener('click', (e) => {
      e.stopPropagation();
      this.replayMenu.classList.toggle('is-hidden');
    });
    document.addEventListener('click', () => this.closeReplayMenu());
    this.replayMenu.addEventListener('click', (e) => e.stopPropagation());

    byId<HTMLButtonElement>('rp-full').addEventListener('click', () => {
      this.closeReplayMenu();
      callbacks.onReplayCountdown10();
    });
    byId<HTMLButtonElement>('rp-fireworks').addEventListener('click', () => {
      this.closeReplayMenu();
      callbacks.onReplayFireworks();
    });
    byId<HTMLButtonElement>('rp-media').addEventListener('click', () => {
      this.closeReplayMenu();
      callbacks.onReplayMedia();
    });
    byId<HTMLButtonElement>('rp-text').addEventListener('click', () => {
      this.closeReplayMenu();
      callbacks.onReplayText();
    });
    byId<HTMLButtonElement>('rp-live').addEventListener('click', () => {
      this.closeReplayMenu();
      callbacks.onReturnLiveTime();
    });

    // Secret Director Preview Bar controls
    byId<HTMLButtonElement>('pv-countdown10').addEventListener('click', () => callbacks.onReplayCountdown10());
    byId<HTMLButtonElement>('pv-fireworks').addEventListener('click', () => callbacks.onReplayFireworks());
    byId<HTMLButtonElement>('pv-drone-video').addEventListener('click', () => callbacks.onReplayMedia());
    byId<HTMLButtonElement>('pv-drone-text').addEventListener('click', () => callbacks.onReplayText());
    byId<HTMLButtonElement>('pv-realtime').addEventListener('click', () => callbacks.onReturnLiveTime());

    this.clarityInput.addEventListener('input', () => {
      callbacks.onClarityChange(parseFloat(this.clarityInput.value));
    });

    this.lanternsInput.addEventListener('input', () => {
      callbacks.onLanternScaleChange(parseFloat(this.lanternsInput.value));
    });

    const videoInput = byId<HTMLInputElement>('pv-video-input');
    videoInput.addEventListener('change', () => {
      if (videoInput.files && videoInput.files.length > 0) {
        callbacks.onQuickUploadMedia(Array.from(videoInput.files));
      }
    });

    // In DEV mode only: allow ?preview=1 URL parameter for convenience.
    // In PRODUCTION builds: hidden by default and unlocked ONLY via secret Shift + D shortcut!
    if (import.meta.env.DEV) {
      const params = new URLSearchParams(window.location.search);
      if (params.has('preview') || params.has('debug')) {
        this.previewBar.classList.remove('is-hidden');
      }
    }

    window.addEventListener('keydown', (e) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') return;
      if (e.shiftKey && e.key.toLowerCase() === 'd') {
        this.previewBar.classList.toggle('is-hidden');
      }
    });
  }

  public hideEnterOverlay(): void {
    this.enterOverlay.classList.remove('is-hidden');
    this.enterOverlay.classList.add('is-fading');
    window.setTimeout(() => {
      if (this.enterOverlay.classList.contains('is-fading')) {
        this.enterOverlay.classList.add('is-hidden');
      }
    }, 900);
    this.countdownHud.classList.remove('is-hidden');
    this.utilityBar.classList.remove('is-hidden');
  }

  public showEnterOverlay(): void {
    this.closeReplayMenu();
    this.hideCaption();
    this.countdownHud.classList.add('is-hidden');
    this.utilityBar.classList.add('is-hidden');
    this.enterOverlay.classList.remove('is-hidden');
    // Force reflow so fade-in transitions smoothly
    void this.enterOverlay.offsetWidth;
    this.enterOverlay.classList.remove('is-fading');
  }

  public applyYearInfo(info: ActiveYearInfo): void {
    document.title = `Countdown ${info.targetBeYear} — Under the Same Sky`;
    this.enterEyebrow.textContent = `31 DECEMBER ${info.prevBeYear} — 01 JANUARY ${info.targetBeYear}`;
    this.hudTag.textContent = `COUNTDOWN TO ${info.targetBeYear}`;
    this.clockCaption.textContent = `นับถอยหลังสู่ปีใหม่ ${info.targetBeYear} ไปด้วยกัน`;
    this.clockDateNote.textContent = info.timezoneThaiNote;

    const copyRange = info.currentAdYear > 2026 ? `2026–${info.currentAdYear}` : '2026';
    this.siteCredit.textContent = `\u00A9 ${copyRange} Aphirak \u00B7 Under the Same Sky`;
  }

  public setSyncLabel(text: string): void {
    this.syncStatus.textContent = text;
  }

  public setClipStatus(text: string): void {
    this.clipStatus.textContent = text;
  }

  public setBgmLabel(enabled: boolean): void {
    this.btnBgm.textContent = enabled ? 'BGM ON' : 'BGM OFF';
    this.btnBgm.classList.toggle('is-muted', !enabled);
  }

  public setBgmPlayState(paused: boolean): void {
    this.btnBgmPlay.textContent = paused ? 'PLAY' : 'PAUSE';
    this.btnBgmPlay.classList.toggle('is-muted', paused);
  }

  public setBgmVolumeSlider(vol: number): void {
    this.liveBgmSlider.value = String(vol);
  }

  public setClaritySlider(val: number): void {
    this.clarityInput.value = String(val);
  }

  public closeReplayMenu(): void {
    this.replayMenu.classList.add('is-hidden');
  }

  public showCountdownMode(): void {
    this.clockBlock.classList.remove('is-hidden');
    this.finalTen.classList.add('is-hidden');
    this.hideCaption();
    this.lastTenDisplay = -1;
  }

  public showCinemaMode(caption: string | null, durationMs = 4000): void {
    this.clockBlock.classList.add('is-hidden');
    this.finalTen.classList.add('is-hidden');
    if (caption) {
      this.showCaption(caption, durationMs);
    } else {
      this.hideCaption();
    }
  }

  public updateCountdown(remainingSec: number): void {
    const totalSec = Math.max(0, Math.ceil(remainingSec));

    if (totalSec <= 10 && totalSec >= 1) {
      this.clockBlock.classList.add('is-hidden');
      this.finalTen.classList.remove('is-hidden');
      if (totalSec !== this.lastTenDisplay) {
        this.lastTenDisplay = totalSec;
        this.finalTenNumber.textContent = String(totalSec);
        this.finalTenNumber.classList.remove('is-pulsing');
        void this.finalTenNumber.offsetWidth;
        this.finalTenNumber.classList.add('is-pulsing');
      }
      return;
    }

    this.clockBlock.classList.remove('is-hidden');
    this.finalTen.classList.add('is-hidden');

    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;

    if (days > 0) {
      this.cdDaysUnit.classList.remove('is-hidden');
      this.cdDaysSep.classList.remove('is-hidden');
      this.cdDays.textContent = String(days).padStart(2, '0');
    } else {
      this.cdDaysUnit.classList.add('is-hidden');
      this.cdDaysSep.classList.add('is-hidden');
    }

    this.cdHours.textContent = String(hrs).padStart(2, '0');
    this.cdMinutes.textContent = String(mins).padStart(2, '0');
    this.cdSeconds.textContent = String(secs).padStart(2, '0');
  }

  private showCaption(text: string, durationMs: number): void {
    if (this.captionTimeout !== null) {
      window.clearTimeout(this.captionTimeout);
    }
    this.actCaptionText.textContent = text;
    this.actCaption.classList.remove('is-hidden');
    this.captionTimeout = window.setTimeout(() => {
      this.hideCaption();
    }, durationMs);
  }

  private hideCaption(): void {
    if (this.captionTimeout !== null) {
      window.clearTimeout(this.captionTimeout);
      this.captionTimeout = null;
    }
    this.actCaption.classList.add('is-hidden');
  }
}
