import type { ExportAsset, ExportKind, FilterId, FrameDef, Shot } from '../types';
import { composeFrame, renderSlotCanvas } from './compositor';
import { filterCanvas } from './filters';
import { canvasToBlob, createCanvas, loadBlobImage, loadOverlay, scaleCanvas, yieldToMain } from './image';

export interface ExportProgress {
  done: number;
  total: number;
  kind: ExportKind;
  /** Zero-based shot index, or 0 for the framed print. */
  index: number;
}

export interface BuildExportOptions {
  frame: FrameDef;
  shots: Shot[];
  filterId: FilterId;
  mirror: boolean;
  onProgress?: (progress: ExportProgress) => void;
  signal?: AbortSignal;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}

function safeId(value: string): string {
  return value.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'bingkai';
}

function makeAsset(
  kind: ExportKind,
  fileName: string,
  downloadName: string,
  blob: Blob,
  thumbBlob: Blob,
  width: number,
  height: number,
  index: number,
): ExportAsset {
  return {
    id: `${kind}-${index}`,
    kind,
    folder: kind,
    fileName,
    zipPath: `${kind}/${fileName}`,
    downloadName,
    blob,
    thumbUrl: URL.createObjectURL(thumbBlob),
    width,
    height,
  };
}

export function revokeAssets(assets: ExportAsset[]): void {
  assets.forEach((asset) => {
    URL.revokeObjectURL(asset.thumbUrl);
  });
}

/**
 * Builds all downloadable files in the browser:
 *   raw/foto-N.jpg       unfiltered, unframed, mirrored per the session setting
 *   filtered/foto-N.jpg  the same crop with the chosen pixel filter
 *   framed/cetak-ID.png  the final print composite at 300 DPI pixel size
 *
 * Each full-size photo is decoded, processed and released one at a time so
 * mobile browsers do not have to hold every decoded 4K frame in memory.
 */
export async function buildExportAssets(options: BuildExportOptions): Promise<ExportAsset[]> {
  const { frame, shots, filterId, mirror, onProgress, signal } = options;
  if (shots.length !== frame.slots.length) {
    throw new Error('Jumlah foto tidak sama dengan jumlah slot bingkai.');
  }

  const total = shots.length * 2 + 1;
  let done = 0;
  const assets: ExportAsset[] = [];

  const report = async (kind: ExportKind, index: number): Promise<void> => {
    await yieldToMain();
    throwIfAborted(signal);
    done += 1;
    onProgress?.({ done, total, kind, index });
  };

  try {
    // ---------- 1. Raw and filtered photos, one shot at a time ----------
    for (let index = 0; index < shots.length; index += 1) {
      throwIfAborted(signal);
      const shot = shots[index];
      const loaded = await loadBlobImage(shot.blob);
      try {
        throwIfAborted(signal);
        const image = loaded.image;
        const width = image.naturalWidth || shot.width;
        const height = image.naturalHeight || shot.height;
        const number = index + 1;

        // Full-size canvas with the chosen mirroring baked in. Filtering is
        // applied to this same canvas later, so raw and filtered always line up.
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext('2d', { willReadFrequently: filterId !== 'original' });
        if (!ctx) throw new Error('Canvas 2D tidak tersedia.');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = frame.background || '#FFF8EC';
        ctx.fillRect(0, 0, width, height);
        if (mirror) {
          ctx.save();
          ctx.translate(width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(image, 0, 0, width, height);
        if (mirror) ctx.restore();

        // Unmirrored RAW is the exact JPEG captured from the camera (no recompression).
        const rawBlob = mirror ? await canvasToBlob(canvas, 'image/jpeg', 0.95) : shot.blob;
        const rawThumbBlob = await canvasToBlob(scaleCanvas(canvas, 360), 'image/jpeg', 0.84);
        assets.push(
          makeAsset('raw', `foto-${number}.jpg`, `raw-foto-${number}.jpg`, rawBlob, rawThumbBlob, width, height, index),
        );
        await report('raw', index);

        throwIfAborted(signal);
        let filteredBlob: Blob;
        let filteredThumbBlob: Blob;
        if (filterId === 'original') {
          filteredBlob = rawBlob;
          filteredThumbBlob = rawThumbBlob;
        } else {
          // Same pixel filter used by previews, now at full resolution.
          filterCanvas(canvas, filterId);
          filteredBlob = await canvasToBlob(canvas, 'image/jpeg', 0.95);
          filteredThumbBlob = await canvasToBlob(scaleCanvas(canvas, 360), 'image/jpeg', 0.84);
        }
        assets.push(
          makeAsset(
            'filtered',
            `foto-${number}.jpg`,
            `filtered-foto-${number}.jpg`,
            filteredBlob,
            filteredThumbBlob,
            width,
            height,
            index,
          ),
        );
        await report('filtered', index);
      } finally {
        loaded.release();
      }
    }

    // ---------- 2. Final framed print at full print resolution ----------
    throwIfAborted(signal);
    const overlay = await loadOverlay(frame.overlay);
    const preparedSlots: HTMLCanvasElement[] = [];

    // Prepare each slot separately so only one full-size photo is decoded at a time.
    for (let index = 0; index < frame.slots.length; index += 1) {
      throwIfAborted(signal);
      const slot = frame.slots[index];
      const loaded = await loadBlobImage(shots[index].blob);
      try {
        throwIfAborted(signal);
        // renderSlotCanvas uses the same centre-crop, mirror and pixel filter as previews.
        const slotCanvas = renderSlotCanvas(slot.width, slot.height, loaded.image, filterId, mirror);
        preparedSlots.push(slotCanvas);
      } finally {
        loaded.release();
      }
    }

    throwIfAborted(signal);
    const printCanvas = composeFrame({
      frame,
      preparedSlots,
      overlay,
      filterId: 'original',
      mirror: false,
      width: frame.width,
      height: frame.height,
    });
    const framedBlob = await canvasToBlob(printCanvas, 'image/png');
    const framedThumbBlob = await canvasToBlob(scaleCanvas(printCanvas, 1000), 'image/jpeg', 0.9);
    const id = safeId(frame.id);
    assets.push(
      makeAsset(
        'framed',
        `cetak-${id}.png`,
        `framed-cetak-${id}.png`,
        framedBlob,
        framedThumbBlob,
        frame.width,
        frame.height,
        0,
      ),
    );
    await report('framed', 0);

    return assets;
  } catch (error) {
    revokeAssets(assets);
    throw error;
  }
}
