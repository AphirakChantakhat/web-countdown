import { AudioEngine } from '../audio/AudioEngine';
import { getDefaultDroneFormations, SHOW_CONFIG } from '../config/showConfig';
import { DroneSwarmEngine } from '../scene/DroneSwarmEngine';
import { FireworksEngine } from '../scene/FireworksEngine';
import { SkyLanternsEngine } from '../scene/SkyLanternsEngine';
import { WaterfrontScene } from '../scene/WaterfrontScene';
import { CustomizeModal } from '../ui/CustomizeModal';
import { HudController } from '../ui/HudController';
import { readShareStateFromUrl } from './ShareState';
import { TimeSync } from './TimeSync';

export type ShowAct =
  | 'countdown'
  | 'fireworks'
  | 'drone_launch'
  | 'drone_video'
  | 'drone_text';

export class ShowDirector {
  private readonly waterfront: WaterfrontScene;
  private readonly lanterns: SkyLanternsEngine;
  private readonly fireworks: FireworksEngine;
  private readonly drones: DroneSwarmEngine;
  private readonly audio: AudioEngine;
  private readonly timeSync: TimeSync;
  private readonly hud: HudController;
  private readonly customizeModal: CustomizeModal;

  private entered = false;
  private currentAct: ShowAct = 'countdown';
  private lastCountdownInt = -1;
  private rafId = 0;
  private lastFrameTime = performance.now();
  private totalElapsed = 0;
  private manualTextLocked = false;

