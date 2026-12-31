/**
 * Renders 1 or more locally uploaded user photos (portrait or landscape)
 * into a smooth cinematic Ken Burns slideshow canvas for the 5,400-drone LED matrix.
 * Runs 100% in browser memory — zero server uploads (PDPA-safe).
 */
export class PhotoSlideshowCanvas {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private images: HTMLImageElement[] = [];
  private elapsed = 0;
  private readonly secondsPerPhoto = 5.6;
  private readonly fadeDuration = 0.85;
  private finished = false;
  private targetAspect = 16 / 9;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 960;
    this.canvas.height = 540;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create 2D context for PhotoSlideshowCanvas');
    this.ctx = ctx;
  }

  public setImages(imgs: HTMLImageElement[]): number {
    this.images = imgs;
    this.elapsed = 0;
    this.finished = false;

    if (imgs.length > 0) {
      // Choose portrait (9:16) or landscape (16:9) drone canvas based on majority/first photo orientation
      let portraitCount = 0;
      for (const img of imgs) {
        if (img.naturalHeight > img.naturalWidth * 1.05) {
          portraitCount++;
        }
      }
      const usePortrait = portraitCount >= Math.ceil(imgs.length / 2);
      if (usePortrait) {
        this.canvas.width = 540;
        this.canvas.height = 960;
        this.targetAspect = 9 / 16;
      } else {
        this.canvas.width = 960;
        this.canvas.height = 540;
        this.targetAspect = 16 / 9;
      }
    }

    this.drawFrame();
    return this.targetAspect;
  }

  public getAspect(): number {
    return this.targetAspect;
  }

  public getPhotoCount(): number {
    return this.images.length;
  }

  public getCurrentIndex(): number {
    if (this.images.length === 0) return 0;
    return Math.min(this.images.length - 1, Math.floor(this.elapsed / this.secondsPerPhoto));
  }

  public getTotalDuration(): number {
    return Math.max(this.secondsPerPhoto, this.images.length * this.secondsPerPhoto);
  }

  public reset(): void {
    this.elapsed = 0;
    this.finished = false;
    this.drawFrame();
  }

  public seekTo(seconds: number): void {
    this.elapsed = Math.max(0, Math.min(seconds, this.getTotalDuration()));
    this.finished = this.elapsed >= this.getTotalDuration();
    this.drawFrame();
  }

  public update(dt: number): boolean {
    if (this.images.length === 0) return true;
    if (this.finished) return true;

    this.elapsed += dt;
    if (this.elapsed >= this.getTotalDuration()) {
      this.elapsed = this.getTotalDuration();
      this.finished = true;
    }

    this.drawFrame();
    return this.finished;
  }

  private drawFrame(): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const ctx = this.ctx;

    ctx.fillStyle = '#050710';
    ctx.fillRect(0, 0, w, h);

    if (this.images.length === 0) return;

    const total = this.images.length;
    const rawIdx = this.elapsed / this.secondsPerPhoto;
    const idx = Math.min(total - 1, Math.floor(rawIdx));
    const localT = this.elapsed - idx * this.secondsPerPhoto;

    // Draw current photo with subtle Ken Burns zoom & gentle pan
    let curAlpha = 1.0;
    if (idx === 0 && localT < this.fadeDuration) {
      curAlpha = Math.max(0, Math.min(1, localT / this.fadeDuration));
    }
    if (idx === total - 1 && localT > this.secondsPerPhoto - this.fadeDuration) {
      curAlpha = Math.max(0, Math.min(1, (this.secondsPerPhoto - localT) / this.fadeDuration));
    }

    this.drawPhotoLayer(ctx, this.images[idx], localT / this.secondsPerPhoto, idx, curAlpha);

    // Crossfade into next photo during final fadeDuration of current slide
    if (idx < total - 1 && localT > this.secondsPerPhoto - this.fadeDuration) {
      const nextAlpha = Math.max(0, Math.min(1, (localT - (this.secondsPerPhoto - this.fadeDuration)) / this.fadeDuration));
      this.drawPhotoLayer(ctx, this.images[idx + 1], 0, idx + 1, nextAlpha);
    }
  }

  private drawPhotoLayer(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    progress: number,
    index: number,
    alpha: number
  ): void {
    if (alpha <= 0.005 || img.naturalWidth === 0 || img.naturalHeight === 0) return;

    const w = this.canvas.width;
    const h = this.canvas.height;
    const imgAspect = img.naturalWidth / img.naturalHeight;
    const canvasAspect = w / h;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Subtle ambient fill behind letterboxed mixed-orientation photos so sky glow feels cohesive
    if (Math.abs(imgAspect - canvasAspect) > 0.18) {
      const coverScale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * 1.15;
      const cw = img.naturalWidth * coverScale;
      const ch = img.naturalHeight * coverScale;
      ctx.save();
      ctx.filter = 'blur(18px) brightness(0.45)';
      ctx.drawImage(img, (w - cw) * 0.5, (h - ch) * 0.5, cw, ch);
      ctx.restore();
    }

    // Crisp aspect-preserving main image with gentle Ken Burns zoom (1.0 -> 1.08)
    const fitScale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const zoom = 1.0 + Math.max(0, Math.min(1, progress)) * 0.08;
    const panDir = index % 2 === 0 ? 1 : -1;
    const panX = panDir * (progress - 0.5) * w * 0.025;
    const panY = (0.5 - progress) * h * 0.02;

    const dw = img.naturalWidth * fitScale * zoom;
    const dh = img.naturalHeight * fitScale * zoom;
    const dx = (w - dw) * 0.5 + panX;
    const dy = (h - dh) * 0.5 + panY;

    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }
}
