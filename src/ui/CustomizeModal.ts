import { BgmStartMode } from '../audio/AudioEngine';
import { DroneTextFormation, getDefaultDroneFormations } from '../config/showConfig';
import { buildShareUrl } from '../core/ShareState';
import { TimezoneMode } from '../core/YearHelper';

export interface CustomizeModalCallbacks {
  getTargetBeYear: () => number;
  getTimezoneMode: () => TimezoneMode;
  getFormations: () => DroneTextFormation[];
  getBgmEnabled: () => boolean;
  getBgmPaused: () => boolean;
  getBgmStartMode: () => BgmStartMode;
  getBgmVolume: () => number;
  getClarity: () => number;
  onApplyFormations: (formations: DroneTextFormation[]) => void;
  onUploadMedia: (files: File[], allowVideoAudio: boolean) => Promise<string>;
  onClearMedia: () => void;
  onUploadBgm: (file: File) => string;
  onClearBgm: () => void;
  onToggleBgmPlayPause: () => boolean;
  onRestartBgm: () => void;
  onSetBgmStartMode: (mode: BgmStartMode) => void;
  onSetTimezoneMode: (mode: TimezoneMode) => void;
  onSetSkipMedia: (skip: boolean) => void;
  onSetVideoAudio: (allow: boolean) => void;
  onSetBgmEnabled: (enabled: boolean) => void;
  onSetBgmVolume: (volume: number) => void;
  onSetClarity: (clarity: number) => void;
}

export class CustomizeModal {
  private readonly modalEl: HTMLElement;
  private readonly charityModalEl: HTMLElement;
  private readonly tabMediaBtn: HTMLButtonElement;
  private readonly tabMessagesBtn: HTMLButtonElement;
  private readonly panelMedia: HTMLElement;
  private readonly panelMessages: HTMLElement;
  private readonly roundsContainer: HTMLElement;
  private readonly mediaSummaryEl: HTMLElement;
  private readonly mediaInput: HTMLInputElement;
  private readonly skipMediaCheck: HTMLInputElement;
  private readonly videoAudioCheck: HTMLInputElement;
  private readonly bgmToggleCheck: HTMLInputElement;
  private readonly bgmInput: HTMLInputElement;
  private readonly bgmSummaryEl: HTMLElement;
  private readonly bgmModeSelect: HTMLSelectElement;
  private readonly timezoneSelect: HTMLSelectElement;
  private readonly bgmPlayBtn: HTMLButtonElement;
  private readonly bgmVolRange: HTMLInputElement;
  private readonly clarityRange: HTMLInputElement;
  private readonly copyLinkBtn: HTMLButtonElement;

  private draftRounds: DroneTextFormation[] = [];
  private callbacks: CustomizeModalCallbacks;

