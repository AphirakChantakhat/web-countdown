export interface HudCallbacks {
  onEnter: () => void;
  onToggleMute: () => boolean;
  onReplay: () => void;
  onPreviewCountdown10: () => void;
  onPreviewFireworks: () => void;
  onPreviewDroneVideo: () => void;
  onPreviewDroneText: () => void;
  onPreviewLiveTime: () => void;
  onClarityChange: (value: number) => void;
  onLanternScaleChange: (value: number) => void;
  onLoadLocalVideos: (files: File[]) => void;
}

export class HudController {
  private readonly enterOverlay: HTMLElement;
  private readonly countdownHud: HTMLElement;
  private readonly clockBlock: HTMLElement;
  private readonly cdHours: HTMLElement;
  private readonly cdMinutes: HTMLElement;
  private readonly cdSeconds: HTMLElement;
  private readonly finalTen: HTMLElement;
  private readonly finalTenNumber: HTMLElement;
  private readonly actCaption: HTMLElement;
  private readonly actCaptionText: HTMLElement;
  private readonly syncStatus: HTMLElement;
  private readonly utilityBar: HTMLElement;
  private readonly btnMute: HTMLButtonElement;
  private readonly btnFullscreen: HTMLButtonElement;
  private readonly btnReplay: HTMLButtonElement;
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
    this.countdownHud = byId('countdown-hud');
    this.clockBlock = byId('clock-block');
    this.cdHours = byId('cd-hours');
    this.cdMinutes = byId('cd-minutes');
    this.cdSeconds = byId('cd-seconds');
    this.finalTen = byId('final-ten');
    this.finalTenNumber = byId('final-ten-number');
    this.actCaption = byId('act-caption');
    this.actCaptionText = byId('act-caption-text');
    this.syncStatus = byId('sync-status');
    this.utilityBar = byId('utility-bar');
    this.btnMute = byId<HTMLButtonElement>('btn-mute');
    this.btnFullscreen = byId<HTMLButtonElement>('btn-fullscreen');
    this.btnReplay = byId<HTMLButtonElement>('btn-replay');
    this.previewBar = byId('preview-bar');
    this.clarityInput = byId<HTMLInputElement>('pv-clarity');
    this.lanternsInput = byId<HTMLInputElement>('pv-lanterns');
    this.clipStatus = byId('pv-clip-status');

    byId<HTMLButtonElement>('enter-btn').addEventListener('click', () => {
      callbacks.onEnter();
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

    this.btnReplay.addEventListener('click', () => callbacks.onReplay());

    // Preview director controls
    byId<HTMLButtonElement>('pv-countdown10').addEventListener('click', () => callbacks.onPreviewCountdown10());
    byId<HTMLButtonElement>('pv-fireworks').addEventListener('click', () => callbacks.onPreviewFireworks());
    byId<HTMLButtonElement>('pv-drone-video').addEventListener('click', () => callbacks.onPreviewDroneVideo());
    byId<HTMLButtonElement>('pv-drone-text').addEventListener('click', () => callbacks.onPreviewDroneText());
    byId<HTMLButtonElement>('pv-realtime').addEventListener('click', () => callbacks.onPreviewLiveTime());

    this.clarityInput.addEventListener('input', () => {
      callbacks.onClarityChange(parseFloat(this.clarityInput.value));
    });

    this.lanternsInput.addEventListener('input', () => {
      callbacks.onLanternScaleChange(parseFloat(this.lanternsInput.value));
    });

    const videoInput = byId<HTMLInputElement>('pv-video-input');
    videoInput.addEventListener('change', () => {
      if (videoInput.files && videoInput.files.length > 0) {
        callbacks.onLoadLocalVideos(Array.from(videoInput.files));
      }
    });

    // Enable preview bar automatically if URL contains ?preview=1 or ?debug=1
    const params = new URLSearchParams(window.location.search);
    if (params.has('preview') || params.has('debug')) {
      this.previewBar.classList.remove('is-hidden');
    }

    // Discreet keyboard toggle (Shift + D) for previewing anytime
    window.addEventListener('keydown', (e) => {
      if (e.shiftKey && e.key.toLowerCase() === 'd') {
        this.previewBar.classList.toggle('is-hidden');
      }
    });
  }

  public hideEnterOverlay(): void {
    this.enterOverlay.classList.add('is-fading');
    window.setTimeout(() => {
      this.enterOverlay.classList.add('is-hidden');
    }, 900);
    this.countdownHud.classList.remove('is-hidden');
    this.utilityBar.classList.remove('is-hidden');
  }

  public setSyncLabel(text: string): void {
    this.syncStatus.textContent = text;
  }

  public setClipStatus(text: string): void {
    this.clipStatus.textContent = text;
  }

  public setClaritySlider(val: number): void {
    this.clarityInput.value = String(val);
  }

  public setReplayVisible(visible: boolean): void {
    this.btnReplay.classList.toggle('is-hidden', !visible);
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
        // Re-trigger pulse animation cleanly
        this.finalTenNumber.classList.remove('is-pulsing');
        void this.finalTenNumber.offsetWidth;
        this.finalTenNumber.classList.add('is-pulsing');
      }
      return;
    }

    this.clockBlock.classList.remove('is-hidden');
    this.finalTen.classList.add('is-hidden');

    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;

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