  constructor(canvasRoot: HTMLElement) {
    this.timeSync = new TimeSync();
    this.audio = new AudioEngine();
    this.waterfront = new WaterfrontScene(canvasRoot);
    this.lanterns = new SkyLanternsEngine(this.waterfront.scene);

    this.fireworks = new FireworksEngine(this.waterfront.scene, {
      onLaunch: (pan, volumeScale) => this.audio.playLaunch(pan, volumeScale),
      onBurst: (pos, color, intensity, hasCrackle, pan, volumeScale) => {
        this.waterfront.addSkyFlash(pos, color, intensity);
        this.audio.playBurst(pan, intensity, hasCrackle, volumeScale);
      },
    });

    this.drones = new DroneSwarmEngine(this.waterfront.scene, {
      onMediaStatusChanged: (label) => {
        this.hud.setClipStatus(label);
        this.customizeModal?.setMediaSummary(label);
      },
      onPlaylistEnded: () => {
        if (this.currentAct === 'drone_video') {
          this.enterAct('drone_text', 0);
        }
      },
      onFormationLocked: () => {
        if (this.currentAct === 'drone_text') {
          this.fireworks.triggerFormationCelebration();
        }
      },
    });

    this.customizeModal = new CustomizeModal({
      getTargetBeYear: () => this.timeSync.getYearInfo().targetBeYear,
      getTimezoneMode: () => this.timeSync.getTimezoneMode(),
      getFormations: () => this.drones.getFormationsConfig(),
      getBgmEnabled: () => this.audio.isBgmEnabled(),
      getBgmPaused: () => this.audio.isBgmPaused(),
      getBgmStartMode: () => this.audio.getBgmStartMode(),
      getBgmVolume: () => this.audio.getBgmVolume(),
      getClarity: () => this.drones.getClarity(),
      onApplyFormations: (formations) => {
        this.drones.setCustomFormations(formations);
      },
      onUploadMedia: async (files, allowVideoAudio) => {
        return this.drones.loadLocalMediaFiles(files, allowVideoAudio);
      },
      onClearMedia: () => {
        this.drones.clearLocalMedia();
      },
      onUploadBgm: (file) => {
        const name = this.audio.loadCustomBgmFile(file, this.currentAct === 'countdown');
        this.audio.setBgmEnabled(true);
        this.hud.setBgmLabel(true);
        this.hud.setBgmPlayState(this.audio.isBgmPaused());
        return name;
      },
      onClearBgm: () => {
        this.audio.clearCustomBgm(this.currentAct === 'countdown');
        this.hud.setBgmPlayState(this.audio.isBgmPaused());
      },
      onToggleBgmPlayPause: () => {
        const paused = this.audio.toggleBgmPlayPause();
        this.hud.setBgmPlayState(paused);
        if (!paused) this.hud.setBgmLabel(true);
        return paused;
      },
      onRestartBgm: () => {
        this.audio.restartBgm(true);
        this.hud.setBgmPlayState(false);
        this.hud.setBgmLabel(true);
      },
      onSetBgmStartMode: (mode) => {
        this.audio.setBgmStartMode(mode, this.currentAct === 'countdown');
        this.hud.setBgmPlayState(this.audio.isBgmPaused());
      },
      onSetTimezoneMode: (mode) => {
        const info = this.timeSync.setTimezoneMode(mode);
        this.hud.applyYearInfo(info);
        if (!this.timeSync.isPreviewTimeActive()) {
          this.hud.setSyncLabel(
            this.timeSync.isNetworkSynced()
              ? `TIME SYNCED (${info.timezoneShort})`
              : `LIVE TIME (${info.timezoneShort})`
          );
        }
      },
      onSetSkipMedia: (skip) => {
        this.drones.setSkipMedia(skip);
      },
      onSetVideoAudio: (allow) => {
        this.drones.setAllowVideoAudio(allow);
        if (this.currentAct === 'drone_video') {
          this.audio.setMusicDucking(this.drones.isUsingAudibleUserVideo());
        }
      },
      onSetBgmEnabled: (enabled) => {
        this.audio.setBgmEnabled(enabled);
        this.hud.setBgmLabel(enabled);
      },
      onSetBgmVolume: (volume) => {
        this.audio.setBgmVolume(volume);
        this.hud.setBgmVolumeSlider(volume);
        this.hud.setBgmLabel(this.audio.isBgmEnabled() && volume > 0);
      },
      onSetClarity: (v) => {
        this.drones.setClarity(v);
        this.hud.setClaritySlider(v);
      },
    });

    this.hud = new HudController({
      onEnter: () => this.handleEnter(),
      onOpenCustomize: () => this.customizeModal.openCustomize('media'),
      onOpenCharity: () => this.customizeModal.openCharity(),
      onExit: () => this.handleExit(),
      onToggleBgm: () => this.audio.toggleBgm(),
      onToggleBgmPlayPause: () => {
        const paused = this.audio.toggleBgmPlayPause();
        this.customizeModal.syncBgmPlayState(paused);
        if (!paused) this.hud.setBgmLabel(true);
        return paused;
      },
      onRestartBgm: () => {
        this.audio.restartBgm(true);
        this.customizeModal.syncBgmPlayState(false);
      },
      onLiveBgmVolumeChange: (volume) => {
        this.audio.setBgmVolume(volume);
        this.customizeModal.syncBgmVolumeSlider(volume);
      },
      onToggleMute: () => {
        const muted = this.audio.toggleMute();
        this.drones.setMuted(muted);
        return muted;
      },
      onReplayCountdown10: () => this.jumpToCountdown10(),
      onReplayFireworks: () => this.jumpToFireworks(),
      onReplayMedia: () => this.jumpToDroneMedia(),
      onReplayText: () => this.jumpToDroneText(),
      onReturnLiveTime: () => this.returnToLive(),
      onClarityChange: (v) => this.drones.setClarity(v),
      onLanternScaleChange: (v) => this.lanterns.setUserScale(v),
      onQuickUploadMedia: (files) => {
        this.drones.loadLocalMediaFiles(files, true);
      },
    });

    this.hud.setClaritySlider(SHOW_CONFIG.droneVideoClarity);
    const initialYear = this.timeSync.getYearInfo();
    this.hud.applyYearInfo(initialYear);

    // Load shared custom messages & BGM preference from URL hash (#s=...) if present (zero DB!)
    const shared = readShareStateFromUrl();
    if (shared) {
      this.drones.setCustomFormations(shared.formations);
      if (shared.bgmEnabled !== undefined) {
        this.audio.setBgmEnabled(shared.bgmEnabled);
        this.hud.setBgmLabel(shared.bgmEnabled);
      }
    } else {
      this.drones.setCustomFormations(getDefaultDroneFormations(initialYear.targetBeYear));
    }

    this.timeSync.calibrate().then((ok) => {
      const info = this.timeSync.getYearInfo();
      this.hud.applyYearInfo(info);
      this.hud.setSyncLabel(ok ? `TIME SYNCED (${info.timezoneShort})` : `LIVE TIME (${info.timezoneShort})`);
    });

    this.lanterns.setPhasePreset('countdown');
    this.startLoop();
  }