  constructor(callbacks: CustomizeModalCallbacks) {
    this.callbacks = callbacks;

    const byId = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`Missing DOM element #${id}`);
      return el as T;
    };

    this.modalEl = byId('customize-modal');
    this.charityModalEl = byId('charity-modal');
    this.tabMediaBtn = byId<HTMLButtonElement>('tab-media');
    this.tabMessagesBtn = byId<HTMLButtonElement>('tab-messages');
    this.panelMedia = byId('panel-media');
    this.panelMessages = byId('panel-messages');
    this.roundsContainer = byId('rounds-container');
    this.mediaSummaryEl = byId('cust-media-summary');
    this.mediaInput = byId<HTMLInputElement>('cust-media-input');
    this.skipMediaCheck = byId<HTMLInputElement>('cust-skip-media');
    this.videoAudioCheck = byId<HTMLInputElement>('cust-video-audio');
    this.bgmToggleCheck = byId<HTMLInputElement>('cust-bgm-toggle');
    this.bgmInput = byId<HTMLInputElement>('cust-bgm-input');
    this.bgmSummaryEl = byId('cust-bgm-summary');
    this.bgmModeSelect = byId<HTMLSelectElement>('cust-bgm-mode');
    this.timezoneSelect = byId<HTMLSelectElement>('cust-timezone');
    this.bgmPlayBtn = byId<HTMLButtonElement>('cust-bgm-play');
    this.bgmVolRange = byId<HTMLInputElement>('cust-bgm-vol');
    this.clarityRange = byId<HTMLInputElement>('cust-clarity');
    this.copyLinkBtn = byId<HTMLButtonElement>('cust-copy-link');

    // Tab switching
    this.tabMediaBtn.addEventListener('click', () => this.switchTab('media'));
    this.tabMessagesBtn.addEventListener('click', () => this.switchTab('messages'));

    // Close triggers
    byId<HTMLButtonElement>('cust-close').addEventListener('click', () => this.closeCustomize());
    this.modalEl.addEventListener('click', (e) => {
      if (e.target === this.modalEl) this.closeCustomize();
    });

    byId<HTMLButtonElement>('charity-close').addEventListener('click', () => this.closeCharity());
    this.charityModalEl.addEventListener('click', (e) => {
      if (e.target === this.charityModalEl) this.closeCharity();
    });

    // Local media upload (100% browser RAM, zero DB)
    this.mediaInput.addEventListener('change', async () => {
      if (!this.mediaInput.files || this.mediaInput.files.length === 0) return;
      const files = Array.from(this.mediaInput.files);
      this.mediaSummaryEl.textContent = 'กำลังเตรียมไฟล์บนเครื่องของคุณ...';
      const status = await this.callbacks.onUploadMedia(files, this.videoAudioCheck.checked);
      const names = files.map((f) => f.name).slice(0, 3).join(', ');
      const suffix = files.length > 3 ? ` (+${files.length - 3} ไฟล์)` : '';
      this.mediaSummaryEl.textContent = `${status}: ${names}${suffix}`;
      this.skipMediaCheck.checked = false;
      this.callbacks.onSetSkipMedia(false);
    });

    byId<HTMLButtonElement>('cust-media-clear').addEventListener('click', () => {
      this.mediaInput.value = '';
      this.skipMediaCheck.checked = false;
      this.callbacks.onSetSkipMedia(false);
      this.callbacks.onClearMedia();
      this.mediaSummaryEl.textContent = 'กำลังใช้สื่อเริ่มต้น';
    });

    this.skipMediaCheck.addEventListener('change', () => {
      this.callbacks.onSetSkipMedia(this.skipMediaCheck.checked);
    });

    this.videoAudioCheck.addEventListener('change', () => {
      this.callbacks.onSetVideoAudio(this.videoAudioCheck.checked);
    });

    this.bgmToggleCheck.addEventListener('change', () => {
      this.callbacks.onSetBgmEnabled(this.bgmToggleCheck.checked);
    });

    this.bgmInput.addEventListener('change', () => {
      const file = this.bgmInput.files?.[0];
      if (!file) return;
      const name = this.callbacks.onUploadBgm(file);
      this.bgmSummaryEl.textContent = `เพลงของคุณ (เฉพาะในเครื่อง): ${name}`;
      this.bgmToggleCheck.checked = true;
    });

    byId<HTMLButtonElement>('cust-bgm-clear').addEventListener('click', () => {
      this.bgmInput.value = '';
      this.callbacks.onClearBgm();
      this.bgmSummaryEl.textContent = 'เพลงปัจจุบัน: เพลงเปียโน-สตริงในตัว (ปลอดลิขสิทธิ์)';
      this.syncBgmPlayState(this.callbacks.getBgmPaused());
    });

    this.bgmModeSelect.addEventListener('change', () => {
      this.callbacks.onSetBgmStartMode(this.bgmModeSelect.value as BgmStartMode);
      this.syncBgmPlayState(this.callbacks.getBgmPaused());
    });

    this.timezoneSelect.addEventListener('change', () => {
      this.callbacks.onSetTimezoneMode(this.timezoneSelect.value as TimezoneMode);
    });

    this.bgmPlayBtn.addEventListener('click', () => {
      const paused = this.callbacks.onToggleBgmPlayPause();
      this.syncBgmPlayState(paused);
    });

    byId<HTMLButtonElement>('cust-bgm-restart').addEventListener('click', () => {
      this.callbacks.onRestartBgm();
      this.syncBgmPlayState(false);
    });

    this.bgmVolRange.addEventListener('input', () => {
      const v = parseFloat(this.bgmVolRange.value);
      this.callbacks.onSetBgmVolume(v);
      if (v > 0) this.bgmToggleCheck.checked = true;
    });

    this.clarityRange.addEventListener('input', () => {
      this.callbacks.onSetClarity(parseFloat(this.clarityRange.value));
    });

    // Message rounds management
    byId<HTMLButtonElement>('cust-add-round').addEventListener('click', () => {
      this.draftRounds.push({
        lines: [`HAPPY NEW YEAR ${this.callbacks.getTargetBeYear()}`],
        subtitle: '',
        holdSeconds: 9,
        palette: 'gold',
      });
      this.renderRounds();
      this.roundsContainer.scrollTop = this.roundsContainer.scrollHeight;
    });

    byId<HTMLButtonElement>('cust-reset-rounds').addEventListener('click', () => {
      this.draftRounds = getDefaultDroneFormations(this.callbacks.getTargetBeYear());
      this.renderRounds();
    });

    this.copyLinkBtn.addEventListener('click', async () => {
      const cleaned = this.collectValidRounds();
      this.callbacks.onApplyFormations(cleaned);
      const url = buildShareUrl(cleaned, this.callbacks.getBgmEnabled());
      try {
        await navigator.clipboard.writeText(url);
        this.flashCopyFeedback('คัดลอกลิงก์เรียบร้อยแล้ว');
      } catch {
        window.prompt('คัดลอกลิงก์นี้เพื่อส่งให้คนพิเศษของคุณ:', url);
      }
    });

    byId<HTMLButtonElement>('cust-apply').addEventListener('click', () => {
      const cleaned = this.collectValidRounds();
      this.callbacks.onApplyFormations(cleaned);
      this.closeCustomize();
    });

    // Escape closes active modal
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeCustomize();
        this.closeCharity();
      }
    });
  }

  public openCustomize(initialTab: 'media' | 'messages' = 'media'): void {
    this.draftRounds = this.callbacks.getFormations();
    this.bgmToggleCheck.checked = this.callbacks.getBgmEnabled();
    this.bgmModeSelect.value = this.callbacks.getBgmStartMode();
    this.timezoneSelect.value = this.callbacks.getTimezoneMode();
    this.syncBgmPlayState(this.callbacks.getBgmPaused());
    this.bgmVolRange.value = String(this.callbacks.getBgmVolume());
    this.clarityRange.value = String(this.callbacks.getClarity());
    this.renderRounds();
    this.switchTab(initialTab);
    this.modalEl.classList.remove('is-hidden');
  }

  public syncBgmPlayState(paused: boolean): void {
    this.bgmPlayBtn.textContent = paused ? 'PLAY' : 'PAUSE';
  }

  public syncBgmVolumeSlider(vol: number): void {
    this.bgmVolRange.value = String(vol);
  }

  public closeCustomize(): void {
    this.modalEl.classList.add('is-hidden');
  }

  public openCharity(): void {
    this.charityModalEl.classList.remove('is-hidden');
  }

  public closeCharity(): void {
    this.charityModalEl.classList.add('is-hidden');
  }

  public setMediaSummary(text: string): void {
    this.mediaSummaryEl.textContent = text;
  }

  private switchTab(tab: 'media' | 'messages'): void {
    const isMedia = tab === 'media';
    this.tabMediaBtn.classList.toggle('is-active', isMedia);
    this.tabMessagesBtn.classList.toggle('is-active', !isMedia);
    this.panelMedia.classList.toggle('is-hidden', !isMedia);
    this.panelMessages.classList.toggle('is-hidden', isMedia);
  }

  private flashCopyFeedback(msg: string): void {
    const orig = this.copyLinkBtn.textContent;
    this.copyLinkBtn.textContent = msg;
    window.setTimeout(() => {
      this.copyLinkBtn.textContent = orig;
    }, 2400);
  }

  private collectValidRounds(): DroneTextFormation[] {
    const valid = this.draftRounds
      .map((r) => ({
        lines: r.lines.map((l) => l.trim()).filter(Boolean),
        subtitle: r.subtitle?.trim() || undefined,
        holdSeconds: Math.max(4, Math.min(30, Number(r.holdSeconds) || 9)),
        palette: r.palette,
      }))
      .filter((r) => r.lines.length > 0);

    if (valid.length === 0) {
      return getDefaultDroneFormations(this.callbacks.getTargetBeYear());
    }
    valid[valid.length - 1].holdSeconds = 99999;
    return valid;
  }

  private renderRounds(): void {
    this.roundsContainer.innerHTML = '';

    this.draftRounds.forEach((round, rIdx) => {
      const card = document.createElement('div');
      card.className = 'round-card';

      const header = document.createElement('div');
      header.className = 'round-card-head';

      const title = document.createElement('span');
      title.className = 'round-card-title';
      title.textContent = `รอบที่ ${rIdx + 1}`;
      header.appendChild(title);

      const controls = document.createElement('div');
      controls.className = 'round-card-controls';

      if (rIdx > 0) {
        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'mini-btn';
        upBtn.textContent = 'ขึ้น';
        upBtn.addEventListener('click', () => {
          const tmp = this.draftRounds[rIdx - 1];
          this.draftRounds[rIdx - 1] = this.draftRounds[rIdx];
          this.draftRounds[rIdx] = tmp;
          this.renderRounds();
        });
        controls.appendChild(upBtn);
      }

      if (this.draftRounds.length > 1) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'mini-btn mini-btn-danger';
        delBtn.textContent = 'ลบรอบ';
        delBtn.addEventListener('click', () => {
          this.draftRounds.splice(rIdx, 1);
          this.renderRounds();
        });
        controls.appendChild(delBtn);
      }

      header.appendChild(controls);
      card.appendChild(header);

      // Lines editor inside this round
      const linesWrap = document.createElement('div');
      linesWrap.className = 'round-lines';

      round.lines.forEach((lineVal, lIdx) => {
        const row = document.createElement('div');
        row.className = 'line-input-row';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'text-input';
        input.placeholder = `บรรทัดที่ ${lIdx + 1} (เช่น HAPPY NEW YEAR หรือข้อความไทย)`;
        input.maxLength = 48;
        input.value = lineVal;
        input.addEventListener('input', () => {
          round.lines[lIdx] = input.value;
        });
        row.appendChild(input);

        if (round.lines.length > 1) {
          const rmLineBtn = document.createElement('button');
          rmLineBtn.type = 'button';
          rmLineBtn.className = 'mini-btn';
          rmLineBtn.textContent = 'ลบ';
          rmLineBtn.addEventListener('click', () => {
            round.lines.splice(lIdx, 1);
            this.renderRounds();
          });
          row.appendChild(rmLineBtn);
        }

        linesWrap.appendChild(row);
      });

      const addLineBtn = document.createElement('button');
      addLineBtn.type = 'button';
      addLineBtn.className = 'text-action-btn add-line-btn';
      addLineBtn.textContent = '+ เพิ่มบรรทัดในรอบนี้';
      addLineBtn.addEventListener('click', () => {
        if (round.lines.length < 4) {
          round.lines.push('');
          this.renderRounds();
        }
      });
      linesWrap.appendChild(addLineBtn);
      card.appendChild(linesWrap);

      // Subtitle + palette + hold duration
      const subInput = document.createElement('input');
      subInput.type = 'text';
      subInput.className = 'text-input text-input-sub';
      subInput.placeholder = 'บรรทัดรองด้านล่าง (ไม่บังคับ)';
      subInput.maxLength = 70;
      subInput.value = round.subtitle ?? '';
      subInput.addEventListener('input', () => {
        round.subtitle = subInput.value;
      });
      card.appendChild(subInput);

      const metaRow = document.createElement('div');
      metaRow.className = 'round-meta-row';

      const palSelect = document.createElement('select');
      palSelect.className = 'select-input';
      const palettes: Array<{ value: DroneTextFormation['palette']; label: string }> = [
        { value: 'gold', label: 'โทนสีทอง (Gold)' },
        { value: 'champagne', label: 'โทนแชมเปญ (Champagne)' },
        { value: 'roseGold', label: 'โทนโรสโกลด์ (Rose Gold)' },
        { value: 'celestial', label: 'โทนฟ้าดวงดาว (Celestial)' },
      ];
      palettes.forEach((p) => {
        const opt = document.createElement('option');
        opt.value = p.value;
        opt.textContent = p.label;
        if (p.value === round.palette) opt.selected = true;
        palSelect.appendChild(opt);
      });
      palSelect.addEventListener('change', () => {
        round.palette = palSelect.value as DroneTextFormation['palette'];
      });

      const holdLabel = document.createElement('label');
      holdLabel.className = 'hold-label';
      const isLast = rIdx === this.draftRounds.length - 1;
      if (isLast) {
        holdLabel.textContent = 'รอบสุดท้าย (ค้างบนท้องฟ้า)';
      } else {
        const span = document.createElement('span');
        span.textContent = 'ค้าง (วินาที):';
        const holdInput = document.createElement('input');
        holdInput.type = 'number';
        holdInput.className = 'num-input';
        holdInput.min = '4';
        holdInput.max = '30';
        holdInput.value = String(round.holdSeconds >= 9000 ? 9 : round.holdSeconds);
        holdInput.addEventListener('input', () => {
          round.holdSeconds = Math.max(4, Math.min(30, parseInt(holdInput.value, 10) || 9));
        });
        holdLabel.appendChild(span);
        holdLabel.appendChild(holdInput);
      }

      metaRow.appendChild(palSelect);
      metaRow.appendChild(holdLabel);
      card.appendChild(metaRow);

      this.roundsContainer.appendChild(card);
    });
  }
}
