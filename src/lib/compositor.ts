import type { FilterId, FrameDef, SlotDef } from '../types';
import { filterCanvas } from './filters';
import {
  createCanvas,
  drawImageCover,
  roundRectPath,
  type DrawableImage,
} from './image';

export interface ComposeOptions {
  frame: FrameDef;
  /** Full-size or preview images, one per slot. Missing slots get a neutral placeholder. */
  shots?: (DrawableImage | null)[];
  /**
   * Already filtered and mirrored slot canvases. Used by high-resolution export
   * so all full-size photos do not need to be decoded at the same time.
   */
  preparedSlots?: (HTMLCanvasElement | null)[];
  filterId: FilterId;
  mirror: boolean;
  overlay?: DrawableImage | null;
  /** Preview mode: longest output side in pixels. Aspect ratio is preserved. */
  maxLongSide?: number;
  /** Export mode: exact output size. Defaults to the frame's print size. */
  width?: number;
  height?: number;
}

export function getSlotRadius(frame: FrameDef, slot: SlotDef): number {
  return Math.max(0, slot.radius ?? frame.slotRadius ?? 0);
}

/**
 * Draws one photo into a slot-sized canvas: centre crop (cover), mirror and
 * then pixel filter. The same function runs for on-screen previews and print
 * export, only at different sizes.
 */
export function renderSlotCanvas(
  pixelWidth: number,
  pixelHeight: number,
  image: DrawableImage | null,
  filterId: FilterId,
  mirror: boolean,
): HTMLCanvasElement {
  const width = Math.max(1, Math.round(pixelWidth));
  const height = Math.max(1, Math.round(pixelHeight));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: filterId !== 'original' });
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.');

  ctx.fillStyle = '#F4EBDD';
  ctx.fillRect(0, 0, width, height);

  if (image) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    drawImageCover(ctx, image, 0, 0, width, height, mirror);
    if (filterId !== 'original') {
      filterCanvas(canvas, filterId);
    }
  } else {
    // Neutral placeholder for an empty slot.
    ctx.strokeStyle = 'rgba(32, 36, 51, 0.08)';
    ctx.lineWidth = Math.max(2, width * 0.015);
    for (let x = -height; x < width + height; x += Math.max(18, width * 0.16)) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + height, height);
      ctx.stroke();
    }
  }
  return canvas;
}

/**
 * Composites background → filtered photos (with rotation and rounded corners)
 * → overlay PNG. The overlay is drawn after filtering, so the frame keeps its
 * own colours.
 */
export function composeFrame(options: ComposeOptions): HTMLCanvasElement {
  const { frame, overlay, maxLongSide, shots = [], preparedSlots } = options;

  let width: number;
  let height: number;
  if (typeof maxLongSide === 'number' && maxLongSide > 0) {
    const scale = maxLongSide / Math.max(frame.width, frame.height);
    width = Math.max(1, Math.round(frame.width * scale));
    height = Math.max(1, Math.round(frame.height * scale));
  } else {
    width = Math.max(1, Math.round(options.width ?? frame.width));
    height = Math.max(1, Math.round(options.height ?? frame.height));
  }

  const sx = width / frame.width;
  const sy = height / frame.height;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Background (top layer is always opaque, so JPEG previews are safe).
  ctx.fillStyle = frame.background || '#FFF8EC';
  ctx.fillRect(0, 0, width, height);

  frame.slots.forEach((slot, index) => {
    const slotWidth = Math.max(1, Math.round(slot.width * sx));
    const slotHeight = Math.max(1, Math.round(slot.height * sy));
    const slotCanvas = preparedSlots
      ? preparedSlots[index] ?? null
      : renderSlotCanvas(slotWidth, slotHeight, shots[index] ?? null, options.filterId, options.mirror);

    if (!slotCanvas) return;

    const drawWidth = slot.width * sx;
    const drawHeight = slot.height * sy;
    const centerX = (slot.x + slot.width / 2) * sx;
    const centerY = (slot.y + slot.height / 2) * sy;
    const radius = getSlotRadius(frame, slot) * Math.min(sx, sy);

    ctx.save();
    ctx.translate(centerX, centerY);
    if (slot.rotation) ctx.rotate((slot.rotation * Math.PI) / 180);
    roundRectPath(ctx, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight, radius);
    ctx.clip();
    ctx.drawImage(slotCanvas, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    ctx.restore();
  });

  if (overlay) {
    ctx.drawImage(overlay, 0, 0, width, height);
  }

  return canvas;
}
