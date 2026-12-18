export type DrawableImage = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/** Resolves a path from public/ against Vite's base URL ("/" or a subfolder). */
export function resolveAssetUrl(path: string): string {
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  const base = import.meta.env.BASE_URL || '/';
  return `${base}${path.replace(/^\/+/, '')}`;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Gambar tidak bisa dimuat.'));
    image.src = src;
  });
}

const overlayCache = new Map<string, Promise<HTMLImageElement | null>>();

/**
 * Loads an overlay PNG. A missing or broken overlay must not break the app,
 * so failures resolve to null and the frame renders without decoration.
 */
export function loadOverlay(path?: string): Promise<HTMLImageElement | null> {
  if (!path) return Promise.resolve(null);
  const url = resolveAssetUrl(path);
  const cached = overlayCache.get(url);
  if (cached) return cached;
  const request = loadImage(url)
    .then((image) => (image.naturalWidth > 0 ? image : null))
    .catch(() => {
      console.warn(`Overlay tidak ditemukan atau rusak: ${url}. Bingkai tetap digambar tanpa overlay.`);
      return null;
    });
  overlayCache.set(url, request);
  return request;
}

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas tidak bisa dikonversi menjadi file.'));
      },
      type,
      quality,
    );
  });
}

export function drawableSize(image: DrawableImage): { width: number; height: number } {
  if (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) {
    return { width: image.naturalWidth, height: image.naturalHeight };
  }
  return {
    width: (image as HTMLCanvasElement | ImageBitmap).width,
    height: (image as HTMLCanvasElement | ImageBitmap).height,
  };
}

/** Draws `image` into a rectangle using object-fit: cover (centre crop). */
export function drawImageCover(
  ctx: CanvasRenderingContext2D,
  image: DrawableImage,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror: boolean,
): void {
  const source = drawableSize(image);
  if (source.width <= 0 || source.height <= 0 || dw <= 0 || dh <= 0) return;

  const sourceRatio = source.width / source.height;
  const targetRatio = dw / dh;
  let sw = source.width;
  let sh = source.height;
  if (sourceRatio > targetRatio) {
    sw = source.height * targetRatio;
  } else {
    sh = source.width / targetRatio;
  }
  const sx = (source.width - sw) / 2;
  const sy = (source.height - sh) / 2;

  ctx.save();
  if (mirror) {
    ctx.translate(dx + dw, dy);
    ctx.scale(-1, 1);
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, dw, dh);
  } else {
    ctx.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);
  }
  ctx.restore();
}

/** Rounded rectangle path. Implemented manually so older Safari also works. */
export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, Math.min(width, height) / 2));
  ctx.beginPath();
  if (r === 0) {
    ctx.rect(x, y, width, height);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/** Creates a scaled copy that fits inside a maxWidth × maxHeight box. */
export function scaleCanvas(source: HTMLCanvasElement, maxSide: number): HTMLCanvasElement {
  const longest = Math.max(source.width, source.height);
  const scale = Math.min(1, maxSide / longest);
  const canvas = createCanvas(source.width * scale, source.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Loads a shot blob into an image and returns it with a temporary object URL. */
export function loadBlobImage(blob: Blob): Promise<{ image: HTMLImageElement; release: () => void }> {
  const url = URL.createObjectURL(blob);
  return loadImage(url)
    .then((image) => ({
      image,
      release: () => URL.revokeObjectURL(url),
    }))
    .catch((error) => {
      URL.revokeObjectURL(url);
      throw error;
    });
}

/** Lets the browser paint between heavy export steps. */
export function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