  private async handleEnter(): Promise<void> {
    if (this.entered) return;
    this.entered = true;
    await this.audio.resumeFromExit();
    this.hud.hideEnterOverlay();
    this.hud.setBgmPlayState(this.audio.isBgmPaused());

    const rel = this.timeSync.getRelativeSeconds();
    this.syncStateToRelativeTime(rel, true);
  }

  private async handleExit(): Promise<void> {
    if (!this.entered) return;
    this.entered = false;
    this.manualTextLocked = false;
    this.timeSync.returnToLiveTime();

    // Immediately silence all audio, clear fireworks/drones, and exit fullscreen if active
    await this.audio.suspendAll();
    this.fireworks.clearAll();
    this.drones.resetHidden();
    this.lanterns.setPhasePreset('countdown');

    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined);
    }

    this.hud.showEnterOverlay();
  }

  private syncStateToRelativeTime(rel: number, force = false): void {
    const fwEnd = SHOW_CONFIG.fireworksActDuration;
    const launchEnd = fwEnd + SHOW_CONFIG.droneLaunchDuration;

    if (rel < 0) {
      if (force || this.currentAct !== 'countdown') {
        this.enterAct('countdown', rel);
      }
    } else if (rel < fwEnd) {
      if (force || this.currentAct !== 'fireworks') {
        this.enterAct('fireworks', rel);
      }
    } else if (this.drones.getSourceKind() === 'skip') {
      // User chose to skip media and jump straight from Fireworks -> Drone Typography
      if (force || this.currentAct !== 'drone_text') {
        this.enterAct('drone_text', -1);
      }
    } else if (rel < launchEnd) {
      if (force || this.currentAct !== 'drone_launch') {
        this.enterAct('drone_launch', rel);
      }
    } else {
      if (force) {
        const videoOffset = rel - launchEnd;
        if (videoOffset > 360) {
          this.enterAct('drone_text', rel);
        } else {
          this.enterAct('drone_video', videoOffset);
        }
      } else if (this.currentAct === 'drone_launch') {
        this.enterAct('drone_video', 0);
      }
    }
  }

  private enterAct(act: ShowAct, timeParam: number): void {
    this.currentAct = act;
    this.manualTextLocked = act === 'drone_text';

    switch (act) {
      case 'countdown':
        this.lanterns.setPhasePreset('countdown');
        this.fireworks.clearAll();
        this.fireworks.syncToShowTime(0);
        this.drones.resetHidden();
        this.audio.setMusicDucking(false);
        this.hud.showCountdownMode();
        break;

      case 'fireworks':
        this.lanterns.setPhasePreset('fireworks');
        this.drones.resetHidden();
        this.fireworks.syncToShowTime(Math.max(0, timeParam));
        this.audio.setMusicDucking(false);
        this.audio.notifyShowStarted();
        this.hud.setBgmPlayState(this.audio.isBgmPaused());
        this.hud.showCinemaMode(`WELCOME TO ${this.timeSync.getYearInfo().targetBeYear}`, 4200);
        break;

      case 'drone_launch':
        this.lanterns.setPhasePreset('drone_video');
        this.drones.beginLaunch();
        this.audio.setMusicDucking(false);
        this.hud.showCinemaMode('OUR MEMORIES IN THE SKY', 4500);
        break;

      case 'drone_video':
        this.lanterns.setPhasePreset('drone_video');
        this.drones.startVideoPlayback(Math.max(0, timeParam));
        this.audio.setMusicDucking(this.drones.isUsingAudibleUserVideo());
        this.hud.showCinemaMode(null);
        break;

      case 'drone_text':
        this.lanterns.setPhasePreset('drone_text');
        this.drones.beginTypographySequence(timeParam < 0);
        this.audio.setMusicDucking(false);
        this.hud.showCinemaMode(null);
        break;
    }
  }

  private jumpToCountdown10(): void {
    this.ensureEnteredSilently();
    this.manualTextLocked = false;
    this.lastCountdownInt = -1;
    this.timeSync.setVirtualRelativeSeconds(-10.2);
    this.enterAct('countdown', -10.2);
    this.hud.setSyncLabel('REPLAY: 10s COUNTDOWN');
  }

  private jumpToFireworks(): void {
    this.ensureEnteredSilently();
    this.manualTextLocked = false;
    this.fireworks.clearAll();
    this.timeSync.setVirtualRelativeSeconds(0);
    this.enterAct('fireworks', 0);
    this.hud.setSyncLabel('REPLAY: FIREWORKS');
  }

  private jumpToDroneMedia(): void {
    this.ensureEnteredSilently();
    this.manualTextLocked = false;
    this.fireworks.clearAll();
    if (this.drones.getSourceKind() === 'skip') {
      this.jumpToDroneText();
      return;
    }
    const launchStart = SHOW_CONFIG.fireworksActDuration;
    this.timeSync.setVirtualRelativeSeconds(launchStart);
    this.enterAct('drone_launch', launchStart);
    this.hud.setSyncLabel('REPLAY: DRONE MEDIA');
  }

  private jumpToDroneText(): void {
    this.ensureEnteredSilently();
    this.fireworks.clearAll();
    const afterVideo = SHOW_CONFIG.fireworksActDuration + SHOW_CONFIG.droneLaunchDuration + 120;
    this.timeSync.setVirtualRelativeSeconds(afterVideo);
    this.enterAct('drone_text', -1);
    this.hud.setSyncLabel('REPLAY: DRONE MESSAGES');
  }

  private returnToLive(): void {
    this.ensureEnteredSilently();
    this.manualTextLocked = false;
    this.timeSync.returnToLiveTime();
    const info = this.timeSync.getYearInfo();
    this.hud.applyYearInfo(info);
    this.hud.setSyncLabel(
      this.timeSync.isNetworkSynced()
        ? `TIME SYNCED (${info.timezoneShort})`
        : `LIVE TIME (${info.timezoneShort})`
    );
    this.syncStateToRelativeTime(this.timeSync.getRelativeSeconds(), true);
  }

  private ensureEnteredSilently(): void {
    if (!this.entered) {
      this.entered = true;
      this.audio.unlock().catch(() => undefined);
      this.hud.hideEnterOverlay();
    }
  }

  private startLoop(): void {
    const tick = (now: number) => {
      this.rafId = window.requestAnimationFrame(tick);
      const dt = Math.min((now - this.lastFrameTime) / 1000, 0.06);
      this.lastFrameTime = now;
      this.totalElapsed += dt;

      if (this.entered) {
        const rel = this.timeSync.getRelativeSeconds();

        if (!this.manualTextLocked && this.currentAct !== 'drone_video' && this.currentAct !== 'drone_text') {
          this.syncStateToRelativeTime(rel, false);
        }

        if (this.currentAct === 'countdown') {
          const remaining = Math.max(0, -rel);
          this.hud.updateCountdown(remaining);

          const secCeil = Math.ceil(remaining);
          if (secCeil <= 10 && secCeil >= 1 && secCeil !== this.lastCountdownInt) {
            this.lastCountdownInt = secCeil;
            this.audio.playCountdownTick(false);
          }
          if (rel >= 0) {
            this.audio.playCountdownTick(true);
            this.enterAct('fireworks', 0);
          }
        } else if (this.currentAct === 'fireworks') {
          this.fireworks.triggerChoreographyAt(rel);
        } else if (this.currentAct === 'drone_video') {
          this.fireworks.updateDroneVideoFraming(dt, this.drones.isPortraitVideo());
        } else if (this.currentAct === 'drone_text') {
          this.fireworks.updateDroneTextFraming(dt, this.drones.getMode() === 'text_hold');
        }
      }

      this.waterfront.update(dt, this.totalElapsed);
      this.lanterns.update(dt, this.totalElapsed);
      this.fireworks.update(dt);
      this.drones.update(dt, this.totalElapsed);
      this.waterfront.render();
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  public dispose(): void {
    window.cancelAnimationFrame(this.rafId);
    this.drones.dispose();
    this.fireworks.dispose();
    this.lanterns.dispose();
    this.waterfront.dispose();
    this.audio.dispose();
  }
}
