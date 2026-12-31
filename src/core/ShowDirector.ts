import { AudioEngine } from '../audio/AudioEngine';
import { SHOW_CONFIG } from '../config/showConfig';
import { DroneSwarmEngine } from '../scene/DroneSwarmEngine';
import { FireworksEngine } from '../scene/FireworksEngine';
import { SkyLanternsEngine } from '../scene/SkyLanternsEngine';
import { WaterfrontScene } from '../scene/WaterfrontScene';
import { HudController } from '../ui/HudController';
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
      onLaunch: (pan) => this.audio.playLaunch(pan),
      onBurst: (pos, color, intensity, hasCrackle, pan) => {
        this.waterfront.addSkyFlash(pos, color, intensity);
        this.audio.playBurst(pan, intensity, hasCrackle);
      },
    });

    this.drones = new DroneSwarmEngine(this.waterfront.scene, {
      onClipChanged: (idx, total, isDemo) => {
        this.hud.setClipStatus(isDemo ? `Demo Clip ${idx + 1}/${total}` : `Clip ${idx + 1}/${total}`);
      },
      onPlaylistEnded: () => {
        if (this.currentAct === 'drone_video') {
          this.enterAct('drone_text', 0);
        }
      },
    });

    this.hud = new HudController({
      onEnter: () => this.handleEnter(),
      onToggleMute: () => {
        const muted = this.audio.toggleMute();
        this.drones.setMuted(muted);
        return muted;
      },
      onReplay: () => this.jumpToFireworks(),
      onPreviewCountdown10: () => this.jumpToCountdown10(),
      onPreviewFireworks: () => this.jumpToFireworks(),
      onPreviewDroneVideo: () => this.jumpToDroneVideo(),
      onPreviewDroneText: () => this.jumpToDroneText(),
      onPreviewLiveTime: () => this.returnToLive(),
      onClarityChange: (v) => this.drones.setClarity(v),
      onLanternScaleChange: (v) => this.lanterns.setUserScale(v),
      onLoadLocalVideos: (files) => {
        this.drones.loadLocalFiles(files);
        this.hud.setClipStatus(`${files.length} Local Clip${files.length > 1 ? 's' : ''} Ready`);
      },
    });

    this.hud.setClaritySlider(SHOW_CONFIG.droneVideoClarity);

    // Calibrate network clock silently in background
    this.timeSync.calibrate().then((ok) => {
      this.hud.setSyncLabel(ok ? 'TIME SYNCED (UTC+7)' : 'THAILAND TIME (UTC+7)');
    });

    // Render atmospheric waterfront + lanterns immediately behind the welcome overlay
    this.lanterns.setPhasePreset('countdown');
    this.startLoop();
  }

  private async handleEnter(): Promise<void> {
    if (this.entered) return;
    this.entered = true;
    await this.audio.unlock();
    this.hud.hideEnterOverlay();

    // Sync right into whichever act matches current Bangkok time
    const rel = this.timeSync.getRelativeSeconds();
    this.syncStateToRelativeTime(rel, true);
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
    } else if (rel < launchEnd) {
      if (force || this.currentAct !== 'drone_launch') {
        this.enterAct('drone_launch', rel);
      }
    } else {
      // After launch completes, play video playlist until it naturally finishes -> drone_text
      if (force) {
        const videoOffset = rel - launchEnd;
        // If joining way after midnight (e.g. > 6 minutes late), open gracefully on the Drone Typography finale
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
        this.hud.setReplayVisible(false);
        break;

      case 'fireworks':
        this.lanterns.setPhasePreset('fireworks');
        this.drones.resetHidden();
        this.fireworks.syncToShowTime(Math.max(0, timeParam));
        this.audio.setMusicDucking(false);
        this.hud.showCinemaMode('WELCOME TO 2570', 4200);
        this.hud.setReplayVisible(false);
        break;

      case 'drone_launch':
        // Gently dim sky lanterns + activate center clearing as drones rise from the river
        this.lanterns.setPhasePreset('drone_video');
        this.drones.beginLaunch();
        this.audio.setMusicDucking(false);
        this.hud.showCinemaMode('OUR MEMORIES IN THE SKY', 4500);
        this.hud.setReplayVisible(false);
        break;

      case 'drone_video':
        this.lanterns.setPhasePreset('drone_video');
        this.drones.startVideoPlayback(Math.max(0, timeParam));
        // Duck ambient BGM when real couple videos have audio
        this.audio.setMusicDucking(this.drones.isUsingRealVideos() && !SHOW_CONFIG.muteVideoAudio);
        this.hud.showCinemaMode(null);
        this.hud.setReplayVisible(false);
        break;

      case 'drone_text':
        this.lanterns.setPhasePreset('drone_text');
        this.drones.beginTypographySequence(timeParam < 0);
        this.audio.setMusicDucking(false);
        this.hud.showCinemaMode(null);
        this.hud.setReplayVisible(true);
        break;
    }
  }

  // === Preview Director Actions ===
  private jumpToCountdown10(): void {
    this.ensureEnteredSilently();
    this.manualTextLocked = false;
    this.lastCountdownInt = -1;
    this.timeSync.setVirtualRelativeSeconds(-10.2);
    this.enterAct('countdown', -10.2);
    this.hud.setSyncLabel('PREVIEW: 10s COUNTDOWN');
  }

  private jumpToFireworks(): void {
    this.ensureEnteredSilently();
    this.manualTextLocked = false;
    this.fireworks.clearAll();
    this.timeSync.setVirtualRelativeSeconds(0);
    this.enterAct('fireworks', 0);
    this.hud.setSyncLabel('PREVIEW: FIREWORKS');
  }

  private jumpToDroneVideo(): void {
    this.ensureEnteredSilently();
    this.manualTextLocked = false;
    this.fireworks.clearAll();
    const launchStart = SHOW_CONFIG.fireworksActDuration;
    this.timeSync.setVirtualRelativeSeconds(launchStart);
    this.enterAct('drone_launch', launchStart);
    this.hud.setSyncLabel('PREVIEW: DRONE VIDEO');
  }

  private jumpToDroneText(): void {
    this.ensureEnteredSilently();
    this.fireworks.clearAll();
    const afterVideo = SHOW_CONFIG.fireworksActDuration + SHOW_CONFIG.droneLaunchDuration + 120;
    this.timeSync.setVirtualRelativeSeconds(afterVideo);
    this.enterAct('drone_text', -1); // instantTakeoff = true so drones immediately morph to HAPPY NEW YEAR
    this.hud.setSyncLabel('PREVIEW: DRONE TEXT');
  }

  private returnToLive(): void {
    this.ensureEnteredSilently();
    this.manualTextLocked = false;
    this.timeSync.returnToLiveTime();
    this.hud.setSyncLabel(this.timeSync.isNetworkSynced() ? 'TIME SYNCED (UTC+7)' : 'THAILAND TIME (UTC+7)');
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
        } else if (this.currentAct === 'drone_text') {
          // Gentle outer-barge celebratory accents once HAPPY NEW YEAR is visible
          this.fireworks.updateFinaleAccents(dt, this.drones.getMode() === 'text_hold');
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
