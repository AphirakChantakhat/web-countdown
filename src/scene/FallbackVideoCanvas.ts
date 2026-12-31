/**
 * Built-in cinematic fallback video canvas rendered when user's clip1.mp4 / clip2.mp4
 * have not been placed in public/media/ yet. Simulates two seamless romantic memory clips
 * with rich warm colors, silhouettes, light bokeh, and camera motion so the 3D Drone Matrix
 * can be previewed and verified immediately.
 */
export class FallbackVideoCanvas {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private elapsed = 0;
  private readonly clipDuration = 9.5; // 2 virtual clips x 9.5s = 19s total demo
  private finished = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 640;
    this.canvas.height = 360;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D context for fallback video');
    this.ctx = ctx;
  }

  public reset(): void {
    this.elapsed = 0;
    this.finished = false;
  }

  public getTotalDuration(): number {
    return this.clipDuration * 2;
  }

  public getCurrentClipIndex(): number {
    return this.elapsed < this.clipDuration ? 0 : 1;
  }

  public isFinished(): boolean {
    return this.finished;
  }

  public seekTo(seconds: number): void {
    this.elapsed = Math.max(0, Math.min(seconds, this.getTotalDuration()));
    this.finished = this.elapsed >= this.getTotalDuration();
  }

  public update(dt: number): boolean {
    if (this.finished) return true;
    this.elapsed += dt;
    if (this.elapsed >= this.getTotalDuration()) {
      this.elapsed = this.getTotalDuration();
      this.finished = true;
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;
    const clipIdx = this.elapsed < this.clipDuration ? 0 : 1;
    const localT = clipIdx === 0 ? this.elapsed : this.elapsed - this.clipDuration;
    const progress = localT / this.clipDuration;

    // Crossfade transition dip between Clip 1 and Clip 2
    let fade = 1.0;
    if (localT < 0.85) fade = localT / 0.85;
    if (localT > this.clipDuration - 0.85) fade = (this.clipDuration - localT) / 0.85;
    fade = Math.max(0, Math.min(1, fade));

    ctx.save();
    ctx.fillStyle = '#060812';
    ctx.fillRect(0, 0, w, h);

    if (clipIdx === 0) {
      this.drawClipOneSunset(ctx, w, h, localT, progress);
    } else {
      this.drawClipTwoStarlight(ctx, w, h, localT, progress);
    }

    // Subtle cinematic vignette & crossfade curtain
    if (fade < 1) {
      ctx.fillStyle = `rgba(4, 6, 14, ${1 - fade})`;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();

    return this.finished;
  }

  private drawClipOneSunset(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number,
    p: number
  ): void {
    // Golden hour waterfront sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#1e2756');
    sky.addColorStop(0.36, '#7a3b69');
    sky.addColorStop(0.66, '#e27d58');
    sky.addColorStop(0.84, '#ffd27d');
    sky.addColorStop(1, '#261830');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Setting golden sun slowly descending
    const sunX = w * (0.46 + p * 0.08);
    const sunY = h * (0.62 + p * 0.06);
    const sunGlow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 170);
    sunGlow.addColorStop(0, 'rgba(255, 252, 232, 0.98)');
    sunGlow.addColorStop(0.28, 'rgba(255, 204, 118, 0.72)');
    sunGlow.addColorStop(1, 'rgba(255, 130, 80, 0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    // Shimmering sunset sea below
    const seaY = h * 0.72;
    const seaGrad = ctx.createLinearGradient(0, seaY, 0, h);
    seaGrad.addColorStop(0, '#b35c5c');
    seaGrad.addColorStop(1, '#18142b');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, seaY, w, h - seaY);

    for (let i = 0; i < 24; i++) {
      const ry = seaY + i * 4.5;
      const rw = (95 - i * 2.5) + Math.sin(t * 2.4 + i) * 14;
      ctx.fillStyle = `rgba(255, 224, 152, ${0.42 - i * 0.014})`;
      ctx.fillRect(sunX - rw * 0.5, ry, rw, 2.2);
    }

    // Two gentle human silhouettes standing close watching the horizon
    ctx.fillStyle = '#140f1e';
    const baseY = h * 0.86;
    const cx = w * 0.5;
    // Left figure
    ctx.beginPath();
    ctx.arc(cx - 24, baseY - 74, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx - 26, baseY - 24, 24, 44, 0.06, 0, Math.PI * 2);
    ctx.fill();
    // Right figure leaning slightly closer
    ctx.beginPath();
    ctx.arc(cx + 18, baseY - 64, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + 16, baseY - 20, 21, 39, -0.08, 0, Math.PI * 2);
    ctx.fill();

    // Floating warm bokeh particles
    for (let i = 0; i < 22; i++) {
      const bx = ((i * 97 + t * 24) % (w + 60)) - 30;
      const by = (h * 0.15 + ((i * 53) % (h * 0.55))) + Math.sin(t * 1.4 + i) * 12;
      const r = 4 + (i % 5) * 3.5;
      const bGrad = ctx.createRadialGradient(bx, by, 1, bx, by, r * 2.5);
      bGrad.addColorStop(0, 'rgba(255, 238, 192, 0.65)');
      bGrad.addColorStop(1, 'rgba(255, 180, 110, 0)');
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(bx, by, r * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tasteful film timestamp caption
    ctx.fillStyle = 'rgba(255, 246, 224, 0.88)';
    ctx.font = '500 22px "Cinzel", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MEMORIES OF 2569  —  CLIP 01', w * 0.5, 48);
  }

  private drawClipTwoStarlight(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    t: number,
    p: number
  ): void {
    // Deep twilight aurora & city lights palette
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#091834');
    bg.addColorStop(0.45, '#1d3666');
    bg.addColorStop(0.8, '#543063');
    bg.addColorStop(1, '#121528');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Sweeping luminous ribbons representing two lives crossing the distance
    for (let ribbon = 0; ribbon < 2; ribbon++) {
      ctx.save();
      ctx.lineWidth = 10;
      const grad = ctx.createLinearGradient(0, 0, w, h);
      if (ribbon === 0) {
        grad.addColorStop(0, 'rgba(122, 206, 255, 0.15)');
        grad.addColorStop(0.5, 'rgba(255, 225, 152, 0.88)');
        grad.addColorStop(1, 'rgba(255, 156, 186, 0.25)');
      } else {
        grad.addColorStop(0, 'rgba(255, 168, 198, 0.18)');
        grad.addColorStop(0.5, 'rgba(255, 242, 210, 0.85)');
        grad.addColorStop(1, 'rgba(130, 210, 255, 0.25)');
      }
      ctx.strokeStyle = grad;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 12) {
        const nx = x / w;
        const converge = Math.exp(-Math.pow((nx - (0.35 + p * 0.3)) * 3.2, 2));
        const offset = (ribbon === 0 ? -1 : 1) * (62 * (1 - converge * 0.82));
        const y = h * 0.52 + offset + Math.sin(nx * 5.2 + t * 1.8 + ribbon * 2.1) * 24;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Glowing convergence core
    const mx = w * (0.35 + p * 0.3);
    const my = h * 0.52;
    const aura = ctx.createRadialGradient(mx, my, 4, mx, my, 125);
    aura.addColorStop(0, 'rgba(255, 250, 232, 0.96)');
    aura.addColorStop(0.35, 'rgba(255, 206, 138, 0.52)');
    aura.addColorStop(1, 'rgba(120, 175, 255, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    // Subtle glowing city reflection lights along bottom
    for (let i = 0; i < 36; i++) {
      const lx = (i / 36) * w + 10;
      const ly = h * 0.84 + Math.sin(i * 1.9) * 8;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.5 + i);
      ctx.fillStyle = i % 3 === 0 ? `rgba(145, 212, 255, ${0.55 * pulse})` : `rgba(255, 218, 148, ${0.65 * pulse})`;
      ctx.beginPath();
      ctx.arc(lx, ly, 3.2 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(255, 246, 224, 0.9)';
    ctx.font = '500 22px "Cinzel", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OUR JOURNEY INTO 2570  —  CLIP 02', w * 0.5, 48);
  }
}
